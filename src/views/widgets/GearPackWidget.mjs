/**
 * GearPackWidget.mjs — V3 Gear Pack main card (weather-driven recommendations).
 * =============================================================================
 *
 * Mounts into a Focus grid slot (slot-gearpack-at) on the Active Trip view. Shows ONLY
 * weather-relevant gear (Clothing + Sleep + Shelter), NOT the whole closet.
 *
 * Data cascade:
 *   1. window.lastApiResult.totalList — trip-specific gear with packed state
 *   2. window.__tdWeatherService — live weather for forecast pills
 *   3. Trip draft (td_shell_designer_draft) — temp/conditions for MUST/AUTO
 *   4. window.GearRepository.getAll() — fallback gear list
 *
 * MUST badge: item critical for safety at current temps (e.g. puffy at -4°C)
 * AUTO badge: item recommended as precaution (e.g. rain shell at 10% precip)
 *
 * Mount: window.mountGearPackWidget(slotEl, props)
 *   props.locale: 'en' | 'es'
 *
 * Window-attached; registered as 'GearPack' in WidgetRegistry.
 *
 * Decomposition (PR): pure logic + data access + closet-drift moved to
 * GearPackCore.mjs; pure HTML builders moved to GearPackRender.mjs. This file
 * keeps the mount/event wiring, the swap drawer, weight picker, mobile
 * bar, styles and the window-bridge attachment. The ESM imports below are
 * real in the shell module block; test sandboxes strip them and inject the
 * core/render sources so the same names resolve (MapWidget pattern).
 */

// MEAL rows the Hydration & Nutrition plan put on this checklist, by normalized
// name. The panel's `addMealRow` is the only writer, and it lands them UNPACKED —
// so the ghost a later pack creates would have no way to know who added the row
// (user request: a plan meal packed as a placeholder read "NOT IN CLOSET", which
// is true of the closet and false of its origin). The marker is stamped onto the
// ghost entry when one is written, so it persists where the row does.
var _planMealNames = {};

// The FACTS that go with those names: grams, filing and glyph, by normalized
// name. A plan meal is not in the closet, so the ghost a pack writes is the only
// row the checklist can draw it from — and a BULK write only knows the name.
// Without these, "Mark all packed" ticked the meal but stored a placeholder
// weighing 0 g, filed under Essentials and wearing the category glyph, while
// the row's own 🎒 stored the meal's servings × grams, its filing and its
// emoji (user report: "same with this button"). Module-level for the same
// reason as the names: the bridge half is attached once, outside the mount.
var _planMealFacts = {};

// ── One item, two names ────────────────────────────────────────────────
// The catalog files ONE physical item under two roles when each role needs its
// own answer: `Sunglasses` (Clothing · Head) and `Sunglasses (Eye
// Protection)` (Essentials · Eyewear) are the same pair of shades, offered
// together because both are gated on the same stated UV reading. Two rows for
// one item is what the user reported ("we have Sunglasses (Eye Protection) and
// Sunglasses"), and the twin guard below could not see it: it compares NAMES,
// and these two differ.
//
// `_gearBaseName` strips a trailing parenthetical QUALIFIER, so a row is
// identified by its item rather than by the role word the catalog appended.
// The guard deliberately only fires when one name IS the other plus a
// qualifier — never when both carry one — because a parenthetical also
// disambiguates VARIANTS ('Tent (2P)' vs 'Tent (3P)'), and collapsing those
// would hide a row the trip actually needs.
// Takes the RAW name: `_normGearName` drops punctuation, so stripping the
// parenthetical has to happen first or the qualifier is gone before it can be
// recognised.
function _gearBaseName(name) {
  return _normGearName(String(name || '').replace(/\([^)]*\)/g, ' '));
}

/** Is this missing/gap-fill row already ON SCREEN under another name?
 *  `visibleNames` holds the normalized names of the rows the list drew;
 *  `visibleBases` holds their qualifier-stripped bases. */
function _itemAlreadyVisible(visibleNames, visibleBases, name) {
  var full = _normGearName(name);
  if (!full) return false;
  if (visibleNames[full]) return true;
  var base = _gearBaseName(name);
  if (!base) return false;
  if (base === full) {
    // This row carries no qualifier of its own, so a visible QUALIFIED row is
    // what could already cover it (the mirror of the case below).
    return !!visibleBases[full];
  }
  // 'Sunglasses (Eye Protection)' beside a visible 'Sunglasses'.
  return !!visibleNames[base];
}

// The engine's two tier words, read through the core's own engine handle. The
// widget held its own 'must' / 'auto' comparisons, which is how a vocabulary
// rename can leave half a surface still speaking the retired words.
function _tierWord(which) {
  const gk = _gk();
  if (gk && gk.TIER && gk.TIER[which]) return gk.TIER[which];
  return which === 'OPTIONAL' ? 'optional' : 'recommended';
}

// The ROLE KEY the "a gap the list answers is not a gap" rule compares:
// category + layer, plus the HEAD/NECK section for accessories. The engine has
// one `acc` layer, but a beanie answers the head and a buff answers the neck —
// keying both as `Clothing::acc` let either suppress the other's gap (user
// direction 2026-12-02: both head and neck are recommended through 5–8 °C).
function _gpRoleKey(row, cls) {
  var key = _catOfItem(row) + '::' + cls;
  if (cls === 'acc' || cls === 'accessory') {
    var sec = '';
    try { sec = _accessorySubForName(row) || ''; } catch (_) { sec = ''; }
    if (sec) key += ':' + sec;
  }
  return key;
}

// `gearPackPlanSyncState` rides here because the plan→pack verdict is published
// on the bridge below: a name the SANDBOX resolves as a global (this suite
// injects the Core source) but the module forgot to import fails only in the
// browser, where the ReferenceError was swallowed by the bridge's own catch.
import { GP_LAYER_SUB, _accessorySubForName, _getPackExcluded, _excludePackRow, _includePackRow, gearPackSyncPackExclusions, gearPackClearPackExclusions, _capturePackSnapshot, _catIcon, _catKey, _catLabel, _catOrder, _catRank, _checklistSubRank, _catOfItem, _statedCategory, _checklistPresentSet, _checklistKeyFor, _detectMissingMandatory, _esc, _fmtWt, _ghostWeight, _getAllClosetItems, _getGearItems, _getGhostPacked, _getOwnedClosetItems, _getPackedState, gearPackChecklistMutation, gearPackChecklistBatch, gearPackDropClosetItem, gearPackDropOutOfShapePlanRows, gearPackPlanSyncState, gearPackVisibleRecommendations, gearPackOnePerSub, _rowSub, _roleCaption, _subDisplayLabel, gearPackRecommendationLock, gearPackRememberRecommendationInputs, gearPackRecordedRecommendationInputs, gearPackRequestNewRecommendations, gearPackTakeRecommendationBypass, gearPackIsPlanRow, gearPackHydrationKeyForName, gearPackIsHydrationPlanName, gearPackIsPlanSectionRow, gearPackPlanSectionPacked, gearPackSetPlanSectionPacked, gearPackPlanSectionOrder, GEAR_PACK_PLAN_SECTION, GEAR_PACK_PLAN_SECTION_LABEL_KEY, GEAR_PACK_PLAN_SECTION_LABEL, GEAR_PACK_PLAN_ICON_SVG, gearPackPruneSimulatedRows, gearPackPlanRowNames, gearPackRememberPlanRows, gearPackSetPlanMirror, gearPackPlanMirrorRows, gearPackPlanRowIcon, gearPackPlanRowQty, gearPackPlanRowGather, gearPackPickTier, _getPackPicks, strategyPickRows, onPackListChanged, _getUsedState, _getWeather, _getWeightOverrides, _getWornState, _gk, _insertAtCategoryStart, _insertAtCategorySub, _invalidateGearConfirmation, _clearGhostPacked, _setGearMode, _gearMode, _setPackPreApply, _hasPackPreApply, _restorePackPreApply, _clearTripScopedPackState, _resetTripPack, gearPackIsSimulatorSurface, _isAnyTempSleepAccessory, _normGearName, _packedKeyHas, _packedKeySet, _planBaseKeyOf, _parseGrams, _isCategoryAllowed, _isCarryItem, _isOvernightTrip, _isPluginEnabled, _isCookHydrationPluginEnabled, _layer, LAYER_CLS_SUB, _satisfiesLayer, _mergeGhostRows, _rememberBrokenPhoto, _nightsTxt, _persistConfirm, _readConfirmState, _gearPackFrozen, _readDraft, _readHydrationPackMode, _writeHydrationPackMode, _setGhostPacked, _setUsedState, _toggleUsedState, _setRenderedExtraRows, _setRenderedSubjectRows, _setWeightOverrides, _setWornState, _countsAs, _rowCountsAs, _isWornLayer, _isConsumedLayer, _setCountsAs, _subCaption, _suggestForName, _tagItem, _thumb, _tripActivityKey, _triggerStrip, _typicalWeight, _weatherContext, _weatherDemoBadge, _wtType, _itemVisual, gearPackCheckClosetDrift, gearPackPurgeRemovedClosetItems, gearPackChecklistProgress, gearPackStripWaterShareRows, gearPackChecklistSignature, gearPackListGeneration, gearPackPackedExtraRows, gearPackSurfaceDriftToasts, gearResolvedWeight, gearTagLowUtilization, gearItemNote, gearSetItemNote, _tripShape, _strategyModeDelta, gearPackPurgePlanChecklistRows } from '/js/widgets/GearPackCore.mjs';
import { _recBadge, _packedRowBadges, _buildDriftReviewHtml, _buildFilterBar, _buildItems, _buildPackSummaryModalHtml, _packSummaryModel, _buildQuickAddBar, _buildBackpackAdvisory, _buildQaDetailHtml, _getGearShortcutsHtml, _gpGhostSummaryHtml, _gpGhostDetailsSnapshot, _gpSummaryFrame, gpMiniPreviewHtml, _wirePackSummaryActions, buildGearPackSummaryV2Model, _buildGearPackSummaryV2Html, _hexA, _locSuggestName } from '/js/widgets/GearPackRender.mjs';
// The Pack advice companion card's own owner (markup + wiring). It is a modal
// companion, not a registry widget — see GearAdviceWidget's header.
import { mountGearPackAdvice, unmountGearPackAdvice, gearPackDarkLampRow, gearPackIsLightName, openGearAdviceUltraSwapsDialog } from '/js/widgets/GearAdviceWidget.mjs';

/**
 * THE MANDATORY-GAP ANSWER: every required layer this trip's plan asks for
 * that the gear closet does not cover — from the engine that owns the question
 * (`GearPackCore._detectMissingMandatory`, the same scan the pack's own
 * "NOT IN CLOSET" rows are drawn from).
 *
 * It rides on the existing `gearPackChecklistProgress` bridge object instead of
 * a new window name (a new global is growth that `audit:window-namespace`
 * fails on), because the Trip Score lives in an inlined include that cannot
 * import GearPackCore (src/shell/README.md "Known Gotcha", AGENTS.md §8). The
 * score then charges the gap the pack shows, never a private copy of the
 * requirement rules.
 *
 * @returns {Array<{name: string}>} empty when the closet covers every layer
 */
function gearPackMissingMandatory() {
  try {
    var items = (typeof _getAllClosetItems === 'function') ? (_getAllClosetItems() || []) : [];
    var wx = (typeof _getWeather === 'function') ? (_getWeather() || {}) : {};
    var draft = (typeof _readDraft === 'function') ? (_readDraft() || {}) : {};
    var rows = _detectMissingMandatory(items, wx, draft) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var n = String(r.name || r._name || '').trim();
      if (n) out.push({ name: n });
    }
    return out;
  } catch (_) { return []; }
}
// Single source of truth for the hydration scenario (AGENTS.md §8 services):
// the derived Water/Food/Electrolytes rows use the SAME calculateScenario the
// Hydration & Nutrition planner runs, so checklist and card never drift.
import { readTripDraftScenario, calculateScenario, deriveHydrationRows, frozenTripResult, tripPlanResult, tripRunning, readPlanAdjust, applyPlanAdjust } from '/js/services/HydrationScenario.mjs';
import { mealPlanRows, mealCookWaterL } from '/js/services/MealPlanBrief.mjs';
import { readGateSection } from '/js/trip-gate.mjs';
import { FocusTrap } from '/js/focus-trap.mjs';
import { cardToggleButtonHtml, wireCardToggle } from '/js/card-toggle.mjs';
import { createGearPackEditModalController, injectGearPackEditModalStyles, renderGearPackDeadWeight, renderGearPackDeadWeightCompanion, renderGearPackEditFooter, deadWeightFilterActive, deadWeightSortActive, deadWeightSummary, discoverVisiblePackNames, packListCounts } from '/js/widgets/GearPackEditModal.mjs';
// The Load Map is reached from the footer's `onLoadMap` hook, so the widget is
// an ordinary static dependency here rather than something resolved at call time.
import { openGearLoadMap, injectGearLoadMapStyles, mountGearLoadMapView } from '/js/widgets/GearLoadMapWidget.mjs';

  'use strict';

  // ── Live mounts — per SLOT, never per module ────────────────────────
  //
  // More than one Gear Pack surface can be mounted at once (the dashboard
  // "Gear Pack" card and the Active Trip inspector's pack are both real
  // slots), so module singletons for per-mount facts meant the LAST mount
  // silently became "the" pack: an action on one surface re-rendered it with
  // the other's props, a hydration announcement refreshed only one of them,
  // and a slot stayed registered after unmount. Every per-mount fact now
  // hangs off its own entry:
  //
  //   { slot, props, filter }
  //
  // `props` is refreshed on every mount (same slot, possibly different
  // props); `filter` is the category tab the user last chose and deliberately
  // SURVIVES a re-mount of the same slot — a pack mutation re-mounts the
  // widget, and resetting the tab on every check would throw the user back to
  // "all". Entries are dropped on unmount, so a torn-down surface is never a
  // target again.
  var _gpMounts = [];
  function _gpMountEntry(slotEl, create) {
    if (!slotEl) return null;
    for (var i = 0; i < _gpMounts.length; i++) {
      if (_gpMounts[i].slot === slotEl) return _gpMounts[i];
    }
    if (!create) return null;
    var entry = { slot: slotEl, props: {}, filter: 'all' };
    _gpMounts.push(entry);
    return entry;
  }
  function _gpDropMount(slotEl) {
    for (var i = _gpMounts.length - 1; i >= 0; i--) {
      if (!slotEl || _gpMounts[i].slot === slotEl) _gpMounts.splice(i, 1);
    }
  }
  /**
   * Is a teleported dialog (swap / summary / drift) owned by the slot being
   * unmounted? Ownership is the dialog's ORIGINAL parent — a node inside the
   * card that opened it — so another mounted surface's open dialog is left
   * alone. An unrecorded or already-detached home counts as owned: it is an
   * orphan of a previous render (the card wipe removed its parent) that nothing
   * can restore, so it must not outlive the unmount.
   */
  function _gpOverlayOwnedBy(home, slotEl) {
    if (!home || !slotEl) return true;
    try { if (home.isConnected === false) return true; } catch (_) { /* non-DOM node */ }
    if (home === slotEl) return true;
    try { if (typeof slotEl.contains === 'function') return slotEl.contains(home); } catch (_) { /* best-effort */ }
    return false;
  }

  /** The mounts that are still in the document (a detached entry is dropped). */
  function _gpLiveMounts() {
    var live = [];
    for (var i = _gpMounts.length - 1; i >= 0; i--) {
      var entry = _gpMounts[i];
      var attached = true;
      try {
        if (typeof document !== 'undefined' && document.body && typeof document.body.contains === 'function') {
          attached = document.body.contains(entry.slot);
        }
      } catch (_) { attached = true; }
      if (attached) live.push(entry);
      else _gpMounts.splice(i, 1);
    }
    return live;
  }

  // Hydration sync bridge — the pack listens for the planner's canonical
  // scenario announcements (td:hydration-changed → re-derive the AUTO rows)
  // and the side card's hover (td:hydration-hover → highlight the rows).
  // Bound once per load; the handlers fan out to
  // EVERY live mount, so two pack surfaces never disagree about the plan.
  var _gpHydDocWired = false;
  // The planner's latest announced result — the planner keeps its scenario in
  // memory (it does NOT write back to the trip draft), so the pack must
  // derive its rows from this announcement rather than re-reading the draft.
  // It is remembered TOGETHER WITH the trip scenario it was computed from:
  // module state survives a trip change (unlike the td_gear_* keys the Active
  // Trip teardown clears), so an unscoped cache would feed a NEW trip the plan
  // of the previous one — the exact "a closed session leaks into the next
  // preview" failure. A signature mismatch means "different trip": fall back
  // to the live scenario.
  var _gpHydLastResult = null;
  var _gpHydResultSig = null;
  var _gpHydLastResultTrip = false;
  // The last plan announcement that actually caused a repaint. Every pack
  // mutation makes the hydration planner re-announce its recomputed plan even
  // when the plan did not change, and remounting a 150 KB pack card for the
  // same plan made every bulk press seconds long.
  var _gpHydEventSig = '';
  // Was that announcement a TRIP's plan? The planner marks one (`detail.trip`),
  // because the pack may not state a simulated plan for a running trip even when
  // the announcement arrived from a dashboard-shaped surface (user instruction
  // 2026-11-22: "never carry the dashboard hydration simulation data into the
  // active trip").
  // The trip draft, through the ONE key seam (AGENTS §9.1) — the same read the
  // compact hydration card makes at its own mount, because both surfaces now
  // resolve a plan from it.
  function _gpPlanDraft() {
    try {
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }
  function _gpHydScenarioSig(scen) {
    try {
      return JSON.stringify(scen || readTripDraftScenario());
    } catch (_) { return null; }
  }
  function _gpHydOnChange(e) {
    var detail = (e && e.detail && typeof e.detail === 'object') ? e.detail : null;
    if (detail && detail.result) {
      _gpHydLastResult = detail.result;
      _gpHydLastResultTrip = !!detail.trip;
      _gpHydResultSig = _gpHydScenarioSig();
    }
    var eventSig = '';
    try {
      eventSig = JSON.stringify({
        trip: !!(detail && detail.trip),
        scenario: _gpHydScenarioSig(),
        result: (detail && detail.result) || null,
        patch: (detail && detail.scenario) || null
      }) || '';
    } catch (_) { eventSig = ''; }
    if (eventSig && eventSig === _gpHydEventSig) return;
    _gpHydEventSig = eventSig || null;
    var live = _gpLiveMounts();
    for (var i = 0; i < live.length; i++) {
      try { mountGearPackWidget(live[i].slot, live[i].props || {}); } catch (_) { /* best-effort */ }
    }
  }
  // The trip draft was (re)written by another surface — the Active Trip's server
  // restore, the designer, the dialer's Start — and the pack's plan rows are
  // derived from it (`_gpPlanDraft`). `localStorage` notifies only OTHER tabs, so
  // the pack has to be told: without this a card that mounted over an empty draft
  // kept the DEFAULTS plan (tiny figures, and plan rows the checklist no longer
  // matched) until some other surface happened to remount it (user report
  // 2026-11-23: after a restart the plan rows came back "unpacked and got
  // different values", and opening the planner first "shows all the data
  // correctly" — that mount was the only repaint). Same contract every draft
  // host follows (`at:draft_saved`).
  function _gpOnDraftSaved() {
    var live = _gpLiveMounts();
    for (var i = 0; i < live.length; i++) {
      try { mountGearPackWidget(live[i].slot, live[i].props || {}); } catch (_) { /* best-effort */ }
    }
  }
  function _gpHydOnHover(e) {
    var on = !!(e && e.detail && e.detail.active);
    var live = _gpLiveMounts();
    for (var i = 0; i < live.length; i++) {
      var slot = live[i].slot;
      if (!slot || !slot.querySelectorAll) continue;
      var rows = slot.querySelectorAll('[data-gp-derived-hydration]');
      for (var r = 0; r < rows.length; r++) {
        try { rows[r].classList.toggle('gp-hyd-sync', on); } catch (_) {}
      }
    }
  }

  /**
   * Is a TRIP running? Rows in this pack are trip gear, and a trip's plan is
   * `tripPlanResult` — never the dashboard sandbox.
   *
   * `readDashboardScenario` is a "what if" the planner offers on a surface with
   * NO trip. A starting trip has a deploy stamp BEFORE it has its frozen plan
   * (the freeze happens on the first paint that can answer for it), and that
   * gap used to fall through to the dialled scenario — putting the simulator's
   * figures into a running trip's checklist (user instruction 2026-11-22:
   * "never carry the dashboard hydration simulation data into the active
   * trip"). The dashboard keeps its sandbox: with no stamp and no deployed
   * shell it is the only scenario there is.
   */
  function _gpInTrip() {
    // ONE QUESTION, ONE ANSWER — ask the plan service (user report 2026-11-30,
    // after restarting a trip: "the app is trying again to fill in data from the
    // Dashboard hydration and nutrition simulator"). This function used to be a
    // private, WEAKER copy of `tripRunning()`: it knew the frozen plan, the deploy
    // stamp and the shell's mode, while the service also counts the trip's own
    // CONFIRM STATE and the mission lock — the two markers that exist BEFORE (and
    // survive without) the local deploy stamp, which the Active Trip's mount
    // writes. In that gap a resumed trip read as "no trip" here, so the
    // announcement guard below let an unmarked, dashboard-shaped result through
    // and the pack drew the planner's what-if as the trip's rows. The pack cannot
    // answer "is a trip running?" better than the service that owns the question.
    try { if (tripRunning()) return true; } catch (_) { /* ask the stamp */ }
    try { if (frozenTripResult()) return true; } catch (_) { /* no seam → ask the stamp */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('mission_deployed_at');
        if (raw != null && String(raw).trim() !== '') return true;
      }
    } catch (_) { /* the mode below still answers */ }
    try {
      if (typeof window !== 'undefined' && window.globalShellMode && window.globalShellMode.currentMode) {
        return window.globalShellMode.currentMode === 'deployed';
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('td_shell_mode') === 'deployed';
      }
    } catch (_) { /* unknown → treat as a dashboard */ }
    return false;
  }

  /**
   * The hydration scenario result the AUTO rows derive from: the planner's
   * announced result while the trip scenario it was computed from is still the
   * current one, else a live calculation from the trip draft. One read per
   * render (the scenario is parsed once).
   */
  /**
   * The water the PICKED MEALS need, in litres — the food's share of the bag.
   *
   * The plan prices the drinking estimate from the body, so the water poured
   * into a bag of freeze-dried dinner is a supply figure the caller states
   * (`HydrationScenario.tripPlanResult` → `opts.cookWaterL`). Only the planner
   * passed it, so every other surface derived a plan without it and the pack
   * listed no cook-water row at all — the meals added their dry weight and the
   * water they need went unstated (user report 2026-12-07: "add an extra line
   * with the water that is for food"). `mealCookWaterL` is the same sum over
   * the same picks the meal rows are drawn from (one owner: the planner prices
   * a meal, the store says which meals), so the extra line and the meals above
   * it can never describe different bags.
   */
  function _gpCookWaterL(draft) {
    try {
      var fn = (typeof mealCookWaterL === 'function') ? mealCookWaterL
        : ((typeof window !== 'undefined' && window.MealPlanBrief && window.MealPlanBrief.mealCookWaterL) || null);
      if (!fn) return 0;
      var litres = Number(fn(draft));
      return (isFinite(litres) && litres > 0) ? litres : 0;
    } catch (_) { return 0; }
  }

  /** The scenario with the meals' water priced in, when it is not there yet.
   *  `calculate` takes it as an INPUT (the body prices the drinking estimate;
   *  the bag carries both), and a scenario an older caller built has no such
   *  field — so it is added on a COPY, never by mutating the shared read. */
  function _gpWithCookWater(scen, cookWaterL) {
    if (!(Number(cookWaterL) > 0) || !scen || typeof scen !== 'object') return scen;
    var already = Number(scen.cookWaterL);
    if (isFinite(already) && already > 0) return scen;
    var out = {};
    for (var k in scen) {
      if (Object.prototype.hasOwnProperty.call(scen, k)) out[k] = scen[k];
    }
    out.cookWaterL = Number(cookWaterL);
    return out;
  }

  function _gpHydResult() {
    var scen = readTripDraftScenario();
    var sig = _gpHydScenarioSig(scen);
    // The planner's own announcement, while the scenario it was computed from is
    // still this one — the freshest statement of the plan there is.
    // A SANDBOX ANNOUNCEMENT IS A DASHBOARD'S ANSWER (user report 2026-11-22:
    // the pack "is showing again the hydration and nutrition meal's simulation
    // data"). The simulator's plan is marked (`_sandbox`), and only the planner
    // marked it as THIS trip's (`detail.trip`) may stand in for trip rows — a
    // dialled "what if" (four people, two pets, seven days) is not a packing
    // list for the walk in front of the reader.
    var _announcedSim = false;
    try { _announcedSim = !!(_gpHydLastResult && _gpHydLastResult._sandbox === true); } catch (_) { _announcedSim = false; }
    if (_gpHydLastResult && _gpHydResultSig && sig && _gpHydResultSig === sig
        && (!_announcedSim || _gpHydLastResultTrip)
        && (!_gpInTrip() || _gpHydLastResultTrip)) {
      // …WITH THE USER'S STEPPED AMOUNTS APPLIED. The announcement states the
      // engine's plan for this trip; the figures the reader stepped into the
      // card are `td_hnp_plan_adjust` on top of it (`applyPlanAdjust`, the same
      // function `tripPlanResult` runs). Returning the bare announcement meant
      // the pack quoted the requirement while the card beside it quoted the
      // stepped amount (user report 2026-11-22: "Water Carry 4.4L" in the
      // checklist, 2.7 L on the card). Idempotent when the announcement already
      // carries them.
      try { return applyPlanAdjust(_gpHydLastResult, readPlanAdjust()); } catch (_) { return _gpHydLastResult; }
    }
    // …THEN THE CARD'S OWN ANSWER, IN THE CARD'S OWN ORDER (user report
    // 2026-11-22: the hydration orb stated "1,1 L" while this checklist drew
    // "Water Carry 0.9L", and OPENING THE PLANNER "fixed" it — the planner's
    // announcement was the only path this pack had to the dialled scenario, so
    // a reload put the draft's figure back). `HydrationTrackerWidget` resolves:
    //   1. a started trip → `tripPlanResult` (frozen plan + stepped amounts);
    //   2. a DIALED dashboard scenario → `calculateScenario(dashboardScenario(draft))`;
    //   3. neither → the trip draft through the same engine.
    // This pack mirrored 1 and 3 only, so any trip with a dialled scenario had
    // two answers on one screen. It asks the same three questions, in the same
    // order, against the same draft — and applies the reader's stepped amounts
    // on top of whichever answer wins (the card's `_readPlanAdjust`).
    var draft = _gpPlanDraft();
    var cookWaterL = _gpCookWaterL(draft);
    try {
      var frozen = frozenTripResult();
      if (frozen) {
        // A frozen plan already carries the cook water it was priced with, so
        // the option is a no-op there; a plan frozen by a build that had no
        // such figure is the case it rescues.
        var frozenPlan = tripPlanResult(draft, null, { cookWaterL: cookWaterL });
        return frozenPlan || applyPlanAdjust(frozen, readPlanAdjust(draft));
      }
      // …AND IN A TRIP THE ANSWER STOPS HERE. Questions 1 and 2 above are a
      // DASHBOARD's, on a surface the user is simulating on; a running trip's
      // gear follows the trip's plan (`tripPlanResult`: frozen plan, else the
      // engine on this draft, steps applied). The dialled branch used to sit
      // above question 3 unconditionally, so a deploy stamp with no snapshot yet
      // — the exact moment a pack repaints as a trip starts — stated the
      // simulator's figures in the trip's checklist (user instruction
      // 2026-11-22: "never carry the dashboard hydration simulation data into
      // the active trip").
      // …AND THE SIMULATOR IS NEVER ASKED HERE AT ALL (user report 2026-11-22).
      // This block used to fall through to `sandboxPlanResult` whenever the pack
      // was not inside a trip, so the DASHBOARD checklist was built from the
      // dialled scenario: "Water Carry 70.9L", "Electrolyte Tabs x142",
      // "Pet Water 41.4L" — four people, two pets and seven days of a what-if,
      // asked of someone packing a bag. The simulator belongs to the planner card
      // that offers the controls (`HydrationTrackerFullWidget`), and a gear list
      // follows the TRIP's plan (`tripPlanResult`), which on a dashboard is the
      // engine on this draft — the same answer the card states there.
      var plan = tripPlanResult(draft, null, { cookWaterL: cookWaterL });
      if (plan && typeof plan === 'object') return plan;
    } catch (_) { /* no plan seam → the engine on the scenario below */ }
    return applyPlanAdjust(calculateScenario(_gpWithCookWater(scen, cookWaterL)), readPlanAdjust(draft));
  }

  /**
   * The plan-derived rows this render may show, or NONE.
   *
   * Hydration & Nutrition is a plugin, and with it OFF there is no plan to
   * follow — but the pack derived Water Carry and Electrolyte Tabs anyway, so
   * they entered the trip as rows of the checklist: the dashboard's gear
   * suggestion named them over a plugin the user had switched off (user report
   * 2026-11: "3 of 18 left to pack: Water Carry 2.7L, Electrolyte Tabs x5, test"),
   * and `gearPackChecklistProgress` counted them in its total. The renderer had
   * already stood the plan BAND down for the same reason (`_planSectionHtml` →
   * `_planRowsVisible`), which hid the paint and not the row.
   *
   * A host with NO plugin seam (a sandbox, a partial boot) still derives: "there
   * is no switch" is not "the plugin is off", the same rule the renderer applies.
   *
   * ONE SOURCE OF TRUTH (user request 2026-11-22): every name, amount, category
   * and taxonomy sub here comes from `HydrationScenarioCalculator`'s
   * `deriveHydrationRows` over the result `_gpHydResult()` selects — the frozen
   * plan a started trip recommends, else the planner's announced result for this
   * same trip, else the engine's own calculation of the trip draft. All three are
   * the hydration plugin's answer; none is a second model. The ONLY other
   * statement of an amount is a step the planner recorded in the checklist
   * (`_derivedCarriedRow`) — the plugin's own write, which is why it may replace
   * the plan's figure. A trip-list row, a closet item or a weight override is
   * NOT a source for these rows and must not become one.
   */
  /**
   * The planner card's own plan rows, merged into this paint's.
   *
   * ONE LIST OF PLAN ROWS (user report 2026-12-03: the planner card listed Water
   * Carry, Electrolyte Tabs, Pet Water and Pet Food while this band listed the
   * same rows MINUS Pet Water — "we got this in the hydration and nutrition but
   * here it is not matching it. we always need to sync and have 1 single source
   * of truth regarding this pls!"). The two surfaces were deriving the plan from
   * two reads: the card states the rows it paints (`packAdjustedRows`, the
   * planner's plan with the person's stepped amounts on top), while this band
   * re-derived the engine's answer from its own key resolution. Where those two
   * disagree — a stepped figure the engine does not compute at all, like an
   * animal's water on a plan whose totals lost it — the card stated a row and the
   * band did not, so one plan had two row counts.
   *
   * The planner owns the plan's figures (§4.3: one owner per domain), so its rows
   * are the answer: a row it states is renamed here to its figure, and a row this
   * band's derivation missed is added whole (same name, grams and filing). Order
   * follows the card's, so the two lists read the same way down the screen.
   *
   * With no planner seam (a sandbox, a partial boot, the planner never mounted)
   * the derivation stands alone — "there is no card" is not "the card is empty".
   */
  /**
   * The planner card's own pack rows FOR THIS PAINT.
   *
   * The panel's bridge can answer with the DASHBOARD simulator's rows (`_sandboxRow`)
   * when its surface is the sandbox or its last paint was. Those belong to the
   * what-if, never to a gear pack on a trip (AGENTS.md §8) — a resumed trip
   * that merged them showed Water Carry 5.3 L / Electrolyte Tabs x8 from the
   * simulator until the planner opened (user report 2026-12-15). The dashboard
   * itself mirrors them (it IS the simulator); every other surface drops them.
   */
  function _gpPlannerPackRows() {
    try {
      if (typeof window === 'undefined') return null;
      var panel = window.HydrationAndNutritionTrackerPanel;
      var rows = (panel && typeof panel.packAdjustedRows === 'function')
        ? panel.packAdjustedRows() : null;
      if (!rows || !rows.length) return rows;
      var simSurface = false;
      try { simSurface = !!(typeof gearPackIsSimulatorSurface === 'function' && gearPackIsSimulatorSurface()); } catch (_) { simSurface = false; }
      if (simSurface) return rows;
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i]._sandboxRow === true) continue;
        out.push(rows[i]);
      }
      return out;
    } catch (_) { return null; }
  }

  function _gpMergePlannerRows(rows) {
    var list = Array.isArray(rows) ? rows.slice() : [];
    try {
      var planned = _gpPlannerPackRows();
      if (!planned || !planned.length) return list;
      var byKey = {};
      var keyOf = function (r) { return String((r && r._hydKey) || ''); };
      for (var i = 0; i < list.length; i++) {
        var k = keyOf(list[i]);
        if (k) byKey[k] = list[i];
      }
      var out = [];
      var used = {};
      for (var j = 0; j < planned.length; j++) {
        var p = planned[j];
        var pk = keyOf(p);
        if (!pk) continue;
        var mine = byKey[pk];
        if (mine) {
          if (p.name) mine.name = String(p.name);
          var w = Number(p.weight);
          if (w > 0) mine.weight = Math.round(w);
          out.push(mine);
          used[pk] = true;
          continue;
        }
        // A ROW THE CARD STATES AND THIS BAND'S PLAN DOES NOT: the plan is one
        // list, so the row is drawn here at the card's own figure rather than
        // leaving the band a row short of the surface it mirrors.
        var copy = {};
        for (var ck in p) {
          if (Object.prototype.hasOwnProperty.call(p, ck)) copy[ck] = p[ck];
        }
        if (!copy.name) continue;
        copy._name = String(copy.name);
        copy._derivedHydration = true;
        copy._badge = copy._badge || 'auto';
        out.push(copy);
        used[pk] = true;
      }
      // Anything the plan derived that the card did not state keeps its place
      // after the card's rows (a card that states a subset is still part of
      // one plan, and dropping the rest would empty the band instead).
      for (var l = 0; l < list.length; l++) {
        var lk = keyOf(list[l]);
        if (lk && used[lk]) continue;
        out.push(list[l]);
      }
      return out;
    } catch (_) { return list; }
  }

  function _gpHydRows() {
    if (!_isPluginEnabled('hydrationNutrition')) return [];
    var rows = [];
    try { rows = deriveHydrationRows(_gpHydResult(), _tGp) || []; } catch (_) { rows = []; }
    if (rows.length) return _gpMergePlannerRows(rows);
    // THE ENGINE ON THIS TRIP'S OWN SCENARIO IS THE LAST WORD (user report
    // 2026-12-01: "the water and electrolytes rows are missing … we should be
    // able to sync with hydration and nutrition without opening the meal
    // planner"). The chain above prefers a FROZEN or ANNOUNCED result, and
    // either can be a plan this render cannot turn into rows — a snapshot taken
    // while the engine had no figures, or one whose carry the envelope refuses.
    // The planner, opened later, computes from the scenario and shows water, so
    // the pack stated nothing beside a card stating litres; and because the plan
    // band is drawn from the ROWS, the whole section was missing until the
    // planner's own write put a meal on the list. Asking the scenario directly
    // makes the pack's answer the engine's — the same one the panel states.
    try {
      // The stepped amounts ride on this path too (`applyPlanAdjust`, the same
      // pair `_gpHydResult` applies): a fallback that answered the engine's bare
      // requirement would state a Water Carry the card beside it does not.
      var scenPlan = applyPlanAdjust(
        calculateScenario(_gpWithCookWater(readTripDraftScenario(), _gpCookWaterL(_gpPlanDraft()))),
        readPlanAdjust());
      var scenRows = deriveHydrationRows(scenPlan, _tGp) || [];
      if (scenRows.length) return _gpMergePlannerRows(scenRows);
    } catch (_) { /* no engine → no rows, exactly as before */ }
    // …AND THE CARD CAN STATE A ROW THE ENGINE DID NOT DERIVE AT ALL (see
    // `_gpMergePlannerRows`): with no derived row the merge is the only answer
    // left, and an empty plan beside a card listing four rows is the report.
    return _gpMergePlannerRows(rows);
  }

  /**
   * The plan's picked MEAL rows, derived for THIS paint.
   *
   * The planner writes its picks into the checklist when the PANEL mounts, so a
   * pack opened first drew the water/electrolyte rows (which it derives itself)
   * and none of the food (user report 2026-11-24: "meals are missing, only show
   * when I open the meal planner"). The picks live in the plan store, not in the
   * panel's paint, so the same rows are stated here without writing anything.
   * A stored checklist row wins the name (see the mount's dedupe): this is the
   * fallback that makes the section complete on a fresh load.
   */
  function _gpMealRows(draft) {
    if (!_isPluginEnabled('hydrationNutrition')) return [];
    try {
      // `mealPlanRows` is an ESM import; a strip-ESM harness has no binding, so
      // fall back to a host that published the same read (tests, partial boot).
      var fn = (typeof mealPlanRows === 'function') ? mealPlanRows
        : ((typeof window !== 'undefined' && window.MealPlanBrief && window.MealPlanBrief.mealPlanRows) || null);
      if (!fn) return [];
      // WHICH TRIP the picks belong to is the PLANNER's question, so it is asked
      // with the planner's own inputs: the shell's live draft (`draftTripData`),
      // then the stored trip draft — the same two reads the panel makes. The
      // mount's designer draft was the wrong witness: `_readDraft()` only answers
      // for an ORIGIN draft, so an Active Trip handed `{}` here and
      // `surfaceTripKey` answered 'draft:current' while the picks were filed
      // under the created trip's key ('id:…' / 'fp:…') — the Meals block vanished
      // until the planner's own sync wrote the rows (user report 2026-11-24:
      // "missing the meals").
      // WHICH DRAFT ANSWERS is part of the question (report 2026-12-05: the
      // band listed the trip's four hydration rows and none of its seven meals).
      // The shell's live draft can be a PREFILL while the picks were filed under
      // the created trip's identity, so keying the read off it asked a bucket
      // nothing writes to. Every draft the planner itself reads is tried in the
      // planner's own order, and the first one that actually OWNS picks answers:
      // the rows still come from one bucket, never a union of two.
      var candidates = [];
      try {
        if (typeof window !== 'undefined' && window.draftTripData && typeof window.draftTripData === 'object') {
          candidates.push(window.draftTripData);
        }
      } catch (_) { /* no live draft on this surface */ }
      try {
        var planDraft = _gpPlanDraft();
        if (planDraft && typeof planDraft === 'object') candidates.push(planDraft);
      } catch (_) { /* no stored designer draft */ }
      if (draft && typeof draft === 'object') candidates.push(draft);
      // No draft at all is still a question the store can answer (its own
      // trip-less bucket), exactly as the single-draft read did before.
      if (!candidates.length) candidates.push({});
      // `trip: true` = "this paint is a TRIP's": the rows come from the trip's
      // own bucket, never the dashboard simulator's (user instruction
      // 2026-11-30: a created trip must never carry the dashboard's mock H&N
      // data). The shell's mode can lag the mount, so the pack states what it
      // is painting instead of letting a mode decide.
      // ONE PLAN PER BAND (user report 2026-12-03: "it is not synch correctly
      // with the hydration and nutrition meal planner … now for instance, we are
      // missing the meals").
      //
      // The band's water and tabs are ALWAYS this trip's plan — `_gpHydResult`
      // answers `tripPlanResult`/the draft's own scenario and refuses the dialled
      // what-if outright (its own note: "THE SIMULATOR IS NEVER ASKED HERE AT
      // ALL") — so its meals must come from the bucket that plan lives in.
      //
      // A CREATED trip files its picks under its own identity (`hasSurfaceTrip`
      // → `mealTripKey`), whatever surface is painting: the shell still calls a
      // created trip's dashboard "dashboard", so `surfaceTripKey` answered the
      // SIMULATOR's bucket there and this read returned the what-if's meals or
      // none at all. Measured on the reported shape: the band drew the trip's
      // "Water Carry 1.1L" and "Electrolyte Tabs x2" beside the sandbox's "Trail
      // bar", and the trip's own picked meal was missing entirely.
      //
      // With no created trip this stays the surface's own answer (a what-if card
      // mirrors its scenario) — the behaviour the dashboard card has always had.
      var MLib = (typeof window !== 'undefined') ? window.MealLibrary : null;
      var inTrip = _gpInTrip();
      // THE TRIP GATE WINS ON A TRIP. When the trip states its own plan, that IS
      // the plan — the same rows the Hydration & Nutrition card states on screen
      // — so there is no bucket to re-derive and no second guess about which
      // store key the picks live under (AGENTS.md §8, one source of truth). The
      // store read below stays as the fallback for a trip saved before the gate
      // existed, and the simulator is never asked either way.
      if (inTrip) {
        var gateFn = (typeof readGateSection === 'function') ? readGateSection
          : ((typeof window !== 'undefined' && window.TripGate && window.TripGate.readGateSection) || null);
        if (gateFn) {
          for (var gi = 0; gi < candidates.length; gi++) {
            var gd = candidates[gi];
            if (!gd || typeof gd !== 'object') continue;
            var gatePlan = null;
            try { gatePlan = gateFn(gd, 'plan'); } catch (_) { gatePlan = null; }
            if (!gatePlan || !gatePlan.meals || !gatePlan.meals.length) continue;
            return gatePlan.meals.map(function (m) {
              return {
                name: m.name,
                item: m.name,
                weight: m.grams,
                category: 'Cook & Hydration',
                subcategory: 'Cook & Hydration>Food',
                sub: 'Food',
                weightType: 'consumable',
                icon: m.icon,
                servings: m.servings,
                _planQty: m.servings,
              };
            });
          }
        }
      }
      var tried = {};
      for (var ci = 0; ci < candidates.length; ci++) {
        var d = candidates[ci];
        if (!d || typeof d !== 'object') continue;
        var ownsTrip = false;
        try {
          ownsTrip = !!(MLib && typeof MLib.hasSurfaceTrip === 'function' && MLib.hasSurfaceTrip(d || {}));
        } catch (_) { ownsTrip = false; }
        if (ownsTrip) {
          var tripRows = fn(d, { trip: true }) || [];
          if (tripRows.length) return tripRows;
          continue;
        }
        var sig = '';
        try { sig = (MLib && typeof MLib.mealTripKey === 'function') ? String(MLib.mealTripKey(d)) : ''; } catch (_) { sig = ''; }
        if (sig && tried[sig]) continue;
        if (sig) tried[sig] = 1;
        var rows = fn(d, { trip: inTrip, sandbox: !inTrip }) || [];
        if (rows.length) return rows;
      }
      return [];
    } catch (_) { return []; }
  }

  // Sound effects go through the AudioContext owner (`window.NotificationCenter`,
  // master plan §A). Best-effort by contract: the pack must never fail to pack
  // because a sound could not play, and the master toggle is the user's — a
  // muted app hears nothing, including these.
  function _gpPlaySound(type) {
    try {
      if (typeof window !== 'undefined' && window.NotificationCenter &&
          typeof window.NotificationCenter.playSound === 'function') {
        return window.NotificationCenter.playSound(type);
      }
    } catch (_) { /* silent */ }
    return false;
  }

  // i18n lookup for widget strings (inline flat-key dict, EN/ES — AGENTS.md
  // §5.5). Falls back to the English string when the key or locale is absent.
  function _tGp(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  // The weather detail is NOT persisted any more: it is a DIALOG that always
  // starts closed, so the state saved for the old inline body (td_gear_wx_banner_fold)
  // cannot pop a panel open on load. The old key is simply ignored — nothing
  // reads it, nothing needs migrating.
  // Trip-fit relevance filter for quick-add results (user request: a
  // permanent toggle left of the category pill). ON (default) narrows the
  // dropdown to items GearKit rates for this trip's activity × temperature
  // band; OFF shows the whole closet. Module-level + persisted so the
  // choice survives re-mounts (pack mutations re-render the card).
  var GP_QA_RELEVANCE_KEY = 'td_gear_qa_relevance';
  var _qaRelevanceOn = true;
  // One-time-per-item prompt guard for the "update the closet weight too?"
  // offer. Module-level ON PURPOSE: it suppresses a repeat prompt for an item
  // the user already answered in this page session (per-mount would re-ask on
  // every pack mutation, which re-mounts the widget).
  var _closetSyncPrompted = {};
  // Detail popovers are click-owned: the item row and its ⋯ control open
  // them explicitly, and no pointer-hover path may reveal item details.

  function _findOwnedClosetItem(name) {
    var owned = _getOwnedClosetItems();
    for (var i = 0; i < owned.length; i++) {
      if ((owned[i].name || owned[i].item || '') && _normGearName(owned[i].name || owned[i].item) === _normGearName(name)) return owned[i];
    }
    return null;
  }

  // Build the editGearItemServer payload shape (mirrors GearEditDialog's
  // updatedItem) from a closet item with a new weight — all other fields
  // preserved so the edit only touches the weight.
  function _closetPayloadForWeight(it, gramsC) {
    var wtType = it.markedAsWeightType != null ? it.markedAsWeightType : (it.weightType != null ? it.weightType : 0);
    return {
      brand: it.brand || '',
      category: it.category || '',
      subcategory: it.subcategory || '',
      description: it.desc || it.description || '',
      imageUrl: it.imgUrl || it.photo || '',
      item: it.name || it.item || '',
      listSubtitle: it.listSubtitle || it.displayName || '',
      listTitle: it.listTitle || '',
      markedAsWeightType: wtType,
      price: it.price || '',
      quantity: it.quantity != null ? it.quantity : 1,
      unit: it.unit || 'g',
      url: it.url || '',
      bestForTemp: it.bestForTemp != null ? it.bestForTemp : 'any',
      bestForActivity: it.bestForActivity != null ? it.bestForActivity : 'any',
      weight: Number(gramsC) || 0,
      tags: Array.isArray(it.tags) ? it.tags.slice() : [],
      // The backpack specs travel with every edit payload, even one whose
      // SUBJECT is the weight: the server's sheets mirror writes '' for an
      // absent spec, so omitting them here cleared the capacity and comfort
      // load of the pack whose weight the user just synced.
      isBackpack: it.isBackpack === true ? true : undefined,
      capacityL: it.capacityL != null ? it.capacityL : undefined,
      comfortWeightG: it.comfortWeightG != null ? it.comfortWeightG : undefined,
      packZone: it.packZone != null ? it.packZone : undefined
    };
  }

  // Subtle one-time-per-item-per-session "Update closet too?" prompt after a
  // weight override confirm. Only fires for items that exist in the closet
  // (ghosts have nothing to sync) and only when the weights actually differ.
  function _offerClosetWeightSync(slotEl, props, wName, gramsC) {
    if (!wName || _closetSyncPrompted[wName]) return;
    var it = _findOwnedClosetItem(wName);
    if (!it) return;
    var closetWt = Number(it.weight || 0);
    if (closetWt === Number(gramsC)) return;
    _closetSyncPrompted[wName] = true;
    var doSync = function () {
      if (!window.API || typeof window.API.rpc !== 'function') {
        if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.toast.closetSyncUnavailable','⚠️ Closet sync unavailable'), _tGp('widget.gearpack.toast.closetSyncUnavailableMsg','{name} keeps the pack weight — the gear API isn’t loaded.').replace('{name}', String(wName || '')));
        return;
      }
      window.API.rpc('editGearItemServer', wName, _closetPayloadForWeight(it, gramsC))
        .then(function () {
          // Closet now matches the pack — drop the override so both sides
          // read the same value (no stale override to diverge again).
          try {
            var wOver = _getWeightOverrides();
            if (wOver[wName] != null) { delete wOver[wName]; _setWeightOverrides(wOver); }
          } catch (_) {}
          if (window.globalShowToast) {
            window.globalShowToast(_tGp('widget.gearpack.toast.closetUpdated','✅ Closet updated'), _tGp('widget.gearpack.toast.closetUpdatedMsg','{name} now weighs {weight} in your gear closet too.').replace('{name}', String(wName || '')).replace('{weight}', _fmtWt(Number(gramsC))));
          }
          try { mountGearPackWidget(slotEl, props); } catch (_) {}
          _refreshSideWidgets();
        })
        .catch(function (err) {
          if (window.globalShowToast) {
            window.globalShowToast(_tGp('widget.gearpack.toast.closetSyncFailed','⚠️ Closet sync failed'), (err && err.message) || _tGp('widget.gearpack.toast.tryAgain','Please try again.'));
          }
        });
    };
    if (typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _tGp('widget.gearpack.confirm.updateClosetTitle', 'Update closet too?'),
        message: _tGp('widget.gearpack.confirm.updateClosetMsg', '{name} weighs {closetWeight} in your gear closet, but this pack says {packWeight}. Update the closet to match?').replace('{name}', String(wName || '')).replace('{closetWeight}', _fmtWt(closetWt)).replace('{packWeight}', _fmtWt(Number(gramsC))),
        confirmLabel: _tGp('widget.gearpack.confirm.updateClosetBtn', 'Update closet'),
        cancelLabel: _tGp('widget.gearpack.confirm.packOnlyBtn', 'Pack only'),
        type: 'primary',
        onConfirm: doSync
      });
    } else if (typeof window.globalShowConfirmDialog === 'function') {
      window.globalShowConfirmDialog(
        _tGp('widget.gearpack.confirm.updateClosetTitle', 'Update closet too?'),
        _tGp('widget.gearpack.confirm.updateClosetMsg', '{name} weighs {closetWeight} in your gear closet, but this pack says {packWeight}. Update the closet to match?').replace('{name}', String(wName || '')).replace('{closetWeight}', _fmtWt(closetWt)).replace('{packWeight}', _fmtWt(Number(gramsC))),
        _tGp('widget.gearpack.confirm.updateClosetBtn', 'Update closet'),
        _tGp('widget.gearpack.confirm.packOnlyBtn', 'Pack only'),
        doSync
      );
    }
    // No dialog helper (test VM / pre-boot) → silently keep the override;
    // the prompt is a UX nicety, never a blocker.
  }

  // Shared weight-override commit: persist the override, close the picker,
  // re-render, then offer the closet sync. Used by BOTH weight-picker
  // confirm paths (canonical TripWeightPicker onConfirm + bespoke fallback)
  // so the two never drift apart.
  function _commitWeightOverride(slotEl, props, wName, gramsC) {
    if (!wName) return;
    var grams = Number(gramsC);
    var wOver = _getWeightOverrides();
    // The same `> 0` rule the READ side applies (gearResolvedWeight ignores a
    // zero/negative override), enforced at the WRITE so the junk never lands:
    // a stored 0 is not a weight, and it used to sit in the map re-overriding
    // nothing while looking, in the JSON, like a decision the user made.
    // Clearing an existing entry is the honest semantics for a cleared input.
    if (!isFinite(grams) || grams <= 0) delete wOver[_checklistKeyFor(wOver, wName)];
    else wOver[_checklistKeyFor(wOver, wName)] = grams;
    _setWeightOverrides(wOver);
    _closeWeightPicker(slotEl);
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    // No sync offer for a CLEARED override: there is no pack number to reconcile
    // the closet with, and the old `|| 0` prompt asked the user to overwrite a
    // real closet weight with 0 g.
    if (isFinite(grams) && grams > 0) _offerClosetWeightSync(slotEl, props, wName, grams);
  }
  var _swapActiveItem = null;
  var _swapTriggerEl = null;
  var _gpSwapOv = null;     // live swap-dialog ref (teleported to <body> while open)
  var _gpSwapOvHome = null; // original parent (the card) — restore target on close
  var _gpSwapFocusTrap = null;
  var _gpSummaryOv = null;     // live summary-dialog ref (teleported to <body> while open)
  var _gpSummaryOvHome = null; // original parent (the card) — restore target on close
  var _gpDriftOv = null;     // live drift-dialog ref (teleported to <body> while open)
  var _gpDriftOvHome = null; // original parent (the card) — restore target on close
  // The Edit Pack modal is page-level and its DOM/session owner now lives in
  // GearPackEditModal.mjs. The widget keeps only checklist-specific adapters;
  // it must not create a second modal host or a second checklist engine.
  // Gear Picker (V3 mockup parity) state — reset on every open.
  var _gpQuery = '';
  // Subcategory narrowing ships OFF. It used to default ON, and its rule is
  // strictly narrower than the category tier the candidate list already
  // applies — so a Puffy Jacket (Midlayer) swap hid every same-category
  // alternative filed under another shelf (Shell, Base) and the drawer read as
  // "no alternatives" while the closet was full of them. Narrowing is a
  // choice, so the chip is the user's to turn on; the drawer's default is the
  // item's whole category.
  var _gpChipSub = true;
  var _gpChipCat = true;
  var _gpChipPacked = false;
  var _gpChipActivity = false;
  var _gpSort = 'weight';
  var _gpSortAsc = true;
  var _gpPicked = null;
  var _gpSourceWt = 0;
  var _gpSourceSub = '';
  // The CLOSET's filing for the source row ('' when the closet has no record of
  // it). The same-subcategory chip compares this — never the role caption.
  var _gpSourceFiling = '';
  var _gpSourceCat = '';
  var _gpTripMin = null;
  var _mobileBarEl = null;
  var _mobileBarOwner = null;
  var _mobileBarSlot = null;
  // The used/unused decision is the DEAD WEIGHT REVIEW's control
  // (`GearPackEditModal.mjs`, `.gp-em-dw-toggle`), not a button injected into
  // every packed checklist row: the checklist is the list of what is in the bag,
  // and a "✓ used" chip on each row repeated a debrief action in the one place
  // it does not belong (user request 2026-11-23: hide it in the gear checklist).
  // The stored map (`td_gear_used_state`) and its owner are unchanged, so the
  // review, the Dead Weight tile and the Wrap audit read the same decisions.

  /**
   * Take a STORED aggregate Food Rations row off the checklist.
   *
   * The engine states the plan's food as the MEALS it lists, so it derives no
   * aggregate rations row at all (user request: "we shouldn't add that generic
   * food row … remove it from the engine"). Nothing re-derives this row, which
   * is why it needs this pass rather than a render filter: an entry an OLDER
   * build wrote is a checklist row (a packed placeholder, "NOT IN CLOSET") and
   * keeps rendering as "Food Rations 0.10kg" over a list nothing draws it from
   * (user report: "I still see this generated. remove it").
   *
   * The row is the plan's own, so it is removed through the ONE owner
   * (`gearPackChecklistMutation('remove')`, which clears its ghost/worn/used
   * entries with it) — a hand-made entry with the same name is left alone.
   * Returns how many plan rows it removed.
   */
  var _pruningPlanDerived = false;
  /**
   * Remove every stored row of a PLAN-derived family, matched by NAME BASE.
   *
   * A stored row is not re-derived, so a family the plan stops deriving has to be
   * taken off the checklist by its own pass — through the ONE owner
   * (`gearPackChecklistMutation('remove')`, which clears its ghost/worn/used
   * entries with it). A row the user OWNS (their closet has an item of that name)
   * is left alone: a hand-made "Food Rations" or "Water Carry Bottle" is their
   * gear, not the plan's answer.
   *
   * `bases` are already-resolved display names; the matching is normalized, so a
   * translated family is pruned in the locale that wrote it.
   */
  function _prunePlanDerivedRows(bases) {
    // A write can re-mount this widget (the pack announces its own changes), so
    // the prune must not run inside its own run.
    if (_pruningPlanDerived) return 0;
    var list = [];
    for (var bi = 0; bi < (bases || []).length; bi++) {
      var bn = _normGearName(bases[bi]);
      if (bn) list.push(bn);
    }
    if (!list.length) return 0;
    _pruningPlanDerived = true;
    var matchesBase = function (norm) {
      for (var mi = 0; mi < list.length; mi++) {
        if (norm.indexOf(list[mi]) === 0) return true;
      }
      return false;
    };
    try {
      var planNames = gearPackPlanRowNames() || [];
      var removed = 0;
      var seen = {};
      var dropRow = function (raw) {
        var name = String(raw || '');
        if (!name || seen[_normGearName(name)]) return;
        seen[_normGearName(name)] = true;
        try {
          if (gearPackChecklistMutation('remove', { name: name })) removed++;
        } catch (_) { /* one bad row must not abandon the rest */ }
      };
      for (var i = 0; i < planNames.length; i++) {
        var pn = String(planNames[i] || '');
        if (!pn) continue;
        if (!matchesBase(_normGearName(pn))) continue;
        dropRow(pn);
      }
      // …AND the entry that survived without authorship. A rations row written
      // before `td_gear_plan_rows` existed is not in that list, so the loop
      // above left it on the checklist while nothing drew it — which the footer
      // then counted (user report: "it is again showing 4 elements. when I have
      // in fact 3 … did you remove the Food rations row for everywhere?").
      // OWNED gear is exempt: a closet item the user named "Food Rations" is
      // their own row, not the plan's aggregate.
      var owned = {};
      try {
        var ownList = _getOwnedClosetItems() || [];
        for (var oi = 0; oi < ownList.length; oi++) {
          var ok = _normGearName(ownList[oi] && (ownList[oi].name || ownList[oi].item));
          if (ok) owned[ok] = true;
        }
      } catch (_) { owned = {}; }
      var live = {};
      try { live = _getPackedState() || {}; } catch (_) { live = {}; }
      for (var lk in live) {
        if (!Object.prototype.hasOwnProperty.call(live, lk)) continue;
        var ln = _normGearName(lk);
        if (!ln || !matchesBase(ln)) continue;
        if (owned[ln]) continue;
        dropRow(lk);
      }
      return removed;
    } catch (_) { return 0; }
    finally { _pruningPlanDerived = false; }
  }

  /** The retired aggregate rations family (see `_prunePlanDerivedRows`). */
  function _prunePlanFoodRations() {
    return _prunePlanDerivedRows([_tGp('widget.gearPack.foodRations', 'Food Rations')]);
  }

  /**
   * PET WATER IS A LINE UNDER THE WATER CARRY, NOT A ROW OF ITS OWN (user
   * request 2026-12-11: "pet water shouldn't be an independent row anymore").
   *
   * One bag holds the person's water, the meals' water and the animals' — the
   * planner sums them into the Water Carry figure, and the plan's card states
   * the pet's share as a line under it. The checklist used to carry the share as
   * its own row too, which is the row that could never be ticked by itself and
   * kept the pack's count one short of a fully packed list.
   *
   * ONLY THE PLAN'S OWN SPELLING IS DROPPED ("Pet Water 0.1L"): a base with an
   * amount after it. A closet item the reader owns that happens to start with
   * the words ("Pet Water Bottle", "Pet Water 500ml bottle") has no such shape
   * and is never touched — the prune may not delete the user's gear.
   */
  var _pruningPlanPetWater = false;
  function _prunePlanPetWaterRows() {
    if (_pruningPlanPetWater) return 0;
    _pruningPlanPetWater = true;
    var removed = 0;
    try {
      // MATCHED ON THE RAW NAME, NOT THE NORMALISED ONE. `_normGearName` drops
      // spaces AND dots ("Pet Water 0.1L" → "petwater01l"), so an amount test
      // against it never matched and the sweep collected nothing — which is why
      // the row survived the first two attempts (user report 2026-12-11).
      var baseRaw = String(_tGp('widget.gearPack.petWater', 'Pet Water') || '').trim().toLowerCase();
      if (!baseRaw) return 0;
      var owned = {};
      try {
        var ownList = _getOwnedClosetItems() || [];
        for (var oi = 0; oi < ownList.length; oi++) {
          owned[_normGearName(ownList[oi] && ownList[oi].name)] = true;
        }
      } catch (_) { owned = {}; }
      var live = _getPackedState() || {};
      var staleNames = [];
      for (var k in live) {
        if (!Object.prototype.hasOwnProperty.call(live, k)) continue;
        var raw = String(k).trim();
        if (raw.toLowerCase().indexOf(baseRaw) !== 0) continue;
        // " 0.1L" / " 0.02kg" — the shape the planner writes. Anything else is
        // a name of the reader's and stays.
        if (!/^\s*\d+(?:\.\d+)?\s*(?:l|kg)$/i.test(raw.slice(baseRaw.length))) continue;
        if (owned[_normGearName(k)]) continue;
        staleNames.push(k);
      }
      for (var si = 0; si < staleNames.length; si++) {
        try {
          // The ONE mutation takes the row's ghost, worn and used entries with
          // it, so nothing of the retired family is left behind.
          if (gearPackChecklistMutation('remove', { name: staleNames[si] })) removed++;
        } catch (_) { /* one row must not abandon the rest */ }
      }
    } catch (_) { return removed; } finally { _pruningPlanPetWater = false; }
    return removed;
  }

  /**
   * Take off the rows an earlier reconcile INVENTED.
   *
   * The mirror can carry an entry whose only name is the normalized spelling,
   * and a mount pass that renamed a plan row from it produced exactly that
   * string — which drew a second Water Carry called `watercarry27l` beside the
   * real one, as a NOT-IN-CLOSET placeholder (user report 2026-12-11: "weird
   * data is shown when trying to pack the hydration and nutrition group").
   * Those rows are unmistakable: a plan family whose name has no space and
   * already equals its own normalized form, which no display name does. A
   * closet item of the reader's is never touched.
   */
  var _pruningNormalizedPlanRows = false;
  function _pruneNormalizedPlanRows() {
    if (_pruningNormalizedPlanRows) return 0;
    _pruningNormalizedPlanRows = true;
    var removed = 0;
    try {
      var live = {};
      try { live = _getPackedState() || {}; } catch (_) { live = {}; }
      var owned = {};
      try {
        var closet = _getGearItems() || [];
        for (var ci = 0; ci < closet.length; ci++) owned[_normGearName(closet[ci] && closet[ci].name)] = true;
      } catch (_) { owned = {}; }
      var bad = [];
      for (var k in live) {
        if (!Object.prototype.hasOwnProperty.call(live, k)) continue;
        var raw = String(k || '').trim();
        if (!raw || /\s/.test(raw)) continue;
        if (owned[_normGearName(raw)]) continue;
        var fam = '';
        try { fam = gearPackHydrationKeyForName(raw) || ''; } catch (_) { fam = ''; }
        if (!fam || fam === 'petWater') continue;
        if (_normGearName(raw) !== raw) continue;
        bad.push(raw);
      }
      for (var bi = 0; bi < bad.length; bi++) {
        try { if (gearPackChecklistMutation('remove', { name: bad[bi] })) removed++; } catch (_) { /* one row must not abandon the rest */ }
      }
    } catch (_) { return removed; } finally { _pruningNormalizedPlanRows = false; }
    return removed;
  }

  /**
   * …and the same pass for the HYDRATION families while their plugin is OFF: the
   * derivation above stops new rows, and this takes off the ones an earlier
   * session wrote — otherwise the dashboard keeps counting rows of a plan the
   * user has switched off.
   */
  function _prunePlanHydrationRows() {
    if (_isPluginEnabled('hydrationNutrition')) return 0;
    return _prunePlanDerivedRows([
      _tGp('widget.gearPack.waterCarry', 'Water Carry'),
      _tGp('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'),
      _tGp('widget.gearPack.petWater', 'Pet Water'),
      _tGp('widget.gearPack.petFood', 'Pet Food')
    ]);
  }

  /**
   * Everything the mount-time repairs read, as one signature.
   *
   * PERFORMANCE AUDIT 2026-11-22 (user report: "it takes quite a while to
   * reload when tapping on 'pack' or unpack single items"): every tick re-mounts
   * the card, and every mount ran six full scans (two plan-row prunes, the stale
   * spelling collapse, the meal re-file, the shape reconcile and the deleted-
   * closet purge) over the checklist, the ghost map and the closet — for a press
   * that only flipped one row's VALUE.
   *
   * Every one of those passes is about which ROWS exist, the trip's shape, the
   * plugin gate or the closet — never about a row's true/false value. So the
   * signature is the row KEY SETS (sorted, so order cannot fake a change), the
   * plan's own order, the shape, the gate and the closet's size. A tick leaves
   * all of it identical and the six scans are skipped; an add / remove / rename
   * / date edit / plugin toggle changes it and they run again.
   */
  var _gpGovernanceSeen = null;
  function _gpGovernanceSig() {
    try {
      var state = _getPackedState() || {};
      var ghosts = _getGhostPacked() || {};
      var planRows = [];
      try { planRows = gearPackPlanRowNames() || []; } catch (_) { planRows = []; }
      var closet = [];
      try { closet = _getGearItems() || []; } catch (_) { closet = []; }
      return [
        _isPluginEnabled('hydrationNutrition') ? '1' : '0',
        _gpShapeSig() || '',
        String(closet.length),
        Object.keys(state).sort().join('\u0001'),
        Object.keys(ghosts).sort().join('\u0001'),
        planRows.join('\u0001')
      ].join('\u0002');
    } catch (_) { return null; }
  }

  /** The mount-time repairs, in order — the ONLY list of them. */
  function _gpRunGovernancePasses() {
    // A CONFIRMED pack is FROZEN, and these passes were the hole in that rule.
    // They run at EVERY mount — resuming a trip re-mounts the card — and every
    // one of them edits rows through `gearPackChecklistMutation`, which FORCES
    // `_invalidateGearConfirmation(true)` because a mutation is normally the
    // user's own edit. So opening an already-confirmed trip deleted its own
    // plan rows, which revoked the confirmation, and the next drift check (no
    // longer frozen) then toasted "…was deleted from your gear closet" and "N
    // more items changed — review the Gear Pack" at someone who had changed
    // nothing (user report 2026-11-23: "when I resume the trip it says Gear
    // closet items updated toast … what are you updating my gear checklist if I
    // confirmed already the gear pack? … and why does it show as not
    // confirmed?").
    //
    // Freezing the whole list is the rule the closet drift check and the
    // out-of-shape plan-row drop already follow: no AUTOMATIC pass may edit a
    // pack the user has signed off. A manual edit still re-opens the review
    // (`gearPackChecklistMutation` forces it), so the next unconfirmed mount
    // repairs everything these passes exist for.
    // THE ANIMALS' WATER GOES FIRST, AND A CONFIRMED PACK IS NOT EXEMPT (user
    // report 2026-12-11: "still happening it shows the pet water as an
    // independent row"). This row is a retired plan artifact, not the reader's
    // edit: freezing protects what they signed off, and they never signed off a
    // Pet Water line. The sweep does not invalidate the confirmation either (see
    // `_prunePlanPetWaterRows`), so a confirmed trip keeps its tick and loses
    // only the row that could never be ticked on its own.
    _prunePlanPetWaterRows();
    // …THEN THE PLAN'S AMOUNTS ARE THE PLAN'S. A plan row's NAME carries its
    // amount, so a checklist written against one planning pass keeps that
    // spelling forever while the card beside it states the current figures —
    // resuming a trip showed "Water Carry 2.7L" and "Electrolyte Tabs x5"
    // against a plan that said 0.6 L and 1 tab, with the section checkbox stuck
    // at "not packed" because the tick belonged to the spellings on screen
    // (user report 2026-12-11: "I had this if I restart the app and resume the
    // trip now it shows… but the meals planner shows correctly"). The mirror is
    // the plan's OWN statement of its rows (`gearPackPlanMirrorRows`), written
    // by the planner each time it paints, so it is what the checklist is
    // reconciled to: the row MOVES to the plan's spelling through `addMealRow`
    // (`oldName`), and the tick, the ghost and the Counts-As decision travel
    // with it instead of being orphaned on a name nothing renders.
    // The rows an earlier, mis-owned reconcile INVENTED (`watercarry27l`) go
    // before anything reads the list. The amount reconcile itself lived here for
    // one revision and is gone: renaming a plan row from the pack's own mirror
    // is the wrong writer — the plan owns its rows' amounts, and a reader that
    // renames them is how a second Water Carry appears beside the real one (user
    // report 2026-12-11). `addMealRow` now refuses a normalized spelling, so the
    // rule is enforced where rows are created rather than repaired afterwards.
    _pruneNormalizedPlanRows();
    if (_gearPackFrozen()) return;
    // A stored aggregate Food Rations row leaves the checklist before anything
    // is read, so the paint cannot draw a row nothing derives any more.
    _prunePlanFoodRations();
    // …and the hydration families while their plugin is off, so a row of a plan
    // the user switched off cannot outlive it.
    _prunePlanHydrationRows();
    // …and one row per plan base, so a checklist a previous build left with two
    // spellings cannot draw the stale amount beside the current one.
    _pruneStalePlanSpellings();
    // …and plan meals the writer filed nowhere, so they move to the meal plan's
    // own section on the next mount.
    _refilePlanMeals();
    // …and the rows the trip's SHAPE stopped asking for. Forced here so a fresh
    // card always states the shape it is painting under; every later re-paint
    // reconciles through `_gpReconcileShape`'s signature instead.
    _gpReconcileShape(true);
    // …and a packed row whose CLOSET item was deleted.
    try { gearPackPurgeRemovedClosetItems(); } catch (_) { /* best-effort: the drift check tries again */ }
  }

  /**
   * The CHECKLIST row a derived row's amount lives in, when the user has stepped
   * it.
   *
   * A derived row's amount is baked into its NAME ("Electrolyte Tabs x2"), and
   * the planner's stepper persists a step by RENAMING that stored row
   * (`syncPlanRows` reconciles by base). So the stored key carrying this row's
   * base IS the user's figure — the engine re-derives from the scenario, which a
   * step never writes. Returns `{ name, grams }`, or null when the checklist
   * holds no row for this base.
   *
   * `grams` is the SAME arithmetic the planner's step writes
   * (`_adjustedDerivedRows` in the hydration panel: 5 g a tab, 1 kg a litre)
   * read back from the name, because the name is the only durable statement of
   * the amount — the row's ghost is pruned once the derived row is drawn (see
   * `_setRenderedExtraRows`). A test pins the two together.
   *
   * The stored name must wear the shape the plan writes for that row family
   * (` x2`, ` 1.5L`, ` 0.20kg`): a user's own item that merely starts with the
   * same words ("Water Carry Bottle") is their gear, not this row's amount.
   */
  /**
   * A derived row's BASE — its name without the amount the plan baked in.
   *
   * The engine states `item` on some rows and not others, and the stored
   * checklist name is the only durable record of a stepped amount: reading
   * `row.item` alone left a row with no `item` unreadable here, so the pack kept
   * drawing the PLAN's figure while the planner's stepper (which derives the
   * base from the name) showed the user's (user report: Water Carry stepped to
   * 1.0 L in the meal planner, "then here it is not updated").
   *
   * `packedOnly` narrows the same scan to the rows the checklist says are IN the
   * bag — the statement a plan figure must not overwrite (see the render loop).
   */
  /**
   * Bases the PLANNER stated on the checklist during this session.
   *
   * A checklist row's amount is only a durable statement while it is the figure
   * the planner last asked for; one an OLDER plan wrote is a leftover, not a
   * choice. `syncPlanRows` is the planner's own write, so it stamps the base it
   * just stated — and only those bases may override the plan's derived amount
   * below (user report 2026-11-22: the pack drew "Water Carry 0.3L" / 300 g
   * under a plan of 0.9 L, a row no current plan asked for).
   */
  var _hydPlannerStamped = {};

  function _derivedBaseOf(row) {
    var item = String((row && row.item) || '').trim();
    if (item) return item;
    var name = String((row && row.name) || '').trim();
    if (!name) return '';
    var m = /^(.*?)\s(?:x\d+|\d+(?:\.\d+)?(?:L|kg))$/.exec(name);
    return m && m[1] ? String(m[1]).trim() : name;
  }

  function _derivedCarriedRow(row, checklist, packedOnly) {
    try {
      var item = _derivedBaseOf(row);
      var base = _normGearName(item);
      if (!base) return null;
      var key = String((row && row._hydKey) || '');
      // The amount always CLOSES the stored name ("Water Carry 1.0L",
      // "Electrolyte Tabs x2"). Reading it from the tail — and requiring the
      // text between the base and the amount to be nothing but the base — keeps
      // a user's own "Water Carry Bottle 2L" out while tolerating a spelling
      // that differs from the plan's in spacing. Slicing by the plan's item
      // length failed the moment a row came without one (see `_derivedBaseOf`).
      var tail = key === 'electrolytes'
        ? / x(\d+)$/
        : (key === 'petFood' ? / (\d+(?:\.\d+)?)kg$/ : / (\d+(?:\.\d+)?)L$/);
      var picks = [];
      for (var k in (checklist || {})) {
        if (!Object.prototype.hasOwnProperty.call(checklist, k)) continue;
        if (packedOnly && checklist[k] !== true) continue;
        var raw = String(k);
        var n = _normGearName(raw);
        if (!n || n.indexOf(base) !== 0) continue;
        var m = tail.exec(raw);
        if (!m) continue;
        if (_normGearName(raw.slice(0, m.index)) !== base) continue;
        var amount = Number(m[1]);
        if (!(amount > 0)) continue;
        picks.push({ name: k, grams: Math.round(key === 'electrolytes' ? amount * 5 : amount * 1000) });
      }
      // THE CHECKLIST IS THE ONLY RECORD OF AN AMOUNT (user report 2026-11-22:
      // the pack drew "Water Carry 0.3L" while the card and the planner stated
      // 0.9 L + 0.2 L). This used to fall back to `_getGearItems()` — the trip's
      // server list PLUS the whole owned closet — and adopt any spelling that
      // looked like this row. That list also holds rows the checklist never
      // carried (a plan write from an earlier scenario, a closet bottle whose
      // name happens to end in litres), so the pack could state an amount no
      // other surface can see: the planner's bridge (`carriedRowFor`) reads the
      // checklist alone, which is exactly why it kept showing the plan's figure
      // while the pack showed the ghost. A stepped amount IS written to the
      // checklist (`syncPlanRows` / `addMealRow`), so the loop above already
      // covers the case the fallback was added for — and the newest-statement
      // rule below still picks the current spelling when two exist.
      // THE PLAN MIRROR IS THE OTHER RECORD (one-row model, 2026-12-11). When
      // the plan is drawn as ONE checklist row, its amounts live in the mirror
      // and there is no per-item row to read — the water readers (the planner's
      // `carriedRowFor`, the on-trail card's "in pack" line) would answer zero
      // over a bag the user packed. Exact-name matching (base + the same amount
      // tail) keeps a user's own bottle out, and a checklist row still WINS:
      // a stepped amount is the user's statement, the mirror is the plan's.
      if (!picks.length) {
        try {
          var mirrorRows = gearPackPlanMirrorRows() || [];
          for (var mri = 0; mri < mirrorRows.length; mri++) {
            var mrow = mirrorRows[mri] || {};
            var mraw = String(mrow.name || '');
            var mnorm = _normGearName(mraw);
            if (!mnorm || mnorm.indexOf(base) !== 0) continue;
            var mtail = tail.exec(mraw);
            if (!mtail) continue;
            if (_normGearName(mraw.slice(0, mtail.index)) !== base) continue;
            var mg = Math.round(Number(mrow.grams) || 0);
            if (!(mg > 0)) continue;
            picks.push({ name: mraw, grams: mg, mirror: true });
          }
        } catch (_) { /* no mirror → no fallback */ }
      }
      if (!picks.length) return null;
      // THE NEWEST STATEMENT WINS (user report with a DOM: the checklist held
      // both spellings, the meal planner said Water Carry 1.0 L and the pack
      // drew 0.7L). Plan authorship is appended in write order, so the LAST
      // plan-authored spelling that matches a pick is the current amount;
      // `picks[0]` was simply the oldest key in the map.
      var planOrder = [];
      try { planOrder = gearPackPlanRowNames() || []; } catch (_) { planOrder = []; }
      for (var po = planOrder.length - 1; po >= 0; po--) {
        var poKey = _normGearName(planOrder[po]);
        if (!poKey) continue;
        for (var pj = 0; pj < picks.length; pj++) {
          if (_normGearName(picks[pj].name) === poKey) return picks[pj];
        }
      }
      // A PACKED entry wins when the list holds two spellings: a rename that has
      // not reached this surface yet leaves the old one behind, and the row the
      // user ticked is the one on screen.
      var packedSet = _getPackedState() || {};
      for (var i = 0; i < picks.length; i++) {
        var pk = _checklistKeyFor(packedSet, picks[i].name);
        if (pk && packedSet[pk] === true) return picks[i];
      }
      // A step appends, so the LAST pick is the more recent spelling.
      return picks[picks.length - 1];
    } catch (_) { return null; }
  }

  // Shared add-to-pack helper for the quick-add results (single source of
  // truth for adding closet gear to the pack). seedItems = the mount's
  // currently displayed pack (the old quick-add seeded totalList with it);
  // passing it preserves the filtered trip view instead of falling back to
  // the WHOLE closet when totalList is missing.
  //
  // `opts.unpacked` = ADD TO THE CHECKLIST without packing (user request: the
  // quick-add bar's ＋ Add was packing the item automatically — it no longer
  // does). Adding a candidate to the list is not the act of putting
  // it in the bag, so it joins as an UNPACKED row (presence in the checklist,
  // no tick) the user then ticks. A row that is ALREADY in the checklist keeps
  // its own state — re-adding something the user has ticked must not silently
  // unpack it — and the explicit pack paths (the recommendation's Pack CTA)
  // keep passing no opts, because there the act IS packing.
  function _addItemToPack(slotEl, props, name, cat, wt, seedItems, sub, opts) {
    if (!name) return;
    opts = opts || {};
    var asUnpacked = opts.unpacked === true;
    // Close the drawer BEFORE re-mounting: mount wipes slotEl.innerHTML,
    // destroying the overlay + the focused trigger element, which would turn
    // the post-mount close/focus-restore into no-ops on detached nodes.
    _closeSwapDrawer(slotEl);
    try {
      gearPackChecklistMutation('add', {
        name: name, category: cat, weight: wt, sub: sub,
        unpacked: asUnpacked, seedItems: seedItems
      });
    } catch (_) {}
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    // …AND THE EDIT PACK MODAL'S DOCK. Re-mounting THIS slot repaints the list,
    // but the Pack advice card and the backpack advisory are painted by the
    // modal's controller into `[data-gp-em-advice]` / `[data-gp-em-advisory]`,
    // so both kept stating the pack from before the row existed (user report
    // 2026-12-13: "if I added manually a backpack or any other item the
    // data-gp-em-advisory / data-gp-advice-card should be updated").
    try { _refreshEditModalForSlot(slotEl); } catch (_) {}
    _flashAddedRow(slotEl, name);
    if (window.globalShowToast) {
      window.globalShowToast(asUnpacked ? '\u2713 Added to checklist' : '\u2713 Added to Pack',
        name + ' (' + _fmtWt(Number(wt) || 0) + (asUnpacked ? ') \u2014 tick it when it goes in the bag' : ')'));
    }
  }

// Quick-add from the search field for a name that is NOT in the closet.
  //
  // It ADDS the item to the gear checklist and deliberately does NOT pack it
  // (user request: "if I add some items manually … do not pack it
  // automatically"). The same `unpacked: true` seam the group ✚ affordance
  // uses, so the row lands in the checklist unticked and the user decides when
  // it goes in the bag. It is still flagged NOT-IN-CLOSET so the row keeps
  // telling the truth about where it came from, but it is NOT written to the
  // ghost-PACKED map (td_gear_packed_missing) — that map means "packed", and a
  // ghost entry is re-rendered `packed: true` by _mergeGhostRows on the next
  // load, which is exactly the auto-pack being removed here.
  function _addGhostItemToPack(slotEl, props, name, cat, wt, seedItems, sub) {
    if (!name) return;
    _closeSwapDrawer(slotEl);
    try {
      gearPackChecklistMutation('add', {
        name: name, category: cat, weight: wt, sub: sub,
        unpacked: true, ghost: true, seedItems: seedItems
      });
    } catch (_) {}
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    // …and the modal's dock, exactly as the closet add above does: the advice
    // card and the backpack advisory are painted by the controller, not by this
    // slot, so a placeholder row left them describing the old pack.
    try { _refreshEditModalForSlot(slotEl); } catch (_) {}
    // Point the user at the row they just created: it is inserted at the top
    // of its category, which can be far from the search field they typed in.
    _flashAddedRow(slotEl, name);
    // User: "packing something that doesn't exist — the user should know."
    // A NOT-IN-CLOSET checklist row is a placeholder, so surface a WARNING
    // toast (not the success-styled one) that names the item and points to
    // Add to Closet. It is NOT packed, so it does not say "Packed".
    if (window.globalShowToast) {
      // `_tGp`, not `globalT(key, fallback)`: a missing locale returns the KEY,
      // and a truthy key sails past `||` — the toast read
      // "widget.gearpack.toast.addedNotInCloset".
      window.globalShowToast(_tGp('widget.gearpack.toast.addedNotInCloset', '⚠ Added to checklist — not in your closet'), {
        message: name + ' isn\u2019t in your gear closet (' + _fmtWt(Number(wt) || 0) + '). Add it there to track it properly.',
        variant: 'warn'
      });
    }
  }

  // A ROW THE CHECKLIST JUST CHANGED SCROLLS INTO VIEW AND GLOWS (user request
  // 2026-12-13: "highlight or glow the swapped row for a few seconds, also
  // scroll to that item in case the element is not visible in the scroll view
  // list"). ONE seam for the quick-add add, the group ✚ add and the swap: the
  // row can sit anywhere in a long list, so pointing at it is part of the write,
  // not a nicety of one caller.
  //
  // The row is rebuilt from innerHTML on every mount, so this runs AFTER the
  // re-mount. A mock slot without rows is a no-op, so a caller can never break
  // its write on a paint. The two classes are declared beside each other in this
  // widget's own styles: `.gp-added` (1 s, green) and `.gp-swapped` (2.4 s, cyan
  // glow — "for a few seconds", the swap's own reading of the same request).
  function _flashPackRow(slotEl, name, kind) {
    var cls = kind === 'add' ? 'gp-added' : 'gp-swapped';
    var ms = kind === 'add' ? 1000 : 2400;
    try {
      if (!slotEl || !slotEl.querySelectorAll) return false;
      var rows = slotEl.querySelectorAll('[data-gp-item]');
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || !r.getAttribute || r.getAttribute('data-gp-item') !== name) continue;
        if (typeof r.scrollIntoView === 'function') {
          try { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) { r.scrollIntoView(); }
        }
        if (r.classList) {
          // Restart cleanly when two land back to back.
          r.classList.remove(cls);
          void r.offsetWidth;
          r.classList.add(cls);
          setTimeout(function (el) {
            return function () { if (el && el.classList) el.classList.remove(cls); };
          }(r), ms);
        }
        return true;
      }
    } catch (_) { /* never let the highlight break the write */ }
    return false;
  }

  // The ADD reading of the seam (user request: "when an item is added scroll
  // down at the item and highlight it for a second").
  function _flashAddedRow(slotEl, name) {
    return _flashPackRow(slotEl, name, 'add');
  }

  function _getSwapAlternatives(sourceItem, packRows, wxCtx) {
    var closet = _getAllClosetItems();
    var srcCat = ((sourceItem && sourceItem.category) || '').toLowerCase();
    var srcName = (sourceItem && sourceItem._name) || (sourceItem && sourceItem.name) || '';
    var srcSub = _subCaption(sourceItem) || ((sourceItem && sourceItem.subcategory) ? String(sourceItem.subcategory) : '');
    var srcSubTok = _gpSubTok(srcSub);
    var srcGrams = _gpGrams(sourceItem && sourceItem.weight);
    // Best-for fit context — shared engine with the Gear Optimizer: when the
    // trip has real temperature context, alternatives whose rated conditions
    // fit the trip's band × activity rank FIRST inside their OWN bucket, so a
    // same-subcategory candidate that is rated for the trip outranks one that
    // is not. It never promotes a bucket: an unrelated item with a fit rating
    // is still unrelated. (The sort used to run over the CONCATENATED list, so
    // a fitting dog bowl could outrank a same-subcategory jacket.)
    var gk = _gk();
    var fitBand = null;
    var fitAct = null;
    if (gk && typeof gk.matchForBandActivity === 'function' && wxCtx && wxCtx.tripTempKnown) {
      fitBand = wxCtx.tempLow != null ? gk.bandForTemp(wxCtx.tempLow)
        : (wxCtx.tempHigh != null ? gk.bandForTemp(wxCtx.tempHigh) : null);
      if (fitBand) fitAct = _tripActivityKey();
    }
    // Packed items are excluded from the swap candidates ONLY while the
    // "🔎 Show already-packed" chip is OFF (the default) — the chip toggles
    // _gpChipPacked, and when it's ON already-packed items flow into the
    // picker (marked with the IN PACK micro + dimmed row) so the user can
    // swap in an item that is already packed for another layer. Before this
    // the exclude was unconditional, which made the chip a no-op and the
    // IN PACK micro unreachable (audit fix). Excluding before the slice(0,6)
    // also keeps the default list from being crowded out by packed rows.
    var includePacked = _gpChipPacked === true;
    var exclude = {};
    if (!includePacked) {
      try {
        var _packedExcl = _getPackedState();
        for (var pk in _packedExcl) { if (_packedExcl[pk]) exclude[_normGearName(pk)] = true; }
      } catch (_) {}
    }
    // The rows ALREADY in this pack (the caller's `filtered`). They are not
    // hidden here — hiding them is the 🔎 Show already-packed chip's job, in
    // `_gpVisibleList` — but an item the user already carries must never push a
    // real alternative out of the six-row budget, so they rank LAST inside
    // their bucket. The parameter used to be accepted and never read at all.
    var carried = {};
    for (var pi = 0; pi < (packRows || []).length; pi++) {
      var pr = packRows[pi] || {};
      var prName = pr._name || pr.name || pr.item || '';
      if (prName) carried[_normGearName(prName)] = true;
    }
    var sameSub = [];
    var sameCat = [];
    var anyCat = [];
    var seen = {};
    for (var i = 0; i < closet.length; i++) {
      var c = closet[i];
      var cName = c.name || c.item || '';
      var cKey = _normGearName(cName);
      if (!cName || cKey === _normGearName(srcName) || exclude[cKey]) continue;
      // ONE row per item: the closet can hold the same thing twice under a
      // different spelling ('Down Jacket' / 'down jacket'), and two identical
      // candidates in a six-row list is two rows of noise.
      if (seen[cKey]) continue;
      seen[cKey] = true;
      var cCat = (c.category || '').toLowerCase();
      var cSub = _subCaption(c) || (c.subcategory ? String(c.subcategory) : '');
      // Exact shelf equality, on the bare token — the same rule the chip's
      // visible-list filter applies, so the bucket and the chip cannot disagree.
      var subMatch = !!(_gpSubTok(cSub) && srcSubTok && _gpSubTok(cSub) === srcSubTok);
      var grams = _gpGrams(c.weight);

      var entry = {
        name: cName,
        category: c.category || (sourceItem ? sourceItem.category : 'Essentials'),
        subcategory: cSub,
        weight: grams,
        icon: _thumb(c),
        // THE ITEM'S OWN PICTURE COMES WITH IT (user report 2026-12-14: "it is
        // missing the stroke svgs or images of the items"). This entry kept
        // the name, category and weight but dropped the picture, so the
        // drawer could only ever draw a glyph — and the glyph fallback below
        // then replaced that with the category's mark. `_itemVisual` reads
        // these fields first, so the row shows what the closet shows.
        photo: String(c.imageUrl || c.imgUrl || c.photoUrl || c.image || c.photo || '').trim(),
        emoji: String(c.emoji || c.icon || '').trim(),
        delta: grams - srcGrams,
        // Cold warning: the SAME rule the row paints and the apply path reads
        // (`_gpTempWarn` — GearKit band vs the trip low). The drawer used to
        // carry its own heuristic here (tempLimit plus a /summer|liner|mesh/
        // name guess), so the `data-gp-pick-tempwarn` attribute could disagree
        // with the ⚠ pill on the very same row.
        tempWarn: false,
        // Gear Picker parity: the temp column shows the item's rated band
        // (canonical GearKit vocabulary) or 'Any' when unrated.
        bestForTemp: c.bestForTemp != null ? c.bestForTemp : (c.temp || ''),
        // …AND WHAT IT IS RATED FOR (user report 2026-12-14: the "Same Trip
        // Activity" chip "doesn't work"). The list filters on this field and the
        // candidate did not carry it, so every row read as 'any', passed the
        // filter, and the chip's only visible effect was its own colour.
        bestForActivity: c.bestForActivity != null ? c.bestForActivity : (c.activity != null ? c.activity : 'any'),
        brand: c.brand || ''
      };
      if (fitBand) entry._fit = gk.matchForBandActivity(c, fitBand, fitAct) ? 1 : 0;
      entry.tempWarn = _gpTempWarn(entry);
      // Prefix match both ways: missing recommendations carry bare keys
      // ('Clothing') while closet items carry emoji-suffixed ones
      // ('Clothing 🧥') — exact equality stranded those swaps into the
      // any-category fallback (user report: swap for a missing item offered
      // unrelated gear).
      var catMatch = srcCat && cCat && (cCat === srcCat || cCat.indexOf(srcCat) === 0 || srcCat.indexOf(cCat) === 0);
      if (subMatch) { sameSub.push(entry); }
      else if (catMatch) { sameCat.push(entry); }
      else { anyCat.push(entry); }
    }
    // Order INSIDE one bucket: fit first, then what the user does not already
    // carry, then the rows already in the pack.
    function _rank(bucket) {
      var fit = [], rest = [], free = [], carriedRows = [];
      for (var bi = 0; bi < bucket.length; bi++) (bucket[bi]._fit ? fit : rest).push(bucket[bi]);
      var ordered = fit.concat(rest);
      for (var oi = 0; oi < ordered.length; oi++) {
        (carried[_normGearName(ordered[oi].name)] ? carriedRows : free).push(ordered[oi]);
      }
      return free.concat(carriedRows);
    }
    // Tiers are never mixed: the item's OWN subcategory, then its category.
    // Concatenating the any-category bucket unconditionally is what put a dog
    // bowl and a first-aid kit in a Clothing swap (user report: the drawer
    // offers "wrong or unrelated suggestions"), and the same-category chip
    // would filter those rows out anyway — so they were six rows of budget
    // spent on candidates the drawer then hid. A category the closet does not
    // carry now yields an HONEST empty state instead of a list of things that
    // are not alternatives at all.
    //
    // The one exception is a source with NO category to respect ('Clothing' vs
    // a plan meal or any other row that arrives without one): there is nothing
    // to match, so the whole closet is the candidate set — the same-category
    // chip cannot filter it either, because it has no source category to
    // compare against.
    //
    // When the user disables the Same Subcategory chip or starts typing a
    // search, they are explicitly asking to browse beyond the narrow bucket —
    // show the full closet (all categories) so they can find any item.
    var _broadPool = (!_gpChipCat && !_gpChipSub) || !!(_gpQuery && String(_gpQuery).trim());
    var out = srcCat
      ? (_broadPool ? _rank(sameSub).concat(_rank(sameCat), _rank(anyCat)) : _rank(sameSub).concat(_rank(sameCat)))
      : _rank(anyCat).concat(_rank(sameSub), _rank(sameCat));
    return _broadPool ? out : out.slice(0, 6);
  }

  function _fmtDelta(d) {
    if (!d) return '&plusmn;0g';
    var abs = Math.abs(d);
    var label = abs >= 1000 ? (abs / 1000).toFixed(2) + ' kg' : Math.round(abs) + ' g';
    var savedTxt = (typeof window !== 'undefined' && window.globalT) ? window.globalT('widget.gearSwap.saved', 'saved') : 'saved';
    var heavierTxt = (typeof window !== 'undefined' && window.globalT) ? window.globalT('widget.gearSwap.heavier', 'heavier') : 'heavier';
    return (d > 0 ? '+' + label + ' ' + heavierTxt : '-' + label + ' ' + savedTxt);
  }

  function _findFilteredItem(name, filtered) {
    for (var i = 0; i < filtered.length; i++) {
      if (filtered[i] && filtered[i]._name === name) return filtered[i];
    }
    return null;
  }

  // The item a SWAP trigger names is the item the user SEES in that row — not
  // always the catalog name of the recommendation row it lives in. A
  // recommendation the closet answers is displayed as the OWNED item, so the
  // drawer must open on that item, with that item's weight and subcategory; it
  // used to open on the catalog name and a 0 g weight (user report 2026-11-24:
  // "here it should say the same item I'm trying to swap"). Resolution order is
  // what the user can see: a pack row, then the closet record, then the
  // recommendation itself.
  function _resolveSwapSource(name, filtered, missingItems) {
    if (!name) return null;
    var hit = _findFilteredItem(name, filtered);
    if (hit) return hit;
    try {
      var closet = _getAllClosetItems() || [];
      for (var ci = 0; ci < closet.length; ci++) {
        if (closet[ci] && (closet[ci].name || closet[ci].item || '') === name) return closet[ci];
      }
    } catch (_) {}
    for (var mi = 0; mi < (missingItems || []).length; mi++) {
      var m = missingItems[mi];
      if (m && (m._name === name || m.name === name)) return m;
    }
    return null;
  }

  // Normalize a pack item into the GearEditDialog payload shape (the dialog
  // reads item/name, brand, category, subcategory, weight, description,
  // imageUrl/photo, url, tags). Pack items carry the closet fields already;
  // the name fallback chain covers ghost-shaped entries (item + _name only).
  function _itemForDialog(it) {
    if (!it) return null;
    var n = it.name || it.item || it._name || '';
    // BACKPACK SPECS COME FROM THE CLOSET, NOT THE PACK ROW (user report
    // 2026-11-25: "I filled in [capacity + comfort weight] but when I saved it
    // and open it again the values are gone"). This payload omitted
    // isBackpack/capacityL/comfortWeightG entirely, so the dialog opened the
    // pack with an empty specs row every time, however often the save had
    // persisted them — and a second save from that blank form wrote the
    // blanks back. Pack rows are drawn from the plan/API list, which does not
    // carry the closet's spec columns, so resolve each field through the owned
    // closet row when the row under the cursor has none.
    var owned = _findOwnedClosetItem(n) || {};
    var spec = function (key) { return it[key] != null ? it[key] : owned[key]; };
    var bpFlag = spec('isBackpack');
    var capL = spec('capacityL');
    var comfortG = spec('comfortWeightG');
    var zone = spec('packZone');
    return {
      name: n,
      item: it.item || it.name || n,
      brand: it.brand || '',
      category: it.category || '',
      subcategory: it.subcategory || '',
      weight: (it.weight != null) ? it.weight : (it.weightG || 0),
      weightType: (spec('weightType') != null && spec('weightType') !== '') ? spec('weightType') : undefined,
      bestForTemp: spec('bestForTemp') || spec('temp') || 'any',
      bestForActivity: spec('bestForActivity') || spec('activity') || 'any',
      desc: it.desc || it.description || '',
      description: it.description || it.desc || '',
      imgUrl: it.imgUrl || it.photo || '',
      photo: it.photo || it.imgUrl || '',
      url: it.url || '',
      tags: it.tags || [],
      quantity: it.quantity || 1,
      unit: it.unit || 'g',
      isBackpack: bpFlag === true ? true : undefined,
      capacityL: (capL != null && capL !== '' && !isNaN(Number(capL))) ? Number(capL) : undefined,
      comfortWeightG: (comfortG != null && comfortG !== '' && !isNaN(Number(comfortG))) ? Number(comfortG) : undefined,
      packZone: zone != null && String(zone).trim() !== '' ? String(zone).trim().toLowerCase() : undefined
    };
  }

  // Delegates to the module-scope seam so the row-checkbox path and the footer's
  // bulk Pack All / Unpack All repaint the side stack through ONE implementation.
  function _refreshSideWidgets() {
    _gpRefreshSideStackCards();
  }

  // The EDIT MODAL's Pack advice card is a SEPARATE tree from this widget: it is
  // painted by `_refreshEditModalCompanion` from the mount record, so re-mounting
  // the slot alone left it stating the OLD mode's advice until the modal was
  // reopened (user report: "if I switch the gp-strat-trigger the Pack advice
  // seems not to be aware of it … it is not recommending me anything unless I
  // reopen the gear checklist full modal"). One call re-asks the controller,
  // which re-reads the mode and the starters through the same path the modal
  // open uses — no second paint of its own.
  function _refreshEditModalForSlot(slotEl) {
    var c = _gearPackEditModalController;
    if (!c || typeof c.isOpen !== 'function' || !c.isOpen()) return false;
    try {
      if (slotEl && typeof c.ownsSlot === 'function' && !c.ownsSlot(slotEl)) return false;
      if (typeof c.refresh === 'function') { c.refresh(); return true; }
    } catch (_) {}
    return false;
  }

  // ── The closet after an EDIT ────────────────────────────────────────
  // A Gear Edit Dialog save resolves on the SERVER (`editGearItemServer`), but
  // every pack row is drawn from the LOCAL closet (`_getGearItems`) and the
  // dialog's save path writes nothing locally — so the row kept rendering the
  // pre-edit name, category, subcategory and weight until the next reload (TODO
  // report: "I change some data using the gear edit dialog, save and go back to
  // the gear checklist panel … is not updated"). Re-mounting alone cannot fix
  // that: it re-reads the same stale cache.
  //
  // So each edit re-reads the closet through its ONE owner
  // (`gearClosetStore.write` — it sets the global and BOTH storage keys and
  // announces once) and only then repaints. The mutation token is the closet
  // panel's own guard: an edit is a write, and a read that started before it
  // must not land on top of it.
  function _refetchClosetAfterEdit(slotEl, props) {
    var api = (typeof window !== 'undefined' && window.API) || null;
    if (!api || typeof api.rpc !== 'function') return;
    var store = (typeof window !== 'undefined' && window.gearClosetStore) || null;
    // The closet has ONE writer. If the store is not loaded there is no
    // sanctioned place to put the answer, so the pack keeps what it had rather
    // than opening a second write path into `window.cachedGearItems` — the
    // derived cache the store keeps in step (AGENTS.md §4.3).
    if (!store || typeof store.write !== 'function') return;
    var token = (typeof store.mutationToken === 'function') ? store.mutationToken() : null;
    try {
      api.rpc('getGearLibraryFull').then(function (items) {
        if (!Array.isArray(items)) return;
        if (token !== null && typeof store.isTokenCurrent === 'function'
          && !store.isTokenCurrent(token)) return;
        store.write(items);
        try { mountGearPackWidget(slotEl, props); } catch (_) {}
        _refreshSideWidgets();
      }).catch(function () {
        // The pack keeps the rows it has — the save toast already said the item
        // was updated, and a failed re-read must not blank the surface.
      });
    } catch (_) { /* no RPC in this host — the local cache is all there is */ }
  }

  // Numeric sort key for the Temperature column. Uses GearKit's canonical band
  // order (cold → warm); 'any'/unrated sort last.
  function _gpTempSortVal(it) {
    var t = it && (it.bestForTemp != null ? it.bestForTemp : (it.temp || ''));
    var raw = !t ? 'any' : String(t).split(';')[0].split(',')[0].trim();
    var gk = (typeof window !== 'undefined') ? window.GearKit : null;
    var key = (gk && typeof gk.normTempKey === 'function') ? gk.normTempKey(raw) : String(raw || 'any').toLowerCase();
    if (!key || key === 'any') return 999;
    var temps = gk && gk.TEMPS;
    if (Array.isArray(temps)) {
      for (var i = 0; i < temps.length; i++) {
        if (temps[i] && temps[i].key === key) return i;
      }
    }
    var band = (gk && typeof gk.tempByKey === 'function') ? gk.tempByKey(key) : null;
    if (band && band.min != null) return Number(band.min);
    if (band && band.max != null) return Number(band.max);
    return 998;
  }

  // Gear Picker (mockup parity): canonical temp-badge vocabulary. The band
  // keys/labels/colors come from GearKit's TEMPS — the SAME grading the Gear
  // Optimizer matrix uses — so the picker's Temp column and the optimizer's
  // cells never disagree. Any-temp / unrated items get the gray neutral pill.
  function _gpTempInfo(it) {
    var t = it && (it.bestForTemp != null ? it.bestForTemp : (it.temp || ''));
    var any = !t || String(t).toLowerCase().indexOf('any') !== -1;
    if (any) {
      var _anyLbl = (typeof window !== 'undefined' && window.globalT) ? window.globalT('widget.gearSwap.anyTemp', 'Any') : 'Any';
      return { label: _anyLbl, icon: '🌤️', bg: 'rgba(148,163,184,0.10)', bd: 'rgba(148,163,184,0.25)', tx: '#94a3b8' };
    }
    var raw = String(t).split(';')[0].split(',')[0].trim();
    var gk = (typeof window !== 'undefined') ? window.GearKit : null;
    if (gk && typeof gk.normTempKey === 'function') {
      var key = gk.normTempKey(raw);
      var band = gk.tempByKey ? gk.tempByKey(key) : null;
      if (band) {
        return {
          label: band.label, icon: band.icon,
          bg: band.color + '22', bd: band.color + '55', tx: band.color
        };
      }
    }
    var label = String(raw).replace(/^range_/, '').replace(/_/g, '\u2013').replace('gt18', '>18\u00b0C');
    return { label: label, icon: '🌡️', bg: 'rgba(16,185,129,0.12)', bd: 'rgba(16,185,129,0.35)', tx: '#6ee7b7' };
  }

  // Best-for activity chip for a quick-add row — ONE GearKit.actBadgeLabel
  // for the rated activity (semicolon multi-values collapse to the first +
  // a +N count, full list in the title so nothing is hidden). Absent / 'any'
  // still states itself via the kit's any-activity label. Color is the
  // canonical actMeta tint (never a hand-rolled hue).
  function _gpActBadgesHtml(it) {
    var raw = it && it.bestForActivity != null ? it.bestForActivity : '';
    var parts = [];
    if (raw != null && raw !== '') {
      parts = String(raw).split(/[;,]/).map(function (s) { return String(s).trim(); }).filter(Boolean);
    }
    if (!parts.length) parts = ['any'];
    var isAny = parts.some(function (p) { return p.toLowerCase() === 'any'; });
    if (isAny) parts = ['any'];
    var gk = (typeof window !== 'undefined') ? window.GearKit : null;
    var titles = parts.map(function (p) {
      return (gk && typeof gk.actBadgeLabel === 'function') ? gk.actBadgeLabel(p) : p;
    }).join(' · ');
    var label = (gk && typeof gk.actBadgeLabel === 'function') ? gk.actBadgeLabel(parts[0]) : parts[0];
    if (parts.length > 1) label += ' +' + (parts.length - 1);
    var color = '';
    if (gk && typeof gk.actMeta === 'function') {
      var meta = gk.actMeta(parts[0]);
      if (meta && meta.color) color = meta.color;
    }
    var style = color
      ? ' style="background:' + color + '22;border-color:' + color + '55;color:' + color + ';"'
      : '';
    return '<span class="gp-qa-badge gp-qa-badge-act"' + style +
      ' title="' + _esc(titles) + '">' + _esc(label) + '</span>';
  }

  // Cold-warning: the trip's forecast low is colder than this item is rated
  // for (mirrors the mockup's gpTempWarn — rated-only items that stop above
  // the trip min get the ⚠ pill). Any-temp items are always acceptable.
  function _gpTempWarn(it) {
    if (!_gpTripMin || _gpTripMin == null) return false;
    var t = it && (it.bestForTemp != null ? it.bestForTemp : (it.temp || ''));
    if (!t || String(t).toLowerCase().indexOf('any') !== -1) return false;
    var low = Number(_gpTripMin);
    if (isNaN(low)) return false;
    var gk = (typeof window !== 'undefined') ? window.GearKit : null;
    var bandLow = 0, bandHigh = 18;
    if (gk && typeof gk.normTempKey === 'function' && typeof gk.tempByKey === 'function') {
      var key = gk.normTempKey(String(t).split(';')[0].split(',')[0].trim());
      var band = gk.tempByKey(key);
      if (band) {
        var lbl = band.label;
        var m = lbl.match(/(-?\d+)\u2013(-?\d+)/);
        if (m) { bandLow = Number(m[1]); bandHigh = Number(m[2]); }
        else if (lbl.indexOf('<0') === 0) { bandLow = -99; bandHigh = 0; }
        else if (lbl.indexOf('>18') === 0) { bandLow = 18; bandHigh = 99; }
      }
    }
    return low < bandLow;
  }

  // Grams for one candidate row. The closet and the CSV importer store weights
  // as DISPLAY STRINGS ("450 g", "1.2 kg") as well as numbers, and
  // `Number('450 g')` is NaN: the row printed a ±0 g delta, the LIGHTEST badge
  // treated every string-weight item as 0 g, and Replace wrote
  // `Number(...) || 0` into the checklist — so swapping to such an item
  // REPLACED a real weight with 0 g. `_parseGrams` is GearPackCore's own reader,
  // so the drawer counts grams the same way the pack does rather than keeping a
  // second parser here (and returns 0, never NaN, for junk).
  function _gpGrams(v) {
    return _parseGrams(v);
  }

  function _gpIsSample(item) {
    try {
      var kit = _gk();
      if (kit && typeof kit.isSampleItem === 'function') return kit.isSampleItem(item);
    } catch (_) {}
    return false;
  }

  function _gpLightest(list) {
    if (!list || !list.length) return null;
    // A seeded starter row is a fallback, never the answer over the user's own
    // gear — the same rule `GearKit.pickLayerItem` applies before ranking. The
    // LIGHTEST badge and the ✨ auto-pick both read this, and the closet can
    // hold a sample lighter than the real item, so weight alone let a
    // placeholder win. Real candidates first; a sample-only list keeps its
    // samples.
    var real = [];
    for (var r = 0; r < list.length; r++) {
      if (!_gpIsSample(list[r])) real.push(list[r]);
    }
    var pool = real.length ? real : list;
    var li = pool[0];
    for (var i = 1; i < pool.length; i++) if (_gpGrams(pool[i].weight) < _gpGrams(li.weight)) li = pool[i];
    return li;
  }

  // The BARE subcategory token: 'Clothing 🧥>Gloves' and 'Gloves' are the SAME
  // shelf. Storage writes the pair, quick-add writes the bare token, and the
  // subcategory filter compared the raw strings — so mixed spellings never
  // matched and the chip could read ON while every candidate flowed through
  // (user report 2026-11-24: "the filter by subcategory doesn't work").
  function _gpSubTok(v) {
    return _normGearName(String(v == null ? '' : v).split('>').pop());
  }

  /* The Category column's sort key: [shelf rank, division rank].
   *
   *  Ranks come from the ONE taxonomy the pack already orders its checklist by
   *  (`_catRank` / `_checklistSubRank`), so this column follows the catalogue
   *  instead of the alphabet, and the DIVISION inside a shelf is part of the
   *  order: two sleeping mats must sit together, not every mat beside every
   *  sleeping bag by name (user report 2026-11-29: "should sort by category
   *  and subcategory both"). Comparing the raw labels would also scatter a
   *  category whose rows mix 'Companion' and 'Companion 🐕'. Unknown values
   *  rank LAST rather than first. */
  function _gpCatSortPair(o) {
    var catRank = 999;
    var subRank = 999;
    try {
      var cat = _catOfItem ? _catOfItem(o) : (o && o.category);
      var r = _catRank(cat);
      if (typeof r === 'number') catRank = r;
    } catch (_) { /* unranked shelf sorts last */ }
    try {
      var sr = _checklistSubRank(o);
      if (typeof sr === 'number') subRank = sr;
    } catch (_) { /* unranked division sorts last */ }
    return [catRank, subRank];
  }

  // Mockup-parity candidate list: apply the filter chips + sort to the
  // alternatives. Shared by the table renderer and the ✨ magic picker so
  // magic always picks from what the user can actually see.
  function _gpVisibleList(item, filtered, wxCtx) {
    var opts = _getSwapAlternatives(item, filtered, wxCtx);
    var q = _gpQuery.toLowerCase().trim();
    var _qActive = !!q;
    var curName = (item && (item._name || item.name)) || '';
    var tripAct = '';
    try { tripAct = String(_tripActivityKey() || 'any').toLowerCase().trim(); } catch (_) { tripAct = 'any'; }
    function _actOk(it) {
      if (!_gpChipActivity) return true;
      if (!tripAct || tripAct === 'any') return true;
      var raw = it && (it.bestForActivity != null ? it.bestForActivity : (it.activity != null ? it.activity : 'any'));
      var vals = Array.isArray(raw) ? raw : String(raw || 'any').split(/[;,|/]+/);
      var sawSpecific = false;
      for (var ai = 0; ai < vals.length; ai++) {
        var v = String(vals[ai] || '').trim().toLowerCase();
        if (!v) continue;
        if (v === 'any' || v === 'all' || v === '*') return true;
        sawSpecific = true;
        if (v === tripAct) return true;
        if (tripAct.indexOf(v) !== -1 || v.indexOf(tripAct) !== -1) return true;
      }
      return !sawSpecific;
    }
    var out = [];
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (o.name && _normGearName(o.name) === _normGearName(curName)) continue;
      var oSub = _gpSubTok(o.subcategory);
      var srcSub = _gpSubTok(_gpSourceFiling);
      // Same subcategory is the same SHELF, not a substring of one: 'Midlayer'
      // and 'Layer' are different shelves, and `indexOf` treated them as a
      // match. Both sides reduce to the bare token, so the stored pair
      // ('Clothing 🧥>Gloves') and the bare value ('Gloves') agree.
      if (_gpChipSub && srcSub && oSub && oSub !== srcSub) continue;
      var oCat = String(o.category || '').toLowerCase().trim();
      var srcCat = String(_gpSourceCat || '').toLowerCase().trim();
      // Prefix, both ways — the same comparison `_getSwapAlternatives` uses to
      // bucket a candidate: a bare key ('Clothing') describes the emoji-suffixed
      // shelf ('Clothing 🧥').
      if (_gpChipCat && srcCat && oCat && oCat !== srcCat && oCat.indexOf(srcCat) !== 0 && srcCat.indexOf(oCat) !== 0) continue;
      var inPack = false;
      try { inPack = _packedKeyHas(_packedKeySet(_getPackedState()), o.name); } catch (_) {}
      if (!_gpChipPacked && inPack) continue;
      if (!_actOk(o)) continue;
      if (q && (String(o.name) + ' ' + String(o.brand || '') + ' ' + String(o.category || '') + ' ' + String(o.subcategory || '')).toLowerCase().indexOf(q) < 0) continue;
      out.push(o);
    }
    out.sort(function (a, b) {
      var va, vb;
      if (_gpSort === 'name') { va = String(a.name || '').toLowerCase(); vb = String(b.name || '').toLowerCase(); }
      else if (_gpSort === 'category') {
        // Shelf first, then the division inside it (see _gpCatSortPair). A
        // difference resolves here; equal pairs fall through to the name
        // tiebreak below, which the direction toggle then orders.
        var ca = _gpCatSortPair(a);
        var cb = _gpCatSortPair(b);
        if (ca[0] !== cb[0]) return _gpSortAsc ? ca[0] - cb[0] : cb[0] - ca[0];
        if (ca[1] !== cb[1]) return _gpSortAsc ? ca[1] - cb[1] : cb[1] - ca[1];
        va = String(a.name || '').toLowerCase();
        vb = String(b.name || '').toLowerCase();
      }
      else if (_gpSort === 'delta') { va = _gpGrams(a.weight) - _gpSourceWt; vb = _gpGrams(b.weight) - _gpSourceWt; }
      else if (_gpSort === 'temp') { va = _gpTempSortVal(a); vb = _gpTempSortVal(b); }
      else { va = _gpGrams(a.weight); vb = _gpGrams(b.weight); }
      if (va < vb) return _gpSortAsc ? -1 : 1;
      if (va > vb) return _gpSortAsc ? 1 : -1;
      return 0;
    });
    return out;
  }

  // `ovEl` is the overlay the CALLER already holds. Resolving it again would
  // re-run `_findSwapOverlay`, which re-stamps `_gpSwapOvHome` from the current
  // parent — and while the dialog is open that parent is <body> (it is
  // teleported there), so a second resolution lost the card it belongs to and
  // the dialog never got restored on close. Every open-time update passes it.
  function _gpUpdateSelected(slotEl, picked, curName, ovEl) {
    var ov = ovEl || _findSwapOverlay(slotEl);
    if (!ov) return;
    try {
      var selVal = ov.querySelector('[data-gp-sel-val]');
      if (selVal) { selVal.textContent = picked.name || ''; selVal.className = 'gp-cc-val'; }
      var selMeta = ov.querySelector('[data-gp-sel-meta]');
      if (selMeta) {
        var warn = _gpTempWarn(picked) ? ' <span class="gp-temp-warn" title="' + _esc(_tGp('widget.gearpack.tempWarn', 'Not rated for the trip\u2019s low temp')) + '"><span aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 3 2 20h20L12 3z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>' + '</span> ' + _esc(String(_gpTripMin) + '\u00b0C') + '</span>' : '';
        selMeta.innerHTML = (picked.brand ? _esc(picked.brand) + ' \u00B7 ' : '') + _fmtWt(_gpGrams(picked.weight)) + ' \u00B7 ' + _gpTempInfo(picked).label + warn;
      }
      var selIco = ov.querySelector('[data-gp-sel-ico]');
      // THE ITEM'S REAL PICTURE (user report 2026-12-14: "it is not showing the
      // real images or stroke svg of the gear items"). The drawer drew an emoji
      // from `_thumb` — a keyword guess — beside the very item whose row in the
      // pack shows its photo. `_itemVisual` is the pack's one owner for "what
      // does this item look like": photo first, then the item's own glyph, then
      // the category icon. The drawer and the row can no longer disagree.
      if (selIco) selIco.innerHTML = _itemVisual(picked, _catOfItem(picked), { cls: 'gp-cc-img' });
      var selCard = ov.querySelector('[data-gp-sel-card]');
      if (selCard) selCard.className = 'gp-cc picked';
      var d = _gpGrams(picked.weight) - _gpSourceWt;
      var cls = d < 0 ? 'saved' : (d > 0 ? 'heavier' : 'neutral');
      var badge = ov.querySelector('[data-gp-delta-badge]');
      if (badge) badge.className = 'gp-delta ' + cls;
      var deltaVal = ov.querySelector('[data-gp-delta-val]');
      if (deltaVal) deltaVal.textContent = (d < 0 ? '\u2212' : '+') + _gpDeltaLabel(d) + (d === 0 ? '' : (d < 0 ? ' ' + _tGp('widget.gearSwap.saved', 'saved') : ' ' + _tGp('widget.gearSwap.heavier', 'heavier')));
      var applyBtn = ov.querySelector('[data-gp-apply]');
      if (applyBtn) applyBtn.disabled = false;
    } catch (_) {}
  }

  function _renderSwapPicker(slotEl, ov, item, filtered, wxCtx) {
    var list = _gpVisibleList(item, filtered, wxCtx);
    var tbody = ov.querySelector ? ov.querySelector('[data-gp-tbody]') : null;
    var emptyEl = ov.querySelector ? ov.querySelector('[data-gp-empty]') : null;
    if (!tbody) return;
    var hideCatCol = !!(_gpChipCat && _gpChipSub);
    try {
      var _catThBtn = ov.querySelector ? ov.querySelector('[data-gp-sort="category"]') : null;
      var _catTh = _catThBtn && _catThBtn.closest ? _catThBtn.closest('th') : null;
      if (_catTh) _catTh.hidden = hideCatCol;
    } catch (_) {}
    if (!list.length) {
      tbody.innerHTML = '';
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    var lightest = _gpLightest(list);
    var h = '';
    for (var ri = 0; ri < list.length; ri++) {
      var it = list[ri];
      var d = _gpGrams(it.weight) - _gpSourceWt;
      var dCls = d < 0 ? 'saved' : (d > 0 ? 'heavier' : 'neutral');
      var dArrow = d < 0 ? '\u25BC' : (d > 0 ? '\u25B2' : '\u2022');
      var tInfo = _gpTempInfo(it);
      var warnPill = _gpTempWarn(it) ? '<span class="gp-temp-warn" title="' + _esc(_tGp('widget.gearpack.tempWarn', 'Not rated for the trip\u2019s low temp')) + '"><span aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 3 2 20h20L12 3z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>' + '</span> ' + _esc(String(_gpTripMin) + '\u00b0C') + '</span>' : '';
      var inPack = false;
      try { inPack = _packedKeyHas(_packedKeySet(_getPackedState()), it.name); } catch (_) {}
      // Per-ROW badge buffer: declared here (it was never declared at all, so
      // the first alternative threw a ReferenceError and the picker's tbody
      // stayed empty), and reset each row so one row's badges cannot leak
      // into the next.
      var micros = '';
      if (inPack) micros += '<span class="gp-micro packed">' + _esc(_tGp('widget.gearpack.inPack', 'IN PACK')) + '</span>';
      if (it === lightest) micros += '<span class="gp-micro best"><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M20 4c-5 0-9 3-11 8l-2 5 5-2c5-2 8-6 8-11z"></path><path d="M7 17 4 20"></path><path d="M10 14h4"></path></svg></span> ' + _esc(_tGp('widget.gearpack.lightest', 'LIGHTEST')) + '</span>';
      var picked = !!(_gpPicked && _gpPicked.name === it.name);
      var _catCell = '';
      if (!hideCatCol) {
        var _cCat = it.category || '';
        var _cKey = _cCat;
        try { _cKey = (typeof _catKey === 'function') ? (_catKey(_cCat) || _cCat) : _cCat; } catch (_) { _cKey = _cCat; }
        var _cCatLbl = _cCat;
        try { _cCatLbl = (typeof _catLabel === 'function') ? (_catLabel(_cKey) || _cCat) : _cCat; } catch (_) { _cCatLbl = _cCat; }
        var _cCatIco = '';
        try {
          var _tx2 = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
          _cCatIco = _tx2 && typeof _tx2.iconSvg === 'function' ? (_tx2.iconSvg(_cKey) || '') : ((typeof _catIcon === 'function' ? _catIcon(_cKey) : '') || '');
        } catch (_) { _cCatIco = ''; }
        var _cSubRaw = it.subcategory ? String(it.subcategory) : '';
        var _cSubTok = _cSubRaw;
        if (_cSubTok.indexOf(';') !== -1) _cSubTok = _cSubTok.split(';')[0].trim();
        if (_cSubTok.indexOf('>') !== -1) { var _sp = _cSubTok.split('>'); _cSubTok = _sp[_sp.length - 1].trim(); }
        var _cSubLbl = _cSubTok;
        try { _cSubLbl = _cSubTok ? _subDisplayLabel(_cSubTok) : ''; } catch (_) { _cSubLbl = _cSubTok; }
        var _cSubIco = '';
        try {
          var _tx3 = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
          _cSubIco = (_cSubTok && _tx3 && typeof _tx3.subIconSvg === 'function') ? (_tx3.subIconSvg(_cKey, _cSubTok) || '') : '';
        } catch (_) { _cSubIco = ''; }
        var _icoStyle = 'style="width:12px;height:12px;vertical-align:-2px;flex-shrink:0;" ';
        if (_cCatIco) _cCatIco = _cCatIco.replace('<svg ', '<svg ' + _icoStyle);
        if (_cSubIco) _cSubIco = _cSubIco.replace('<svg ', '<svg ' + _icoStyle);
        _catCell = '<td class="gp-cell-cat"><span class="gp-cell-cat-main">' + (_cCatIco ? _cCatIco + ' ' : '') + _esc(_cCatLbl) + '</span>' +
          (_cSubLbl ? '<span class="gp-cell-cat-sub"> \u00B7 ' + (_cSubIco ? _cSubIco + ' ' : '') + _esc(_cSubLbl) + '</span>' : '') + '</td>';
      }
      // THE ITEM'S OWN MARK SURVIVES (user report 2026-12-14: "it is missing
      // the stroke svgs or images of the items"). With no photo this replaced
      // whatever glyph the item had with the CATEGORY's stroke mark — and a
      // pack's category mark is a box, so a running belt and four different
      // backpacks all drew one identical tile. The item's own mark is the
      // answer; the category's stroke mark answers only a row that states
      // nothing more specific, which is the generic 📦.
      var _swapVisual = _itemVisual(it, _catOfItem(it), { cls: 'gp-swap-thumb-img' });
      var _swapGeneric = (!_swapVisual || _swapVisual === '\uD83D\uDCE6');
      if (_swapGeneric) {
        var _swapSvg = '';
        try {
          var _txSvg = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
          var _svgCatKey = (typeof _catKey === 'function') ? (_catKey(it.category || _catOfItem(it)) || '') : (it.category || '');
          _swapSvg = (_txSvg && typeof _txSvg.iconSvg === 'function') ? (_txSvg.iconSvg(_svgCatKey) || '') : '';
        } catch (_) { _swapSvg = ''; }
        if (_swapSvg) _swapVisual = _swapSvg.replace('<svg ', '<svg class="gp-swap-thumb-svg" aria-hidden="true" focusable="false" width="18" height="18" ');
      }
      h += '<tr class="gp-row' + (inPack ? ' dim' : '') + (picked ? ' picked' : '') + '" data-gp-pick="1" data-gp-pick-name="' + _esc(it.name) + '" data-gp-pick-cat="' + _esc(it.category || '') + '" data-gp-pick-wt="' + _gpGrams(it.weight) + '" data-gp-pick-tempwarn="' + (it.tempWarn ? '1' : '0') + '">' +
        '<td><div class="gp-cell-item"><span class="thumb">' + _swapVisual + '</span>' +
          '<span class="nm">' + (it.brand ? '<span class="brand">' + _esc(it.brand) + '</span>' : '') + '<span class="name">' + _esc(it.name) + ' ' + micros + '</span></span></div></td>' +
        _catCell +
        '<td class="gp-cell-temp"><span class="gp-temp" style="background:' + tInfo.bg + ';border:1px solid ' + tInfo.bd + ';color:' + tInfo.tx + ';">' + tInfo.icon + ' ' + tInfo.label + '</span>' + warnPill + '</td>' +
        '<td class="gp-cell-wt">' + (it === lightest ? '<span class="feather" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-5 0-9 3-11 8l-2 5 5-2c5-2 8-6 8-11z"></path><path d="M7 17 4 20"></path><path d="M10 14h4"></path></svg></span>' : '') + _fmtWt(_gpGrams(it.weight)) + '</td>' +
        '<td class="gp-cell-delta ' + dCls + '"><span class="d-arrow">' + dArrow + '</span> ' + (d < 0 ? '\u2212' : '+') + _gpDeltaLabel(d) + '</td>' +
      '</tr>';
    }
    tbody.innerHTML = h;
  }

  // Delta label in grams with sign already applied by the caller.
  function _gpDeltaLabel(d) {
    var abs = Math.abs(d);
    if (abs >= 1000) return (abs / 1000).toFixed(2) + ' kg';
    return Math.round(abs) + ' g';
  }

  // ── Pack strategy application (Gear Optimizer parity) ───────────────
  // The pack IS the optimizer filtered by weather, duration and activity, so
  // the strategy menu mirrors the optimizer's Optimization Mode and produces
  // the SAME selections the optimizer shows for the trip's band × activity
  // (shared GearKit vocabulary).
  //   · manual      — closet only, no auto-adjustments: the checklist stays
  //                   exactly as the user left it (optimizer manual).
  //   · recommended — a LIST, never a pack action (user rule): it shows the
  //                   trip's recommended gear beside the user's own rows and
  //                   writes nothing — every tick stays the user's (the row
  //                   checkbox / a missing row's Pack CTA are the only
  //                   writers). The list itself is narrowed to that set, see
  //                   the list rule where `filtered` is built.
  //   · ultralight  — one lightest pick per layer, rendered as a LIST; it
  //                   never writes the checklist, ghost map, or worn state.
  // ── PR-GP-2: `Apply to my checklist` — the verb the mode switch was
  //    pretending to be. ───────────────────────────────────────────────────
  // It EXTENDS §5.2's "a mode switch writes nothing" rule rather than
  // repealing it: this is a button the user PRESSED, and the items land
  // UNPACKED. The tick stays the user's, everywhere, for the reason
  // `_applyPackStrategy` gives.
  //
  // The SET is the engine's, never a local filter: it is the same
  // `strategyMissing` the row scan produced (`_detectMissingMandatory` against
  // the active mode's plan), so a second list built here is exactly what
  // `audit:gear-parity` exists to catch. Every row lands through
  // `gearPackChecklistMutation('add', { …, unpacked: true })` — the owner seam
  // `_addItemToPack`'s own `opts.unpacked` reaches.
  function _applyStrategyToChecklist(slotEl, props, mode, missingRows) {
    var rows = (missingRows || []).filter(function (r) { return r && (r._name || r.name || r.item); });
    if (mode === 'manual' || !rows.length) {
      if (window.globalShowToast) {
        window.globalShowToast(
          '\uD83D\uDCCB ' + _tGp('widget.gearpack.strategy.apply', 'Apply to my checklist'),
          _tGp('widget.gearpack.strategy.nothingToApply',
            'Nothing to apply \u2014 this pack already matches the trip\'s recommendations.'));
      }
      return 0;
    }
    // Undo is captured BEFORE the first write, and the map includes the
    // unticked rows too (an Apply adds `false` entries, so restoring only the
    // ticked ones would drop what the user had added on purpose).
    _setPackPreApply();
    var added = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var name = r._name || r.name || r.item || '';
      if (!name) continue;
      var cat = _catKey(_catOfItem(r)) || 'Essentials';
      try {
        gearPackChecklistMutation('add', {
          name: name,
          category: cat,
          sub: _subCaption(r) || undefined,
          weight: Number(r.weight || 0),
          item: r,
          // The whole point: membership only. A tick here would be the
          // auto-pack this control exists to avoid.
          unpacked: true,
          missing: true,
          inCloset: !!r._closetMatch,
          ghost: !r._closetMatch,
          must: r._must === true,
          rec: r._badge === _tierWord('RECOMMENDED'),
          layer: r._layer && r._layer.cls,
        });
        added++;
      } catch (_) { /* one bad row must not abandon the rest */ }
    }
    if (!added) return 0;
    _capturePackSnapshot();
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    if (window.globalShowToast) {
      window.globalShowToast(
        '\u2728 ' + _tGpFormat('widget.gearpack.strategy.applied', '{n} items added to this pack', { n: added }),
        _tGp('widget.gearpack.strategy.appliedHint',
          'They are unpacked \u2014 tick each one as it goes in the bag.'));
    }
    return added;
  }

  // The restore half of PR-GP-2. Goes through the owner, so the gear
  // confirmation is invalidated and the change is announced like any other.
  function _undoStrategyApply(slotEl, props) {
    var restored = _restorePackPreApply();
    if (!restored) {
      if (window.globalShowToast) {
        window.globalShowToast(
          '\u21BA ' + _tGp('widget.gearpack.strategy.undo', 'Undo last apply'),
          _tGp('widget.gearpack.strategy.nothingToUndo', 'There is no apply to undo.'));
      }
      return 0;
    }
    _capturePackSnapshot();
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    if (window.globalShowToast) {
      window.globalShowToast(
        '\u21BA ' + _tGp('widget.gearpack.strategy.undoDone', 'Checklist restored'), '');
    }
    return Object.keys(restored).length;
  }

  // ── Autofill preferences ─────────────────────────────────────────────────
  // Two preferences live here: whether the Pack advice card is shown, and
  // whether a NEW trip starts on the chosen list (`auto` + `mode`).
  //
  // THE AUTO-APPLY SWITCH IS NOT THE OLD ONE. It used to mean "a radio press
  // applies", which rewrote the checklist behind the user's back; that behaviour
  // is gone and a radio press only STAGES (see below). The switch restored in
  // its place answers a different question (user request 2026-11-30: "an option
  // that allows me to apply the selected option (either recommendation or
  // ultralight) when we create the trip, so the user doesn't need to"): when a
  // trip is CREATED, should the pack come up on the list the user chose, instead
  // of waiting for the Rellenar press? It records WHICH list (`mode`), because
  // "the selected option" at creation time is the one the switch was set on, not
  // whatever a later trip left behind. Manual never arms it: Manual has no list
  // to apply, and the switch is not even offered in Manual.
  /**
   * THE CLOSET LIMIT, APPLIED TO EVERY RECOMMENDATION LIST.
   *
   * `_gpAutofillPrefs().outside` is ON by default, in which case this is the
   * identity — the gap-fill scan's catalogue rows are exactly the gear the
   * trip wants and the closet lacks. Turned OFF, the suggestion lists are
   * narrowed to gear the reader OWNS: the pack stops offering names it cannot
   * draw from their closet.
   *
   * WHAT IT DOES NOT NARROW: a row already on the checklist. That is the user's
   * own statement — applied by hand or by an autofill they pressed — and a
   * display preference never deletes a row.
   */
  function _gpRecScope(rows) {
    var list = Array.isArray(rows) ? rows : [];
    if (_gpAutofillPrefs().outside !== false) return list;
    var owned = {};
    try {
      var items = _getOwnedClosetItems() || [];
      for (var i = 0; i < items.length; i++) {
        var nm = items[i] && (items[i].name || items[i].item || items[i]._name);
        if (nm) owned[_normGearName(nm)] = true;
      }
    } catch (_) { owned = {}; }
    return list.filter(function (r) {
      if (!r) return false;
      // A row the scan matched to a closet item names the OWNED spelling.
      var own = r._closetMatch && (r._closetMatch.name || r._closetMatch.item);
      var n = own || r._name || r.name || r.item || '';
      return !!owned[_normGearName(n)];
    });
  }

  //
  // THE CHOICE
  // OF A LIST IS NEVER AN APPLY — tapping a strategy radio only STAGES it, and
  // the Rellenar button is the one control that turns it into the pack (user
  // request 2026-11-29: "we are applying the recommendations automatically, that
  // is wrong, we need to do it when tapping Rellenar"). A menu that both selects
  // and rewrites the checklist in one press made "let me compare the options"
  // impossible. An unparsable value falls back to the default rather than
  // throwing the card away.
  // JSON `{ auto, mode, advice }` — device-scoped, like the mode key it names.
  // `mode` is only ever `recommended` or `ultralight`; any other value falls
  // back to "no list recorded". `mode` and `auto` are INDEPENDENT: the list the
  // user picked is remembered whether or not a new trip applies it, because with
  // the switch OFF that list is what `Rellenar` will fill (user report
  // 2026-11-30: the CTA must keep naming the list the user last chose).
  var GP_AUTOFILL_PREFS_KEY = 'td_gp_autofill_prefs';
  function _gpListMode(value) {
    return (value === 'recommended' || value === 'ultralight') ? value : '';
  }
  function _gpAutofillPrefs() {
    // `outside` — MAY A RECOMMENDATION NAME GEAR THE READER DOES NOT OWN (user
    // request 2026-12-01: "Show recommendations even if the item is not in my
    // closet, which is enabled by default. use a better name"). ON by default:
    // the trip's own answer is the catalogue pick, and a pack that could only
    // recommend what the closet already holds could never tell the reader what
    // to buy, borrow or upgrade. It is a PREFERENCE, not a mode: the mode picks
    // WHICH list (recommended / ultralight), this decides how far that list may
    // reach outside the closet.
    var out = { auto: false, mode: '', advice: false, outside: true };
    try {
      var raw = (window.localStorage && window.localStorage.getItem(GP_AUTOFILL_PREFS_KEY)) || '';
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.auto === 'boolean') out.auto = parsed.auto;
          out.mode = _gpListMode(parsed.mode);
          if (typeof parsed.advice === 'boolean') out.advice = parsed.advice;
          // Absent = the default (on). Only an explicit `false` narrows the
          // list to the closet, so an older stored record keeps today's
          // behaviour instead of silently changing it.
          if (typeof parsed.outside === 'boolean') out.outside = parsed.outside;
        }
      }
    } catch (_) {}
    return out;
  }
  function _gpSetAutofillPref(key, value) {
    var prefs = _gpAutofillPrefs();
    if (key === 'mode') {
      prefs.mode = _gpListMode(value);
    } else if (key === 'auto') {
      prefs.auto = !!value;
    } else if (key === 'advice') {
      prefs.advice = !!value;
    } else if (key === 'outside') {
      // Stored as a boolean, read as "not false" — one spelling of on.
      prefs.outside = value !== false;
    } else {
      return prefs;
    }
    try {
      if (window.localStorage) window.localStorage.setItem(GP_AUTOFILL_PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
    return prefs;
  }
  // The one-shot a newly created trip arms and the next mount spends. In
  // MEMORY on purpose: it is a request about the mount that is about to happen
  // (the trip was just created in this session), not a data key with a lifecycle
  // — a reload before any pack mounted simply means the pack never filled, which
  // is the honest answer to "no pack was open when the trip was made".
  var _gpAutofillOnCreate = '';
  // BOTH IDENTITIES, because the arm may be taken BEFORE the draft is stamped.
  // The create reset runs as part of creation, and the draft it can read at that
  // moment may have no `createdAt` yet — the arm recorded the fingerprint, the
  // pack's mount resolved `createdAt`, the two disagreed and the list the user
  // had asked for was silently discarded (user report 2026-12-11: created a trip
  // with "Recommendations" selected and it came up empty).
  function _gpAutofillTripIds() {
    var d = null;
    try { d = _readDraft() || {}; } catch (_) { d = {}; }
    return {
      created: (d && d.createdAt) ? String(d.createdAt) : '',
      fp: 'fp:' + [String((d && d.origin) || ''), String((d && d.destination) || ''),
        String((d && d.startDate) || '')].join('|'),
    };
  }
  // WHICH TRIP AN ARM BELONGS TO (user direction 2026-12-04). The arm is a
  // request about the trip that was just created; opening an older trip in the
  // same session used to spend it on that one. `createdAt` is stamped once by
  // the Create writer, so it survives every later edit; the fingerprint is the
  // meal store's own fallback shape for a draft that carries no timestamp.
  var _gpAutofillOnCreateTrip = '';
  function _gpAutofillTripId() {
    var d = null;
    try { d = _readDraft() || {}; } catch (_) { d = {}; }
    var created = (d && d.createdAt) ? String(d.createdAt) : '';
    if (created) return 'created:' + created;
    return 'fp:' + [String((d && d.origin) || ''), String((d && d.destination) || ''),
      String((d && d.startDate) || '')].join('|');
  }
  function _gpAutofillTakeOnCreate() {
    var mode = _gpListMode(_gpAutofillOnCreate);
    var arm = _gpAutofillOnCreateTrip;
    _gpAutofillOnCreate = '';
    _gpAutofillOnCreateTrip = null;
    if (!mode || !arm) return '';
    // The SAME trip is the one whose ARM matches on either identity: the stamp
    // when both knew it, the fingerprint when the arm predated the stamp. An
    // older trip in the same session matches neither, so it still cannot spend
    // this request (the 2026-12-04 rule stands).
    var now = _gpAutofillTripIds();
    var sameTrip = (!!arm.created && !!now.created && arm.created === now.created)
      || (!!arm.fp && arm.fp === now.fp);
    if (!sameTrip) return '';
    return mode;
  }
  // A RETIRED KEY IS REMOVED, NOT IGNORED (2026-12-01). `td_gp_staged_strategy`
  // held a pick WAITING for a second press on the CTA. The menu's rows APPLY the
  // list now (user request: "when tapping on that CTA we show a popover with the
  // apply recommendations or apply ultralight mode"), so nothing writes or reads
  // a stage — and a leftover key that still parses is a dead intent wearing the
  // shape of live state. It is cleared on every mount rather than migrated: the
  // list a user last chose already lives in `td_gp_autofill_prefs.mode`.
  var GP_RETIRED_STAGED_KEY = 'td_gp_staged_strategy';
  function _gpRetireStagedKey() {
    try { if (window.localStorage) window.localStorage.removeItem(GP_RETIRED_STAGED_KEY); } catch (_) {}
  }

  /**
   * DEVELOPER IDENTITY, FAIL CLOSED.
   *
   * The same seam the other dev-only surfaces use (CalendarPanel._isDevUser,
   * MapPanel, ProfilePanel): `globalIsUserDeveloper` preferred,
   * `__userIdentity.isDeveloper` fallback, and missing or throwing proof means
   * NOT a developer. A diagnostic that leaks into an ordinary pack is worse
   * than no diagnostic.
   */
  function _gpIsDevUser() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsUserDeveloper === 'function'
          && window.globalIsUserDeveloper()) return true;
    } catch (_) { /* fall through to the identity */ }
    try {
      return !!(typeof window !== 'undefined' && window.__userIdentity
        && window.__userIdentity.isDeveloper);
    } catch (_) {}
    return false;
  }

  /**
   * THE ROWS THE APPLY SHEET'S PRESS WILL ADD, NAMED (dev-only, user request
   * 2026-12-02: "a little cta … with a tooltip with all the items we will add
   * to the gear pack, the category, subcategory, weight etc").
   *
   * The source is `_gpStrategyRows(mode)` — the SAME list `_gpOfferCounts`
   * counts and `_gpWriteStrategyList` writes — so the preview can never
   * describe a different pack from the one the Apply row promises. The
   * category is the engine pick's own home, the subcategory the layer class's
   * canonical filing (`GP_LAYER_SUB`), and the weight the figure the ghost
   * will store.
   *
   * Returns `{ items: [{ name, meta }], title }` or null (not a developer, or
   * no list for these conditions).
   */
  // The rows the autofill list will put on the checklist, resolved to the
  // facts the Weight Breakdown reads: the owned closet row (with any typed
  // weight override) or the catalogue fallback, plus the row's Counts-As.
  // A list's weight line is the CARRIED weight (Packable Base), not the sum of
  // every row it names: worn garments and consumables belong to their own
  // buckets, and an override the user typed on a row must move the line too
  // (user report 2026-12-16: the sheet said ~3.50 kg carried while the Weight
  // Breakdown's BPW for the same rows read 1.91 kg).
  function _gpOfferItemIndex() {
    var idx = {};
    var add = function (list) {
      if (!list || !list.length) return;
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it) continue;
        var nm = it.name || it.item || it._name || '';
        var key = nm ? _normGearName(nm) : '';
        if (key && !idx[key]) idx[key] = it;
      }
    };
    try { add(_getOwnedClosetItems() || []); } catch (_) {}
    try { add(_getGearItems() || []); } catch (_) {}
    return idx;
  }
  function _gpOfferRowFacts(name, meta, itemByIdx) {
    var key = _normGearName(name);
    var item = itemByIdx && key ? itemByIdx[key] : null;
    var m = meta || {};
    var layerCls = m.layer ? String(m.layer) : '';
    var sub = layerCls ? (GP_LAYER_SUB[layerCls] || '') : '';
    var row = item || {
      name: name,
      item: name,
      category: m.category ? String(m.category) : '',
      subcategory: sub || undefined,
      weight: (m.weight == null || m.weight === '') ? 0 : m.weight
    };
    var weight = 0;
    try { weight = Number(gearResolvedWeight(row)) || 0; } catch (_) { weight = 0; }
    if (!weight && !item) weight = Number(m.weight) || 0;
    var countsAs = 'carry';
    try {
      countsAs = item
        ? (_rowCountsAs(name, item) || 'carry')
        : (_rowCountsAs(name, { name: name, subcategory: sub || undefined },
          { hasClosetMatch: false, layerCls: layerCls }) || 'carry');
    } catch (_) { countsAs = 'carry'; }
    return { weight: weight, countsAs: countsAs, item: row };
  }

  function _gpStrategyDevPreview(mode) {
    if (!_gpIsDevUser()) return null;
    var built = null;
    try { built = _gpStrategyRows(mode); } catch (_) { built = null; }
    if (!built || !built.names || !built.names.length) return null;
    var itemIdx = _gpOfferItemIndex();
    var items = [];
    var lines = [];
    for (var i = 0; i < built.names.length; i++) {
      var name = String(built.names[i]);
      var meta = built.ghostMeta[name] || {};
      var cat = meta.category ? String(meta.category) : '';
      var sub = meta.layer ? (GP_LAYER_SUB[meta.layer] || '') : '';
      var where = (cat && sub) ? (cat + ' \u203A ' + sub) : (cat || sub);
      var facts = _gpOfferRowFacts(name, meta, itemIdx);
      var wt = (meta.weight == null && meta.weight !== 0 && !facts.weight) ? '--' : _fmtWt(facts.weight);
      var filed = where ? (where + ' \u00B7 ' + wt) : wt;
      items.push({ name: name, meta: filed });
      lines.push((i + 1) + '. ' + name + ' \u2014 ' + filed);
    }
    return { items: items, title: lines.join('\n') };
  }

  /**
   * THE SHEET COUNTS THE ROWS THE PRESS WRITES — one list, one answer.
   *
   * The count used to come from the engine's weight model (`_strategyModeWeights`
   * → `items`), the press wrote `strategyPickRows`, and the card drew a third
   * list (the gap scan plus five filters). Three numbers for one question: an
   * overnight snow trip drew 32 gap rows beside a 30-row CTA, and with the
   * closet-limit switch off the card showed 0 beside a CTA offering 17.
   *
   * The count is now `_gpStrategyRows(mode)` — exactly the names the press hands
   * the pack — so the number on the button is the number of rows it adds, and the
   * render narrows its gap rows to the same list (`_gpOfferOnly`). A list the
   * preference narrowed to nothing states no number (and no weight) instead of
   * quoting a total for rows it will not write.
   */
  function _gpOfferCounts(base) {
    if (!base || typeof base !== 'object') return base;
    var modes = ['recommended', 'ultralight'];
    for (var i = 0; i < modes.length; i++) {
      var mode = modes[i];
      // ONE engine scan per mode: `_gpStrategyRows` already calls
      // `strategyPickRows`, and the sheet used to call it a second time here
      // (plus `_strategyModeWeights` called it twice more per render).
      var built = null;
      try { built = _gpStrategyRows(mode); } catch (_) { built = null; }
      if (!built || !built.names) { try { delete _gpSheetLists[mode]; } catch (_) {} continue; }
      // THE SHEET'S OWN LIST, KEPT FOR ITS PRESS (user report 2026-12-15: "it
      // says that it will add 20 items but I see one more that it is added").
      // The preview and the count are built here; the press re-read the same
      // function, so anything that moved between the paint and the click (a
      // re-render, a present row turning into an offer row) made the press
      // write a row the sheet never promised. The press writes THIS list.
      try { _gpSheetLists[mode] = built; } catch (_) {}
      if (!base[mode]) base[mode] = {};
      base[mode].items = built && built.names ? built.names.length : 0;
      // …AND THE WEIGHT IS THE WEIGHT OF THOSE ROWS. The engine model sums every
      // pick; the card refuses some categories (Companion without a pet, and
      // the trip-shape rules) and those rows are not promised, so they must not
      // be weighed into the line under the promise either.
      if (built && built.names) {
        var carry = 0;
        var factsIdx = _gpOfferItemIndex();
        for (var wi = 0; wi < built.names.length; wi++) {
          var wName = built.names[wi];
          var wmeta = built.ghostMeta[wName] || {};
          var wfacts = _gpOfferRowFacts(wName, wmeta, factsIdx);
          // The sheet's line is the CARRIED (Packable Base) weight, the same
          // bucket the Weight Breakdown's BPW hero prints: worn rows and
          // consumables are counted in their own bars, never in "carried"
          // (user report 2026-12-16: ~3.50 kg shown beside a 1.91 kg BPW).
          if (wfacts.countsAs === 'carry') carry += wfacts.weight;
        }
        base[mode].carryG = carry;
        base[mode].totalG = carry + (Number(base[mode].consumG) || 0);
      }
    }
    return base;
  }

  /**
   * Apply a list from the autofill menu, asking first when the pack already
   * holds ticks.
   *
   * There is NO CONFIRM any more (user direction 2026-12-01): the press stopped
   * being destructive. It replaces the rows a previous autofill wrote and
   * leaves every row the user owns alone — a tick the user set survives, so
   * there is nothing to warn about before applying a list.
   */
  /** Switch the mode AND write the list it names — the ONE path every "apply a
   *  list" control takes.
   *
   *  The Autofill press and the advice card's "Switch to Ultralight" shortcut
   *  are the same act: they answer the pack with the engine's list for a mode.
   *  The shortcut used to write the MODE alone, leaving the pack on the old
   *  rows — so the CTA said "switch to Ultralight and save 519 g" while the
   *  list still held Recommended's picks, with no ✨ on any row (user direction
   *  2026-12-02: the shortcut must follow the same path as Autofill → Apply
   *  Ultralight). Reading `prevMode` BEFORE the switch is what lets the write
   *  replace the list being left; `keepTicks` is the autofill promise that a row
   *  the user packed is never unpacks.
   *
   *  Returns the number of rows written (0 when the engine has no plan for this
   *  trip — the caller's toast then states the list-only wording). */
  function _gpSwitchModeWithList(mode) {
    // The list the pack is LEAVING, read before the switch writes the new
    // mode: its rows are what this press replaces (see `_gpWriteStrategyList`).
    var prevMode = '';
    try { prevMode = _gearMode(); } catch (_) { prevMode = ''; }
    // `keepTicks`: an autofill never unpacks a row the user packed.
    try { _setGearMode(mode, { keepTicks: true }); } catch (_) {}
    var added = 0;
    try { added = _gpWriteStrategyList(mode, prevMode); } catch (_) { added = 0; }
    return added;
  }

  // TRUE while an apply press is in flight. The press paints a busy state on
  // the sheet button, then waits one frame before the list write + full-card
  // re-mount (user request 2026-12-16: "add some loading indicator when we
  // apply the recommendations or ultralight strategy. so we don't block the
  // ui ux"). A host without rAF (Node suites) runs the work immediately so the
  // synchronous press contract stays intact.
  var _gpApplyingStrategy = false;
  function _gpAfterPaint(fn) {
    var w = typeof window !== 'undefined' ? window : null;
    if (!w || typeof w.requestAnimationFrame !== 'function') { fn(); return; }
    try {
      w.requestAnimationFrame(function () {
        try { w.requestAnimationFrame(fn); } catch (_) { fn(); }
      });
    } catch (_) { fn(); }
  }
  function _gpSetApplyBusy(slotEl, pressed, mode, busy) {
    var list = [];
    try {
      if (slotEl && typeof slotEl.querySelectorAll === 'function') {
        list = slotEl.querySelectorAll('[data-gp-af-apply]') || [];
      }
    } catch (_) { list = []; }
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] === pressed) found = true;
    }
    if (pressed && !found) list = Array.prototype.slice.call(list).concat([pressed]);
    for (var j = 0; j < list.length; j++) {
      var b = list[j];
      if (!b) continue;
      var isPressed = b === pressed || (b.getAttribute && b.getAttribute('data-gp-af-apply') === mode && pressed && pressed.getAttribute && pressed.getAttribute('data-gp-af-apply') === mode);
      if (busy) {
        try { b._gpWasDisabled = !!b.disabled; b.disabled = true; } catch (_) {}
        try { if (b.setAttribute) { b.setAttribute('aria-disabled', 'true'); if (isPressed) b.setAttribute('aria-busy', 'true'); } } catch (_) {}
        if (isPressed && b.classList) b.classList.add('is-applying');
        if (isPressed && typeof b.querySelector === 'function') {
          try {
            var t = b.querySelector('.gp-af-opt-t');
            if (t && t.textContent !== _tGp('widget.gearpack.autofill.applying', 'Applying\u2026')) {
              b._gpPrevLabel = t.textContent;
              t.textContent = _tGp('widget.gearpack.autofill.applying', 'Applying\u2026');
            }
          } catch (_) {}
        }
      } else {
        // Only undo buttons this busy pass disabled. A re-render replaces the
        // sheet before the restore runs, and an untracked new button must keep
        // its own disabled state.
        if (b !== pressed && !Object.prototype.hasOwnProperty.call(b, '_gpWasDisabled')) continue;
        try { b.disabled = !!b._gpWasDisabled; delete b._gpWasDisabled; } catch (_) {}
        try {
          if (b.removeAttribute) b.removeAttribute('aria-busy');
          else if (b.setAttribute) b.setAttribute('aria-busy', 'false');
          if (b.setAttribute) b.setAttribute('aria-disabled', b.disabled ? 'true' : 'false');
        } catch (_) {}
        if (b.classList) b.classList.remove('is-applying');
        if (typeof b.querySelector === 'function' && typeof b._gpPrevLabel === 'string') {
          try {
            var tr = b.querySelector('.gp-af-opt-t');
            if (tr) tr.textContent = b._gpPrevLabel;
          } catch (_) {}
          delete b._gpPrevLabel;
        }
      }
    }
  }
  function _gpApplyStrategyConfirmed(slotEl, props, mode, pressedBtn) {
    if (_gpApplyingStrategy) return;
    _gpApplyingStrategy = true;
    _gpSetApplyBusy(slotEl, pressedBtn, mode, true);
    var apply = function () {
      try {
        var added = _gpSwitchModeWithList(mode);
        _applyPackStrategy(slotEl, props, mode, added);
      } finally {
        _gpApplyingStrategy = false;
        _gpSetApplyBusy(slotEl, pressedBtn, mode, false);
        try { _closeAfPop(slotEl, false); } catch (_) {}
      }
    };
    // NO CONFIRM (user direction 2026-12-01). The dialog existed because the
    // press UNPACKED the whole checklist — a destructive act worth a question.
    // It now replaces the previous autofill's rows and leaves the user's own
    // rows exactly as they are, so there is nothing to warn about.
    _gpAfterPaint(apply);
  }

  /**
   * PUT THE LIST IN THE PACK (user report 2026-12-01: "I try to apply this …
   * but only this is prefilled", against a button reading "Add 19 ultralight
   * gear rows").
   *
   * The press used to only SWITCH THE MODE, and the list does not change when
   * the mode does: the pack draws the closet ∪ the gaps, so a button promising
   * 19 rows produced the same rows it produced before it was pressed — none
   * added, nothing in the bag, and a weight line ("≈ 3.00 kg carried") that
   * described a list the pack was not showing.
   *
   * The press now writes the rows the sheet COUNTED — the engine's own picks
   * for this trip, from the same seam the count and the weight come from
   * (`strategyPickRows`) — through the pack's bulk seam, so the ✨, the
   * NOT-IN-CLOSET placeholders and the trip scoping are the ones every other
   * pack write produces — and lands them UNPACKED: the list states what the
   * trip should carry, the tick stays the user's decision (user direction
   * 2026-12-01). The user's own rows are not touched at all.
   *
   * Returns the number of rows written (0 when the engine has no plan for this
   * trip — the sheet disables the rows without a forecast, so this is the
   * no-engine path, not a silent failure).
   */
  /**
   * THE CARD'S OWN RECOMMENDED ROWS THAT NO PICK NAMES, published by the render.
   *
   * The sheet promised 18 rows while the card drew 19 ✨ rows (user report
   * 2026-12-13: "we got 19 items added by the autofill → recommendations but
   * here it is supposedly adding only 18"). The extra row was the user's OWN
   * gear that fits the trip — "Blue Sunglasses", Clothing › Head — which the
   * card recommends on screen but no engine pick names, because the engine only
   * proposes the layers the closet cannot answer. So the press never touched it
   * and the count left it out. User direction: "we should say 19 as we will add
   * that element in the gear checklist right?" — the row is part of the list.
   *
   * The render fills this before the sheet reads `_gpStrategyRows`, so the
   * count, the preview and the press all name one collection.
   */
  var _gpOfferExtraRows = [];
  // …AND THE MODE THAT RENDER WAS IN. They are that mode's own recommended
  // rows; a list built for the OTHER mode must not inherit them. Inheriting
  // them made a mode switch treat the leaving list's rows as its own new
  // names, so `replaced` skipped them and the checklist kept the old rows
  // beside the new ones (user report 2026-12-15: "this option doesn't remove
  // the gear checklist original items … the ultralight items are added
  // without swapping").
  var _gpOfferExtraMode = '';
  // The list the autofill sheet last showed for each mode (see
  // `_gpOfferCounts`). The press writes this exact list — rows AND count agree.
  var _gpSheetLists = {};

  function _gpStrategyRows(mode) {
    var rows = null;
    try { rows = strategyPickRows(mode); } catch (_) { rows = null; }
    if (!rows || !rows.length) return null;
    // OWNERSHIP is what decides between a checklist entry and a placeholder: an
    // owned pick is a row the closet already draws (a ghost for it would badge
    // the user's own gear "not in closet").
    // TWO QUESTIONS, TWO READS. `owned` decides checklist entry vs placeholder
    // ("is this the user's gear?"); `drawn` answers "which row does the list put
    // on screen for this slot?" — and the pack's rows are drawn from the
    // last API result as well as the closet cache, so a surface whose closet
    // cache is empty still DRAWS the user's rows. Reading only the closet cache
    // made every pick a placeholder there: a NOT-IN-CLOSET twin beside the
    // user's own row, and the ✨ on the twin.
    var owned = {};
    var drawn = [];
    var drawnIndex = {};
    try {
      var ownedRows = _getOwnedClosetItems() || [];
      for (var i = 0; i < ownedRows.length; i++) {
        var cnm = ownedRows[i] && (ownedRows[i].name || ownedRows[i].item);
        if (cnm) owned[_normGearName(cnm)] = cnm;
      }
    } catch (_) { owned = {}; }
    try { drawn = _getGearItems() || []; } catch (_) { drawn = []; }
    for (var di = 0; di < drawn.length; di++) {
      var dnm = drawn[di] && (drawn[di].name || drawn[di].item);
      if (dnm) drawnIndex[_normGearName(dnm)] = dnm;
    }
    // WHICH ROW THE PACK DRAWS FOR A PICK. The engine names its catalogue
    // ("Multi-tool"); the row on the list is the item the user OWNS for that
    // slot ("Herramienta multiusos"). Writing the catalogue name put a second,
    // NOT-IN-CLOSET twin beside the user's own row AND left the row the pack
    // actually draws without the ✨ — the badge is read back by NAME (user
    // report 2026-12-01: "some items were added via the gear recommendation
    // engine but they miss the recommendation badge"). The slot is answered by
    // the owned item whenever one fills it, exactly as the list answers it.
    var rowForPick = function (row) {
      var own = owned[_normGearName(row.name)] || drawnIndex[_normGearName(row.name)];
      if (own) return own;
      for (var ci = 0; ci < drawn.length; ci++) {
        var it = drawn[ci];
        if (!it) continue;
        try {
          if (_satisfiesLayer(it, row.layerCls, null, row.cat)) {
            return it.name || it.item || row.name;
          }
        } catch (_) { /* a row we cannot classify is not this slot */ }
      }
      return row.name;
    };
    // THE CLOSET-LIMIT PREFERENCE IS A STATEMENT ABOUT THE LIST, not only about
    // the rows the card paints. OFF means "only gear I own", so a catalogue pick
    // the closet cannot answer must not be promised by the sheet or written by
    // the press either — otherwise the switch showed 0 rows on the card beside a
    // CTA offering to add 17 (2026-12-01).
    var offerOutside = true;
    try { offerOutside = _gpAutofillPrefs().outside !== false; } catch (_) { offerOutside = true; }
    var names = [];
    var ghostMeta = {};
    var seenRow = {};
    var gpDraft = null;
    try { gpDraft = _readDraft(); } catch (_) { gpDraft = null; }
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      if (!row || !row.name) continue;
      // A LIST MUST NOT PROMISE A ROW THE CARD WILL REFUSE TO DRAW. Companion
      // gear is filtered out of a trip with no pet (and the trip-shape rules
      // filter others), so promising it put a row in the sheet the press wrote
      // and the render hid — the count, the weight and the card could not agree
      // (user report 2026-12-02: a dog bowl in the 19 on a running day trip).
      if (!_isCategoryAllowed(row.cat, gpDraft)) continue;
      // Pet food is sized by the pet and the trip, not by the autofill list —
      // don't count it or add it from the Auto Add Gear menu.
      if (/pet\s*food/i.test(String(row.name || ''))) continue;
      var drawName = rowForPick(row);
      var drawKey = _normGearName(drawName);
      // Two picks can answer the same slot (one catalogue entry per layer, one
      // owned item filling two of them): one drawn row, one write.
      if (!drawKey || seenRow[drawKey]) continue;
      if (!offerOutside && !owned[drawKey] && !drawnIndex[drawKey]) continue;
      seenRow[drawKey] = true;
      names.push(drawName);
      var inCloset = !!owned[drawKey];
      ghostMeta[drawName] = {
        category: row.cat,
        weight: row.wt,
        layer: row.layerCls,
        must: row.must,
        // The pick's own tier, so the packed row keeps its ✨ (the ghost's
        // `rec` flag alone can only say "optional") — EXCEPT WHEN THIS ROW IS
        // THE USER'S OWN ITEM: then the list answered the slot with gear the
        // reader owns, which is its pick for the trip, not an alternative it
        // merely offered. Reading the catalogue's flag there labelled the row
        // "Optional" while the pack carried it as the answer.
        tier: (inCloset || drawnIndex[drawKey]) ? 'recommended' : row.tier,
        // Owned in the closet means no NOT-IN-CLOSET placeholder. A drawn
        // non-closet row (including an existing ghost) should still be treated
        // as not in closet so autofill does not convert it into a fake owned row.
        owned: inCloset
      };
    }
    // …AND THE ROWS THE CARD RECOMMENDS WITHOUT A PICK (`_gpOfferExtraRows`).
    // They are the user's own gear that fits this trip, so they are already in
    // the list the card draws — the press writes their checklist entry (an
    // unpacked row, like every other row of the list) and the count states them
    // instead of promising one row fewer than the card shows.
    var _extrasMode = '';
    try { _extrasMode = _gpListMode(_gpOfferExtraMode); } catch (_) { _extrasMode = ''; }
    if (_extrasMode && _extrasMode === _gpListMode(mode)) {
      for (var x = 0; x < _gpOfferExtraRows.length; x++) {
        var ex = _gpOfferExtraRows[x];
        if (!ex || !ex.name) continue;
        if (!_isCategoryAllowed(ex.cat, gpDraft)) continue;
        if (/pet\s*food/i.test(String(ex.name))) continue;
        var exKey = _normGearName(ex.name);
        if (!exKey || seenRow[exKey]) continue;
        seenRow[exKey] = true;
        names.push(ex.name);
        ghostMeta[ex.name] = {
          category: ex.cat,
          weight: ex.wt,
          layer: ex.layerCls,
          must: !!ex.must,
          tier: ex.tier || 'recommended',
          owned: true
        };
      }
    }
    if (!names.length) return null;
    return { names: names, ghostMeta: ghostMeta };
  }

  /**
   * Write one list into the pack, replacing the list the pack was on.
   *
   * THE REPLACEMENT SET IS THE ENGINE'S ANSWER, NOT ONLY A RECORD.
   * `td_gear_pack_picks` says which rows an autofill wrote — but it is
   * DEVICE-LOCAL while the checklist belongs to the trip (saved with the draft,
   * restored with it). A pack whose rows came back from the server, from
   * another tab or device, or from a build older than the record holds its list
   * with no picks at all; the press then had nothing to replace and could only
   * ADD, so Recommendations applied over an Ultralight pack left two rows in
   * every layer (Merino Base Layer + Windshirt, Insulated Pants + UL Insulated
   * Pants, Trail Running Shoes + UL Storm Boots — the reported "duplicated
   * subcategories … we should have 1 source of truth", 2026-12-01).
   *
   * So the rows of the list the pack is LEAVING are derived from the engine for
   * `prevMode`, through the same ownership mapping this write uses: a pick that
   * is not on the new list is the previous list's row, whatever bookkeeping
   * survived. The pick record is still unioned in, because it also covers rows
   * written under conditions (a forecast) the engine no longer answers.
   */
  function _gpWriteStrategyList(mode, prevMode) {
    var built = null;
    try { built = _gpSheetLists[mode] || null; } catch (_) { built = null; }
    if (!built) built = _gpStrategyRows(mode);
    if (!built) return 0;
    var names = built.names;
    var ghostMeta = built.ghostMeta;
    var seenRow = {};
    for (var sn = 0; sn < names.length; sn++) seenRow[_normGearName(names[sn])] = true;
    // WHAT THE PREVIOUS LIST NAMED IS THE FIRST THING THIS PRESS REPLACES
    // (user direction 2026-12-01: "leave all the non recommended items as they
    // are, do not touch them, those are user's rows … replace the recommendation
    // rows with the new apply recommendations or ultralight suggestions and
    // place them unpacked"). The press used to unpack the WHOLE checklist and
    // then pack its own picks — the user's ticked rows came back unticked and
    // the new rows arrived already in the bag. `td_gear_pack_picks` is the
    // record of "this row came from an autofill" (a row packed by hand never
    // gets one), so it is exactly the set to clear.
    var replaced = [];
    var pushReplaced = function (name) {
      var n = _normGearName(name);
      if (!n || seenRow[n]) return;
      for (var ri = 0; ri < replaced.length; ri++) {
        if (_normGearName(replaced[ri]) === n) return;
      }
      replaced.push(name);
    };
    // A CHECKLIST ROW THE NEW LIST DOES NOT NAME IS A LEFTOVER, NOT AN EXTRA
    // (user report 2026-12-15: applying the 20-row list from Manual left their
    // Waist Black Sport Belt on the checklist as a 21st row). The previous list
    // may have been written by an older build or arrived without its pick
    // record, so the present rows answer for themselves: an UNPACKED row that
    // is not in the new list and is not the Hydration & Nutrition plan's is
    // replaced with the list. A row the user PACKED (ticked) is their decision
    // and stays exactly where it is.
    try {
      var curState = _getPackedState() || {};
      for (var ck in curState) {
        if (!Object.prototype.hasOwnProperty.call(curState, ck)) continue;
        if (curState[ck] === true) continue;          // the user's tick
        if (gearPackIsPlanRow(ck)) continue;          // the plan's own rows
        try { if (gearPackIsHydrationPlanName(ck)) continue; } catch (_) {}
        pushReplaced(ck);
      }
    } catch (_) {}
    try {
      var prevModeRows = (prevMode && prevMode !== mode && prevMode !== 'manual')
        ? _gpStrategyRows(prevMode)
        : null;
      if (prevModeRows) {
        for (var pr = 0; pr < prevModeRows.names.length; pr++) pushReplaced(prevModeRows.names[pr]);
      }
    } catch (_) {}
    try {
      var prevPicks = _getPackPicks() || {};
      for (var pk in prevPicks) {
        if (!Object.prototype.hasOwnProperty.call(prevPicks, pk)) continue;
        pushReplaced(pk);
      }
    } catch (_) {}
    var res = null;
    try {
      res = gearPackChecklistMutation('listApply', {
        names: names, replaced: replaced, ghostMeta: ghostMeta
      });
    } catch (_) { res = null; }
    return (res && res.count) || 0;
  }

  function _applyPackStrategy(slotEl, props, stratKey, added) {
    if (stratKey === 'manual') {
      // Manual: no persistence changes — just feedback + re-render. The title
      // names the mode, so it resolves the mode's own short label — the same
      // rule the other two toasts now follow (`audit:pack-mode-copy`'s static
      // half). EN text is unchanged.
      if (window.globalShowToast) {
        window.globalShowToast('\uD83D\uDD90\uFE0F ' + _tGp('widget.gearpack.strategyManual', 'Manual'),
          _tGp('widget.gearpack.toast.manualStrategyBody', 'Your closet only — pack items manually.'));
      }
      _capturePackSnapshot();
      mountGearPackWidget(slotEl, props);
      _refreshSideWidgets();
      _refreshEditModalForSlot(slotEl);
      return;
    }

    // Recommended and Ultralight are both list actions. Their rows and the
    // missing-row Pack CTA are the only writers; a strategy switch must not
    // turn a recommendation into a packed item behind the user's back.
    if (stratKey === 'recommended' || stratKey === 'ultralight') {
      // The toast title names the mode, so it resolves the mode's own SHORT label
      // (`strategyRecommended` / `strategyUltralight`, both locales) instead of
      // hardcoding the English word. The literal survived here long after the
      // menu was translated, which is what `audit:pack-mode-copy`'s static half
      // is for: a mode name is dictionary content, never a bare word. The EN
      // values are unchanged, so the copy a user reads is identical.
      var toastTitle = stratKey === 'recommended'
        ? '\u2728 ' + _tGp('widget.gearpack.strategyRecommended', 'Recommended')
        : '\uD83E\uDEB6 ' + _tGp('widget.gearpack.strategyUltralight', 'Ultralight');
      // THE TOAST STATES WHAT THE PRESS DID (2026-12-01). It used to say the
      // list was "listed — tick the rows you want to pack", which was true of a
      // mode switch and is false of a press that writes the rows: the pack now
      // holds them, so the sentence names the number it added. The old copy
      // stays for the press that writes nothing (no engine plan for this trip).
      var toastBody = added > 0
        ? (stratKey === 'recommended'
          ? _tGpFormat('widget.gearPack.strategyRecAdded',
            '{n} recommended rows added to your list \u2014 tick the ones you pack.', { n: String(added) })
          : _tGpFormat('widget.gearPack.strategyUlAdded',
            '{n} ultralight rows added to your list \u2014 tick the ones you pack.', { n: String(added) }))
        : (stratKey === 'recommended'
          ? _tGp('widget.gearPack.strategyRecListed',
            'Recommended gear listed \u2014 tick the rows you want to pack.')
          : _tGp('widget.gearPack.strategyUlListed',
            'Ultralight gear listed \u2014 tick the rows you want to pack.'));
      if (window.globalShowToast) window.globalShowToast(toastTitle, toastBody);
      _capturePackSnapshot();
      mountGearPackWidget(slotEl, props);
      // Refresh the weight card as well as the pack. Its progress card is
      // deliberately unchanged by a strategy switch, but it must re-read the
      // same checklist so the two cards cannot show stale packed counts.
      _refreshSideWidgets();
      // …and the modal's advice card, for the same reason: it is the surface
      // that states what THIS mode still asks for.
      _refreshEditModalForSlot(slotEl);
      return;
    }
  }

  /**
   * Resolve a dialog between the markup the CURRENT render just created (in the
   * card) and the node the module is tracking.
   *
   * While a dialog is OPEN it has been teleported to <body>; a re-render (every
   * pack mutation re-mounts the widget, and so does a td:hydration-changed
   * announcement) mints a fresh HIDDEN duplicate of its markup in the card. The
   * OPEN node is the live one: tracking the duplicate made the close path hide
   * the invisible copy and restore it, leaving the visible dialog stuck on
   * <body> with a dead ✕. A CLOSED (or detached) tracked dialog yields to the
   * fresh card markup, so a re-rendered card never serves a stale dialog.
   *
   * Note the OPEN branch keeps the tracked node AND its captured `…Home`: the
   * home is the card the dialog must return to, not the `<body>` it currently
   * sits in.
   */
  function _overlayStillOpen(tracked, inCard) {
    return !!(tracked && tracked !== inCard && tracked.isConnected !== false && tracked.hidden !== true);
  }

  function _findDriftOverlay(slotEl) {
    // Card first (closed state / fresh re-renders), body fallback (open state
    // after teleport). Refreshes _gpDriftOv so a re-rendered card never
    // serves a stale detached dialog.
    try {
      var inCard = slotEl.querySelector ? slotEl.querySelector('.gp-drift-overlay') : null;
      if (inCard) {
        if (_overlayStillOpen(_gpDriftOv, inCard)) return _gpDriftOv;
        _gpDriftOv = inCard;
        _gpDriftOvHome = inCard.parentNode || null;
        return inCard;
      }
    } catch (_) {}
    if (_gpDriftOv && _gpDriftOv.isConnected !== false) return _gpDriftOv;
    _gpDriftOv = null;
    return null;
  }

  function _findSummaryOverlay(slotEl) {
    // Card first (closed state / fresh re-renders), body fallback (open state
    // after teleport). Refreshes _gpSummaryOv so a re-rendered card never
    // serves a stale detached dialog.
    try {
      var inCard = slotEl.querySelector ? slotEl.querySelector('.gp-summary-overlay') : null;
      if (inCard) {
        if (_overlayStillOpen(_gpSummaryOv, inCard)) return _gpSummaryOv;
        _gpSummaryOv = inCard;
        _gpSummaryOvHome = inCard.parentNode || null;
        return inCard;
      }
    } catch (_) {}
    if (_gpSummaryOv && _gpSummaryOv.isConnected !== false) return _gpSummaryOv;
    _gpSummaryOv = null;
    return null;
  }

  function _findSwapOverlay(slotEl) {
    // Card first (closed state / fresh re-renders), body fallback (open state
    // after teleport). Refreshes _gpSwapOv so a re-rendered card never serves
    // a stale detached dialog.
    try {
      var inCard = slotEl.querySelector ? slotEl.querySelector('.gp-swap-overlay') : null;
      if (inCard) {
        if (_overlayStillOpen(_gpSwapOv, inCard)) return _gpSwapOv;
        _gpSwapOv = inCard;
        _gpSwapOvHome = inCard.parentNode || null;
        return inCard;
      }
    } catch (_) {}
    if (_gpSwapOv && _gpSwapOv.isConnected !== false) return _gpSwapOv;
    _gpSwapOv = null;
    return null;
  }

  function _openSwapDrawer(slotEl, item, filtered, wxCtx) {
    if (!item) return;
    _swapActiveItem = item;
    try { _swapTriggerEl = document.activeElement || null; } catch (_) { _swapTriggerEl = null; }
    var ov = _findSwapOverlay(slotEl);
    if (!ov) return;
    // True viewport modal: the .at-card backdrop-filter makes it a containing
    // block (fixed/absolute descendants can't escape the card), so teleport
    // the dialog to <body> while open and restore it on close.
    _gpSwapOvHome = ov.parentNode || null;
    try { if (ov.classList) ov.classList.add('gp-swap-overlay--modal'); } catch (_) {}
    if (typeof document !== 'undefined' && document.body && ov.parentNode !== document.body) {
      try { document.body.appendChild(ov); } catch (_) {}
    }
    // Modal means the page behind stops moving (shared lock, same class the
    // optimizer's always-modal drawer uses).
    try { if (window.GearSwapDialog && window.GearSwapDialog.lockScroll) window.GearSwapDialog.lockScroll(true); } catch (_) {}
    // Reset picker state per open (mockup parity).
    _gpQuery = '';
    _gpChipSub = true;
    _gpChipCat = true;
    _gpChipPacked = false;
    _gpChipActivity = false;
    _gpSort = 'weight';
    _gpSortAsc = true;
    _gpPicked = null;
    // Same grams reader as the candidates, so the ±delta is a real number even
    // when the pack row's weight arrived as a display string.
    _gpSourceWt = _gpGrams(item.weight);
    _gpSourceCat = (item && item.category) || '';
    // Resolve source sub the SAME way rows/popovers do: role-aware (_rowSub +
    // _roleCaption) so a neck gaiter resolves to Neck, not a stale stored "Head"
    // token. Keep _gpSourceSub as canonical token for filter/chip logic; render
    // translated display.
    var _canonSubs = [];
    try {
      var _tx = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
      if (_tx && typeof _tx.subs === 'function') _canonSubs = _tx.subs(_gpSourceCat) || [];
    } catch (_) { _canonSubs = []; }
    var _roleSub = null;
    try { _roleSub = _rowSub(item, !item || !!item._ghost || !!item._isMissing, _canonSubs); } catch (_) { _roleSub = null; }
    var _roleSubTxt = '';
    try { _roleSubTxt = _roleCaption(item, _layer(item), _roleSub) || ''; } catch (_) { _roleSubTxt = ''; }
    _gpSourceSub = _roleSubTxt || _subCaption(item) || ((item && item.subcategory) ? String(item.subcategory) : '');
    // A row the pack SYNTHESIZED (a recommendation, not a closet record) has no
    // subcategory, so the subcategory chip had nothing to match and stayed ON
    // while every candidate passed (user report 2026-11-24: "the filter by
    // subcategory doesn't work"). The closet owns the item's filing, so the
    // same item's closet record answers when the row cannot.
    if (!_gpSubTok(_gpSourceSub)) {
      try {
        var _closetAll = _getAllClosetItems() || [];
        var _srcKey = _normGearName((item && (item._name || item.name || item.item)) || '');
        for (var _ci = 0; _ci < _closetAll.length; _ci++) {
          var _cand = _closetAll[_ci];
          if (_cand && _normGearName(_cand.name || _cand.item || '') === _srcKey) {
            var _cRoleSub = null;
            try { _cRoleSub = _rowSub(_cand, false, _canonSubs); } catch (_) { _cRoleSub = null; }
            var _cRoleTxt = '';
            try { _cRoleTxt = _roleCaption(_cand, _layer(_cand), _cRoleSub) || ''; } catch (_) { _cRoleTxt = ''; }
            _gpSourceSub = _cRoleTxt || _subCaption(_cand) || String(_cand.subcategory || '');
            break;
          }
        }
      } catch (_) {}
    }
    // THE CHIP FILTERS BY THE CLOSET'S FILING, NOT BY THE ROLE CAPTION.
    // `_rowSub` / `_roleCaption` produce DISPLAY shelves ('Static', 'Gloves',
    // 'Active layer · Baselayer') that a stored subcategory token does not have
    // to share — and the same-subcategory chip compares bare tokens. With the
    // caption as the filter key, a source whose filing did not match hid EVERY
    // candidate: the drawer said "no alternatives" while the closet held exactly
    // the right swaps. The filing is what the closet files swaps by; the role
    // caption stays the display value. A source with no filing at all (a
    // recommendation row the closet does not own) filters nothing rather than
    // guessing.
    _gpSourceFiling = _subCaption(item);
    if (!_gpSubTok(_gpSourceFiling)) {
      try {
        var _filCloset = _getAllClosetItems() || [];
        var _filKey = _normGearName((item && (item._name || item.name || item.item)) || '');
        for (var _fk = 0; _fk < _filCloset.length; _fk++) {
          var _filRec = _filCloset[_fk];
          if (_filRec && _normGearName(_filRec.name || _filRec.item || '') === _filKey) {
            _gpSourceFiling = _subCaption(_filRec) || (_filRec.subcategory ? String(_filRec.subcategory) : '');
            break;
          }
        }
      } catch (_) { _gpSourceFiling = ''; }
    }
    // `tempMin` is the third spelling of the same fact (`nightTemp` /
    // `tempLow` are the others), and the ⚠ pill is driven by this value — so all
    // three resolve here rather than leaving the drawer cold-aware for two
    // callers and blind for the third.
    _gpTripMin = (wxCtx && (wxCtx.nightTemp || wxCtx.tempLow || wxCtx.tempMin) != null)
      ? parseFloat(wxCtx.nightTemp || wxCtx.tempLow || wxCtx.tempMin) : null;
    try {
      var curVal = ov.querySelector('[data-gp-cur-val]');
      if (curVal) curVal.textContent = item._displayName || item._name || item.name || '';
      var curIco = ov.querySelector('[data-gp-cur-ico]');
      // The current item's picture, resolved the same way as the candidate
      // rows and the pack's own rows (`_itemVisual`): photo first, glyph after.
      if (curIco) curIco.innerHTML = _itemVisual(item, _gpSourceCat, { cls: 'gp-cc-img' });
      var curMeta = ov.querySelector('[data-gp-cur-meta]');
      if (curMeta) {
        var _wtLabel = (item._estWeight ? '~' : '') + _fmtWt(_gpSourceWt);
        var _catLabelTxt = '';
        try { _catLabelTxt = _catLabel(_gpSourceCat) || _gpSourceCat || ''; } catch (_) { _catLabelTxt = _gpSourceCat || ''; }
        var _subLabelTxt = '';
        try { _subLabelTxt = _gpSourceSub ? _subDisplayLabel(_gpSourceSub) : ''; } catch (_) { _subLabelTxt = _gpSourceSub || ''; }
        curMeta.textContent = _wtLabel + ' \u00B7 ' + (_subLabelTxt || _catLabelTxt || _tGp('widget.gearpack.gear', 'Gear'));
      }
      var selVal = ov.querySelector('[data-gp-sel-val]');
      if (selVal) { selVal.textContent = '\u2014'; selVal.className = 'gp-cc-val ph'; }
      var selMeta = ov.querySelector('[data-gp-sel-meta]');
      if (selMeta) {
        var _pickText = 'Pick an item below\u2026';
        try {
          if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
            _pickText = window.globalT('widget.gearSwap.pickItem', window.globalT('widget.gearPack.selectItem', _pickText));
          }
        } catch (_) {}
        selMeta.textContent = _pickText;
      }
      var selIco = ov.querySelector('[data-gp-sel-ico]');
      if (selIco) selIco.textContent = '\uD83E\uDD14';
      var selCard = ov.querySelector('[data-gp-sel-card]');
      if (selCard) selCard.className = 'gp-cc';
      var badge = ov.querySelector('[data-gp-delta-badge]');
      if (badge) badge.className = 'gp-delta neutral';
      var deltaVal = ov.querySelector('[data-gp-delta-val]');
      if (deltaVal) deltaVal.textContent = '\u2014';
      var applyBtn = ov.querySelector('[data-gp-apply]');
      if (applyBtn) applyBtn.disabled = true;
      var ctxPill = ov.querySelector('[data-gp-context-pill]');
      if (ctxPill) {
        var cat = _gpSourceCat ? _gpSourceCat.toUpperCase() : 'GEAR';
        var sub = _gpSourceSub ? _gpSourceSub.toUpperCase() : '';
        var act = '';
        try {
          if (window.GearKit && typeof window.GearKit.actDisplay === 'function' && wxCtx && wxCtx.activity) {
            act = ' \u00B7 ' + String(window.GearKit.actDisplay(wxCtx.activity)).toUpperCase();
          }
        } catch (_) {}
        var _sameCat = 'SAME CATEGORY';
        try {
          if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
            _sameCat = window.globalT('widget.gearSwap.sameCategoryPill', window.globalT('widget.gearPack.sameCategory', _sameCat));
          }
        } catch (_) {}
        ctxPill.textContent = _sameCat + ' \u00B7 ' + cat + (sub ? ' \u00B7 ' + sub : '') + (_gpTripMin != null && !isNaN(_gpTripMin) ? ' \u00B7 ' + Math.round(_gpTripMin) + '\u00B0C' : '') + act;
      }
      var searchInp = ov.querySelector('[data-gp-search]');
      if (searchInp) searchInp.value = '';
      var clearBtn = ov.querySelector('[data-gp-clear]');
      if (clearBtn) clearBtn.hidden = true;
      var chipCat = ov.querySelector('[data-gp-chip-cat]');
      if (chipCat) {
        // The chip still reads ON when the ROW has a shelf to show (the closet's
        // filing, else the role caption the row prints) — that is the default
        // state the drawer opens in. What it FILTERS by is the filing alone: a
        // role caption the closet does not use must not narrow the list to
        // nothing (`_gpVisibleList`).
        var _hasSub = !!_gpSubTok(_gpSourceFiling || _gpSourceSub);
        chipCat.className = 'gp-chip' + (_hasSub ? ' on' : '');
        // The chip is a TOGGLE: `on` is paint, `aria-pressed` is the state a
        // screen reader can read. class-only meant the control announced nothing.
        if (chipCat.setAttribute) chipCat.setAttribute('aria-pressed', _hasSub ? 'true' : 'false');
        try { chipCat.hidden = !_hasSub; } catch (_) {}
        if (!_hasSub) { _gpChipCat = true; _gpChipSub = false; }
      }
      var chipPacked = ov.querySelector('[data-gp-chip-packed]');
      if (chipPacked) {
        chipPacked.className = 'gp-chip';
        if (chipPacked.setAttribute) chipPacked.setAttribute('aria-pressed', 'false');
      }
      var chipActivity = ov.querySelector('[data-gp-chip-activity]');
      if (chipActivity) {
        chipActivity.className = 'gp-chip' + (_gpChipActivity ? ' on' : '');
        if (chipActivity.setAttribute) chipActivity.setAttribute('aria-pressed', _gpChipActivity ? 'true' : 'false');
      }
      var sortBtns = ov.querySelectorAll ? ov.querySelectorAll('[data-gp-sort]') : [];
      for (var si = 0; si < sortBtns.length; si++) {
        var ind = sortBtns[si].querySelector ? sortBtns[si].querySelector('.gp-sort-ind') : null;
        if (ind) ind.textContent = (sortBtns[si].getAttribute('data-gp-sort') === _gpSort) ? (_gpSortAsc ? '\u2191' : '\u2193') : '\u21C5';
      }
    } catch (_) {}
    _renderSwapPicker(slotEl, ov, item, filtered, wxCtx);
    // THE LIGHTEST CANDIDATE IS THE DEFAULT ANSWER (user request: "remove this
    // button [Auto-Pick Lightest] and apply it automatically"). The press used to
    // be the only way to preselect, so the drawer opened with an empty
    // Selected-Alternative card and a disabled Replace. Picking is not applying:
    // Replace stays the deliberate second press, and any row can be chosen
    // instead. An empty list leaves the drawer unselected, exactly as before.
    try {
      var gpAutoPick = _gpLightest(_gpVisibleList(item, filtered, wxCtx));
      if (gpAutoPick) {
        _gpPicked = gpAutoPick;
        _gpUpdateSelected(slotEl, gpAutoPick, item._name || item.name || '', ov);
        _renderSwapPicker(slotEl, ov, item, filtered, wxCtx);
      }
    } catch (_) {}
    ov.hidden = false;
    try {
      var _swapTrapEl = ov.querySelector ? (ov.querySelector('.gp-swap-drawer') || ov) : ov;
      if (typeof window !== 'undefined' && typeof window.FocusTrap === 'function' && _swapTrapEl) {
        if (!_gpSwapFocusTrap) _gpSwapFocusTrap = new window.FocusTrap(_swapTrapEl);
        if (_gpSwapFocusTrap && !_gpSwapFocusTrap.isActive()) _gpSwapFocusTrap.activate();
      }
    } catch (_) {}
    // A11y: move focus into the dialog (search) for keyboard users.
    try {
      var sInp = ov.querySelector('[data-gp-search]');
      if (sInp && sInp.focus) sInp.focus();
      else {
        var closeBtn = ov.querySelector('[data-gp-swap-close]');
        if (closeBtn && closeBtn.focus) closeBtn.focus();
      }
    } catch (_) {}
  }

  function _closeSwapDrawer(slotEl) {
    try {
      if (_gpSwapFocusTrap && _gpSwapFocusTrap.isActive()) _gpSwapFocusTrap.deactivate();
    } catch (_) {}
    try {
      var ov = _findSwapOverlay(slotEl);
      if (ov) {
        ov.hidden = true;
        try { if (window.GearSwapDialog && window.GearSwapDialog.lockScroll) window.GearSwapDialog.lockScroll(false); } catch (_) {}
        try { if (ov.classList) ov.classList.remove('gp-swap-overlay--modal'); } catch (_) {}
        // Restore the dialog into the card so a later card re-render keeps
        // exactly one copy of the dialog markup.
        if (_gpSwapOvHome && ov.parentNode !== _gpSwapOvHome) {
          try { _gpSwapOvHome.appendChild(ov); } catch (_) {}
        }
      }
    } catch (_) {}
    if (_swapTriggerEl && _swapTriggerEl.focus) {
      try { _swapTriggerEl.focus(); } catch (_) {}
    }
    _swapTriggerEl = null;
    _swapActiveItem = null;
  }

  function _applySwap(slotEl, props, optBtn, seedItems) {
    var src = _swapActiveItem;
    if (!src) return;
    var newName = optBtn.getAttribute('data-gp-swap-name');
    var newCat = optBtn.getAttribute('data-gp-swap-cat') || src.category || 'Essentials';
    var newWt = Number(optBtn.getAttribute('data-gp-swap-wt') || 0);
    var isTempWarn = optBtn.getAttribute('data-gp-temp-warn') === '1';
    if (!newName) return;
    _swapPackRow(slotEl, props, src, newName, newCat, newWt, seedItems, isTempWarn);
  }

  /** THE SWAP ITSELF, one transition, whichever control asked for it.
   *
   *  The Gear Picker's Replace and the quick-add row's 🔄 Swap are the SAME
   *  edit: the picker only adds the act of choosing. Keeping the write here is
   *  what lets the quick-add row commit it directly — the row already names the
   *  candidate the user picked, so making them confirm it in a second dialog was
   *  asking the same question twice (user request 2026-12-10: "it should swap
   *  directly without showing the swap dialog").
   */
  function _swapPackRow(slotEl, props, src, newName, newCat, newWt, seedItems, isTempWarn) {
    if (!src || !newName) return;
    var srcName = src._name || src.name || '';
    try {
      // Checklist, plan list, ghost, worn and weight-override state are one
      // transition. Only the widget's drawer/close/remount/toast behavior
      // remains outside Core.
      gearPackChecklistMutation('swap', {
        sourceName: srcName, targetName: newName, category: newCat,
        weight: newWt, seedItems: seedItems,
        // The same seam the pill and the pack-time capture ask. Swap REPLACES
        // the row, so a worn-layer ghost it did not carry the choice across lost
        // it — the identical defect the pack path had, one transition over.
        wornLayer: _isWornLayer((src._layer && src._layer.cls) || '', srcName)
      });
    } catch (_) {}
    _closeSwapDrawer(slotEl);
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.toast.swapped','🔄 Swapped'), newName + ' (' + _fmtWt(newWt) + ')');
    if (isTempWarn && window.globalShowToast) {
      setTimeout(function () {
        window.globalShowToast(_tGp('widget.gearpack.toast.tempWarning','⚠ Temperature Warning'), _tGp('widget.gearpack.toast.tempWarningMsg','{name} is rated for warmer temps than the trip low.').replace('{name}', String(newName || '')));
      }, 500);
    }
    // Offer to sync the packed weight to the new item's CLOSET weight when a
    // stale pack override was in play (user review: swapping should not keep
    // the old override — the packed weight should match the closet).
    _offerSwapWeightSync(slotEl, props, newName, newWt);
    // Scroll to and glow the row that now carries the replacement (user request
    // 2026-12-13: "also scroll to that item in case the element is not visible in
    // the scroll view list"). Same seam as the add, so the two writes point the
    // reader at their row the same way — mock-safe: no rows → no-op.
    _flashPackRow(slotEl, newName, 'swap');
  }

  // Swap → closet weight sync (user review: "swap doesn't sync back").
  // When a packed item is swapped for a different closet item and a stale
  // weight override was in play for the replacement, offer to update the
  // packed weight to the new item's CLOSET weight instead of keeping the
  // old override. The swap already deleted the SOURCE's override above;
  // this catches the case where the replacement itself carried an override.
  function _offerSwapWeightSync(slotEl, props, newName, pickedWt) {
    if (!newName) return;
    var it = _findOwnedClosetItem(newName);
    if (!it) return;
    var closetWt = Number(it.weight || 0);
    if (closetWt <= 0) return;
    // The trigger is the OVERRIDE, not the picked weight: the picker already
    // uses the closet weight, but a stale pack override for the replacement's
    // name survives the swap and re-applies on the next mount — that's the
    // "old override" the swap would otherwise keep (user review). Only offer
    // when an override exists AND differs from the closet weight.
    var wOver = _getWeightOverrides();
    if (wOver[newName] == null) return; // no override in play → nothing to sync
    var overrideWt = Number(wOver[newName]) || 0;
    if (overrideWt === closetWt) return; // override matches the closet → in sync
    var doSync = function () {
      try {
        var wo = _getWeightOverrides();
        if (wo[newName] != null) { delete wo[newName]; _setWeightOverrides(wo); }
        // Also fix the packed row's weight so the re-render shows the closet
        // value (the override was what kept the old number alive).
        if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
          for (var i = 0; i < window.lastApiResult.totalList.length; i++) {
            var t = window.lastApiResult.totalList[i];
            if ((t.name || t.item || '') === newName) { t.weight = closetWt; break; }
          }
        }
      } catch (_) {}
      if (window.globalShowToast) {
        window.globalShowToast(_tGp('widget.gearpack.toast.weightSynced','⚖️ Weight synced'), _tGp('widget.gearpack.toast.weightSyncedMsg','{name} now uses its closet weight ({weight}).').replace('{name}', String(newName || '')).replace('{weight}', _fmtWt(closetWt)));
      }
      try { mountGearPackWidget(slotEl, props); } catch (_) {}
      _refreshSideWidgets();
    };
    if (typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _tGp('widget.gearpack.confirm.useClosetWeightTitle', 'Use closet weight?'),
        message: _tGp('widget.gearpack.confirm.useClosetWeightMsg', '{name} weighs {closetWeight} in your gear closet, but this pack kept an old override of {overrideWeight}. Update the packed weight to the closet weight?').replace('{name}', String(newName || '')).replace('{closetWeight}', _fmtWt(closetWt)).replace('{overrideWeight}', _fmtWt(overrideWt)),
        confirmLabel: _tGp('widget.gearpack.confirm.useClosetWeightBtn', 'Use closet weight'),
        cancelLabel: _tGp('widget.gearpack.confirm.keepOverrideBtn', 'Keep override'),
        type: 'primary',
        onConfirm: doSync
      });
    } else if (typeof window.globalShowConfirmDialog === 'function') {
      window.globalShowConfirmDialog(
        _tGp('widget.gearpack.confirm.useClosetWeightTitle', 'Use closet weight?'),
        _tGp('widget.gearpack.confirm.useClosetWeightMsg', '{name} weighs {closetWeight} in your gear closet, but this pack kept an old override of {overrideWeight}. Update the packed weight to the closet weight?').replace('{name}', String(newName || '')).replace('{closetWeight}', _fmtWt(closetWt)).replace('{overrideWeight}', _fmtWt(overrideWt)),
        _tGp('widget.gearpack.confirm.useClosetWeightBtn', 'Use closet weight'),
        _tGp('widget.gearpack.confirm.keepOverrideBtn', 'Keep override'),
        doSync
      );
    }
    // No dialog helper (test VM / pre-boot) → keep the override; the offer is
    // a UX nicety, never a blocker.
  }

  /**
   * The inputs a removal was made under — closet coverage + the conditions the
   * recommendation reads.
   *
   * A pack row exists because of a closet and a forecast, and the ✕ that removed
   * it was a statement about THAT list. Re-planning the trip (a closet edit, a
   * new forecast) makes a new list, and a row removed from the old one must not
   * silently narrow it — the reported "4 items with an empty closet" was sixteen
   * rows removed under a closet that no longer exists (see
   * `gearPackSyncPackExclusions` in GearPackCore).
   */
  function _gpPackExclusionBasis(draft, wxCtx) {
    // THE SCAN'S OWN UNIVERSE (`_getGearItems`: the trip's items + the closet),
    // not just the closet — the gap scan is fed exactly this list, so a row the
    // engine no longer has in front of it is a row that came from another basis.
    var names = [];
    try {
      var universe = _getGearItems() || [];
      for (var i = 0; i < universe.length; i++) {
        var it = universe[i] || {};
        var k = _normGearName(it.name || it.item || it._name || '');
        if (k) names.push(k);
      }
    } catch (_) { /* no universe read — the conditions below still state the basis */ }
    names.sort();
    var d = draft || {};
    var w = wxCtx || {};
    return [names.join(','), d.tempLow, d.tempHigh, d.activity, d.nights, d.durationDays,
      w.tempLow, w.tempHigh, w.rain, w.windKmh];
  }

  /** Is this row one the user removed from THIS trip? (`td_gear_pack_excluded`) */
  function _gpIsPackExcluded(name) {
    try {
      var key = _normGearName(name);
      if (!key) return false;
      return !!_getPackExcluded()[key];
    } catch (_) { return false; }
  }

  /** The SECTION a row is drawn in — category + subcategory (`Clothing::Shoes`).
   *  The Remove press records it so the gap scan does not refill the subcategory
   *  the user just emptied with a different row (user direction 2026-12-15). */
  function _gpSectionKey(row) {
    if (!row) return '';
    try {
      var cat = _catOfItem(row);
      if (!cat) return '';
      var tx = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
      var subs = (tx && typeof tx.subs === 'function') ? (tx.subs(cat) || []) : [];
      var sub = _rowSub(row, false, subs) || '';
      return sub ? (cat + '::' + sub) : '';
    } catch (_) { return ''; }
  }

  /** Has the user removed this row's SECTION from this trip? */
  function _gpIsSectionExcluded(row) {
    try {
      var sec = _gpSectionKey(row);
      if (!sec) return false;
      return _getPackExcluded()['@sec:' + sec] === true;
    } catch (_) { return false; }
  }

  /** WHY this row is not shown: 'name' (this row removed), 'section' (its
   *  subcategory removed), or '' (not removed). ONE predicate for the list and
   *  the "removed" statement so the two cannot disagree about the same row. */
  function _gpExcludedReason(row) {
    if (!row) return '';
    var match = row._closetMatch;
    // EVERY NAME THE ROW ANSWERS TO. The Remove press records the name the row
    // was DRAWN from (`data-gp-missing`, i.e. `_name`), while a display name
    // (`name`) can be a localized spelling of the same row — checking one
    // field only would let the exact row the user removed come back.
    var names = [row.name, row._name, match && match.name, match && match.item];
    for (var n = 0; n < names.length; n++) {
      if (names[n] && _gpIsPackExcluded(names[n])) return 'name';
    }
    // A ROW OF A SECTION THE USER REMOVED IS NOT RE-OFFERED UNDER ANOTHER NAME
    // (user direction 2026-12-15: removing a mandatory row made the gap scan
    // fill the same subcategory again automatically). Autofill clears the
    // record, so the recommendations come back only when the user asks.
    if (_gpIsSectionExcluded(row)) return 'section';
    return '';
  }

  /**
   * The rows this TRIP has removed, taken out of a recommendation list.
   *
   * The engine re-derives its gap-fill rows on every paint (`_detectMissingMandatory`),
   * so the removal record has to be applied where a list is HANDED TO THE
   * RENDERER — filtering one build only lets the ✨ row come back on the next
   * one, which is what read as "Remove does nothing" (user report 2026-11-30:
   * "I cannot remove this … allow me to remove recommendations").
   */
  /**
   * The rows of `list` this TRIP has removed (`td_gear_pack_excluded`).
   *
   * `_gpDropExcluded` takes them out of the drawn list; this answers WHICH ones,
   * so the section they belong to can state the decision instead of showing an
   * empty "✚ Bottoms" chip as though the trip required nothing there (user
   * report 2026-12-10: an overnight at 0 °C showed the Sleep bag, pad, top and
   * accessories beside an EMPTY Bottoms section — the sleep bottom had been
   * removed on an earlier paint, and nothing said so).
   */
  function _gpExcludedRows(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (_gpExcludedReason(list[i])) out.push(list[i]);
    }
    return out;
  }

  function _gpDropExcluded(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (_gpExcludedReason(list[i])) continue;
      out.push(list[i]);
    }
    return out;
  }

  /** Decode the handful of entities `_esc` writes, so a removed name and the
   *  checklist's own spelling are the same key. */
  function _gpUnescAttr(value) {
    return String(value || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  /**
   * The names of the pack rows a surface is drawing RIGHT NOW.
   *
   * `data-gp-item` is the row's published identity — the same attribute the
   * remove/hover code reads — so the CARD is asked, not the checklist: after an
   * autofill the list is what the user calls "the added rows", and the checklist
   * may not name every one of them. A host with no real DOM (the Node harness, a
   * partial boot) answers from the markup it just painted.
   */
  function _gpDrawnRowNames(slotEl) {
    var out = [];
    var seen = {};
    var push = function (raw) {
      var name = _gpUnescAttr(raw);
      var key = _normGearName(name);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(name);
    };
    try {
      var nodes = (slotEl && typeof slotEl.querySelectorAll === 'function')
        ? slotEl.querySelectorAll('[data-gp-item]') : [];
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (node && typeof node.getAttribute === 'function') push(node.getAttribute('data-gp-item'));
      }
    } catch (_) { out = []; seen = {}; }
    if (!out.length) {
      try {
        var html = String((slotEl && slotEl.innerHTML) || '');
        var re = /data-gp-item="([^"]+)"/g;
        var m = re.exec(html);
        while (m) { push(m[1]); m = re.exec(html); }
      } catch (_) { /* no markup → nothing to remove */ }
    }
    return out;
  }

  /**
   * The names of the rows the Hydration & Nutrition PLAN owns on this surface.
   *
   * Those rows are not this pack's to delete (user instruction 2026-11-30, over
   * the plan block: "leave alone as this is sync with the hydration nutrition,
   * only unpack it if reset but that is, do not remove items here"). A
   * Remove-all unpacks them and leaves them on the list. Both markers the
   * renderer draws travel on the row's own tag — `data-gp-derived-hydration` for
   * the engine's rows, `data-gp-plan-meal` for the plan's meals — so the answer
   * is read from the markup the reader sees, and the plan's own authorship list
   * backs it up for a row whose marker an older build did not write.
   */
  function _gpPlanRowNames(slotEl) {
    var out = [];
    var seen = {};
    var push = function (raw) {
      var name = _gpUnescAttr(raw);
      var key = _normGearName(name);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(name);
    };
    try {
      var nodes = (slotEl && typeof slotEl.querySelectorAll === 'function')
        ? slotEl.querySelectorAll('[data-gp-derived-hydration], [data-gp-plan-meal]') : [];
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (node && typeof node.getAttribute === 'function') push(node.getAttribute('data-gp-item'));
      }
    } catch (_) { out = []; seen = {}; }
    if (!out.length) {
      try {
        var html = String((slotEl && slotEl.innerHTML) || '');
        var re = /data-gp-item="([^"]+)"[^>]*data-gp-(?:derived-hydration|plan-meal)="1"/g;
        var m = re.exec(html);
        while (m) { push(m[1]); m = re.exec(html); }
      } catch (_) { /* no markup → no plan rows to protect */ }
    }
    try {
      var authored = gearPackPlanRowNames() || [];
      for (var a = 0; a < authored.length; a++) push(authored[a]);
    } catch (_) { /* a build without the authorship list still protects the marked rows */ }
    return out;
  }

  function _deleteItemFromPack(slotEl, props, name) {
    if (!name) return;
    var doDelete = function () {
      // ── CAPTURE, THEN REMOVE ─────────────────────────────────────────────
      // `remove` takes the checklist entry, the plan row, the ghost payload and
      // the row's Counts-As / used decisions with it. The Undo on the toast is a
      // RECOVERY, so it replays exactly what this press is about to take: the
      // tick state (an unticked row must not come back ticked), the placeholder
      // authorship (a ghost is "packed and not in the closet", with its tier in
      // its payload) and the two per-row choices.
      var wasPacked = false;
      var ghost = null;
      var row = null;
      var countsAs = null;
      var usedVal;
      try {
        var state = _getPackedState() || {};
        wasPacked = _packedKeyHas(_packedKeySet(state), name);
      } catch (_) { wasPacked = false; }
      try {
        var ghosts = _getGhostPacked() || {};
        var ghostKey = _checklistKeyFor(ghosts, name);
        ghost = ghostKey ? ghosts[ghostKey] : null;
      } catch (_) { ghost = null; }
      try {
        var list = _getGearItems() || [];
        for (var li = 0; li < list.length; li++) {
          var ln = list[li] && (list[li].name || list[li].item || list[li]._name);
          if (ln && _normGearName(ln) === _normGearName(name)) { row = list[li]; break; }
        }
      } catch (_) { row = null; }
      try { countsAs = _rowCountsAs(name, row); } catch (_) { countsAs = null; }
      try {
        var usedMap = _getUsedState() || {};
        var usedKey = _checklistKeyFor(usedMap, name);
        usedVal = usedKey ? usedMap[usedKey] : undefined;
      } catch (_) { usedVal = undefined; }

      // The SECTION this row answers — recorded with the removal so the gap scan
      // does not refill a mandatory subcategory automatically (user direction
      // 2026-12-15: recommendations come from Autofill or trip creation only).
      var rowSection = '';
      try {
        rowSection = _gpSectionKey(row || ghost || {
          name: name,
          category: (ghost && ghost.cat) || '',
          subcategory: (ghost && ghost.sub) || ''
        });
      } catch (_) { rowSection = ''; }
      try {
        gearPackChecklistMutation('remove', { name: name });
      } catch (_) {}
      // …AND A RECOMMENDED ROW STAYS REMOVED (user report 2026-11-30: "I cannot
      // remove this … allow me to remove recommendations"). The checklist entry
      // is only half the removal: a NOT-IN-CLOSET row has none, so the engine
      // re-offers it on every paint unless the press also records the trip's
      // decision. `gearPackChecklistMutation('remove')` does this for rows it
      // owns; stating it here makes the press true for a row the checklist
      // never held, on every pack surface.
      try { _excludePackRow(name, { section: rowSection }); } catch (_) {}
      mountGearPackWidget(slotEl, props);
      _refreshSideWidgets();

      var undoRemove = function () {
        // Undo is the removal's exact inverse, exclusion included.
        try { _includePackRow(name, { section: rowSection }); } catch (_) {}
        try {
          gearPackChecklistMutation('add', {
            name: name,
            category: (ghost && ghost.cat) || (row && _catOfItem(row)) || '',
            sub: (ghost && ghost.sub) || (row && _subCaption(row)) || '',
            weight: (ghost && ghost.wt) || (row && (row.weight || row.wt)) || 0,
            // The row's OWN tick, not "packed": membership is the user's list,
            // the tick is the bag, and a removal that returns ticked would put
            // the item back in the pack behind their back.
            unpacked: !wasPacked,
            // A placeholder comes back a placeholder, with the tier it carried.
            ghost: !!ghost,
            must: !!(ghost && ghost.must),
            rec: !!(ghost && ghost.rec)
          });
        } catch (_) {}
        try { if (countsAs) _setCountsAs(name, countsAs); } catch (_) {}
        try { if (usedVal !== undefined) _setUsedState(name, usedVal); } catch (_) {}
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
      };

      if (window.globalShowToast) {
        window.globalShowToast(
          _tGp('widget.gearPack.toast.removed', '\u2715 Removed'),
          {
            variant: 'info',
            message: _tGpFormat('widget.gearPack.toast.removedBody',
              'Removed {name} from this trip\u2019s checklist.', { name: name }),
            // Long enough to notice and reach, short enough to clear itself: the
            // ✕ dismisses it, and the Undo press takes it away immediately.
            duration: 8000,
            action: {
              label: _tGp('widget.gearPack.toast.undo', '\u21BA Undo'),
              ariaLabel: _tGpFormat('widget.gearPack.toast.undoAria',
                'Undo removing {name} from this trip\u2019s checklist', { name: name }),
              onPress: undoRemove
            }
          }
        );
      }
    };

    // NO CONFIRMATION (user request: "in the gear checklist we don't need to
    // confirm 'remove' because we only remove it from the checklist"). This
    // press takes a row off THIS trip's list; it never deletes the item from
    // the closet, so there is nothing destructive to confirm — and the dialog
    // sat between the user and an action they had already stated.
    doDelete();
  }

  // V3 parity: mobile sticky summary bar (body-level so it survives the
  // widget's wholesale innerHTML re-renders; cleaned up on unmount).
  function _ensureMobileBar(slotEl) {
    if (typeof document === 'undefined' || !document.body) return null;
    if (_mobileBarEl && _mobileBarEl.parentNode && _mobileBarOwner === slotEl) return _mobileBarEl;
    // A bar exists but belongs to another mounted slot (dashboard + AT can
    // coexist): last mount wins — replace it rather than stacking duplicates.
    _removeMobileBar(slotEl);
    try {
      _mobileBarEl = document.createElement('div');
      _mobileBarEl.className = 'gp-mobile-summary';
      _mobileBarEl.setAttribute('data-gp-mobile-summary', '1');
      document.body.appendChild(_mobileBarEl);
      _mobileBarOwner = slotEl;
    } catch (_) { _mobileBarEl = null; _mobileBarOwner = null; }
    return _mobileBarEl;
  }

  function _removeMobileBar(slotEl) {
    // Ownership guard: only tear down the bar this slot created, so an
    // unrelated widget's unmount can't kill a sibling slot's summary bar.
    if (slotEl && _mobileBarOwner && _mobileBarOwner !== slotEl) return;
    if (_mobileBarEl && _mobileBarEl.parentNode) {
      try { _mobileBarEl.parentNode.removeChild(_mobileBarEl); } catch (_) {}
    }
    _mobileBarEl = null;
    _mobileBarOwner = null;
    _mobileBarSlot = null;
  }

  function _updateMobileBar(packedCount, totalItems, carryWt, slotEl) {
    if (typeof document === 'undefined') return;
    _mobileBarSlot = slotEl || _mobileBarSlot;
    var bar = _ensureMobileBar(slotEl);
    if (!bar) return;
    var bpw = carryWt > 0 ? (carryWt / 1000).toFixed(1) + ' kg' : '--';
    try {
      bar.innerHTML = '<span class="gp-mss-left">' +
        '<span class="gp-mss-bpw">&#127754; ' + bpw + ' BPW</span>' +
        '<span class="gp-mss-packed">' + (totalItems > 0
          ? packedCount + '/' + totalItems + ' ' + _tGp('widget.gearpack.packedLabel', 'Packed')
          : _tGp('widget.gearWeight.emptyChecklist', 'No items in your checklist yet')) + '</span>' +
        '</span>' +
        '<button type="button" class="gp-mss-btn" data-gp-mss-top>' + _tGp('widget.gearpack.mobileBar.up', 'Up') + ' &#8593;</button>';
      var btn = bar.querySelector('[data-gp-mss-top]');
      if (btn) btn.addEventListener('click', function () {
        var slot = _mobileBarSlot;
        if (slot && slot.scrollIntoView) { try { slot.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { slot.scrollIntoView(); } }
        else if (window.scrollTo) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { window.scrollTo(0, 0); } }
      });
    } catch (_) {}
  }

  // ── Mount ────────────────────────────────────────────────────────────

  // ── Inline weight picker (V3 parity) ────────────────────────────────
  var _weightActiveName = null;
  var _weightTriggerEl = null;
  var _weightPickerApi = null;
  // The props of the mount that opened the picker. The dialog is teleported out
  // of the card, so its own controls (not the card's delegated handler) do the
  // commit — and they have no closure over `props`.
  var _weightPickerProps = null;
  // Which SURFACE owns the open picker (one modal at a time, but the module
  // ref must not be released by an unrelated slot unmounting).
  var _weightPickerSlot = null;

  // The picker's DOM ids come from a prefix baked into the HTML at mount
  // time and reused at open/close, so every widget instance (AT slot +
  // secondary slot) owns distinct ids. Test VMs never load TripWeightPicker,
  // so _weightPickerBodyHtml falls back to the bespoke slider markup.
  function _weightPickerPrefix(slotEl) {
    return 'gpw' + (slotEl && slotEl.id ? '-' + String(slotEl.id).replace(/[^a-zA-Z0-9_-]/g, '') : 'main');
  }

  function _weightPickerBodyHtml(slotEl) {
    var prefix = _weightPickerPrefix(slotEl);
    if (typeof window !== 'undefined' && typeof window.globalGetTripWeightPickerHtml === 'function') {
      try {
        var h = window.globalGetTripWeightPickerHtml({
          prefix: prefix,
          unitSystem: 'g',
          value: 0,
          min: 0,
          max: 5000,
          hideLabel: true,
          showTicks: true,
          hideFooter: false,
          hidePresets: true
        });
        // Canonical picker only (user request: "gp-weight shows a weight
        // dialog but I don't think it is our canonical weight picker"): the
        // shared TripWeightPicker already renders its own readout, steppers,
        // slider and Cancel/Confirm footer — previously we prefixed extra
        // bespoke stepper + numeric-input rows, which made the dialog look
        // like a foreign widget. Its own footer is wired via
        // globalInitTripWeightPicker (onCancel/onConfirm), so no extra
        // data-gp-weight-* controls are needed.
        if (h) return h;
      } catch (_) {}
    }
    // Bespoke fallback (test VMs / pre-boot): same slider + steppers + num
    // contract, wired through data-gp-weight-* selectors.
    return '<div class="gwp-display"><span class="gwp-value" data-gp-weight-val>0 g</span></div>' +
      '<div class="gwp-row">' +
        '<button type="button" class="gwp-step" data-gp-weight-step="-10" aria-label="' + _esc(_tGp('widget.gearpack.weight.decrease10', 'Decrease 10 grams')) + '">-10</button>' +
        '<input type="range" class="gwp-slider" data-gp-weight-slider min="0" max="3000" step="10" aria-label="' + _esc(_tGp('widget.gearpack.weight.itemWeight', 'Item weight')) + '">' +
        '<button type="button" class="gwp-step" data-gp-weight-step="10" aria-label="' + _esc(_tGp('widget.gearpack.weight.increase10', 'Increase 10 grams')) + '">+10</button>' +
      '</div>' +
      '<div class="gwp-num-wrap"><input type="number" class="gwp-num" data-gp-weight-num min="0" max="50000" step="1" inputmode="numeric" aria-label="' + _esc(_tGp('widget.gearpack.weight.itemWeightGrams', 'Item weight in grams')) + '"><span class="gwp-num-unit">g</span></div>' +
      '<div class="gwp-footer">' +
        '<button type="button" class="gwp-btn gwp-cancel" data-gp-weight-cancel>' + _esc(_tGp('common.cancel', 'Cancel')) + '</button>' +
        '<button type="button" class="gwp-btn gwp-confirm" data-gp-weight-confirm>' + _esc(_tGp('panel.common.confirm', 'Confirm')) + '</button>' +
      '</div>';
  }

  // The picker's overlay is a CHILD of the card until it opens, then it is
  // teleported to <body> (see `_openWeightPicker`). ONE resolver, so every read
  // finds it in either position instead of several `slotEl.querySelector`
  // calls that quietly return null while the dialog is open.
  var _gpWeightOv = null;
  var _gpWeightOvHome = null;
  function _weightOverlayEl(slotEl) {
    // Only THIS surface's teleported node is a hit. Two pack surfaces can be
    // mounted at once (the dashboard card and the Active Trip pack), and the
    // module-scoped ref used to answer for either one — opening the picker on
    // the second surface drove the first one's dialog.
    if (_gpWeightOv && _weightPickerSlot === slotEl) return _gpWeightOv;
    try { return (slotEl && slotEl.querySelector) ? slotEl.querySelector('[data-gp-weight-overlay]') : null; } catch (_) { return null; }
  }

  function _setWeightPopoverValue(slotEl, grams) {
    var ov = _weightOverlayEl(slotEl);
    if (!ov) return;
    var v = Math.max(0, Math.round(grams) || 0);
    var slider = ov.querySelector ? ov.querySelector('[data-gp-weight-slider]') : null;
    var num = ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    var val = ov.querySelector ? ov.querySelector('[data-gp-weight-val]') : null;
    if (slider) slider.value = Math.min(3000, v);
    if (num) num.value = v;
     if (val) val.textContent = v >= 1000 ? (v/1000).toFixed(2) + ' kg' : v + ' g';
     if (_weightPickerApi && typeof _weightPickerApi.setValue === 'function') {
       try { _weightPickerApi.setValue(v); } catch (_) {}
     }
  }

// Focus WITHOUT scrolling. The weight picker is a `position:absolute`
  // overlay INSIDE the card, so its slider lives inside the scrollable
  // checklist: calling focus() makes the browser scroll that ancestor to bring
  // the input into view, which threw the list out from under the user every
  // time the picker opened (user report: "when we show the picker dialog, the
  // gear checklist scroll jumps up").
  //
  // `preventScroll` is the precise fix; the scrollTop/scrollLeft bookkeeping is
  // the fallback for engines that ignore the option (and it is what keeps the
  // behaviour measurable in tests, whose mock focus() takes no options).
  function _focusNoScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    var saved = [];
    try {
      for (var p = el.parentElement; p; p = p.parentElement) {
        if (p.scrollTop || p.scrollLeft) saved.push({ el: p, top: p.scrollTop, left: p.scrollLeft });
      }
    } catch (_) { /* a stub element has no parent chain */ }
    try { el.focus({ preventScroll: true }); }
    catch (_) { try { el.focus(); } catch (_) {} }
    for (var i = 0; i < saved.length; i++) {
      try {
        if (saved[i].el.scrollTop !== saved[i].top) saved[i].el.scrollTop = saved[i].top;
        if (saved[i].el.scrollLeft !== saved[i].left) saved[i].el.scrollLeft = saved[i].left;
      } catch (_) { /* a stub may not accept the write */ }
    }
  }

  function _openWeightPicker(slotEl, props, name, grams) {
    // One picker at a time: a dialog left open on the OTHER pack surface is
    // closed before this one opens, so its teleported node cannot outlive the
    // ref and the module state always describes the dialog on screen.
    if (_gpWeightOv && _weightPickerSlot && _weightPickerSlot !== slotEl) {
      _closeWeightPicker(_weightPickerSlot);
    }
    var ov = _weightOverlayEl(slotEl);
    if (!ov) return;
    _weightActiveName = name;
    _weightPickerSlot = slotEl;
    _weightPickerProps = props || null;
    try { _weightTriggerEl = document.activeElement || null; } catch (_) { _weightTriggerEl = null; }
    _setWeightPopoverValue(slotEl, grams);
    ov.hidden = false;
    // A VIEWPORT DIALOG, not an absolutely-positioned child. `inset:0` resolves
    // against the nearest POSITIONED ancestor, and inside the pack card that is
    // the scrolling canvas — so the dialog was painted wherever that ancestor
    // happened to be, far from the row whose weight was pressed (user report:
    // "the popover shows way offscreen"). The swap/summary/drift overlays in
    // this same card already teleport to <body> with `position:fixed` for
    // exactly this reason, so the picker joins them.
    _gpWeightOv = ov;
    _gpWeightOvHome = ov.parentNode || null;
    try { if (ov.classList) ov.classList.add('gp-weight-overlay--modal'); } catch (_) {}
    try {
      if (typeof document !== 'undefined' && document.body && ov.parentNode !== document.body) {
        document.body.appendChild(ov);
      }
    } catch (_) { /* a sandbox without a body keeps the in-card position */ }
    // Once teleported, the card's delegated handler no longer sees this subtree,
    // so the dialog binds its own controls — the same rule the summary overlay
    // follows (a node that travels cannot rely on the ancestor's listeners).
    if (typeof document !== 'undefined' && document.body && ov.parentNode === document.body) {
      _bindWeightOverlay(slotEl, ov);
    }
    // Metric-pill editor (user request): direct typing is primary.
    // Clear any stale canonical picker instance from older renders.
    if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') {
      try { _weightPickerApi.destroy(); } catch (_) {}
    }
    _weightPickerApi = null;
    var num = ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    if (num) _focusNoScroll(num);
  }

  /* The dialog's own controls, bound when it is teleported out of the card.
   *
   * A node that travels cannot rely on the card's delegated listener: after
   * `document.body.appendChild`, a press inside the picker never bubbles to the
   * card, so every control in it would be inert. The summary overlay follows the
   * same rule in this file. Bound once per overlay, and the card's handler stays
   * in charge whenever the picker is still in place (tests, a sandbox with no
   * body). */
  function _bindWeightOverlay(slotEl, ov) {
    if (!ov || typeof ov.addEventListener !== 'function' || ov.__gpWeightWired) return;
    ov.__gpWeightWired = true;
    ov.addEventListener('click', function (e) {
      var t = e && e.target;
      if (!t || typeof t.closest !== 'function') return;
      if (e.stopPropagation) e.stopPropagation();
      if (t.closest('[data-gp-weight-step]')) {
        var el = t.closest('[data-gp-weight-step]');
        _weightNudge(slotEl, Number(el.getAttribute ? el.getAttribute('data-gp-weight-step') : 0));
        return;
      }
      if (t.closest('[data-gp-weight-cancel]')) { _closeWeightPicker(slotEl); return; }
      if (t.closest('[data-gp-weight-confirm]')) { _weightConfirmOpen(slotEl); return; }
      // Backdrop: anything inside the overlay but outside the popover card.
      if (!t.closest('.gp-weight-popover')) _closeWeightPicker(slotEl);
    });
    var slider = ov.querySelector ? ov.querySelector('[data-gp-weight-slider]') : null;
    if (slider && slider.addEventListener) {
      slider.addEventListener('input', function () { _setWeightPopoverValue(slotEl, parseInt(slider.value, 10)); });
    }
    var numIn = ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    if (numIn && numIn.addEventListener && numIn !== slider) {
      numIn.addEventListener('input', function () { _setWeightPopoverValue(slotEl, parseInt(numIn.value, 10)); });
    }
  }

  /** The −10/+10 steppers, whichever position the dialog is in. */
  function _weightNudge(slotEl, delta) {
    var ov = _weightOverlayEl(slotEl);
    var num = ov && ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    if (!num) return;
    _setWeightPopoverValue(slotEl, (parseInt(num.value, 10) || 0) + (Number(delta) || 0));
  }

  /** Confirm: persist the typed weight through the ONE commit helper. */
  function _weightConfirmOpen(slotEl) {
    var ov = _weightOverlayEl(slotEl);
    var num = ov && ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    var grams = parseInt(num ? num.value : '0', 10) || 0;
    _commitWeightOverride(slotEl, _weightPickerProps || {}, _weightActiveName, grams);
  }

  function _closeWeightPicker(slotEl) {
    var ov = _weightOverlayEl(slotEl);
    if (ov) {
      ov.hidden = true;
      try { if (ov.classList) ov.classList.remove('gp-weight-overlay--modal'); } catch (_) {}
      // Back into the card it belongs to — unless that card re-rendered while the
      // dialog was open, in which case its home is detached and restoring the
      // node would add a SECOND picker to the new markup.
      var home = _gpWeightOvHome;
      if (home && ov.parentNode !== home) {
        try {
          if (home.isConnected === false) { if (ov.remove) ov.remove(); }
          else home.appendChild(ov);
        } catch (_) { /* a mock slot without DOM methods keeps it where it is */ }
      }
    }
    _gpWeightOv = null;
    _gpWeightOvHome = null;
    if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') {
      try { _weightPickerApi.destroy(); } catch (_) {}
    }
    _weightPickerApi = null;
    _weightPickerSlot = null;
    _weightActiveName = null;
    _weightPickerProps = null;
    if (_weightTriggerEl && _weightTriggerEl.focus) { try { _weightTriggerEl.focus(); } catch (_) {} }
    _weightTriggerEl = null;
  }

  // v2 gate: the trip-specific status card is
  // the ACTIVE TRIP surface's own design, so the SLOT is the whole condition
  // — #slot-gearpack-at exists only in the Active Trip view (the dashboard
  // gear card is #slot-gearpack; the inspector's is at-insp-gear-pack-body),
  // and everything else keeps the v1 metric tiles + category chips.
  //
  // The trip PHASE is deliberately NOT part of this. The first version also
  // required confirmState.tripState === 'active', which made the card
  // practically unreachable: the AT mounts its canvas widgets before
  // globalDeployMission() writes 'active', so during briefing and at the gear
  // step itself the user only ever got v1 (user report: "it shows the
  // dashboard version of the widget"). It also contradicted the mockup's own
  // headline state — "REQUIRED items still need to go in the bag" is advice
  // for BEFORE leaving, and the day-trip/missing states are planning states.
  // ── THE ROWS THE CHECKLIST BODY DREW ────────────────────────────────────
  // The plan/closet list PLUS the rows the mount PUBLISHED while rendering it:
  // the NOT-IN-CLOSET gap-fill recommendations and the HydrationScenario-derived
  // rows (Water Carry / Food Rations / Electrolyte Tabs). Those two families are
  // rows of the pack — they render, they are tickable, and the "n of m packed"
  // pair counts them — but they live in neither `lastApiResult.totalList` nor the
  // closet, so every surface that iterated `_getGearItems()` described a smaller
  // pack than the list above it (user: "auto elements arent showing in the summary
  // or dead weight").
  //
  // The NAMES go to GearPackCore for the counters (`_setRenderedExtraRows`); these
  // keep the row OBJECTS, because the surfaces that LIST or WEIGH them need the
  // category, taxonomy and weight the counters never ask for. It is module-scoped
  // on purpose: the dead-weight audit and the summary card are mounted from other
  // entry points long after the list that described them. Deduped on the
  // NORMALIZED name, so an extra already in the base list is never listed twice.
  var _gpDrawnExtraRows = [];
  function _publishDrawnExtras(rows) {
    _gpDrawnExtraRows = (rows || []).slice();
    _setRenderedExtraRows(_gpDrawnExtraRows);
  }
  function _gpDrawRows(base) {
    var out = Array.isArray(base) ? base.slice() : [];
    var seen = {};
    for (var i = 0; i < out.length; i++) {
      var it = out[i] || {};
      var k = _normGearName(it.name || it.item || it._name || '');
      if (k) seen[k] = true;
    }
    for (var e = 0; e < _gpDrawnExtraRows.length; e++) {
      var row = _gpDrawnExtraRows[e];
      if (!row) continue;
      var n = (typeof row === 'string') ? row : (row.name || row.item || row._name || '');
      if (typeof n !== 'string' || !n) continue;
      var rk = _normGearName(n);
      if (!rk || seen[rk]) continue;
      seen[rk] = true;
      out.push(row);
    }
    return out;
  }

  /* The rows that ARE the pack: closet ∪ trip ∪ packed placeholders, with the
   * inline weight overrides already applied.
   *
   * Two surfaces build this list and they used to disagree. The checklist merged
   * the ghosts (`_mergeGhostRows`) and the Base Pack Weight card did not — it
   * weighed `lastApiResult.totalList`, which by definition holds no placeholder
   * — so a pack made of packed placeholders drew twelve ticked rows in the list
   * and weighed none of them: "0 g of the 4.5 kg UL target" sitting directly
   * above "12 packed items not in your gear closet yet", with the advice
   * explaining the zero as "Only worn / consumable gear packed" (user report:
   * "but I did add carry elements"). ONE builder, so the warning and the number
   * can no longer describe different packs.
   */
  function _gpPackRows() {
    var items = _getGearItems();
    // Ghosts FIRST, overrides AFTER: the merge only appends rows the list does
    // not already hold, so a weight typed on a packed placeholder matched
    // nothing and the row kept reading its stored 0 g — the picker said the
    // value was saved and the row ignored it (user report: "the item is not
    // updated either with the new value"). An override is about the ROW the
    // user is looking at, and a placeholder is one of those rows.
    //
    // The merge skips names the list already holds, so an owned row still wins
    // over its own placeholder twin.
    _mergeGhostRows(items);
    // Inline weight-picker overrides (name → grams) land BEFORE any weight math,
    // so the number the picker set is the number the row, the summary and the
    // base-weight card all read.
    var overrides = _getWeightOverrides();
    for (var k in overrides) {
      if (!Object.prototype.hasOwnProperty.call(overrides, k) || overrides[k] == null) continue;
      for (var i = 0; i < items.length; i++) {
        if (items[i] && (items[i].name || items[i].item || '') === k) {
          items[i].weight = Number(overrides[k]) || 0;
        }
      }
    }
    // …and the rows the ENGINE PICKED keep the mark they were packed from. The
    // gap scan only names layers the list does not satisfy, so an owned pick's
    // recommendation row is gone the moment it is ticked; the tier Core recorded
    // at packing (`td_gear_pack_picks`) is what the renderer reads to paint the
    // ✨ on the packed row (user report 2026-12-01: rows added by the autofill
    // carried no badge). A name with no record is an ordinary row.
    for (var pi = 0; pi < items.length; pi++) {
      var pIt = items[pi];
      if (!pIt) continue;
      var pTier = '';
      try { pTier = gearPackPickTier(pIt.name || pIt.item || ''); } catch (_) { pTier = ''; }
      if (pTier) pIt._recPick = true;
      // …AND WHICH TIER it was packed from, because the ✨ is only the list's
      // PICK: a row packed from an OPTIONAL alternative wears the Optional
      // chip and the muted tint instead (see the renderer's `_recTier` reads).
      if (pTier) pIt._recTier = pTier;
    }
    return items;
  }

  /* Which hosts get the trip-specific v2 card.
   *
   * The AT gear SLOT by id, or any host that asks for it with
   * `props.summaryV2` — which is how the Active Trip FULL widget's "Gear
   * checklist" tab gets this exact card inside its own pane. The tab cannot use
   * the slot id: that element already exists on the Active Trip view, and two
   * elements sharing an id would bind this widget to whichever came first.
   *
   * The alternative — rebuilding the v2 model in the panel — would be a SECOND
   * copy of the pack's strategy projection (the draw list, the gap-fill scan, the
   * one-per-layer picks), and every one of those copies is a surface that can
   * describe a different pack. This host mounts the widget instead, so the card
   * in the tab and the card in the slot are the same renderer reading the same
   * seams.
   */
  function _gpSummaryV2(slotEl, props) {
    if (props && props.summaryV2 === true) return true;
    return !!(slotEl && typeof slotEl.id === 'string' && slotEl.id === 'slot-gearpack-at');
  }

  function _mountGearPackSummary(slotEl, props, allItems, packed, confirmState, draft, wxCtx, categorized, missingItems, summaryRows, currentStrategy) {
    // The tiles and the v2 status card total the pack, so they read the rows the
    // LIST drew — not `_getGearItems()` alone, which left the gap-fill and
    // derived rows out of every number on this card (user: "auto elements arent
    // showing in the summary").
    var drawItems = _gpDrawRows(allItems);
    var baseG = 0, wornG = 0, consG = 0, totalG = 0;
    var totalCount = 0, packedCount = 0;
    var wornState = _getWornState();
    for (var i = 0; i < drawItems.length; i++) {
      var it = drawItems[i];
      if (!it) continue;
      // THE weight seam. This site used the raw read, which ignores the user's
      // typed override AND the engine estimate — so a weightless owned row
      // printed 0 g in these tiles while Packed Items Summary printed its
      // estimate for the same row.
      var wt = gearResolvedWeight(it);
      var isPk = _packedKeyHas(_packedKeySet(packed), it._name || it.name || it.item);
      // ONE resolver, as everywhere else: a summary that re-derived the type
      // from `weightType` alone would call a Consumed row base weight while the
      // row's own pill said Consumed — two numbers for one pack.
      var nmItemCountsAs = _countsAs(it._name || it.name || it.item, it);
      var isWorn = nmItemCountsAs === 'worn';
      var isCons = nmItemCountsAs === 'consumable';
      if (isPk) {
        packedCount++;
        if (isWorn) wornG += wt;
        else if (isCons) consG += wt;
        else baseG += wt;
      }
      totalCount++;
    }
    totalG = baseG + wornG + consG;

    // The completion PAIR is the checklist's, not the pack list's — the card's
    // badge, its mini preview and its v2 status pill all read the ONE seam the
    // Gear Weight card's `Confirm gear packed (x/y)` button reads, so no two
    // surfaces can state a different "N of M" for the same pack. The list still
    // owns the ROWS and their weights; it never defines the fraction.
    var progress = gearPackChecklistProgress();

    var catChips = [];
    for (var cat in categorized) {
      if (!categorized.hasOwnProperty(cat)) continue;
      var list = categorized[cat] || [];
      if (list.length > 0) {
         catChips.push('<span class="gp-summary-cat-chip">' +
           _catIcon(cat) + ' ' + _esc(_catLabel(cat)) + ' <strong class="gp-summary-cat-count">(' + list.length + ')</strong>' +
           '</span>');
      }
    }

    // v2 (live trip + AT gear slot ONLY): trip-specific status card — status
    // pill, weight by role, role-grouped rows, REQUIRED-missing first, the
    // closet items this trip's rules exclude, and contextual actions. Every
    // other surface keeps the v1 metric tiles + category chips.
    var metaTxt, metaCls, bodyHtml;
    var cardCls = 'at-card widget gp-card gp-summary-card';
    if (_gpSummaryV2(slotEl, props)) {
      var v2m = buildGearPackSummaryV2Model({
        allItems: drawItems, packed: packed, progress: progress,
        // The card's first question is "is the gear pack confirmed" (user
        // request), and the answer is the CHECKLIST's confirm state — the same
        // `packedComplete` the mini preview, the edit modal's CTA and the
        // `Confirm gear packed (x/y)` button all read, so the card cannot
        // state a different confirmation from any of them.
        confirmed: !!(confirmState && confirmState.packedComplete === true),
        t: _tGp
      });
      // NO header badge on this card: its status is stated once, in the
      // confirmation block the model's counts feed (user request). An empty
      // `metaTxt` is what makes `_gpSummaryFrame` omit the span.
      metaTxt = '';
      metaCls = '';
      bodyHtml = '<div class="gp2">' + _buildGearPackSummaryV2Html(v2m) + '</div>';
      cardCls += ' gp-summary-card--v2';
    } else {
      // An empty checklist states NOTHING rather than a vacant "0/0 packed" —
      // the same rule the Weight card's empty progress row follows.
      metaTxt = progress.total > 0
        ? (progress.packed >= progress.total ? '&#10003; Packed' : progress.packed + '/' + progress.total + ' packed')
        : _tGp('widget.gearpack.badgeEmpty', 'No items yet');
      metaCls = '';
      bodyHtml =
      '<div class="gp-summary-metrics">' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Total Pack</span><span class="gp-st-value gp-st-total">' + _fmtWt(totalG) + '</span></div>' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Base Wt</span><span class="gp-st-value gp-st-base">' + _fmtWt(baseG) + '</span></div>' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Worn Wt</span><span class="gp-st-value gp-st-worn">' + _fmtWt(wornG) + '</span></div>' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Consumables</span><span class="gp-st-value gp-st-cons">' + _fmtWt(consG) + '</span></div>' +
      '</div>' +

      '<div class="gp-summary-cats">' +
        catChips.join('') +
      '</div>';
    }
    var html = '<div class="' + cardCls + '">' +
      _gpSummaryFrame(metaTxt, metaCls, progress.total, progress.packed, _tGp, {
        // The SAME collapsed reading as the interactive card: the checklist is
        // unconfirmed while a pre-deploy trip has not had it confirmed, and the
        // engine's recommended-but-unpacked count (empty in Manual mode, which
        // is where `missingItems` is already emptied at the detection site).
        confirmNeeded: !confirmState.packedComplete,
        recommendedMissing: (missingItems || []).length
      }, _gpSummaryV2(slotEl, props) ? false : true) +
      bodyHtml +
      /* The Packed Items Summary dialog, built by the SAME seam the interactive
         card uses. It has to exist on THIS card too: the `Summary` shortcut opens
         through `_openSummaryModal`, which resolves the dialog by looking for it
         inside the slot — with no overlay here, the shortcut found nothing to
         open and did nothing. */
      _gpSummaryOverlayHtml(summaryRows, packed, currentStrategy) +
    '</div>';

    // User request: the read-only summary is a compact card designed for a
    // normal 1-column slot. The AT focus grid marks the gearpack slot
    // span-2 (full-width) for the interactive checklist; drop it here so the
    // summary sits in a single column wherever it lands (focus grid after
    // confirming on the gear step, secondary grid on start/trail/summary).
    // Remember it was removed so the interactive checklist can restore it.
    try {
      if (slotEl.classList && typeof slotEl.classList.remove === 'function' &&
          slotEl.classList.contains('span-2')) {
        slotEl.classList.remove('span-2');
        if (typeof slotEl.setAttribute === 'function') slotEl.setAttribute('data-gp-slot-span2', '1');
      }
    } catch (_) {}

    slotEl.innerHTML = html;
    // The generation this paint states (see `_gpRefreshLiveCards`): the deferred
    // list-change delivery must not re-mount a card that just drew this list.
    slotEl.__gpPaintedGen = gearPackListGeneration();

    /* The v2 card's six shortcuts are delegated on the CARD, because this mount
       RETURNS before `mountGearPackWidget` reaches the
       `card.addEventListener('click', handleCardClick)` that delegates the
       interactive card's actions — a shortcut left to that handler would never
       fire on the surface that renders it. ONE listener resolving
       `[data-gp2-open]`, not six bound buttons that the next re-render drops. */
    var gp2Card = slotEl.querySelector ? slotEl.querySelector('.at-card') : null;
    if (gp2Card && typeof gp2Card.addEventListener === 'function' && !gp2Card.__gp2Shortcuts) {
      gp2Card.__gp2Shortcuts = true;
      gp2Card.addEventListener('click', function (e) {
        var t = e && e.target;
        var sc = (t && t.closest) ? t.closest('[data-gp2-open]') : null;
        if (!sc) return;
        if (e.stopPropagation) e.stopPropagation();
        _handleCardShortcut(sc, slotEl, props);
      });
    }

    /* The summary dialog's own listeners. Bound on the OVERLAY NODE, not on the
       card: `_openSummaryModal` teleports it to <body>, so a listener on the card
       would stop seeing the close button the moment the dialog opened. */
    try {
      var gp2SumOv = _findSummaryOverlay(slotEl);
      if (gp2SumOv) {
        _wirePackSummaryActions(gp2SumOv, { title: _tGp('widget.gearpack.summary.title', 'Packed Items Summary'), gear: summaryRows });
        _bindSummaryOverlayDismiss(slotEl, gp2SumOv);
      }
    } catch (_) {}

    var editBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-action="edit-pack"]') : [];
    for (var eb = 0; eb < editBtns.length; eb++) {
      (function (editBtn) {
        editBtn.addEventListener('click', function(e) {
          if (e && e.stopPropagation) e.stopPropagation();
          _openEditPackModal(slotEl, props, editBtn);
        });
      }(editBtns[eb]));
    }

    var sideBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-action="open-gear-closet"]') : [];
    for (var sb = 0; sb < sideBtns.length; sb++) {
      sideBtns[sb].addEventListener('click', function(e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (typeof window !== 'undefined') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-checklist'); return; } catch (_) {}
          }
          if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('gear'); return; } catch (_) {}
          }
        }
      });
    }
  }

  // Resolve the AT "Gear Pack right panel" host for the progress wrap
  // (progress bar + Pack Summary + Clear packed). props.progressHost may be
  // an element or an id string; returns null when not configured (the wrap
  // then stays inside the widget card, the default for every other surface).
  function _resolveProgressHost(props) {
    if (!props || !props.progressHost) return null;
    var host = props.progressHost;
    if (typeof host === 'string') {
      try {
        if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
          host = document.getElementById(host);
        } else {
          host = null;
        }
      } catch (_) { host = null; }
    }
    return host || null;
  }

  // ── Full-screen "Edit Pack" modal (user request) ─────────────────────────
  // Clicking Edit Pack on the summary card opens a viewport modal mounted on
  // <body>: the pack checklist in the main canvas, the Gear Pack companion
  // (weight + category breakdown) mounted to the right, and a sticky footer
  // carrying the horizontal pack progress card. Toggles persist LIVE (the
  // checklist writes straight to the shared pack state), so closing simply
  // re-mounts the source slot with the original props — the card resolves
  // back to the summary when the pack is still confirmed, or to the
  // checklist when an edit invalidated the confirmation.
  // Segmented control inside the Edit Pack modal: 'edit' (checklist) /
  // 'deadweight' (used/unused audit) / 'summary' (read-only card). The
  // modal re-mounts its main canvas per mode.

  // ── Which segments a trip's phase offers (user request) ────────────────
  // The trip's lifecycle decides what the pack surface is FOR:
  //   created  (pre-deploy) → checklist, plus the dead-weight audit once the
  //                            pack is confirmed;    default checklist
  //   started  (active)     → checklist + dead weight; default dead weight
  //   finished (complete)   → dead weight + summary;   default summary
  // Editing the checklist is planning the load you still have to carry; dead
  // weight audits what you actually carried; the summary reports a finished
  // trip. ONE phase answer (`_gpTripPhase`) and ONE availability table
  // (`_gpEditSegState`) feed the seg markup, the click guard and the
  // segment the modal opens on, so a disabled view can never be selected.
  function _gpTripPhase() {
    // The phase has ONE owner outside this widget: the Active Trip's own
    // `atDeriveTripState` (Briefing, Timer, the companion card and Debrief all
    // ask it first). Ask it first here too — the seg must never disagree with
    // the phase the rest of the app is showing, and it is the only reader that
    // also self-heals a fresh draft left beside a finished trip's state.
    try {
      if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
        return _gpNormalizePhase(window.atDeriveTripState());
      }
    } catch (_) {}
    var cs = _readConfirmState() || {};
    // An explicit phase answers for itself — INCLUDING 'pre-deploy'. The
    // stamps below are a rescue for a confirm state that PREDATES the key;
    // letting them outvote a recorded phase is how a leftover
    // `mission_deployed_at` from an earlier trip made a trip the app still
    // calls unstarted open on the dead-weight audit instead of the checklist
    // (user report: an Active Trip that has not been started must default to
    // Edit Pack, with Dead Weight and Summary locked). Same order as
    // atDeriveTripState.
    if (cs.tripState) return _gpNormalizePhase(cs.tripState);
    try {
      if (window.localStorage && window.localStorage.getItem('mission_completed_at')) return 'complete';
      if (window.localStorage && window.localStorage.getItem('mission_deployed_at')) return 'active';
    } catch (_) {}
    return 'pre-deploy';
  }

  // The app's phase vocabulary is atDeriveTripState's: 'pre-deploy' | 'active'
  // | 'complete'. Anything else is not evidence that a trip started, so it
  // resolves to the checklist view — never to a live-trip one.
  function _gpNormalizePhase(raw) {
    if (raw === 'active' || raw === 'deployed' || raw === 'live') return 'active';
    if (raw === 'complete' || raw === 'completed' || raw === 'finished') return 'complete';
    return 'pre-deploy';
  }

  // `summary` stays in the LIST because a FINISHED trip still opens on it —
  // what the user asked to remove was the LOCKED Summary tab on a trip that is
  // NOT over yet ("remove the locked Summary tab segment"), not the finished
  // trip's own read-only summary view. Membership here is therefore "this mode
  // exists", and `_gpEditSegHtml` skips a summary segment the phase cannot
  // offer instead of painting it disabled.
  // NO SUMMARY SEGMENT (user request, twice: "I need you to delete it!"): the
  // pack's read-only summary was a third tab that restated the card the user
  // already had. The modal offers the two views that DO something — the
  // checklist and the dead-weight audit — and a finished trip opens on the
  // audit. `summary` is deliberately absent from this list, not hidden by a
  // condition elsewhere: the segmented control is built from it.
  // FOUR STAGES, and no gate: confirming the pack is the footer's green CTA,
  // which closes the checklist from inside the view the user is already in —
  // as a fifth stage it announced a step nobody had to take from the strip and
  // restated that button (user request: "remove this one"). Membership here is
  // "this mode exists", so `confirm` is no longer a member.
  var GP_EDIT_SEG_MODES = ['edit', 'packmap', 'summary', 'deadweight'];

  // Stages the user has already been THROUGH (user request: "mark as done what
  // the user completes"). Leaving a stage is the evidence that its job is done:
  // the two review stages (How to Pack, Summary, Dead Weight) are reports, so
  // seeing one is completing it. Recorded when the modal switches AWAY from a
  // stage, so opening the dialog on Dead Weight never ticks it before it has
  // been read. Edit Pack ignores this map — its completion is objective (every
  // row packed), and a fresh 0-of-16 checklist must not look finished.
  // In-memory only: a done tick describes this visit, not saved history, so it
  // needs no storage key or migration.
  var _gpJourneySeen = Object.create(null);
  // Stages the user TAPPED. A tap is a declaration — "I am done with this
  // stage" — so it needs no evidence beyond itself, and it is the only way a
  // stage can be ticked while it is still the one on screen (user request: "if
  // tap here we mark it as done"). Leaving a stage still records a visit too,
  // which is what covers walking the strip with the keyboard.
  var _gpJourneyTouched = Object.create(null);
  // The dialog session these ticks belong to: `open()` creates a new session
  // object, so a trip the user just created inherits nothing from the last one.
  var _gpJourneySession = null;

  /** Start (or continue) the tick ledger for a dialog session. Resetting on a
   *  different `session` object is what keeps a fresh trip free of ticks. */
  function _gpJourneySync(session) {
    if (session === _gpJourneySession) return;
    _gpJourneySession = session;
    _gpJourneySeen = Object.create(null);
    _gpJourneyTouched = Object.create(null);
  }

  /** Record a TAP on a stage: that stage is done, on the spot.
   *
   *  Unlike a visit this needs no departure — the click IS the evidence, which
   *  is why the tick may land on the stage in front of the user. Painting still
   *  records nothing: the dialog's mount calls `setMode` without activation. */
  function _gpJourneyEnter(session, stage) {
    if (!stage) return;
    _gpJourneySync(session);
    _gpJourneyTouched[stage] = true;
  }

  /** Record a visit — by LEAVING a stage, never by painting it.
   *
   *  This is the bug the first version shipped: `renderMode` ran for every mode
   *  the controller painted, so opening the dialog recorded How to Pack, Summary
   *  and Dead Weight as visited before the user had even seen them, and a brand
   *  new trip came up with three green ticks and an unconfirmed pack (user
   *  report). Leaving is the honest evidence: the stage was on screen and the
   *  user moved on from it. The first paint of a session records nothing, and a
   *  different `session` object means a different visit. */
  function _gpJourneyTrack(session, from, to) {
    _gpJourneySync(session);
    if (from && from !== to) _gpJourneySeen[from] = true;
  }

  // FOUR STAGES, one flow: Edit Pack → How to Pack → Summary → Dead Weight
  // (user request: the summary belongs BEFORE the audit — review the load, then
  // mark what earned nothing; the audit is the last word, not a step between
  // the plan and its report). Whether a stage is OFFERED is still the phase's
  // call, but the two views that used to be header reports (How to Pack,
  // Summary) are stages now — they are available whenever there is gear to
  // describe, which is the honest gate for both (a map of nothing and a summary
  // of nothing are dead ends).
  function _gpEditSegState(phase) {
    var hasRows = false;
    try {
      var p = gearPackChecklistProgress();
      hasRows = !!(p && Number(p.total) > 0);
    } catch (_) { hasRows = false; }
    // DONE is a separate axis from AVAILABLE: a stage can be offered and not yet
    // finished. The review stages finish when they have been looked at and left.
    // CONFIRMING THE PACK IS THE ONLY THING THAT FINISHES THE EDIT STAGE (user
    // request: "this only can be marked as done if the user confirms gear
    // packed"). A tick is the user saying "this is the bag I am carrying", and
    // the footer's confirm is that act — a tap on the stage only says the stage
    // was opened, and a fully ticked list is still a draft until it is confirmed
    // (user report: a tick over a caption reading "0 of 18 packed").
    var packConfirmed = false;
    try { packConfirmed = (_readConfirmState() || {}).packedComplete === true; } catch (_) { packConfirmed = false; }
    // A REVIEW STAGE IS NOT FINISHED BY BEING READ ON A DRAFT. The three reviews
    // describe the bag the user is actually carrying — the one they CONFIRMED —
    // so a tick needs both halves: the stage was left (seen) AND the pack is
    // confirmed. Before confirmation the strip stays open and Dead Weight cannot
    // even be entered, so an unconfirmed trip never shows a review as done.
    var reviewDone = !!packConfirmed;
    var tapped = _gpJourneyTouched;
    // A STAGE THE USER TAPPED IS DONE. The click is the declaration, so it does
    // not wait for the pack to be confirmed or for the stage to be left behind;
    // the evidence rules below still govern stages reached by the flow itself.
    // EDIT PACK IS THE EXCEPTION: it is an ACT (confirm), not a view, so no tap
    // and no packed count ticks it — `packConfirmed` alone does.
    var done = {
      edit: packConfirmed,
      packmap: tapped.packmap === true || (reviewDone && _gpJourneySeen.packmap === true),
      summary: tapped.summary === true || (reviewDone && _gpJourneySeen.summary === true),
      deadweight: tapped.deadweight === true || (reviewDone && _gpJourneySeen.deadweight === true)
    };
    // The ONE stage whose tick survives being the stage ON SCREEN: a confirmed
    // pack is finished even while its own list is in front of the user. The
    // "never tick the stage you are working in" rule is about a REVIEW stage
    // that has not been read yet, not about an act the user already performed.
    var settled = { edit: packConfirmed };
    if (phase === 'complete') return { edit: false, packmap: hasRows, deadweight: true, summary: true, def: 'deadweight', done: done, settled: settled, touched: tapped };
    if (phase === 'active') return { edit: true, packmap: hasRows, deadweight: true, summary: hasRows, def: 'deadweight', done: done, settled: settled, touched: tapped };
    // PRE-DEPLOY: the audit unlocks when the pack is CONFIRMED, not when the
    // trip starts (user request: "this is available when the user confirms the
    // pack, otherwise remains locked"). Confirming is the act that says "this is
    // the bag I am carrying", which is exactly what a used/unused review is
    // about; before it the list is still being drafted. The ACTIVE phase keeps
    // its own unlock, so a user who never confirms still reaches the audit by
    // starting the trip.
    return { edit: true, packmap: hasRows, deadweight: packConfirmed, summary: hasRows, def: 'edit', done: done, settled: settled, touched: tapped };
  }

  // Segment labels: the DICT VALUE carries the icon, so a label is resolved
  // as one string and the markup never holds an icon the dict would replace.
  // The fallbacks are the shipped English copy.
  var GP_EDIT_SEG_LABELS = {
    edit: ['widget.gearpack.seg.edit', 'Edit Pack'],
    packmap: ['widget.gearpack.seg.packmap', 'How to Pack'],
    deadweight: ['widget.gearpack.seg.deadweight', 'Dead Weight'],
    summary: ['widget.gearpack.seg.summary', 'Summary']
  };

  // Why a locked segment is locked — stated on the control itself, so the
  // rule is readable without guessing at the trip's state.
  function _gpEditSegLockedCopy(mode) {
    if (mode === 'packmap') {
      return _tGp('widget.gearpack.seg.packmapLocked',
        'Add gear to the checklist to see how the pack is arranged');
    }
    if (mode === 'summary') {
      return _tGp('widget.gearpack.seg.summaryNeedsGear',
        'Summary shows once there is gear on the checklist');
    }
    return _tGp('widget.gearpack.seg.deadweightLocked', 'Dead weight unlocks once you confirm the pack');
  }

  // Summary is a stage of every phase now: a finished trip opens on Dead Weight
  // with Summary available, and a live pack can review it whenever there is gear
  // on the checklist.

  function _tGpFormat(key, fallback, vars) {
    var value = _tGp(key, fallback);
    if (!vars) return value;
    Object.keys(vars).forEach(function (name) {
      value = value.split('{' + name + '}').join(String(vars[name]));
    });
    return value;
  }

  function _gpModalIcon(name, className) {
    try {
      var icons = typeof window !== 'undefined' && window.UL_ICONS;
      var icon = icons && icons[name];
      return icon ? '<span class="' + className + '" aria-hidden="true">' + icon + '</span>' : '';
    } catch (_) { return ''; }
  }

  // The segmented control, built from the phase's availability table: the
  // phase default carries .active + aria-selected, a segment the phase does
  // not offer is marked aria-disabled with its reason stated as the accessible
  // DESCRIPTION.
  //
  // A locked segment is NOT native-[disabled]. It was, and that made it
  // unreachable by every path: a disabled button cannot take focus, the
  // roving tabindex already put it at -1, and the arrow handler filters on
  // `.disabled` — so the `title` explaining WHY ("Summary unlocks once you
  // finish the trip") could never be rendered, focused, or announced. A user
  // was shown a dead control with no way to find out what would unlock it.
  // APG's tabs pattern keeps disabled tabs focusable for exactly this reason:
  // `aria-disabled` + a described-by reason keeps it in the accessibility tree
  // and lets the arrow keys land on it, while the click handler still refuses.
  // THE PACK FLOW, as the meals panel's journey strip: four stages with the
  // order ON SCREEN, the current one marked `aria-current="step"`, and a meta
  // line under each label that says what the stage is for or where the pack
  // stands (user request: "the user doesn't really know the flow" — the header
  // mixed a two-tab switch with two report buttons and two destinations, so
  // nothing said which control continued the work).
  //
  // A LOCKED stage stays focusable (`aria-disabled`, never native `disabled`)
  // with its reason in a live region: that is the only way a locked step can
  // explain what would unlock it, and it is the pattern this control already
  // used. Navigation semantics are a `<nav>` + list, not a tablist: the strip
  // holds stages, and a tablist would have to call every one of them a tab.
  // The stage captions, re-read whenever the pack's list changes: the strip is
  // painted once, so the caption is the ONE part of a step that has to be live
  // (`updateStepMeta` in the modal controller writes these into the spans).
  // The counts the Edit Pack footer last painted, so the strip's Edit caption
  // states the SAME fraction as the footer under the list. `packListCounts`
  // scopes them to the rows on screen; reading the store here instead is how the
  // strip came to say "29 of 31 packed" above "29 of 29 Packed (100%)" (user
  // report 2026-11-21: "they don't agree"). Null until the footer has rendered.
  var _gpEditFooterCounts = null;
  function _gpJourneyMeta() {
    var packedN = 0;
    var totalN = 0;
    if (_gpEditFooterCounts) {
      packedN = Number(_gpEditFooterCounts.packed) || 0;
      totalN = Number(_gpEditFooterCounts.total) || 0;
    } else {
      var progress = null;
      try { progress = gearPackChecklistProgress(); } catch (_) { progress = null; }
      packedN = progress ? (Number(progress.packed) || 0) : 0;
      totalN = progress ? (Number(progress.total) || 0) : 0;
    }
    return {
      edit: totalN > 0
        ? _tGpFormat('widget.gearpack.journey.packed', '{packed} of {total} packed', { packed: packedN, total: totalN })
        : _tGp('widget.gearpack.journey.empty', 'No gear yet'),
      packmap: _tGp('widget.gearpack.journey.packmap', 'Optional \u00b7 where each item goes'),
      deadweight: _tGp('widget.gearpack.journey.deadweight', 'Mark what you didn\u2019t use'),
      summary: _tGp('widget.gearpack.journey.summary', 'Weight, gaps, dead weight')
    };
  }

  function _gpEditJourneyHtml(st) {
    var meta = _gpJourneyMeta();
    // Shared registry icons, not glyphs: the strip is chrome, and a text glyph
    // has no font guarantee (AGENTS §5.1 / UiKit). `svgLayers` stands for the
    // load map: the pack's contents stacked by where they go.
    var icons = { edit: 'svgPencil', packmap: 'svgLayers', deadweight: 'svgScale', summary: 'svgChart' };
    var body = '';
    var seq = 0;
    for (var i = 0; i < GP_EDIT_SEG_MODES.length; i++) {
      var m = GP_EDIT_SEG_MODES[i];
      seq += 1;
      var available = st[m] === true;
      var current = available && m === st.def;
      // A stage the user TAPPED is done even while it is the stage on screen:
      // the tap is the evidence (user request: "if tap here we mark it as
      // done"). A stage the flow merely carried the user to still has to be
      // left behind before it is ticked.
      var done = !!(st.done && st.done[m] === true)
        && (m !== st.def || !!(st.settled && st.settled[m] === true)
          || !!(st.touched && st.touched[m] === true));
      var lockedCopy = available ? '' : _gpEditSegLockedCopy(m);
      // `data-gp-em-done` is the single carrier of the done state: the strip is
      // painted once and `updateTabs` can only flip attributes on the controls
      // it already holds, so an attribute (readable in tests and styleable) is
      // the honest seam. `.is-current` stays a class because the listener
      // filters on it.
      body += '<li class="gp-em-jstep' + (current ? ' is-current' : '') + (available ? '' : ' is-locked') + '"'
        + ' data-gp-em-done="' + (done ? '1' : 'false') + '">'
        + '<button type="button" class="gp-em-jstep-btn" id="gp-em-tab-' + m + '"'
        + ' data-gp-em-mode="' + m + '" aria-controls="gp-em-panel"'
        + (current ? ' aria-current="step"' : '')
        + ' tabindex="' + (current ? '0' : '-1') + '"'
        + ' aria-disabled="' + (available ? 'false' : 'true') + '"'
        + (lockedCopy
          ? ' aria-describedby="gp-em-locked-' + m + '" data-gp-em-locked="' + _esc(lockedCopy)
            + '" title="' + _esc(lockedCopy) + '"'
          : '')
        + '><span class="gp-em-jstep-no" aria-hidden="true">' + seq + '</span>'
        + '<span class="gp-em-jstep-copy">'
        + '<span class="gp-em-jstep-lbl">' + _gpModalIcon(icons[m], 'gp-em-jstep-ico')
        + _esc(_tGp(GP_EDIT_SEG_LABELS[m][0], GP_EDIT_SEG_LABELS[m][1]))
        // Non-colour half of "done" (AGENTS §5.2): a visible tick plus an
        // .sr-only word, so the state never rests on green alone.
        + '<span class="gp-em-jstep-mark" aria-hidden="true">\u2713</span>'
        + (done ? '<span class="sr-only">' + _esc(_tGp('widget.gearpack.modal.done', 'Done')) + '</span>' : '')
        + '</span>'
        // `data-gp-em-meta` is the seam the modal controller rewrites on every
        // refresh — the pack's own count must not freeze at open.
        + '<span class="gp-em-jstep-meta" data-gp-em-meta="' + m + '">' + _esc(meta[m] || '') + '</span>'
        + '</span></button></li>';
    }
    // Files every stage, including its locked-region target.
    return '<nav class="gp-em-journey" aria-label="'
      + _esc(_tGp('widget.gearpack.journey.aria', 'Pack flow')) + '">'
      + '<ol class="gp-em-journey-list">' + body + '</ol></nav>'
      + '<span class="sr-only" id="gp-em-locked-edit"></span>'
      + '<span class="sr-only" id="gp-em-locked-packmap"></span>'
      + '<span class="sr-only" id="gp-em-locked-deadweight"></span>'
      + '<span class="sr-only" id="gp-em-locked-summary"></span>';
  }


  // Live NOT-IN-CLOSET summary modal ref (teleported to <body>). Lives here with
  // the advisory row it opens — it used to belong to the Weight card.
  var _gpGhostOv = null;
  /* The row signature the open modal currently shows. The closet re-read on
     open (see `_gpGhostRefreshFromCloset`) repaints only when this changes, so a
     refresh that confirms what is already on screen never churns the dialog. */
  var _gpGhostPainted = '';
  // Ghost items captured at the last advisory paint (the modal's content).
  var _gpGhostNow = [];
  // Rows confirmed INTO THE CLOSET this session (normalized name → row facts).
  // autoPack retires a saved row's ghost entry, which drops it from the next
  // advisory paint — this keeps it listed with its ✓ Saved confirmation for the
  // open modal, so the user SEES the add land instead of the row vanishing.
  var _gpGhostSaved = {};
  // The card's delegated click handler, captured at mount: the ghost modal is
  // teleported to <body>, so card-level delegation can never see its clicks
  // (the same reason the swap drawer binds the handler on itself). The modal
  // binds this at open time — without it, a row's `+ Add to Closet` dead-ended.
  var _gpGhostCardClick = null;

  // Re-mount the modal's companion cards (weight + advice + backpack
  // advisory) so they reflect the latest checklist state after a toggle.
  // `mode` decides whether the advice dock is live (Edit Pack only, since the
  // side column renders in every segment and a report must not offer writes);
  // `repaint` is what a card's own write calls back, and it re-renders the
  // CHECKLIST — see the adapter's `onContentChange` for why the card cannot do
  // that itself.
  // ── The modal's companion cards share ONE list-change event ────────────────────
  // The Edit Pack modal has three surfaces describing the same list: the canvas,
  // the footer progress card, and the side column (weight + advice + the backpack
  // advisory). They used to be synchronised by WHERE a change happened to be
  // noticed — each writer re-mounted the canvas, and the canvas re-mounted
  // everyone — which missed two real cases: a write that does not repaint the
  // canvas (the advice card's own actions), and a change with NO write at all (a
  // strategy switch rewrites the MODE and touches nothing else; user report:
  // switch manual → "Show Recommendations" and the footer still read "No items in
  // your checklist yet" with Pack All / Unpack All / Summary disabled and a 0
  // badge).
  //
  // So the companions subscribe to the engine's list-change channel
  // (`onPackListChanged`, raised by `_writeChecklist` and `_setGearMode` — the two
  // seams that decide what the list IS), and this function is the whole of the
  // fan-out: it does not care who changed the list, only whether a pack modal is
  // open and this widget owns it.
  //
  // Ownership is checked rather than assumed: the controller's `main()` must be a
  // LIVE mount, so another surface's pack (the AT tool panel beside the AT canvas
  // card) cannot make this refresh a modal it does not own, and a torn-down mount
  // resolves to no entry rather than to a stale one.
  function _gpRefreshEditModalCompanions(detail) {
    // The controller is mid-render: `renderMode` renders the canvas and then
    // calls `refresh()` itself, so a pass raised here would be a SECOND full
    // mount of the weight card for one open. The companions are mounted, not
    // patched, which is what makes the redundancy cost real.
    if (_gpInEditPackModalRender) return false;
    if (!_gearPackEditModalController.isOpen()) return false;
    var main = null;
    try { main = _gearPackEditModalController.main(); } catch (_) {}
    if (!main || !_gpMountEntry(main, false)) return false;
    // The modal already painted this list generation (its own footer/companions
    // refresh, or `onContentChange` after a mode render). Re-refreshing the same
    // generation mounted the weight and advice cards a second time for one
    // press.
    var gen = gearPackListGeneration();
    try { if (main.__gpCompanionsGen === gen) return false; } catch (_) {}
    try { _gearPackEditModalController.refresh(); } catch (_) {}
    try { main.__gpCompanionsGen = gen; } catch (_) {}
    return true;
  }

  // The CARD half of the same channel. The companions above only exist while the
  // Edit Pack modal is open; every OTHER mounted pack is a card already painted
  // from the checklist, and a write from a surface beside it left that paint
  // stale: the Hydration & Nutrition card's Water Carry stepper renamed the
  // checklist row ("Water Carry 0.4L" → "0.7L") and the gear checklist on screen
  // still read 400 g (user report: "it is not synched correctly, it says the old
  // value"). The card is not the writer in that case, so nothing re-mounted it —
  // the channel is where every surface that captions the same list is told to
  // re-read it (AGENTS.md §4.3: one owner per domain, and every surface reads
  // the owner's state rather than a copy of it).
  //
  // The modal's own canvas is SKIPPED: it is `main()` of the controller and is
  // repainted by `_gpRefreshEditModalCompanions` above, so mounting it here would
  // be a second full mount of the list the reader is editing.
  function _gpRefreshLiveCards() {
    if (_gpInEditPackModalRender) return 0;
    var modalOpen = false;
    var modalMain = null;
    var modalSlot = null;
    try {
      modalOpen = _gearPackEditModalController.isOpen() === true;
      if (modalOpen) {
        modalMain = _gearPackEditModalController.main();
        var modalSession = (typeof _gearPackEditModalController.session === 'function')
          ? _gearPackEditModalController.session() : null;
        modalSlot = (modalSession && modalSession.slot) || null;
      }
    } catch (_) { modalOpen = false; modalMain = null; modalSlot = null; }
    var live = _gpLiveMounts();
    var mounted = 0;
    for (var i = 0; i < live.length; i++) {
      var slot = live[i].slot;
      if (!slot) continue;
      // ONE PAINT PER ACTION. A writer repaints its own surface synchronously
      // (the card's Pack all re-mounts; the planner asks `refresh`) and THEN
      // this deferred channel delivers to every live card — which re-mounted the
      // card that had just painted: a second full render for one press
      // (measured: two paints 7 storage writes apart). A slot that painted the
      // CURRENT generation is already showing this list; the ones that did not
      // are the surfaces that need it.
      if (slot.__gpPaintedGen === gearPackListGeneration()) continue;
      // The modal owns its own canvas: `_gpRefreshEditModalCompanions` repainted
      // it just above, and re-mounting its slot here would ask the controller to
      // refresh a second time for one delivery.
      if (modalOpen) {
        if (modalMain && slot === modalMain) continue;
        // The card behind the modal is remounted by the controller's
        // `afterClose`; repainting it under the full-screen dialog is wasted.
        if (modalSlot && slot === modalSlot) continue;
        try {
          if (typeof _gearPackEditModalController.ownsSlot === 'function'
            && _gearPackEditModalController.ownsSlot(slot)) continue;
        } catch (_) { /* fall through and re-mount */ }
      }
      try { mountGearPackWidget(slot, live[i].props || {}); mounted++; } catch (_) { /* best-effort */ }
    }
    return mounted;
  }

  // ── THE TRIP'S SHAPE, AS A SIGNATURE ─────────────────────────────────────
  // A date or duration edit can turn an overnight trip into a day trip (or
  // back) WITHOUT touching the checklist: the rows the plan wrote for the old
  // shape stay, because nothing removed them (user request 2026-11-20: "verify
  // the same shape reconcile runs when the trip's dates change to or from
  // overnight, without waiting for a remount"). The MOUNT always reconciles;
  // this signature lets the existing fan-out reconcile too, so any pack refresh
  // and any re-paint path drops the rows the new shape stopped asking for
  // instead of leaving them until the card happens to be mounted again.
  var _gpShapeSigSeen = '';
  function _gpShapeSig() {
    try {
      var d = _readDraft() || {};
      return _tripShape(d) + '|' + String(d.startDate || '') + '|'
        + String(d.durationDays == null ? '' : d.durationDays) + '|'
        + String(d.nights == null ? '' : d.nights);
    } catch (_) { return ''; }
  }
  // `force` is the mount's call: it states the shape unconditionally (a fresh
  // card may sit on a shape this module already saw in another slot). Every
  // other caller is a re-paint, and a repaint of the SAME shape has nothing to
  // reconcile — the guard also breaks the loop a mutation-driven fan-out would
  // otherwise make (write → change → reconcile → write).
  function _gpReconcileShape(force) {
    var sig = _gpShapeSig();
    if (!force && sig && sig === _gpShapeSigSeen) return 0;
    _gpShapeSigSeen = sig;
    try { return gearPackDropOutOfShapePlanRows(); } catch (_) { return 0; }
  }

  // ONE subscription for both halves of the fan-out: the modal's companions
  // (while it is open) and every other live card (always).
  function _gpOnPackListChanged(detail) {
    // The list is about to be re-read: the trip may have changed shape since
    // the last paint, and a row the new shape excludes must not survive the
    // refresh that follows.
    _gpReconcileShape();
    _gpRefreshEditModalCompanions(detail);
    _gpRefreshLiveCards();
  }

  // Subscribed once per module load, like the hydration bridge below: the
  // channel is module-scoped and every live mount answers through the same
  // fan-out, so a mount made after the subscription is covered too.
  var _gpPackListWired = false;
  function _gpWirePackListChannel() {
    if (_gpPackListWired) return;
    _gpPackListWired = true;
    try { onPackListChanged(_gpOnPackListChanged); } catch (_) {}
    _gpWireShapeChannel();
  }

  // THE DESIGNER'S SAVE, ANSWERED (user request 2026-11-20). `tdSaveDraft`
  // announces `td:trip-shape-changed` when a date/duration edit moves the trip's
  // shape; this is the listener that turns that announcement into work — the
  // reconcile drops the plan rows the NEW shape no longer asks for, and the
  // fan-out repaints every live card so the change is on screen without a
  // remount. ONE document listener, module-scoped: the pack may be mounted in
  // several slots (card, Active Trip, modal companions) and each of them is
  // covered by the same handler. The signature guard inside `_gpReconcileShape`
  // keeps a save that only changed the route or a name from doing any work.
  var _gpShapeEventWired = false;
  function _gpWireShapeChannel() {
    if (_gpShapeEventWired) return;
    if (typeof document === 'undefined' || !document.addEventListener) return;
    _gpShapeEventWired = true;
    document.addEventListener('td:trip-shape-changed', function () {
      _gpReconcileShape();
      try { _gpRefreshLiveCards(); } catch (_) { /* the reconcile still landed */ }
    });
  }

  // TRUE while the controller itself is rendering this modal's canvas — the
  // reentrancy guard for the fan-out above.
  var _gpInEditPackModalRender = false;
  // The advice card's ULTRALIGHT shortcut, written through the ONE pair the
  // strategy chip's radio writes through: `_setGearMode` (the mode seam) then
  // `_applyPackStrategy` (the list action). The card composes neither itself, so
  // a shortcut here and a press on the chip cannot diverge — and the mount's
  // notify below carries the new list on to the footer + companions, so the chip,
  // the list, the footer and the card all state the same mode.
  function _gpApplyStrategyFromAdvice(next) {
    var mode = String(next == null ? '' : next).trim();
    if (!mode) return false;
    if (!_gearPackEditModalController.isOpen()) return false;
    var session = _gearPackEditModalController.session();
    // `_applyPackStrategy` takes a WIDGET SLOT — it re-renders by calling
    // `mountGearPackWidget(slotEl, props)`. This shortcut used to hand it the
    // MODAL's `[data-gp-em-main]` CONTENT container, which is not a slot (that
    // is where the modal paints its own summary/edit views, and the controller
    // switches `main` between them). So pressing "Switch to Ultralight" mounted
    // the whole Gear Pack card into the modal and it appeared over the
    // checklist the user was editing — the card rendering its own summary
    // metrics where the list should have been.
    //
    // The session carries the slot the modal was opened FOR — `ownsSlot` is
    // built on that same field — so write through it, exactly as the strategy
    // chip does, and then let the modal repaint its own list from the state
    // that write just made.
    if (!session || !session.slot) return false;
    // THE SAME PATH AS THE AUTOFILL PRESS (user direction 2026-12-02): switch
    // the mode AND write the list it names. Writing the mode alone left the
    // pack on Recommended's rows while the card said it had saved the weight.
    var added = _gpSwitchModeWithList(mode);
    try {
      _applyPackStrategy(session.slot, session.props || {}, mode, added);
    } catch (_) {
      return false;
    }
    // THE CHIP IS PAINTED BY THE CANVAS, so a refresh alone left it stating the
    // mode the pack had just left (user report: after pressing the card's
    // shortcut, the Strategy chip still read "Show Recommendations"). `refresh()`
    // repaints only the header cluster, the companions and the footer. Running
    // the controller's `setMode` with the mode it is ALREADY on is its one canvas
    // repaint path (`renderMode`, then `refresh`), so the chip, the strategy menu
    // and the side column all re-read the mode that was just written.
    try {
      _gearPackEditModalController.setMode(_gearPackEditModalController.mode());
    } catch (_) {
      try { _gearPackEditModalController.refresh(); } catch (_) {}
    }
    return true;
  }

  /**
   * The pack's weather inputs, read from their owners.
   *
   * ONE owner for the pack's only mode gate, because two surfaces read it and
   * they must never disagree: the mount, which forces `manual` when there is no
   * forecast to answer, and the Edit Pack modal's side column, which has to say
   * WHY rather than caption a mode that is not running.
   *
   * It deliberately does NOT ride a per-mount channel. The Edit Pack modal can be
   * opened for a slot that was never mounted — it renders the checklist from its
   * own draft and closet reads — and a gate published only by a mount is missing
   * exactly there, which is the case that captioned "Showing Show
   * Recommendations" over a manual list.
   */
  function _gpWeatherState() {
    var pluginEnabled = _isPluginEnabled('weather');
    var apiKeyMissing = false;
    try {
      var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
      if (PKA && typeof PKA.computeStatus === 'function') {
        var wst = PKA.computeStatus('weather');
        if (wst && (wst.available === false || wst.demo === true)) apiKeyMissing = true;
      }
    } catch (_) {}
    return {
      pluginEnabled: pluginEnabled,
      apiKeyMissing: apiKeyMissing,
      available: pluginEnabled && !apiKeyMissing
    };
  }

  function _refreshEditModalCompanion(ov, mode, repaint, starterList, needsForecast, startersKnown) {
    if (!ov) return;
    var activeMode = String(mode == null ? 'edit' : mode);
    var wEl = ov.querySelector ? ov.querySelector('[data-gp-em-weight]') : null;
    /* ONE CARD PER QUESTION. The side column answers the tab's question, and in
       the DEAD WEIGHT tab that is not "how heavy is this pack" — it is "how much
       of it never got used, and where". So the weight breakdown stands down for
       that mode (through its OWN unmount, so its listeners and its render memo
       go with it) and the dead-weight breakdown takes the slot.
       Everywhere else the weight card is the answer, so it is mounted again.
       Unmounting rather than hiding is deliberate: a hidden card left mounted
       would keep answering a question the tab stopped asking, and would still
       be reachable by keyboard behind the card that replaced it. */
    var weightAnswersThisTab = activeMode !== 'deadweight';
    if (wEl && typeof window.mountGearWeightWidget === 'function') {
      if (!weightAnswersThisTab) {
        try {
          if (wEl._gpWeightMounted && typeof window.unmountGearWeightWidget === 'function') {
            window.unmountGearWeightWidget(wEl);
          } else {
            wEl.innerHTML = '';
          }
        } catch (_) { try { wEl.innerHTML = ''; } catch (_e) {} }
        wEl._gpWeightMounted = false;
      } else {
        try {
          window.mountGearWeightWidget(wEl, {
            // The weight card's own Confirm button must dismiss THIS modal: the
            // card runs globalFinishPacking (which closes the side tool panel),
            // but the full-screen gear checklist is a separate surface it cannot
            // reach. Without this callback, "Confirm gear packed" on the card
            // inside the dock left the modal on screen (user report: "after
            // confirming gear, the gear checklist panel should be dismissed").
            onConfirmed: function () {
              try { _gearPackEditModalController.close({ reason: 'finishedPacking' }); } catch (_) {}
            }
          });
          wEl._gpWeightMounted = true;
        } catch (_) {}
      }
    }
    // The dead-weight breakdown: this tab's companion. Mounted from the SAME
    // view model the list reads, so the card's bars and the headline above the
    // list are one computation rather than two that can disagree.
    var dwEl = ov.querySelector ? ov.querySelector('[data-gp-em-dwc]') : null;
    if (dwEl) {
      if (activeMode === 'deadweight') {
        try {
          renderGearPackDeadWeightCompanion(dwEl, _editModalDeadWeightCompanionContext(repaint));
        } catch (_) { try { dwEl.innerHTML = ''; } catch (_e) {} }
      } else if (dwEl.innerHTML) {
        // Emptied through the card's own markup owner, so no stale card (and no
        // stale render memo) can survive into the next Dead Weight paint.
        try { dwEl.innerHTML = ''; } catch (_) {}
      }
    }
    // Pack advice: the companion card that REPLACED the Category Distribution in
    // this dock (the distribution moved to the Packed Items Summary, which mounts
    // it through GearPackRender's own pair). Edit Pack ONLY: the side column
    // renders in every segment, and the read-only Summary segment must not offer
    // writes — so outside `edit` the dock is emptied rather than left holding a
    // card whose buttons would write into a report. The footer follows the same
    // rule for the same reason (it is the other mode-dependent surface).
    var aEl = ov.querySelector ? ov.querySelector('[data-gp-em-advice]') : null;
    if (aEl) {
      // "Show Pack advice card" (off by default, user request): the card is
      // still mounted — its own re-render discipline is untouched — but the dock
      // is hidden, so the modal opens without it until the switch is turned on.
      aEl.hidden = !_gpAutofillPrefs().advice;
      if (String(mode == null ? 'edit' : mode) === 'edit') {
        try {
          mountGearPackAdvice(aEl, {
            refresh: repaint,
            // The STARTERS are the mount's own engine rows (published per mount,
            // like `missingItems`), so the card offers the same list the pack's
            // "still need" CTAs already offer instead of a second opinion.
            starters: starterList || [],
            // …and whether that list was actually PUBLISHED. An empty array
            // read from a slot with no mount record is "not computed", and the
            // manual card's completion claim must not be printed over it — see
            // the manual branch in `_gpaBodyHtml`.
            startersKnown: startersKnown !== false,
            onSetMode: _gpApplyStrategyFromAdvice,
            // Whether the auto lists are gated. The card answers the mode the
            // pack is really running from this, so the caption and the list can
            // never describe different packs — see `_gpWeatherState`.
            needsForecast: needsForecast === true,
            // The list was built from THIS context (see mount's `wxCtx`), so the
            // advice's plan-to-plan delta must read the same one: a self-fetched
            // forecast can name storm rows the list does not carry.
            weather: (typeof _getWeather === 'function' ? _getWeather() : null),
            draft: (typeof _readDraft === 'function' ? _readDraft() : null),
            // Open the pack's swap picker for the item the suggestion wants to
            // replace. The advice card renders inside the edit modal, but the
            // swap drawer belongs to the gear pack widget card/slot; resolve it
            // and the swap context from the pack's own seams.
            onOpenSwap: function (swap) {
              try {
                var fromName = swap && swap.name ? String(swap.name) : '';
                if (!fromName) return;
                var slotEl = null;
                try {
                  slotEl = document.querySelector('#slot-gearpack-at, #slot-gearpack, [data-slot-id="gearPack"]');
                } catch (_) { slotEl = null; }
                if (!slotEl) return;
                var packRows = (typeof _gpPackRows === 'function') ? _gpPackRows() : ((typeof _getGearItems === 'function') ? _getGearItems() : []);
                var item = null;
                if (typeof _findFilteredItem === 'function') item = _findFilteredItem(fromName, packRows);
                if (!item) {
                  // Fall back to closet items so a suggested swap can still open
                  // the picker even if the row isn't currently materialized.
                  var closet = (typeof _getAllClosetItems === 'function') ? (_getAllClosetItems() || []) : [];
                  if (typeof _findFilteredItem === 'function') item = _findFilteredItem(fromName, closet);
                }
                if (!item) item = { name: fromName, _name: fromName, category: '', subcategory: '', weight: 0 };
                var draftSwap = (typeof _readDraft === 'function') ? _readDraft() : null;
                var wxCtxSwap = (typeof _getWeather === 'function') ? _getWeather(draftSwap) : null;
                var filteredSwap = (typeof _getAllClosetItems === 'function') ? (_getAllClosetItems() || []) : [];
                _openSwapDrawer(slotEl, item, filteredSwap, wxCtxSwap);
              } catch (_) {}
            }
          });
        } catch (_) { aEl.innerHTML = ''; }
      } else if (aEl.innerHTML || aEl._gpaBody) {
        // Emptied through the card's own teardown, so its render memo goes with
        // the markup it describes: a report must never hold a writer, and a
        // stale memo must never be able to skip the next Edit Pack paint.
        try { unmountGearPackAdvice(aEl); } catch (_) { aEl.innerHTML = ''; }
      }
    }
    // Backpack advisory: own gc-card sibling (user request). Empty slot
    // stays :empty-hidden so no phantom gap between weight + category.
    var bpEl = ov.querySelector ? ov.querySelector('[data-gp-em-advisory]') : null;
    if (bpEl) {
      try {
        var packedBp = _getPackedState() || {};
        // The pack the checklist above this card draws — placeholders included.
        // It used to weigh `totalList`, which holds no placeholder, so every
        // packed NOT-IN-CLOSET row was missing from the base weight while the
        // warning under it counted them.
        //
        // …INCLUDING THE PLAN'S OWN ROWS (user request 2026-12-14: "do those
        // too (including food and meals weight)"). The trip's water, its tabs,
        // the animals' food and every picked MEAL ride in the same bag, but they
        // are plan state: they are drawn as rows of the list, and they live in
        // neither `_gpPackRows()` nor the closet. Handing the advisory the rows
        // the list DRAWS makes "planned" mean what the reader counts above it —
        // the checklist plus the plan, each row once — instead of a load that
        // stopped at the gear and ignored what the trip eats and drinks.
        var listBp = _gpDrawRows(_gpPackRows());
        // …AND IT ANSWERS THE TAB'S QUESTION, not always the pack's total. The
        // DEAD WEIGHT segment asks what never earned its weight, so the card is
        // handed that tab's OWN figures — the same view model and the same
        // `deadWeightSummary` the companion card and the list read, so the
        // caption's arithmetic cannot disagree with the bars beside it. Any
        // other mode passes the mode alone and gets today's card unchanged.
        // COMPACT in every tab but Dead Weight: the Weight Breakdown card right
        // above this dock states the pack, its capacity, the carried weight and
        // the target, so this card only answers with its verdict (user request:
        // "combine … but simplify and do not show duplicated data"). Dead Weight
        // unmounts that card, so there the advisory keeps its own caption.
        var advOpts = { mode: activeMode, compact: activeMode !== 'deadweight' };
        if (activeMode === 'deadweight') {
          try {
            var dwSum = deadWeightSummary(_editModalDeadWeightViewModel(), _editModalDeadWeightCompanionContext(repaint));
            // The companion sorts `worst` heaviest-first, so [0] is the row the
            // caption names — never a second sort decided here.
            var dwWorst = (dwSum && Array.isArray(dwSum.worst) && dwSum.worst.length) ? dwSum.worst[0] : null;
            advOpts.dead = {
              g: dwSum.deadG,
              count: dwSum.unusedCount,
              packG: dwSum.packTotalG,
              worstName: dwWorst ? dwWorst.name : '',
              worstG: dwWorst ? dwWorst.wt : 0,
              // Can that row be marked worn? The summary answered it from the
              // row's own Counts-As; a consumable cannot, so the chip must not
              // tell the reader to do it.
              worstWornable: dwWorst ? dwWorst.wornable !== false : true
            };
          } catch (_) {
            advOpts.dead = null;
          }
        }
        advOpts.tripStarted = _gpTripPhase() !== 'pre-deploy';
        var bpHtml = _buildBackpackAdvisory(listBp, packedBp, advOpts) || '';
        // ── The advisory is the THIRD surface describing the same pack ──────
        // and this refresh runs on every checklist tick, weight edit, mode
        // switch and click in the modal's main column. Rebuilding it when its
        // own markup did not move is what made the side column flash in step
        // with its siblings — the user's "when I change something in 1, the
        // other widget need[s] to fully refresh". The markup IS this card's
        // signature (a pure function of the two lists), so the comparison is
        // exact rather than a second, hand-kept summary of the model.
        if (bpEl._gpAdvSig !== bpHtml) {
          bpEl.innerHTML = bpHtml;
          bpEl._gpAdvSig = bpHtml;
          // Re-wire on every PAINT, not once: this card is rebuilt from scratch
          // when its markup changes, so a toggle bound to the previous markup
          // is gone. `wireCardToggle` re-reads the stored state and re-applies
          // it, which is what makes a collapsed advisory STAY collapsed while
          // its numbers keep updating underneath the caption. Its own key, so
          // this never shares state with the weight card's toggle beside it.
          if (advOpts.compact) {
            // Compact verdicts have no card chrome and no caption to keep —
            // nothing to collapse, so the toggle is not wired.
          } else {
          try {
            wireCardToggle(bpEl, {
              card: '[data-gp-bp-advisory]',
              key: 'td_gp_backpack_advisory_expanded',
              keep: '.gp-bp-cap'
            });
          } catch (_) { /* a stub slot without a DOM never breaks the panel */ }
          }
          // NOT-IN-CLOSET warning → View all → summary modal (teleported to
          // <body> so the advisory card's containing block cannot trap the
          // overlay). Re-bound with the markup; a second click never stacks two
          // because _openGhostSummary closes its predecessor first.
          try {
            var ghostBtn = bpEl.querySelector ? bpEl.querySelector('[data-gp-ghost-view]') : null;
            if (ghostBtn && ghostBtn.addEventListener) {
              ghostBtn.addEventListener('click', function () { _openGhostSummary(); });
            }
          } catch (_) { /* a stub slot without a DOM never breaks the panel */ }
          // …and the mode-delta chip: compare door, and in Recommended mode a CTA
          // to switch to Ultralight (same comparison, actionable). Re-bound with
          // the markup because this card is rebuilt whenever its numbers move.
          try {
            // NO PHASE REFUSAL (user report 2026-12-13: the switch CTA on this
            // chip "doesnt work", and it was `disabled` in a started trip). The
            // phase freezes the pack against AUTOMATIC re-plans, not against a
            // press the reader makes: the autofill menu stopped phase-locking on
            // 2026-11-30 for the same reason, and both controls perform the same
            // act. Reading a comparison was never a write at all.
            var compareChip = bpEl.querySelector ? bpEl.querySelector('[data-gp-compare]') : null;
            if (compareChip && compareChip.addEventListener) {
              compareChip.addEventListener('click', function () {
                _openStrategyCompare();
              });
            }
            var switchBtn = bpEl.querySelector ? bpEl.querySelector('[data-gp-switch-mode="ultralight"]') : null;
            if (switchBtn && switchBtn.addEventListener) {
              switchBtn.addEventListener('click', function (ev) {
                try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
                var runSwitch = function () {
                  try {
                    if (!_gpApplyStrategyFromAdvice('ultralight')) {
                      // No modal session to re-render through (a stale or stub
                      // card), but the ACT is the same one: switch and write the
                      // list — never the mode alone (user direction 2026-12-02).
                      _gpSwitchModeWithList('ultralight');
                      _gpRefreshEditModalCompanions();
                    }
                  } catch (_) {
                    try { _gpSwitchModeWithList('ultralight'); } catch (_) {}
                  }
                };
                // A PRESS THAT RE-WRITES THE LIST ASKS FIRST (user request
                // 2026-12-14: "this option should clear the recommended gear
                // checklist items and replace them for the ultralight
                // recommendations. perhaps a confirm dialog is needed"). The
                // press replaces every row the previous list added, so the
                // reader is told what it will do — and what it leaves alone —
                // before it happens. A build without the shared dialog applies
                // directly, as it did before.
                var askTitle = _tGp('widget.gearpack.confirm.switchUltraTitle', 'Switch to the Ultralight list?');
                var askMsg = _tGp('widget.gearpack.confirm.switchUltraMsg',
                  'The rows the current list added are replaced with the Ultralight picks, unpacked. The rows you added or packed yourself stay as they are.');
                var askGo = _tGp('widget.gearpack.confirm.switchUltraGo', 'Switch to Ultralight');
                var askKeep = _tGp('widget.gearpack.confirm.switchUltraKeep', 'Keep this list');
                if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
                  try {
                    window.globalShowConfirmDialogV2({
                      title: askTitle,
                      message: askMsg,
                      confirmLabel: askGo,
                      cancelLabel: askKeep,
                      // The file's own word for a press that throws rows away
                      // (the clear-all press and "Replace my pack" both read
                      // `danger`), so the dialog is not the one calm control on
                      // a card full of them.
                      danger: true,
                      onConfirm: runSwitch
                    });
                    return;
                  } catch (_) { /* no dialog → the press applies below */ }
                }
                if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
                  try {
                    window.globalShowConfirmDialog(askTitle, askMsg, askGo, askKeep, runSwitch);
                    return;
                  } catch (_) { /* the same fall-through */ }
                }
                runSwitch();
              });
            }
            // …and the over-capacity verdict's FIX: the red chip offers the one
            // thing that resolves it, a bigger pack, which is chosen in the
            // closet (user request 2026-11-20: "a 'fix' CTA would be nice").
            var fixBtn = bpEl.querySelector ? bpEl.querySelector('[data-gp-bp-fix]') : null;
            if (fixBtn && fixBtn.addEventListener) {
              fixBtn.addEventListener('click', function (ev) {
                try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
                try {
                  if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
                    window.globalShowPanel('gear-closet');
                  }
                } catch (_) {}
              });
            }
          } catch (_) { /* a stub slot without a DOM never breaks the panel */ }
        }
        // Snapshot AFTER the paint: the View-all modal lists exactly the items this
        // render flagged, and a later repaint cannot change what the open modal
        // says.
        _gpGhostNow = _gpGhostDetailsSnapshot();
        // An OPEN modal is refreshed against that fresh snapshot, never closed by
        // it. Closing here destroyed the confirmation the save callback had just
        // painted: the add-from-this-modal save re-opens the modal with ✓ Saved,
        // and the next advisory repaint (the ghost rows leaving the pack) closed
        // it again within the same millisecond — so the checkmark the user asked
        // for never stayed on screen (real-browser repro: overlay
        // add→remove 1ms apart after the save toast). The modal still closes
        // itself when nothing is left to list, which is the orphan guard this
        // call used to provide.
        try {
          if (_gpGhostOv) {
            var rowsNow = _gpGhostRowsForSummary();
            if (rowsNow.length) _gpGhostPaint(rowsNow);
            else _closeGhostSummary();
          }
        } catch (_) { /* a stub slot without a DOM never breaks the panel */ }
      } catch (_) { bpEl.innerHTML = ''; bpEl._gpAdvSig = null; }
    }
  }

  // Open the Gear Optimizer on its strategy comparison — the destination of
  // the "Ultralight vs Recommended — Net: …" chip, and before it of the advice
  // card's "Compare both lists" button. ONE function: the two used to be two
  // copies of this handoff, which is how a chip and a button in the same modal
  // can close the dialog in one place and not the other. The pack dialog stacks
  // ABOVE the inspector, so it is closed first — the same handoff the modal's
  // own Gear Closet / Optimizer buttons use.
  // The pack's OWN scenario, handed to the shared comparison. The chip states a
  // trade computed for THIS trip, so the dialog it opens must not answer for
  // whatever scenario the optimizer's simulator was last left on (user request:
  // seed the shared dialog "from the pack's trip temperature so its totals
  // match the chip").
  //
  // The optimizer compares at ONE temperature band while the pack's plan reads
  // both ends of the trip window, so the single reading that stands for the
  // range is the COLD END — the one `strategyPlan` grades the plan by
  // (`tempLow` wins over `tempHigh`) and therefore the band the chip's saving
  // was computed at. Seeding the dialog with the midpoint instead answered a
  // WARMER band, where both strategies often collapse onto the same picks: the
  // chip said "save 489 g" and the dialog it opened said "Same weight / No
  // layer changed" (user report). The activity rides along for the same reason
  // — otherwise the optimizer's own last pick decides which catalog family
  // answers. No weather context → no override, and the dialog keeps the
  // scenario the optimizer shows, exactly as it did before.
  function _gpCompareScenario() {
    try {
      var wx = (typeof _getWeather === 'function') ? (_getWeather() || {}) : {};
      // `Number(null)` is 0, so an ABSENT reading has to be rejected before the
      // conversion — otherwise a trip with no forecast would seed 0 \u00b0C and
      // silently re-point the dialog at the freezing band.
      var rawLo = wx.tempLow, rawHi = wx.tempHigh;
      var lo = (rawLo == null || rawLo === '') ? NaN : Number(rawLo);
      var hi = (rawHi == null || rawHi === '') ? NaN : Number(rawHi);
      if (!isFinite(lo) && !isFinite(hi)) return null;
      if (!isFinite(lo)) lo = hi;
      var scenario = { simTemp: Math.round(lo * 10) / 10 };
      var act = '';
      try { act = String(_tripActivityKey() || ''); } catch (_) { act = ''; }
      if (act && act !== 'any') scenario.act = act;
      return scenario;
    } catch (_) { return null; }
  }

  function _openStrategyCompare() {
    // The Compare door opens the swap list behind the chip's stated saving —
    // every Recommended → Ultralight pair in the same picture/facts card style
    // as "Swap in detail", with the total the chip priced. It reads the ONE
    // delta owner (`_strategyModeDelta`) the chip itself renders, so the dialog
    // cannot quote a different trade or a different number than the button.
    try {
      var delta = _strategyModeDelta('ultralight', null, null);
      if (delta && openGearAdviceUltraSwapsDialog(delta)) return;
    } catch (_) { /* fall through to the optimizer comparison */ }
    // Fallback: the optimizer's shareable item-by-item comparison, and its
    // handoff when forced open programmatically.
    try {
      var seam = (typeof window !== 'undefined') ? window.GearOptimizerPanel : null;
      if (seam && typeof seam.openPlanComparison === 'function' && seam.openPlanComparison(_gpCompareScenario())) return;
    } catch (_) { /* fall through to the handoff */ }
    try {
      if (typeof window.closeGearPackEditModal === 'function') window.closeGearPackEditModal();
    } catch (_) { /* the chip also renders outside the dialog */ }
    try {
      var insp = window.globalRightInspector;
      if (insp && typeof insp.mountPanel === 'function') {
        insp.mountPanel('gear-optimizer', { openCompare: true }, { fullscreen: true });
      }
    } catch (_) { /* no inspector in a sandbox */ }
  }

  // Ghost summary modal (moved here with the warning row it belongs to). The
  // markup comes from GearPackRender, which owns the advisory AND the row;
  // this only owns the overlay's lifecycle, mirroring the pack widget's other
  // body-teleported overlays. Closed on backdrop, ✕, Escape, and on every
  // repaint, so no orphaned modal survives a re-render.
  // GP-8: ONE predicate, one place. `+ Add to Closet` is a CLOSET write, and
  // every pack mutation funnels through `_writeChecklist` — which calls
  // `_invalidateGearConfirmation()` and drops `packedComplete`. So offering
  // creation on a confirmed pack silently reopens the trip's confirmed pack.
  // The gate is the confirmation the app already owns, not a second phase test:
  // "pre-deploy only" and "unconfirmed only" are the same instruction in the
  // normal flow, and they disagree only for an active-but-unconfirmed trip,
  // which is exactly the case where re-packing (and creating) is legitimate.
  function _gpCanCreateCloset() {
    try { return _readConfirmState().packedComplete !== true; } catch (_) { return true; }
  }

  // GP-7: the owned row whose NORMALIZED name matches, resolved through the
  // same owned-closet read and the same `_normGearName` the row used to decide
  // the item is unowned. Returns null when there is no match, so the ordinary
  // launch is unchanged.
  function _gpOwnedTwinOf(name) {
    try {
      var wanted = _normGearName(name);
      if (!wanted) return null;
      var owned = _getOwnedClosetItems() || [];
      for (var i = 0; i < owned.length; i++) {
        var it = owned[i] || {};
        var nm = it.name || it.item || it._name || '';
        if (nm && _normGearName(nm) === wanted) return it;
      }
      return null;
    } catch (_) { return null; }
  }

  // GP-7: the two-choice prompt. "Pack the one I own" is a PACK action (the
  // item already exists, so nothing is written to the closet); "Create it
  // anyway" re-enters the unchanged launch. Shown AT MOST ONCE per action —
  // the create branch calls the launch directly, so the prompt cannot loop.
  function _gpAskDuplicateCreate(slotEl, props, name, cat, wt, twin, fromGhostOv) {
    // "Create a separate item" is now a promise the app keeps: the opt-in rides
    // the prefill to the closet's save, so the user is asked ONCE, here.
    var proceed = function () { _gpLaunchClosetCreate(slotEl, props, name, cat, wt, true, fromGhostOv); };
    if (typeof window.globalShowConfirmDialogV2 !== 'function') { proceed(); return; }
    try {
      window.globalShowConfirmDialogV2({
        title: _tGpFormat('widget.gearpack.dupe.title', 'You already have {name}', { name: name }),
        message: _tGp('widget.gearpack.dupe.body',
          'Creating a second row with the same name makes the pack read the item oddly \u2014 packed and unpacked at once. Pack the one you own, or create a separate item.'),
        confirmLabel: _tGp('widget.gearpack.dupe.actions.pack', 'Pack the one I own'),
        cancelLabel: _tGp('widget.gearpack.dupe.actions.create', 'Create it anyway'),
        danger: false,
        onConfirm: function () {
          // The item EXISTS: this is a pack action, never a closet write.
          try { gearPackChecklistMutation('autoPack', { name: twin && (twin.name || twin.item) ? (twin.name || twin.item) : name }); } catch (_) {}
          try { _capturePackSnapshot(); mountGearPackWidget(slotEl, props); } catch (_) {}
          _refreshSideWidgets();
          // It is in the closet (it was the twin) — confirm ✓ Saved in the modal.
          _gpGhostConfirmSaved(fromGhostOv, name, cat, wt);
        },
        onCancel: proceed
      });
    } catch (_) { proceed(); }
  }

  // GP-7: the launch itself, so the prompt's "create anyway" branch and the
  // ordinary path are literally the same call.
  // PR-SEP-3b (audit D4). `allowDuplicate` exists because the prompt above made
  // a promise the code could not keep: it offered "create a separate item" and
  // re-entered the launch with the SAME name, which — given D1 — destroyed the
  // first row instead of adding a second. PR-SEP-2 gave the server a real
  // opt-in; without threading it here, choosing that button lands the user on
  // the closet's own duplicate prompt asking the same question a second time.
  // The copy now describes what actually happens.
  function _gpLaunchClosetCreate(slotEl, props, missingName, missingCat, wtHint, allowDuplicate, fromGhostOv) {
    if (!missingName) return;
    var prefill = { name: missingName, category: missingCat || 'Essentials \uD83C\uDFED' };
    if (Number(wtHint) > 0) prefill.weight = Number(wtHint) || 0;
    // A PACK recommendation states what it holds (liters + comfort load): the
    // create dialog opens on the Backpack Specs drawer with both filled, not on
    // two empty boxes (user request 2026-12-02: "applicable to any PACK item
    // recommended by the engine"). `packSpecFor` reads the catalogue entry by
    // name, which is all this path has — the ghost/row may carry no spec.
    try {
      var packSpec = (typeof window !== 'undefined' && window.GearKit
        && typeof window.GearKit.packSpecFor === 'function') ? window.GearKit.packSpecFor(missingName) : null;
      if (packSpec) {
        if (packSpec.isBackpack) prefill.isBackpack = true;
        if (packSpec.capacityL != null) prefill.capacityL = packSpec.capacityL;
        if (packSpec.comfortWeightG != null) prefill.comfortWeightG = packSpec.comfortWeightG;
      }
    } catch (_) { /* a spec lookup must never block the create dialog */ }
    // Carried on the prefill, which the dialog keeps whole as
    // `_editingGearItemData` — the same route `_forceCreate` takes, because
    // `updatedItem` is rebuilt from DOM fields and would drop it.
    if (allowDuplicate) prefill._allowDuplicate = true;
    try {
      if (typeof window.globalShowAddGearModalWithPrefilledItem !== 'function') return;
      window.globalShowAddGearModalWithPrefilledItem(prefill, function () {
        try { gearPackChecklistMutation('autoPack', { name: missingName }); } catch (_) {}
        try { mountGearPackWidget(slotEl, props); } catch (_) {}
        _refreshSideWidgets();
        _gpGhostConfirmSaved(fromGhostOv, missingName, missingCat, wtHint);
        _gpRepaintAfterClosetWrite(slotEl, props);
      });
    } catch (_) {}
  }

  /**
   * After a closet write launched from this pack: re-read the AUTHORITATIVE
   * closet and repaint once it lands.
   *
   * The immediate re-mount in the save callbacks can only show what the local
   * cache already held. That cache is `gearClosetStore` (`td_gear_closet`), and
   * the dialog refreshed the AllGearManager modal — not this pair — so the item
   * the user had just created was missing from the pack's closet read: the ghost
   * row kept its NOT IN CLOSET badge and the “Not in your closet” modal kept
   * listing it (user report). `gearClosetStore.refresh()` is the one path that
   * writes both keys, drops tombstoned names and announces the change.
   */
  function _gpRepaintAfterClosetWrite(slotEl, props) {
    var repaint = function () {
      try { mountGearPackWidget(slotEl, props); } catch (_) { /* best-effort */ }
    };
    try {
      var st = (typeof window !== 'undefined') ? window.gearClosetStore : null;
      if (st && typeof st.refresh === 'function') {
        // Same promise the dialog's own refresh returns, so the save costs ONE
        // read of the library however many surfaces react to it.
        st.refresh().then(repaint, repaint);
        return;
      }
    } catch (_) { /* no store on this host */ }
    repaint();
  }

  // Paint the open modal's rows. ONE builder, one options shape — the open
  // path and the repaint-refresh path must produce byte-identical markup or a
  // repaint would change the modal's identity under the user. Focus is handed
  // back to the close button when it was inside the modal, because swapping
  // innerHTML drops the focused node to <body> (a11y: focus never escapes an
  // open dialog).
  function _gpGhostPaint(rows) {
    if (!_gpGhostOv) return;    var wasFocused = false;
    try {
      wasFocused = !!(typeof document !== 'undefined' && document.activeElement
        && _gpGhostOv.contains && _gpGhostOv.contains(document.activeElement));
    } catch (_) { /* detached/hostile host — skip the focus restore */ }
    _gpGhostOv.innerHTML = _gpGhostSummaryHtml(rows || [], {
      canCreateCloset: _gpCanCreateCloset(),
      t: _tGp,
    });
    _gpGhostPainted = _gpGhostRowsSig(rows);
    if (wasFocused) {
      var cb = _gpGhostOv.querySelector ? _gpGhostOv.querySelector('[data-gp-ghost-close]') : null;
      if (cb && cb.focus) { try { cb.focus(); } catch (_) { /* best-effort */ } }
    }
  }

  function _openGhostSummary() {    _closeGhostSummary();
    var rows = _gpGhostRowsForSummary();
    if (!rows.length) return;
    try {
      if (typeof document === 'undefined' || !document.createElement || !document.body) return;
      var ov = document.createElement('div');
      ov.className = 'gw-ghost-overlay';
      ov.setAttribute('data-gp-ghost-overlay', '');
      _gpGhostOv = ov;
      _gpGhostPaint(rows);
      document.body.appendChild(ov);
      ov.addEventListener('click', function (e) {
        if (!e) return;
        var t = e.target;
        if (t === ov || (t && t.closest && t.closest('[data-gp-ghost-close]'))) { _closeGhostSummary(); return; }
        // A row's own `+ Add to Closet` is handled by handleCardClick, bound
        // on the overlay itself right below — the seam the swap drawer uses.
        // It must never be treated as a backdrop close. (It used to "bubble to
        // the card", but a <body>-teleported modal's clicks never reach the
        // card's delegation root — that is why the button dead-ended.)
        if (t && t.closest && t.closest('[data-gp-add-closet-name]')) return;
      });
      // The card handler owns the add flow (prefill, duplicate prompt, save
      // callback); bind it HERE because delegation from `card` cannot see
      // teleported nodes. A missing capture would make every row action dead —
      // say so loudly instead of failing silently.
      try {
        if (_gpGhostCardClick) ov.addEventListener('click', _gpGhostCardClick);
        else if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
          globalThis._Logger.warn('[GearPack] ghost modal: card click handler never captured — row actions will be inert');
        }
      } catch (_) { /* best-effort */ }
      ov.addEventListener('keydown', function (e) {
        if (e && e.key === 'Escape') _closeGhostSummary();
      });
      var closeBtn = ov.querySelector('[data-gp-ghost-close]');
      if (closeBtn && closeBtn.focus) { try { closeBtn.focus(); } catch (_) {} }
    } catch (_) { /* modal is best-effort — the warning row itself never blocks */ }
    _gpGhostRefreshFromCloset();
  }

  function _closeGhostSummary() {
    if (_gpGhostOv && _gpGhostOv.parentNode) {
      try { _gpGhostOv.parentNode.removeChild(_gpGhostOv); } catch (_) {}
    }
    _gpGhostOv = null;
  }

  // The rows the open modal shows: the captured snapshot, with session
  // confirmations merged — a row the user just saved stays listed (✓ Saved)
  // even after autoPack retires its ghost entry, and a row whose normalized
  // twin is already owned reads as saved rather than offering a create the
  // closet would refuse.
  function _gpGhostRowsForSummary() {
    var rows = (_gpGhostNow || []).slice();
    var seen = {};
    for (var gi = 0; gi < rows.length; gi++) {
      var gr = rows[gi] || {};
      var gkey = _normGearName(gr.name || '');
      if (gkey) seen[gkey] = true;
      if (gkey && _gpGhostSaved[gkey]) gr.saved = true;
      else if (gr.name && _gpOwnedTwinOf(gr.name)) gr.saved = true;
    }
    for (var sk in _gpGhostSaved) {
      if (!Object.prototype.hasOwnProperty.call(_gpGhostSaved, sk) || seen[sk]) continue;
      var sr = _gpGhostSaved[sk] || {};
      rows.push({ name: sr.name || '', cat: sr.cat || '', wt: sr.wt || 0, saved: true });
    }
    return rows;
  }

  // After a closet write launched FROM the ghost modal: record the
  // confirmation and reopen the modal so the row reads ✓ Saved in place
  // (remounting repaints the advisory, which closes the modal). No-op for
  // every other caller — missing rows in the card pass fromGhostOv=false, so
  // their existing flows are untouched.
  function _gpGhostConfirmSaved(fromGhostOv, name, cat, wt) {
    if (!fromGhostOv) return;
    var key = _normGearName(name || '');
    if (key) _gpGhostSaved[key] = { name: name || '', cat: cat || '', wt: Number(wt) || 0 };
    try { _openGhostSummary(); } catch (_) { /* best-effort */ }
  }

  /** The identity of what the modal is showing: one row per item, with whether
   *  it reads as owned. Only a CHANGE in this is worth a repaint. */
  function _gpGhostRowsSig(rows) {
    return (rows || []).map(function (r) {
      return _normGearName((r && r.name) || '') + (r && r.saved ? ':s' : ':n');
    }).join('|');
  }

  /** ASK THE CLOSET EVERY TIME THE MODAL OPENS (user report: "if I create or
   *  save the new item, the modal should update so we can see if the new item is
   *  now in our closet, instead of keeping showing Add to Closet").
   *
   *  `_gpGhostRowsForSummary` marks a row ✓ Saved when `_gpOwnedTwinOf` finds the
   *  item — but that reads the pack's cached closet. The save callbacks refresh
   *  it (`_gpRepaintAfterClosetWrite`), so a modal opened DURING the write, or a
   *  fresh mount reading a cache that predates the write, still offers a create
   *  the closet would now refuse: the row was added, and the button says it was
   *  not. The cache is not wrong, it is just older than the answer.
   *
   *  So the open paints from cache first (nothing waits on the network) and then
   *  re-reads through `gearClosetStore.refresh()` — the ONE seam the save path
   *  already uses, so this costs no new read pattern. The repaint is guarded on
   *  the overlay still being the OPEN one (a closed or re-opened modal is not
   *  this dialog) and on the rows actually changing, so a confirmation that
   *  agrees with what is on screen costs nothing visible. */
  function _gpGhostRefreshFromCloset() {
    var ov = _gpGhostOv;
    if (!ov) return;
    var st = null;
    try { st = (typeof window !== 'undefined') ? window.gearClosetStore : null; } catch (_) { st = null; }
    if (!st || typeof st.refresh !== 'function') return;
    var apply = function () {
      if (!_gpGhostOv || _gpGhostOv !== ov) return;
      var rowsNow = _gpGhostRowsForSummary();
      if (!rowsNow.length) { _closeGhostSummary(); return; }
      if (_gpGhostRowsSig(rowsNow) !== _gpGhostPainted) _gpGhostPaint(rowsNow);
    };
    try { st.refresh().then(apply, apply); } catch (_) { /* no transport on this host */ }
  }

  // Dead Weight data stays in the shared Gear Pack engine. The modal module
  // owns only the view/render boundary; this adapter supplies canonical rows
  // and mutations so no second checklist or persistence path is introduced.
  function _editModalDeadWeightViewModel() {
    var packed = _getPackedState();
    var used = _getUsedState();
    var usedKeys = {};
    for (var uk in used) {
      if (Object.prototype.hasOwnProperty.call(used, uk)) usedKeys[_normGearName(uk)] = used[uk];
    }
    // The audit is about what the trip CARRIED, so it reads the SAME rows the
    // checklist body drew (`_gpDrawRows`) rather than the plan/closet union: a
    // derived hydration row is part of the pack, and it used to be missing from
    // this tab entirely (user: "auto elements arent showing in ... dead weight").
    var list = _gpDrawRows(_getGearItems());
    var ghostRows = _getGhostPacked() || {};
    var listed = {};
    for (var li = 0; li < list.length; li++) {
      var listedItem = list[li] || {};
      var listedName = listedItem.name || listedItem.item || listedItem._name || '';
      var listedKey = _normGearName(listedName);
      if (listedKey) listed[listedKey] = true;
    }
    for (var ghostName in ghostRows) {
      if (!Object.prototype.hasOwnProperty.call(ghostRows, ghostName) || !ghostRows[ghostName]) continue;
      var ghostKey = _normGearName(ghostName);
      if (!ghostKey || listed[ghostKey]) continue;
      listed[ghostKey] = true;
      // `_ghost: true` is not decoration: the row-badge owner keys the purple
      // NOT-IN-CLOSET badge on it, and these rows are exactly that — packed
      // placeholders with nothing in the closet behind them. Built without the
      // flag they read as owned gear and told the reader the opposite.
      // Same weight rule as Core's merge path (`_ghostWeight`): a placeholder
      // stored without a `wt` keeps the engine's estimate here instead of
      // reading 0 g on one surface and 350 g on the next.
      var ghostEntry = ghostRows[ghostName];
      list.push({
        name: ghostName, item: ghostName, _ghost: true,
        weight: _ghostWeight(ghostEntry, ghostName, ghostEntry && ghostEntry.sub),
        category: ghostEntry && ghostEntry.cat
      });
    }
    // THE AUDIT IS EDITABLE ONCE THE PACK IS CONFIRMED, not only once the trip
    // starts (user report: the Dead Weight row CTA did nothing — the rows painted
    // as read-only `.gp-em-dw-tag` — on a pre-deploy pack the user had confirmed).
    // Confirming says "this is the bag I carry", which is the premise the
    // used/unused review works on, and it is the same act that unlocks the tab
    // (`_gpEditSegState`), so the rows must agree with the stage that let the user
    // in. An UNCONFIRMED draft stays read-only: its list is still being assembled.
    var packConfirmed = false;
    try { packConfirmed = (_readConfirmState() || {}).packedComplete === true; } catch (_) { packConfirmed = false; }
    return {
      items: list,
      packedKeys: _packedKeySet(packed),
      usedKeys: usedKeys,
      live: _gpTripPhase() !== 'pre-deploy' || packConfirmed
    };
  }

  function _toggleEditModalDeadWeight(name) {
    return _toggleUsedState(name);
  }

  /* The pack's total carried weight — the denominator the dead-weight percentage
     divides by. Summed through the SAME weight seam the rows and the companion's
     bars use (`gearResolvedWeight`), so "12% of pack" cannot be measured against
     a different pack than the one on screen. */
  function _editModalDeadWeightTotalWeight() {
    var vm = _editModalDeadWeightViewModel() || {};
    var items = Array.isArray(vm.items) ? vm.items : [];
    var packed = vm.packedKeys || {};
    var total = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i] || {};
      var name = item.name || item.item || item._name || '';
      if (!name || !_packedKeyHas(packed, name)) continue;
      total += Number(gearResolvedWeight(item)) || 0;
    }
    return total;
  }

  /* The Summary stage's printable subject. It is built from the SAME
   * `_packSummaryModel` that stage paints, so the PDF's rows, roles and dead
   * weight are the ones on screen. The default title is the trip's own name when
   * the draft has one; the document's badge still says Trip Summary. */
  function _editModalTripSummaryPayload() {
    var rows = [];
    var deadNames = [];
    var model = {};
    try { model = _packSummaryModel(_gpPackRows() || [], _getPackedState() || {}) || {}; } catch (_) { model = {}; }
    var byCat = model.byCat || {};
    var cats = [];
    for (var ck in byCat) {
      if (Object.prototype.hasOwnProperty.call(byCat, ck)) cats.push(ck);
    }
    var order = {};
    try { order = _catOrder() || {}; } catch (_) { order = {}; }
    cats.sort(function (a, b) {
      return (order[a] != null ? order[a] : 99) - (order[b] != null ? order[b] : 99);
    });
    for (var c = 0; c < cats.length; c++) {
      var list = byCat[cats[c]] || [];
      for (var r = 0; r < list.length; r++) {
        var row = list[r] || {};
        if (!row.name) continue;
        rows.push({
          name: row.name,
          category: row.cat || cats[c],
          weight: Number(row.wt) || 0,
          isWorn: row.role === 'worn',
          isConsumable: row.role === 'consumable',
          isPacked: true
        });
        if (row.unused) deadNames.push(row.name);
      }
    }
    var progress = {};
    try { progress = gearPackChecklistProgress() || {}; } catch (_) { progress = {}; }
    var tripName = '';
    try {
      var draft = _readDraft() || {};
      tripName = String(draft.tripName || draft.title || draft.name || '').trim();
    } catch (_) { tripName = ''; }
    return {
      rows: rows,
      deadNames: deadNames,
      tripName: tripName,
      progress: {
        packed: Number(progress.packed) || rows.length,
        total: Number(progress.total) || rows.length,
        pct: Number(progress.pct) || (progress.total > 0 ? Math.round((Number(progress.packed) || 0) / Number(progress.total) * 100) : 0)
      }
    };
  }

  /* The Dead Weight tab's printable subject. It is built from the SAME summary
   * the list and the companion card read, so the document cannot list a row the
   * tab does not mark unused. The note travels with the row: the tab has an
   * editor for exactly that text, and a PDF of the review is where a note about
   * why something was carried for nothing is useful. */
  function _editModalDeadWeightPrintPayload() {
    var vm = _editModalDeadWeightViewModel() || {};
    var ctx = _editModalDeadWeightCompanionContext(null);
    var sum = deadWeightSummary(vm, ctx) || {};
    var unused = Array.isArray(sum.unused) ? sum.unused : [];
    var rows = [];
    for (var i = 0; i < unused.length; i++) {
      var entry = unused[i] || {};
      var item = entry.item || {};
      var name = entry.name || item.name || item.item || '';
      if (!name) continue;
      var note = '';
      try { note = gearItemNote(name) || ''; } catch (_) { note = ''; }
      rows.push({
        name: name,
        category: entry.catKey || _catOfItem(item) || '',
        weight: Number(entry.wt) || 0,
        note: note
      });
    }
    return {
      rows: rows,
      deadG: Number(sum.deadG) || 0,
      count: Number(sum.unusedCount) || rows.length,
      packTotalG: Number(sum.packTotalG) || 0,
      pct: Number(sum.pct) || 0
    };
  }

  /* The companion card's context. Same seams the list is handed, so the two
     renderings of "how much dead weight, and where" cannot drift — and the
     actions it owns are handed OVER, never re-implemented here:
       onTagCloset — GearPackCore's `gearTagLowUtilization`, the same owner the
         trip summary's card calls (the tagging used to be a private handler
         there, which is how two surfaces end up tagging different closets).
       toggleButtonHtml / wireToggle — the shared collapsible switch, which this
         dependency-free modal module cannot import for itself. */
  function _editModalDeadWeightCompanionContext(repaint) {
    return {
      viewModel: _editModalDeadWeightViewModel,
      esc: _esc,
      fmtWt: _fmtWt,
      catIcon: _catIcon,
      catOfItem: _catOfItem,
      catLabel: _catLabel,
      // A KEY → RANK lookup, not `_catOrder` itself: that function answers with
      // the whole map, and handing it a category returned the map object rather
      // than a number — so every group fell through to this module's
      // alphabetical tiebreak and the Dead Weight tab listed the pack in a
      // different order from the checklist and the summary.
      catRank: _catRank,
      rowWeight: gearResolvedWeight,
      norm: _normGearName,
      packedHas: _packedKeyHas,
      // The plan's own family reader (Core's `gearPackHydrationKeyForName`), so
      // the review folds the cooking water and the animals' bottles into the
      // Water Carry row that already holds them instead of listing them as
      // separate items with their own dead-weight verdict (user report
      // 2026-12-11). A stored plan row is a NAME with no machine key, which is
      // why this has to be the classifier and not `_hydKey`.
      hydKeyForName: gearPackHydrationKeyForName,
      // Whether this row can be answered with "mark it Worn" — the SAME
      // resolver the row's own toggle uses (`_countsAs`), so the dead-weight
      // hint only offers exits that exist. A consumable cannot be worn, and
      // the plan's Water Carry is one (user request: "in this case we cannot
      // mark it worn so remove that part of the sentence").
      canWear: function (item) {
        try {
          var nm = (item && (item.name || item.item || item._name)) || '';
          return _countsAs(nm, item) !== 'consumable';
        } catch (_) { return true; }
      },
      t: _tGp,
      tFormat: _tGpFormat,
      icon: _gpModalIcon,
      refresh: repaint,
      toggleButtonHtml: cardToggleButtonHtml,
      wireToggle: wireCardToggle,
      // The RESULT OBJECT, not a count: the card's toast has to be able to say
      // how many flagged rows could not be tagged because they are packed
      // placeholders with nothing in the closet. A bare number here is what
      // made that unreportable.
      onTagCloset: function () {
        try {
          // The counts travel WHOLE: `planDerived` is the reason a Water Carry
          // row cannot be tagged, and dropping it here is how the toast lost
          // its ability to say why.
          return gearTagLowUtilization() || { tagged: 0, notInCloset: 0, planDerived: 0 };
        } catch (_) { return { tagged: 0, notInCloset: 0, planDerived: 0 }; }
      }
    };
  }

  /* Mark EVERY flagged row used, in one press.
   *
   * It clears the flags rather than writing `true` across the whole map: an
   * item nobody ever flagged is not a claim that it was used, it is an absence
   * of one, and writing fifteen `true`s to fix two rows would leave a map that
   * says every item was used on every trip that ever had a review. Only the
   * explicit `false` entries are removed, through the owner's writer so the
   * Gear Pack card, the weight card and this tab land on the same map.
   *
   * @returns {number} how many flags were cleared. */
  function _clearEditModalDeadWeightFlags() {
    var used = _getUsedState() || {};
    var next = {};
    var cleared = 0;
    for (var name in used) {
      if (!Object.prototype.hasOwnProperty.call(used, name)) continue;
      if (used[name] === false) { cleared++; continue; }
      next[name] = used[name];
    }
    if (!cleared) return 0;
    try { _setUsedState(next); } catch (_) { return 0; }
    return cleared;
  }

  function _renderEditModalDeadWeightForHost(mainEl, view) {
    renderGearPackDeadWeight(mainEl, {
      viewModel: _editModalDeadWeightViewModel,
      esc: _esc,
      fmtWt: _fmtWt,
      catIcon: _catIcon,
      catOfItem: _catOfItem,
      // The row's OWN visual (photo → emoji → thumb), the same resolver the
      // checklist rows use — a dead-weight row used to print the CATEGORY
      // glyph, so the same item showed 👕 on the tab beside it and 🧥 here
      // (user report: "the dead weight list doesn't show the right icons for
      // the items, just default ones").
      itemVisual: _itemVisual,
      // Grouping is by the OWNER's category, in the OWNER's order and labelled
      // by the OWNER. A second category ordering inside the modal is how the same
      // bag ends up listed two different ways in two places.
      catLabel: _catLabel,
      catRank: _catRank,
      // The rows inside a category are ordered the way the CHECKLIST paints
      // them — by canonical subcategory — so the two tabs list one bag in one
      // sequence. The rule is Core's, beside the bucketing it mirrors.
      rowSubRank: _checklistSubRank,
      // The plan's own family reader — see the sibling context above.
      hydKeyForName: gearPackHydrationKeyForName,
      // The weight seam, handed down so the modal does NOT re-derive it.
      rowWeight: gearResolvedWeight,
      // Clicking a row opens the SHARED GearItemDetail popover — the same dialog
      // the pack rows and the optimizer show — so a dead-weight review can
      // answer "what exactly is this?" without leaving the tab.
      detailHtml: function (item) {
        try {
          return _buildQaDetailHtml(item, {
            name: item.name || item.item || item._name || '',
            wt: gearResolvedWeight(item),
            // The row is already PACKED onto the checklist this tab reviews,
            // so its popover offers no "+ Add to Pack" and no Full Details —
            // both actions describe getting the item ONTO the list (user
            // request). Quick-add keeps them; see `_buildQaDetailHtml`.
            readOnly: true
          });
        } catch (_) { return ''; }
      },
      // The row's own click belongs to the HOST, not to the modal module: the
      // shared GearItemDetail popover has to be REVEALED (its shell ships with
      // `hidden`), then measured against the box that actually clips it, lifted
      // clear of that box, and every other row's popover closed in the same
      // pass. That is `_openRowDetailPop`, the function the checklist rows call
      // — so a dead-weight review opens the SAME dialog with the SAME geometry
      // instead of a second tappable-row implementation. The Dead Weight list
      // has no pack card inside the modal main, so the walk root is passed
      // explicitly (see `_syncGpPopCardClass`); the return value is "this row's
      // popover was open and has now been closed".
      onRowDetails: function (rowEl) {
        try { return _openRowDetailPop(mainEl, rowEl, mainEl) === true; } catch (_) { return null; }
      },
      norm: _normGearName,
      packedHas: _packedKeyHas,
      // Which rows are NOT in the closet is ONE rule with one owner
      // (`_packedRowBadges`, shared with the checklist rows and the Packed
      // Items Summary). It is handed over, not re-derived: a second copy is how
      // the Summary ended up printing half a row's badges.
      rowBadges: function (item) {
        try { return _packedRowBadges(item) || { html: '', cls: '' }; } catch (_) { return { html: '', cls: '' }; }
      },
      // The item's NOTE, and the ONE owner that writes it (user request: "adding
      // notes to a non used element (it should update the item's note)").
      // `rowNote` answers null for a row with no closet record — the placeholders
      // this tab also lists — which is what keeps the note control off rows where
      // saving would have nowhere to land.
      rowNote: function (item) {
        try { return gearItemNote(item && (item.name || item.item || item._name)); } catch (_) { return null; }
      },
      onSaveNote: function (name, note) {
        var res = null;
        try { res = gearSetItemNote(name, note); } catch (_) { res = null; }
        if (res && res.ok) {
          if (window.globalShowToast) {
            window.globalShowToast(_tGp('widget.gearpack.modal.deadweight.noteSaved', 'Note saved'), name);
          }
          return true;
        }
        // A refusal is STATED, not swallowed: the editor stays open (the modal
        // module only closes it on `true`), so the words are still there while
        // the toast says why they could not be kept.
        if (window.globalShowToast) {
          window.globalShowToast(
            _tGp('widget.gearpack.modal.deadweight.noteNoCloset', 'Add this item to your closet to keep a note'),
            name);
        }
        return false;
      },
      // The percentage context ("… 12% of pack") was rendered by the list but
      // never FED, because no caller passed this — so the figure the reader
      // checks the companion's bars against had never once appeared. The total
      // comes from the same seam the bars divide.
      packTotalWeight: function () {
        return _editModalDeadWeightTotalWeight();
      },
      // The footer owns the filter flag; the list asks. Passed as a function so
      // the two cannot read a stale copy of it.
      filterUnused: deadWeightFilterActive,
      t: _tGp,
      tFormat: _tGpFormat,
      icon: _gpModalIcon,
      // The order control repaints through the host, so the companion's bars are
      // rebuilt with the same numbers in the same pass.
      onRerender: function () {
        _renderEditModalDeadWeightForHost(mainEl, view);
        var el = view && view.element ? view.element() : null;
        if (el) _refreshEditModalCompanion(el, 'deadweight', null, null, false);
      },
      // THE PLAN'S ONE VERDICT (user request 2026-12-11: "hydratation and
      // nutrition is a group with only 1 row"). The section is one packed
      // thing, so one press marks every line of it — written ONCE through the
      // used-state owner, announced once, and confirmed with one toast naming
      // the plan rather than six naming single meals.
      onTogglePlanMany: function (names, markUnused) {
        var list = Array.isArray(names) ? names : [];
        var state = _getUsedState();
        for (var pi = 0; pi < list.length; pi++) {
          if (!list[pi]) continue;
          state[_checklistKeyFor(state, list[pi])] = markUnused ? false : true;
        }
        _setUsedState(state);
        _renderEditModalDeadWeightForHost(mainEl, view);
        var elPlan = view && view.element ? view.element() : null;
        if (elPlan) _refreshEditModalCompanion(elPlan, 'deadweight');
        if (typeof window.atHydrateHeroTools === 'function') {
          try { window.atHydrateHeroTools(document.getElementById('shell-canvas')); } catch (_) {}
        }
        if (window.globalShowToast) window.globalShowToast(
          markUnused
            ? _tGp('widget.gearpack.modal.deadweight.markedPlanUnused', 'Plan marked unused')
            : _tGp('widget.gearpack.modal.deadweight.markedPlanUsed', 'Plan marked used'),
          'success');
      },
      onToggle: function (name) {
        var isUnused = _toggleEditModalDeadWeight(name);
        _renderEditModalDeadWeightForHost(mainEl, view);
        var element = view && view.element ? view.element() : null;
        // Dead Weight is not Edit Pack, so the advice dock is cleared here — the
        // same rule `onContentChange` applies with the controller's own mode.
        if (element) _refreshEditModalCompanion(element, 'deadweight');
        if (typeof window.atHydrateHeroTools === 'function') {
          try { window.atHydrateHeroTools(document.getElementById('shell-canvas')); } catch (_) {}
        }
        if (window.globalShowToast) window.globalShowToast(
          isUnused ? _tGp('widget.gearpack.modal.deadweight.markedUnused', 'Marked unused') : _tGp('widget.gearpack.modal.deadweight.markedUsed', 'Marked used'),
          name);
      }
    });
  }

  // ── Edit Pack modal: segmented mode switch (user request) ─────────────
  // EDIT PACK (checklist) / DEAD WEIGHT (used-unused audit) / SUMMARY
  // (read-only card). Re-mounts the modal's main canvas per mode; the
  // companion cards stay mounted for every mode so the weight/category
  // breakdown never disappears.
  // ── Ghost rows, NAMED in the checklist (debug) ────────────────────────
  // A ghost is "packed but not in the closet": one entry in
  // `td_gear_packed_missing`. The packed COUNTS read that map (the universe
  // pushes every packed ghost), so a ghost the list never draws made the stage
  // caption say "44 of 45 packed" over a 44-row checklist where the 45th could
  // not be found or unticked (user report 2026-11-21).
  //
  // The debug lists only ghosts that are NOT already rendered as checklist rows
  // in the current canvas. Packed NOT-IN-CLOSET placeholders that _mergeGhostRows
  // merged into the list DO render as normal checklist rows (`data-gp-item`) —
  // they are reconciled and must not appear here, or the section reports rows
  // the user can already see and tick.
  //
  // The rows are deliberately NOT `data-gp-item` / `data-gp-missing`:
  // `discoverVisiblePackNames` counts exactly those two selectors, and a debug
  // row that joined the count would be explaining a number it had just changed.
  // It is a disclosure, closed by default, because this is a reconciliation
  // surface, not part of the pack.
  function _gpGhostDebugNode(mainEl) {
    var ghosts = null;
    try { ghosts = _getGhostPacked() || {}; } catch (_) { ghosts = null; }
    if (!ghosts) return null;
    if (typeof document === 'undefined' || !document.createElement) return null;
    var names = [];
    for (var name in ghosts) {
      if (!Object.prototype.hasOwnProperty.call(ghosts, name)) continue;
      if (!ghosts[name]) continue;
      // Already rendered as a checklist row (owned/merged ghost/missing rec) —
      // reconciled, not a "ghost row with no checklist row".
      if (mainEl && mainEl.querySelector) {
        var esc = (typeof CSS !== 'undefined' && CSS && typeof CSS.escape === 'function')
          ? CSS.escape(String(name))
          : String(name).replace(/["\\]/g, '\\$&');
        try {
          if (mainEl.querySelector('[data-gp-item="' + esc + '"], [data-gp-missing="' + esc + '"]')) continue;
        } catch (_) {}
      }
      names.push(name);
    }
    if (!names.length) return null;
    names.sort(function (a, b) { return String(a).localeCompare(String(b)); });
    var box = document.createElement('details');
    box.className = 'gp-ghost-debug';
    box.setAttribute('data-gp-ghost-debug', '1');
    var sum = document.createElement('summary');
    sum.className = 'gp-ghost-debug-sum';
    sum.textContent = _tGp('widget.gearpack.ghostDebug.title', 'Ghost rows (debug)')
      + ' \u00b7 ' + names.length;
    box.appendChild(sum);
    var hint = document.createElement('p');
    hint.className = 'gp-ghost-debug-hint';
    hint.textContent = _tGp('widget.gearpack.ghostDebug.hint',
      'Packed rows with no checklist row. Listed here so the packed count can be reconciled with the list.');
    box.appendChild(hint);
    var list = document.createElement('ul');
    list.className = 'gp-ghost-debug-list';
    for (var i = 0; i < names.length; i++) {
      var key = names[i];
      var g = ghosts[key] || {};
      var li = document.createElement('li');
      li.className = 'gp-ghost-debug-row';
      li.setAttribute('data-gp-ghost-debug-name', String(g.name || key));
      var nm = document.createElement('span');
      nm.className = 'gp-ghost-debug-name';
      nm.textContent = String(g.name || key);
      li.appendChild(nm);
      var meta = [String(g.cat || ''), String(g.sub || ''),
        (Number(g.wt) || 0) ? (Number(g.wt) || 0) + ' g' : '']
        .filter(Boolean).join(' \u00b7 ');
      if (meta) {
        var mt = document.createElement('span');
        mt.className = 'gp-ghost-debug-meta';
        mt.textContent = meta;
        li.appendChild(mt);
      }
      list.appendChild(li);
    }
    box.appendChild(list);
    return box;
  }

  function _gpMountEditModalCanvas(mainEl, mountCanvas, props, mode) {
    if (!mainEl) return;
    var mountProps = Object.assign({}, props || {}, mode === 'summary'
      ? { forceEdit: false, mode: 'summary', readOnly: true, activeTripSummary: false }
      : { forceEdit: true, mode: 'checklist', readOnly: false, activeTripSummary: false });
    try { mountCanvas(mainEl, mountProps); } catch (_) {}
    // A legacy bridge can be present but stale/no-op during early boot. A
    // successful checklist mount always paints something (including its empty
    // state), so retry through this module's canonical function before giving
    // up rather than leaving the user with a blank modal canvas.
    if (!mainEl.innerHTML) {
      try { mountGearPackWidget(mainEl, mountProps); } catch (_) {}
    }
    if (!mainEl.innerHTML) {
      mainEl.innerHTML = '<div class="gp-em-load-error" role="alert">' +
        _esc(_tGp('widget.gearpack.modal.loadError', 'The gear checklist could not be loaded. Close this dialog and try again.')) +
        '</div>';
    }
    // AFTER the canvas mounts, never inside its markup: the renderer owns the
    // pack list, and the debug section is appended to the modal column. A
    // repaint re-enters here, so the section is replaced, not stacked.
    if (mode !== 'summary' && mainEl.querySelector) {
      try {
        var priorDebug = mainEl.querySelector('[data-gp-ghost-debug]');
        if (priorDebug && priorDebug.parentNode) priorDebug.parentNode.removeChild(priorDebug);
        var ghostDebugNode = _gpGhostDebugNode(mainEl);
        if (ghostDebugNode) mainEl.appendChild(ghostDebugNode);
      } catch (_) { /* a debug surface must never break the checklist */ }
    }
  }

  // THE LOAD MAP AS A VIEW. `mountGearLoadMapView` is the load-map module's own
  // renderer mounted into THIS canvas — the same builder its dialog paints, so
  // the stage cannot describe a different bag than the one in the pack.
  function _renderEditModalPackMap(mainEl) {
    if (!mainEl) return;
    var ok = false;
    try {
      ok = typeof mountGearLoadMapView === 'function' && mountGearLoadMapView(mainEl) === true;
    } catch (_) { ok = false; }
    if (!ok) {
      mainEl.innerHTML = '<div class="gp-em-load-error" role="alert">'
        + _esc(_tGp('widget.gearpack.modal.loadMapError',
          'The load map could not be drawn. Close this dialog and try again.')) + '</div>';
    }
  }

  /* The CONFIRM stage's view data: the pack's own progress and the gate's own
   * state, read through the same pair the strip reads. The view writes nothing —
   * confirming stays the footer's one control — so there is no seam here that
   * could disagree with it. */
  function _renderEditModalMode(session, nextMode, mainEl, view) {
    if (!session || !mainEl) return;
    var mode = nextMode;
    if (mode === 'packmap') { _renderEditModalPackMap(mainEl); return; }
    if (mode === 'summary') { _renderEditModalSummary(mainEl); return; }
    var props = session.props || {};
    var mountCanvas = (typeof window !== 'undefined' &&
      typeof window.mountGearPackWidget === 'function' &&
      window.mountGearPackWidget !== mountGearPackWidget)
      ? window.mountGearPackWidget
      : mountGearPackWidget;
    if (mode === 'deadweight') {
      _renderEditModalDeadWeightForHost(mainEl, view);
    } else {
      _gpMountEditModalCanvas(mainEl, mountCanvas, props, mode);
    }
  }

  // Compatibility seam for the checklist renderer: the modal controller is the
  // only state owner, while this renderer still consumes the ONE widget engine.
  function _setEditModalMode(ov, requested, slotEl, props) {
    if (!_gearPackEditModalController.isOpen()) return false;
    if (slotEl && !_gearPackEditModalController.ownsSlot(slotEl)) return false;
    return _gearPackEditModalController.setMode(requested);
  }

  // ── A bulk pack mutation repaints the SIDE STACK ─────────────────────────
  // A pack has three cards stating it: the pack canvas, the modal's own aside
  // (weight + category + advisory) and the Active Trip side stack
  // (`#at-side-weight-content`). They repaint
  // through DIFFERENT paths, and the bulk actions only had two of the three.
  //
  // Measured: a row checkbox repaints all of them — it re-mounts the canvas and
  // calls `_refreshSideWidgets`, and its click also reaches the modal's own
  // refresh. Pack All / Unpack All live in the FOOTER, whose handler already
  // calls the modal's `refresh()` (so the aside + the fraction were fine) but
  // never touched the side stack: the Category Distribution kept the
  // distribution it had before the press, so packing or clearing the whole list
  // left a card describing a pack that no longer existed (user report: "this is
  // not updated when I unpacked or packed all").
  //
  // So this is ONE missing call, not a new refresh protocol: the bulk paths take
  // the same `_gpRefreshSideStackCards` the row path takes. It lives at module
  // scope (the mount's `_refreshSideWidgets` delegates here) because the footer
  // adapter is module-scoped and cannot reach the mount's closure.
  // …ON THE NEXT FRAME (user request 2026-11-22): this is a SECOND full card
  // (the weight breakdown reads every row), and running it inline made the row
  // the user just ticked wait behind it. The pack's own paint is the tick's
  // answer, so the side card is scheduled and the row lands first. rAF is the
  // browser's frame seam; a host without one (Node suites, a partial boot) has
  // no frame to wait for and runs it now, which keeps the repaint ordering
  // pinned by the existing tests honest.
  var _gpSideRefreshQueued = false;
  // One frame-deferred re-mount for the plan section's press. The press paints
  // its own tick immediately; this flag keeps a second press in the same frame
  // from queueing a second whole-card render (see the section branch in
  // `handleCardClick`).
  var _gpSecRemountQueued = false;
  function _gpRefreshSideStackCards() {
    var run = function () {
      try {
        var wSlot = document.getElementById('at-side-weight-content');
        if (wSlot && window.mountGearWeightWidget) window.mountGearWeightWidget(wSlot);
      } catch (_) {}
    };
    try {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        if (_gpSideRefreshQueued) return;
        _gpSideRefreshQueued = true;
        window.requestAnimationFrame(function () { _gpSideRefreshQueued = false; run(); });
        return;
      }
    } catch (_) { /* fall through to the synchronous path */ }
    run();
  }

  // ── Edit Pack modal: foot adapter ─────────────────────────────────────
  // GearPackEditModal owns the horizontal progress-card markup, visible-row
  // discovery, and all footer event wiring. This adapter only supplies
  // canonical checklist reads, mutations, toasts, and shared-engine seams.
  // ONE resolver for "under what name does this row pack?" — user request:
  // the "not in closet" rows in the Edit-Pack modal are packable and unpackable
  // like every other row, which means the FOOTER has to count them too.
  //
  // It cannot simply read the row's own name. A recommendation row that has a
  // CLOSET MATCH must pack the REAL owned item's name, not the recommendation's
  // (audit fix: the "Pack adidas t shirt blue" checkbox used to pack a
  // 'Merino Base Layer' ghost instead of the owned t-shirt). The pack is keyed
  // by item name, so if the footer counted the recommendation name while the
  // checkbox packed the owned one, the fraction and the Pack All badge would
  // disagree with what is actually in the pack — the footer is a CAPTION for the
  // list it sits under, and a caption that miscounts is the defect the footer
  // was rebuilt to remove.
  //
  // So the rule lives ONCE, here, and both the row checkbox and the footer's
  // row discovery call it. A second copy of "what name does this pack under" is
  // the D8 shape this repo has now fixed in three places.
  // The missing/recommendation list is a PARAMETER, not a captured variable.
  // This function is module-scope while `_currentMissing` is declared inside
  // `mountGearPackWidget`, so reading the variable from here raised a
  // ReferenceError — which `discoverVisiblePackNames`'s defensive `catch`
  // swallowed, so the footer silently saw an EMPTY list and fell back to the
  // whole-closet universe (its own "18 rows" and "0 names" disagreed, and the
  // reported symptom was Pack All doing nothing). Passing the list keeps this
  // a pure function of its argument, with no scope to get wrong.
  function _resolvePackNameForRow(missingList, rawName) {
    var name = String(rawName == null ? '' : rawName);
    if (!name) return '';
    var list = missingList || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m && m._name === name) {
        var owned = m._closetMatch && (m._closetMatch.name || m._closetMatch.item);
        return owned || name;
      }
    }
    return name;
  }

  /* The footer's context. MODULE scope, like the rest of the adapter — and its
     `onConfirm` used to name the MOUNT's `slotEl` / `props` to close the modal,
     which is not in scope here. That line threw a ReferenceError, swallowed by
     the surrounding `try {} catch (_) {}`, so pressing "Update gear" persisted
     the pack and LEFT THE MODAL ON SCREEN (user report). The test that claimed
     to cover this only asserted the string `_closeEditPackModal` appeared in the
     adapter — which a call that can never run satisfies just as well.

     So the dismissal goes through the CONTROLLER, which is a singleton and
     therefore owns the one open session: there is no slot to guess and no other
     widget's modal it could close by mistake. `teardown` restores focus to the
     session's own opener. */
  // ── The Edit Pack header action cluster ──────────────────────────────────
  // 2 destination buttons (Gear Closet · Gear Optimizer), a separator, then the
  // 2 reports the footer used to hold (Pack Load Map · Summary) — replacing the
  // static "Toggles save to your pack instantly." note the user asked to trade
  // away (the note itself stays, visually hidden, so the dialog's
  // `aria-describedby="gp-em-help"` contract is unchanged). The footer no longer
  // renders the reports: this cluster is the ONE place they live, so they are
  // present in every tab without a per-tab copy. Rebuilt by the host on every
  // refresh, so the disabled state follows the pack.
  /** Is the open edit-pack dialog in READ-ONLY SUMMARY mode? Read from the
   *  controller's own session, which is the one place the flag is decided, so the
   *  header, the footer and the body cannot disagree about the mode. */
  function _gpEditModalSummary() {
    try {
      var s = _gearPackEditModalController && typeof _gearPackEditModalController.session === 'function'
        ? _gearPackEditModalController.session() : null;
      return !!(s && s.summary);
    } catch (_) { return false; }
  }

  /** Has the trip on screen already been finished? Asked through the published
   *  bridge first (the shell's own rule) and the checklist progress pair second,
   *  so this never reads the confirm-state key itself. */
  function _gpTripFinished() {
    try {
      if (typeof window !== 'undefined' && typeof window.atTripIsFinished === 'function') {
        return !!window.atTripIsFinished();
      }
    } catch (_) { /* fall through to the progress pair */ }
    try {
      var p = gearPackChecklistProgress();
      return !!(p && p.confirmState && p.confirmState.tripState === 'complete');
    } catch (_) { return false; }
  }

  function _gpEditHeadActionsHtml(opts) {
    /* READ-ONLY SUMMARY: the two REPORTS are removed (user request: "the how to
       pack is not necessary, and the View summary buttons aren't necessary
       either"). Both describe the LIVE pack — How to Pack draws the live
       checklist, View summary opens the live pack summary — so in a review of a
       closed trip they are doors onto state this dialog is not showing. The
       Closet DESTINATION stays: it is where the user goes next. */
    var summaryOnly = !!(opts && opts.summary);
    var btn = function (act, ico, label, title, off) {
      return '<button type="button" class="gp-em-head-btn" data-gp-em-act="' + act + '"'
        + (title ? ' title="' + _esc(title) + '"' : '') + (off || '') + '>'
        + '<span class="gp-em-head-ico" aria-hidden="true">' + ico + '</span>'
        + '<span class="gp-em-head-lbl">' + _esc(label) + '</span></button>';
    };
    // The destinations are named for WHERE they go, in the dialog's own
    // vocabulary: this header already sits on the Gear Pack, so repeating
    // "Gear" on both buttons was noise (user request: "rename to Closet … and
    // this one … rename it to Optimizer"). The panels themselves keep their
    // full names.
    var svgCloset = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 3 8l9 5 9-5-9-5z"></path><path d="M3 13l9 5 9-5"></path><path d="M12 8v10"></path></svg>';
    var closetLbl = _tGp('widget.gearpack.v2.scCloset', 'Closet');
    // The Optimizer destination is GONE (user request): the header keeps the
    // single door the dialog needs. The card's own ⚙
    // (`data-gp-action="open-gear-optimizer"`) and the v2 destinations row are
    // still the routes into the optimizer.
    var destButtons = btn('closet', svgCloset, closetLbl, closetLbl, '');
    // THE TWO REPORTS ARE STAGES NOW (How to Pack, Summary), and the Optimizer
    // is reached from the pack card itself, so the header keeps ONE destination:
    // a control that leaves this dialog belongs beside the title, while the views
    // it offers belong in the flow strip below.
    return destButtons;
  }

  /* ── ONE owner of "what Pack All packs" ────────────────────────────────────
 *
 * THREE callers used to answer this question three ways:
 *
 *   1. The Edit Pack FOOTER passes the modal's drawn rows
 *      (`discoverVisiblePackNames` → `[data-gp-item], [data-gp-missing]`).
 *   2. The bulk bridge (`gearPackChecklistProgress.packAll`) passes the
 *      checklist ∪ the plan-derived hydration rows.
 *   3. The Pack advice card passed NOTHING, so `gearPackChecklistMutation`
 *      took its no-names branch — which unions the WHOLE owned gear closet
 *      (`_gearUniverse`). User report: "this packs the whole gear closet!
 *      instead of the elements added to the gear checklist". The card's own
 *      doc comment claimed it went through "the SAME packAll the footer uses";
 *      it did not, and that gap is the bug.
 *
 * One answer now. While the Edit Pack modal is open its list IS the subject
 * (the footer is a caption for the list it sits under); outside it, the
 * checklist the user has ∪ the plan-derived rows the pack card lists, which
 * is what the bulk bridge already meant.
 *
 * It NEVER answers an empty list as "no names" — that is the branch that
 * packs the whole universe. An empty answer comes back as `names: []` and every
 * caller treats it as "nothing to pack", so the closet can only be reached by a
 * caller that deliberately asks for it by name.
 *
 * Answers `{ names, derived }`: `derived` is the subset the hydration engine
 * re-derives on every render, which `packAll` must never register a ghost for
 * (see `_gpRunPackAll`). */
function _gpPackAllTargetNames(opts) {
  var derived = [];
  // The COUNT seam asks for the checklist, not for what the modal is currently
  // showing. With the Edit Pack modal open over a filtered/partial list the
  // advice card stated that list's size (5) while the footer beside it said
  // "21 remaining" — two numbers for one pack (user report: "it is not
  // detecting correctly the elements in the check list"). The modal's rows are
  // the right TARGET for a bulk pack; they are the wrong SUBJECT for a sentence
  // about the checklist.
  var ignoreModal = !!(opts && opts.ignoreModal);
  try {
    if (!ignoreModal && _gearPackEditModalController.isOpen()) {
      var main = _gearPackEditModalController.main();
      var visible = main
        ? discoverVisiblePackNames(main, _normGearName, _resolvePackNameForRow)
        : [];
      // An open modal with a non-empty list is the strongest statement of
      // "the pack is these rows"; it wins over the storage-derived answer.
      if (visible && visible.length) return { names: visible, derived: derived };
    }
  } catch (_) { /* fall through to the storage answer */ }
  var names = [];
  try {
    var map = _getPackedState() || {};
    for (var nk in map) {
      if (Object.prototype.hasOwnProperty.call(map, nk) && nk) names.push(nk);
    }
  } catch (_) { return { names: [], derived: derived }; }
  try {
    if (_readHydrationPackMode() !== 'MANUAL') {
      var rows = _gpHydRows();
      for (var hr = 0; hr < rows.length; hr++) {
        var hname = rows[hr] && rows[hr].name;
        if (!hname) continue;
        derived.push(hname);
        if (names.indexOf(hname) === -1) names.push(hname);
      }
    }
  } catch (_) { /* the checklist alone is still a valid target */ }
  return { names: names, derived: derived };
}

/* The one bulk PACK write. Ghost metadata is the Edit Pack modal's
 * recommendation facts, exactly as before: without it a "not in closet" row
 * packed by a bulk action vanishes on the next render. Shared so the footer's
 * Pack All, the advice card's "Pack them all" and the bulk bridge cannot
 * disagree about ghosts, worn layers or Counts-As.
 *
 * `opts.derivedNames` marks PLAN-DERIVED rows (the hydration engine's Water
 * Carry / Food Rations / Electrolyte Tabs). They are re-derived on every
 * render, so a ghost for one renders the row a SECOND time as a purple
 * NOT-IN-CLOSET placeholder. The mount publishes the same fact for the rows
 * it drew (`_setRenderedExtraRows` → `_renderedExtraMeta`), but that cannot be
 * relied on here: this seam also runs without a mount, and a pack on a surface
 * that never mounted the checklist card would carry the duplicate.
 *
 * Deliberately NO toast: each caller already owns its own confirmation
 * wording (the footer and the advice card share the modal's words; the bulk
 * bridge is silent so its non-modal caller can toast once). */
function _gpRunPackAll(names, opts) {
  if (!Array.isArray(names) || !names.length) return null;
  // `opts.missingList` is the Edit Pack modal's recommendation rows — the only
  // caller that HAS them passes them; the bulk bridge does not, and a row with
  // no facts here simply gets no ghost (owned rows never needed one).
  var missingList = (opts && opts.missingList) || [];
  var ghostMeta = {};
  for (var gi = 0; gi < missingList.length; gi++) {
    var gm = missingList[gi];
    if (!gm) continue;
    var gname = gm._name || gm.name || gm.item;
    if (!gname) continue;
    // An OWNED pick writes no placeholder (it is in the closet), but the tier it
    // was packed from still has to be recorded — that record is the ✨ the packed
    // row wears (see `td_gear_pack_picks`). `owned` says "remember the tier, write
    // no ghost".
    if (gm._closetMatch) {
      ghostMeta[gname] = { owned: true, tier: gm._badge || undefined };
      continue;
    }
    ghostMeta[gname] = {
      // Same three facts the row's own checkbox records, resolved the
      // same way. `category` and `sub` are the category pair (without the
      // sub the seed cannot be reclassified, which is what filed every
      // bulk-packed placeholder under Clothing); `countsAs` is the row's
      // own Counts-As, without which Pack All reset every Worn and
      // Consumable row to Carry. `_layer.cat` was read here too and is
      // always undefined — LAYERS carries no `cat` — so the chain always
      // landed on the 'Clothing' literal.
      category: _statedCategory(gm),
      sub: undefined,
      weight: gm.wt != null ? gm.wt : gm.weight,
      layer: gm._layer && gm._layer.cls,
      must: gm._must === true,
      rec: gm._badge === _tierWord('OPTIONAL') && gm._must !== true,
      // The PICK's own tier, which `rec` cannot express (see `_ghostPayload`).
      tier: gm._badge || undefined,
      countsAs: _rowCountsAs(gname, gm, {
        hasClosetMatch: false,
        layerCls: gm._layer && gm._layer.cls
      })
    };
  }
  // The derived flag travels WITH the row rather than replacing the rest of
  // its facts: a derived row can also be a recommendation, and dropping its
  // category here would file the ghost under the Clothing canonical seed.
  var derived = (opts && opts.derivedNames) || [];
  for (var dv = 0; dv < derived.length; dv++) {
    var dvName = derived[dv];
    if (!dvName) continue;
    // A DERIVED ROW IS A CONSUMABLE (user report 2026-11-28: a packed
    // "Pastillas de electrolitos" showed "llevado"). The hydration engine's
    // rows are water, electrolytes and pet food — the trip eats and drinks
    // them — so their Counts-As is not a question to guess at from the name.
    // It was guessed anyway (this loop handed the ghost only `{ derived: true }`,
    // so `_ghostWeightType` fell back to an ENGLISH name classifier and stored
    // `carry` for a Spanish row). The facts that WAITED for this row still win:
    // a caller that knows better overwrites the default.
    ghostMeta[dvName] = Object.assign({ derived: true, countsAs: 'consumable' }, ghostMeta[dvName] || {});
  }
  // …and the plan that added a row, when the caller knows (the meal plan's
  // picks). Without it a bulk-packed meal placeholder is filed as an anonymous
  // NOT-IN-CLOSET row instead of naming the plan.
  // …and the meal's own FACTS ride with its name. A bulk write is handed names,
  // so without them the placeholder a plan meal was packed into weighed 0 g and
  // was filed under Essentials — the row's own 🎒 stored grams, filing and
  // glyph for the same meal (user report: "same with this button"). The facts
  // are what `addMealRow` recorded for exactly this kind of row, so a caller
  // that only knows names still stores the row the single press stores.
  var planNames = (opts && opts.planNames) || {};
  for (var pn in planNames) {
    if (!Object.prototype.hasOwnProperty.call(planNames, pn) || !planNames[pn]) continue;
    var pnFacts = _planMealFacts[pn] || _planMealFacts[_normGearName(pn)] || {};
    ghostMeta[pn] = Object.assign({}, pnFacts, ghostMeta[pn] || {}, { src: 'plan' });
  }
  // …and a caller need not REMEMBER to say which rows the plan authored: the
  // pack already answers that per name (the plan's write record, a packed
  // placeholder, the hydration name families). Every Pack All presses the same
  // write, but only the plan band's own button and the shared bridge passed
  // `planNames` — the Edit Pack modal's Pack All passes names alone, so a meal
  // packed from there became an anonymous NOT-IN-CLOSET placeholder: it fell
  // out of the plan band (7 rows became 4), lost its plan badge, and the band's
  // "Unpack all" no longer reached it (user report 2026-11-29: "when I pack
  // them all show fewer"). Authorship is asked HERE, for every name, so no
  // caller can pack a plan row bare.
  for (var authI = 0; authI < names.length; authI++) {
    var authName = String(names[authI] || '');
    if (!authName) continue;
    if (ghostMeta[authName] && ghostMeta[authName].src === 'plan') continue;
    var authNorm = '';
    try { authNorm = _normGearName(authName); } catch (_) { authNorm = authName; }
    var authored = false;
    try {
      authored = gearPackIsPlanRow(authName) === true
        || gearPackIsHydrationPlanName(authName) === true
        || !!(authNorm && _planMealFacts[authNorm]);
    } catch (_) { authored = false; }
    if (!authored) continue;
    var authFacts = _planMealFacts[authName] || _planMealFacts[authNorm] || {};
    ghostMeta[authName] = Object.assign({}, authFacts, ghostMeta[authName] || {}, { src: 'plan' });
  }
  return gearPackChecklistMutation('packAll', { names: names, ghostMeta: ghostMeta }) || null;
}

  function _editModalFooterContext(mode, missingList) {
  return {
      mode: mode || 'edit',
      progress: gearPackChecklistProgress,
      packedKeys: function () { return _packedKeySet(_getPackedState()); },
      packedHas: _packedKeyHas,
      norm: _normGearName,
      // THE PLAN'S LINES ARE ONE ROW in the footer's fraction (see
      // `packListCounts`). Core's SECTION predicate is the answer to give: the
      // bridge's `isPlanRow` only knows `td_gear_plan_rows`, so a plan row the
      // sync wrote (the meals, the auto essentials) was not recognised and the
      // footer counted all seven lines — "5 of 40 Packed" over a band whose own
      // head states "1 row from the plan" (user report 2026-12-11).
      isPlanRow: gearPackIsPlanSectionRow,
      planSectionPacked: function () { return gearPackPlanSectionPacked() === true; },
      // The same resolver the row checkbox uses, so the footer's counts and its
      // Pack All target name the same things the user would pack by clicking.
      resolvePackName: function (rawName) { return _resolvePackNameForRow(missingList, rawName); },
      confirmState: _readConfirmState,
      // The Summary stage's own document, built from the same model the stage
      // paints; this module only decides whether to open it.
      hasTripSummary: function () {
        try { return _editModalTripSummaryPayload().rows.length > 0; } catch (_) { return false; }
      },
      onExportTripSummary: function () {
        var payload = null;
        try { payload = _editModalTripSummaryPayload(); } catch (_) { payload = null; }
        if (!payload || !payload.rows.length) return false;
        try {
          if (typeof window !== 'undefined' && window.PrintExport
            && typeof window.PrintExport.openTripSummaryPdf === 'function') {
            return window.PrintExport.openTripSummaryPdf(payload) === true;
          }
        } catch (_) { /* no print host — stay put */ }
        return false;
      },
      // The Dead Weight tab's own document. The payload is assembled from the
      // tab's canonical summary; this module only decides whether to open it.
      hasDeadWeight: function () {
        try { return _editModalDeadWeightPrintPayload().count > 0; } catch (_) { return false; }
      },
      onExportDeadWeight: function () {
        var payload = null;
        try { payload = _editModalDeadWeightPrintPayload(); } catch (_) { payload = null; }
        if (!payload || !payload.rows.length) return false;
        try {
          if (typeof window !== 'undefined' && window.PrintExport
            && typeof window.PrintExport.openDeadWeightPdf === 'function') {
            return window.PrintExport.openDeadWeightPdf(payload) === true;
          }
        } catch (_) { /* no print host — stay put */ }
        return false;
      },
      esc: _esc,
      t: _tGp,
      tFormat: _tGpFormat,
      icon: _gpModalIcon,
      onPackAll: function (visibleNames) {
        // The modal discovered its own drawn rows; when it could not, fall back
        // to the shared Pack All subject rather than to a bare no-names call
        // (that branch packs the whole gear closet).
        var namesToPack = Array.isArray(visibleNames) && visibleNames.length
          ? visibleNames
          : _gpPackAllTargetNames().names;
        var result = _gpRunPackAll(namesToPack, { missingList: missingList });
        if (!result || !result.count) {
          if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.modal.packAll', '🎒 Pack All'), _tGp('widget.gearpack.modal.noItems', 'No items in your checklist yet.'));
          return;
        }
        var toastCount = result.count;
        if (!_isCookHydrationPluginEnabled() && Array.isArray(namesToPack) && namesToPack.length) {
          var filteredCount = 0;
          for (var ni = 0; ni < namesToPack.length; ni++) {
            var n = namesToPack[ni];
            if (!n) continue;
            if (gearPackIsPlanRow(n)) continue;
            filteredCount++;
          }
          toastCount = filteredCount;
        }
        _gpRefreshSideStackCards();
        if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.modal.packAll', '✅ Pack All'), _tGpFormat('widget.gearpack.modal.packedItems', '{n} checklist item(s) packed.', { n: toastCount }));
      },
      onUnpackAll: function () {
        gearPackChecklistMutation('unpackAll');
        _gpRefreshSideStackCards();
        if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.modal.unpackAll', '🔄 Unpack All'), _tGp('widget.gearpack.modal.packCleared', 'Every row unticked — your checklist is unchanged.'));
      },
      onSummary: function () {
        try {
          if (typeof window._gwOpenPackSummary === 'function') window._gwOpenPackSummary(_getGearItems(), _getPackedState());
        } catch (_) {}
      },
      // Read-only. It reads the pack through the same seams the Summary uses, so
      // it cannot drift from it, and it never calls refresh() — opening a map is
      // not an edit.
      onLoadMap: function () {
        try { injectGearLoadMapStyles(); openGearLoadMap(); } catch (_) {}
      },
      // The review footer's ONE action: leave. How to Pack and Summary are the
      // END of the flow — the user has read the map or the verdict and there is
      // nothing left to write — so "Done" dismisses the dialog instead of
      // sending them back to the checklist to hunt for a close button (user
      // report: "done here should close the panel"). It goes through the
      // controller's close path, which restores focus to the opener; switching
      // modes would have kept the dialog on screen and only moved the canvas.
      onDone: function () {
        try { _gearPackEditModalController.close({ reason: 'reviewDone' }); } catch (_) {}
      },
      // ── The dead-weight tab's footer ──────────────────────────────────────
      // Three controls, all writes this card does NOT perform itself: the
      // module that renders the footer has no dependency on the checklist, the
      // used-state map or the closet, so each action is handed the owner that
      // does. The filter is the exception — it is view state the footer keeps
      // itself, and only the LIST re-render travels back this way.
      // The tab's footer no longer renders the two read-only reports at all —
      // they moved to the header action cluster (Pack Load Map · Summary beside
      // Gear Closet · Gear Optimizer), whose `onAction` dispatch reaches the
      // SAME `onSummary`/`onLoadMap` above from every tab — one seam, not a
      // per-tab copy.
      onMarkAllUsed: function () {
        var n = _clearEditModalDeadWeightFlags();
        // One repaint for both halves: the list loses its flags and the
        // companion's bars empty, from a single pass through the modal.
        try {
          if (_gearPackEditModalController.isOpen()) _gearPackEditModalController.refresh();
          var view = _gearPackEditModalController.view ? _gearPackEditModalController.view() : null;
          if (view && view.refresh) view.refresh();
        } catch (_) {}
        return n;
      },
      onListChange: function () {
        // The LIST only. The companion is deliberately untouched: the filter
        // narrows what is on screen, it does not change what is dead — so a
        // card whose bars emptied with the filter would be lying.
        try {
          var el = _gearPackEditModalController.element ? _gearPackEditModalController.element() : null;
          var mainEl = el && el.querySelector ? el.querySelector('[data-gp-em-main]') : null;
          if (mainEl) _renderEditModalDeadWeightForHost(mainEl, _gearPackEditModalController.view ? _gearPackEditModalController.view() : null);
        } catch (_) {}
      },
      // ── The Dead Weight tab's OK: an ACKNOWLEDGEMENT, not a confirm ───────
      // That tab audits what earned nothing; its writes are the row flags,
      // which the toggle performs instantly, so there is nothing left to
      // confirm by the time the exit is pressed. Routing it through
      // `globalFinishPacking` re-wrote "packed complete" and toasted "All
      // recommended gear is packed — you're ready to start!" over a list of
      // unused items (user report). It closes the review and says what did
      // happen: the flags are stored.
      onAcknowledge: function () {
        if (window.globalShowToast) {
          window.globalShowToast('\u2705 ' + _tGp('widget.gearpack.modal.deadweight.updated', 'Gear updated'),
            _tGp('widget.gearpack.modal.deadweight.updatedHint', 'Your pack review is saved.'));
        }
        try { _gearPackEditModalController.close({ reason: 'acknowledged' }); } catch (_) {}
      },
      onConfirm: function () {
        // Confirming the pack is a save the user should HEAR.
        _gpPlaySound('success');
        try { _capturePackSnapshot(); } catch (_) {}
        // CLOSE FIRST, THEN REPAINT. `globalFinishPacking` ends in
        // `globalUpdateTripUI`, which force-remounts `#slot-gearpack-at` on every
        // confirm-state sync. That unmount owns this dialog (`ownsSlot`) and tears
        // it down from inside the repaint — while the press is still on the
        // footer that lives in it, with the overlay inerting the page. The user
        // reported that path as a freeze ("it also freezes when tapping [Confirm
        // gear packed]"). Closing here, before the repaint, means the re-mount has
        // no dialog to tear down and the press returns through ordinary DOM.
        //
        // Confirming ENDS the interaction: the user has answered the only
        // question this modal asks, and leaving it open on top of a trip that
        // just unlocked its Start button reads as "did it work?" (user: "IF THE
        // USER CONFIRMS THE GEAR … WE SHOULD CLOSE THE MODAL VIEW"). The
        // footer's post-confirm `refresh()` is guarded on `isOpen()`, so it
        // becomes a no-op here rather than a repaint of a dismissed dialog.
        //
        // Focus goes back to the opener through the controller's own restore
        // path, so closing does not strand keyboard focus on a removed node.
        try { _gearPackEditModalController.close({ reason: 'confirmed' }); } catch (_) {}
        // …BUT NOT FROM THE SIMULATOR. `globalFinishPacking` writes the TRIP's
        // confirm state, and the dashboard's press must not confirm the real
        // trip's gear (the same surface rule the pack keys follow). There the
        // pack records its OWN confirmation, and the footer stops asking.
        var _simConfirm = false;
        try { _simConfirm = (typeof gearPackIsSimulatorSurface === 'function' && gearPackIsSimulatorSurface()); } catch (_) { _simConfirm = false; }
        if (!_simConfirm && window.globalFinishPacking && typeof window.globalFinishPacking === 'function') {
          try { window.globalFinishPacking(); } catch (_) {}
        } else {
          _persistConfirm({ packedComplete: true });
          if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.modal.gearPacked', '🔒 Gear packed'), _tGp('widget.gearpack.modal.readyToStart', 'All gear confirmed — ready to start!'));
        }
      },
      refresh: function () {
        if (_gearPackEditModalController.isOpen()) _gearPackEditModalController.setMode(_gearPackEditModalController.mode());
      }
    };
  }



  function _closeEditPackModal(slotEl, props, restoreFocus, options) {
    if (!_gearPackEditModalController.isOpen()) return false;
    var current = _gearPackEditModalController.session();
    if (slotEl && current && current.slot !== slotEl) return false;
    var closeOptions = options || {};
    if (restoreFocus && current && !current.opener) current.opener = restoreFocus;
    closeOptions.slot = slotEl || (current && current.slot);
    return _gearPackEditModalController.close(closeOptions);
  }

  /* The Pack Summary as a TRUE VIEWPORT MODAL — teleported to <body> so the
     `.at-card` containing block cannot clip it, restored on close (see the
     `[data-gp-summary-close]` branch in `handleCardClick`).

     Module scope, not nested in the interactive mount: THREE controls open it
     — the 🎒 button in the progress row, the `Summary` shortcut on the
     simplified card, and the v2 card's own delegated listener — and all of them
     must land on the SAME dialog. A second copy of this teleport dance would be
     a second place the modal's home is remembered, and the close path would
     then restore the wrong one depending on which button opened it. */
  /* The Packed Items Summary's markup — ONE builder for the TWO cards that
     offer it.

     The interactive checklist card and the read-only v2 summary card both have a
     way into this dialog (the 🎒 progress button and the `Summary` shortcut), so
     both must carry it. Emitting it from one seam is what stops the two from
     drifting: the v2 card used to render NO overlay at all, which is why its
     `Summary` shortcut resolved to nothing and did nothing. */
  // ONE "Strategy: <mode>" label, so the summary dialog and the Summary stage
  // of the checklist cannot name different modes in the same view.
  function _gpSummaryStrategyLabel(strategy) {
    var strat = strategy || 'recommended';
    return _tGp('widget.gearpack.strategyUsed', 'Strategy: {mode}')
      .replace('{mode}', _tGp('widget.gearpack.strategy' + strat.charAt(0).toUpperCase() + strat.slice(1), strat));
  }

  function _gpSummaryOverlayHtml(rows, packed, strategy) {
    return '<div class="gop-pack-summary-overlay gp-summary-overlay" hidden data-gp-summary-overlay>' +
      _buildPackSummaryModalHtml(rows, packed, {
        title: _tGp('widget.gearpack.summary.title', 'Packed Items Summary'),
        closeAttr: 'data-gp-summary-close',
        strategyLabel: _gpSummaryStrategyLabel(strategy),
      }) +
    '</div>';
  }

  // THE SUMMARY STAGE IS THE PACK SUMMARY, not a second design of it (user
  // request: the Summary step should show "the content of the existing
  // #pack-summary-modal"). `_buildPackSummaryModalHtml` is that dialog's one
  // builder, so the stage and the 🎒 dialog cannot describe different packs.
  //
  // Rendered INLINE: the nested `role="dialog"`/`aria-modal` and the builder's
  // own footer (Export PDF · Done) are the DIALOG's chrome, which this modal
  // already provides — leaving them would nest a modal inside a modal and stack
  // two Done buttons. The content (title, strategy, metrics ribbon, sections) is
  // untouched.
  function _renderEditModalSummary(mainEl) {
    if (!mainEl) return;
    var rows = [];
    var packed = {};
    var strategy = 'manual';
    try { rows = _gpPackRows() || []; } catch (_) { rows = []; }
    try { packed = _getPackedState() || {}; } catch (_) { packed = {}; }
    try {
      var raw = (window.localStorage && window.localStorage.getItem('td_gear_pack_strategy')) || 'recommended';
      strategy = raw === 'balanced' ? 'recommended' : raw;
    } catch (_) { strategy = 'recommended'; }
    var html = '';
    try {
      // `embedded: true` drops the summary dialog's own header (title, strategy
      // badge, ✕): this dialog already says "Gear Checklist · Summary" and owns
      // the close control, so the band was a second heading over the same view
      // (user request: "hide this if we are showing it in the gear checklist
      // full panel"). The metrics, sections and distribution still render.
      html = _buildPackSummaryModalHtml(rows, packed, {
        title: _tGp('widget.gearpack.summary.title', 'Packed Items Summary'),
        strategyLabel: _gpSummaryStrategyLabel(strategy),
        embedded: true
      });
    } catch (_) { html = ''; }
    if (!html) {
      mainEl.innerHTML = '<div class="gp-em-load-error" role="alert">'
        + _esc(_tGp('widget.gearpack.modal.loadError', 'The gear checklist could not be loaded. Close this dialog and try again.'))
        + '</div>';
      return;
    }
    // The builder already rendered INLINE (no dialog role, no header, no
    // footer); the old string surgery is gone with those chrome pieces.
    mainEl.innerHTML = html;
  }

  /* Close it: hide, drop the modal variant, and hand the node back to the card it
     was teleported out of. ONE closer, called by both cards. */
  function _closeSummaryModal(slotEl) {
    var sumOv = _findSummaryOverlay(slotEl);
    if (!sumOv) return false;
    sumOv.setAttribute('hidden', '');
    try { if (sumOv.classList) sumOv.classList.remove('gp-summary-overlay--modal'); } catch (_) {}
    if (_gpSummaryOvHome && sumOv.parentNode !== _gpSummaryOvHome) {
      try { _gpSummaryOvHome.appendChild(sumOv); } catch (_) {}
    }
    return true;
  }

  /* The dialog's dismiss listeners live ON THE DIALOG. `_openSummaryModal`
     teleports it to <body> so the `.at-card` containing block cannot clip it, and
     a listener bound to the card stops seeing the ✕ the moment that happens —
     which is why the close button did nothing once the dialog was open. The node
     travels with its own listeners, so binding here works in both positions. */
  function _bindSummaryOverlayDismiss(slotEl, overlay) {
    var ov = overlay || _findSummaryOverlay(slotEl);
    if (!ov || typeof ov.addEventListener !== 'function' || ov.__gpSummaryDismiss) return;
    ov.__gpSummaryDismiss = true;
    ov.addEventListener('click', function (e) {
      var t = e && e.target;
      if (!t) return;
      var isClose = (typeof t.closest === 'function' && t.closest('[data-gp-summary-close]'));
      var isBackdrop = (t === ov) || !!(t.classList && t.classList.contains('gp-summary-overlay'));
      if (!isClose && !isBackdrop) return;
      _closeSummaryModal(slotEl);
    });
  }

  function _openSummaryModal(slotEl) {
    var sumOv = _findSummaryOverlay(slotEl);
    if (!sumOv) return false;
    _gpSummaryOvHome = sumOv.parentNode || null;
    try { if (sumOv.classList) sumOv.classList.add('gp-summary-overlay--modal'); } catch (_) {}
    if (typeof document !== 'undefined' && document.body && sumOv.parentNode !== document.body) {
      try { document.body.appendChild(sumOv); } catch (_) {}
    }
    sumOv.removeAttribute('hidden');
    // No dock to fill: the Category Distribution is the last section of this
    // overlay's own body, built with it.
    return true;
  }

  /* The simplified card's six shortcuts, in ONE dispatcher.

     `data-gp2-open` is the card's own vocabulary; each value delegates to the
     seam that already owns that destination, so no surface gains a second
     implementation of "open the closet" or "open the map":

       checklist → the Edit Pack modal — the Gear Checklist itself, the surface
                   that ticks the items (its own title is `modal.title`, "Gear
                   Checklist"). Reuses the card header's own Edit Pack seam
                   (`_openEditPackModal`), which is why this branch needs
                   `props`: the modal's controller resolves the pack from the
                   mount's props, exactly as the header button does.
       loadmap   → the Load Map's own dialog (its `openGearLoadMap` bridge),
       layering  → the SAME dialog, opened on its Worn-in-body view (user
                   request: a "Layering anatomy" shortcut beside the map's),
       summary   → this card's Packed Items Summary, as a viewport modal,
       closet    → the Gear Closet inspector panel, FULL SCREEN,
       optimizer → the Gear Optimizer inspector panel, FULL SCREEN.

     Every destination is a full screen: the panels via the inspector's
     `{ fullscreen: true }` option — the same option GearClosetPanel and
     GearOptimizerPanel already pass each other — and the two dialogs, which are
     full-screen overlays by construction (user request: "all of those panels
     should open in full screen").

     `slotEl` is the card the shortcut was pressed on, and only the `summary`
     branch needs it: the overlay is a CHILD of that slot until it is teleported.
     Module scope because `_mountGearPackSummary` renders this card and returns
     before the interactive mount binds `handleCardClick`, so the dispatcher
     cannot live in that closure. */
  function _handleCardShortcut(target, slotEl, props) {
    var which = (target && target.getAttribute) ? (target.getAttribute('data-gp2-open') || '') : '';
    if (!which) return false;
    var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    var mountFull = function (panelId) {
      if (!insp || typeof insp.mountPanel !== 'function') return false;
      try { return insp.mountPanel(panelId, {}, { fullscreen: true }) !== false; } catch (_) { return false; }
    };
    if (which === 'loadmap' || which === 'layering') {
      var opened = false;
      try {
        if (typeof injectGearLoadMapStyles === 'function') injectGearLoadMapStyles();
        opened = openGearLoadMap(which === 'layering' ? { tab: 'layering' } : undefined) === true;
      } catch (_) { opened = false; }
      return opened;
    }
    if (which === 'checklist') {
      /* THE CHECKLIST IS THE WRITE SURFACE, so it must not inherit the framing
         the CARD was mounted with (user report: "this opens the gear pack
         checklist … but it is missing the gear checklist footer"). The v2
         summary card is rendered read-only (`props.readOnly` / `props.summary`),
         and passing those straight through opened the dialog in SUMMARY mode —
         where the footer is suppressed twice over (`
         .gp-em--summary .gp-em-foot{display:none}` and the renderer's own
         `!_gpEditModalSummary()` guard), leaving the checklist with nothing to
         press. The card's own title promises the checklist; the one thing that
         may still make it read-only is a FINISHED trip, and that is
         `_openEditPackModal`'s own `_gpTripFinished()` call — not the display
         mode of the card we were pressed on. */
      var editProps = Object.assign({}, props || {}, { readOnly: false, summary: false });
      return _openEditPackModal(slotEl, editProps, target) === true;
    }
    if (which === 'summary') return _openSummaryModal(slotEl);
    if (which === 'closet') {
      if (mountFull('gear-closet')) return true;
      return mountFull('gear');
    }
    if (which === 'optimizer') return mountFull('gear-optimizer');
    return false;
  }

  function _openEditPackModal(slotEl, props, opener) {
    /* A FINISHED TRIP OPENS READ-ONLY (user report: "after I finish the trip …
       all the gear packed or dead weight is gone"). The pack is closed at that
       point: the finish teardown has already cleared the live checklist, so this
       dialog would list an empty pack AND offer "Update gear" over a logged trip.
       Summary mode is the honest surface for it — the edit affordances are not
       shown, and the read-only record is where the trip's own pack lives. */
    var readOnly = !!(props && (props.readOnly === true || props.summary === true)) || _gpTripFinished();
    return _gearPackEditModalController.open({ slot: slotEl, props: props, opener: opener, summary: readOnly });
  }

  // Open a row's detail popover — the SAME popover the ⋯ button toggles.
  // Clicking the item row or its ⋯ control is the only trigger; the popover
  // stays open until its close control, an action, or an outside click.
  // Item 29: keep EVERY shell that could clip or stacking-context the pack in
  // sync with whether any detail popover is currently open — the card itself
  // (.at-card widget gp-card), the Edit-Pack modal's scroll containers
  // (.gp-em-body / .gp-em-main) and the full-panel body
  // (.at-insp-gear-pack-body). While open those shells get overflow:visible
  // + z-index:60 (see CSS) so the popover is never clipped or painted behind
  // the widgets/cards below (user: "gear pack item details popover shows
  // behind other elements / is not fully opaque" — the clip made the lower
  // half render through the shell's translucent background); the classes are
  // dropped as soon as all close.
  // `fromEl` is wherever the walk should start: the card (the widget's own
  // chrome) or an OPEN POPOVER (its own containers). Both are needed — see
  // _syncGpPopCardClass for why the card's ancestors are only half the answer.
  function _gpPopShells(fromEl) {
    var shells = [];
    if (!fromEl || !fromEl.classList) return shells;
    var node = fromEl;
    var guard = 0;
    while (node && guard < 12) {
      guard++;
      if (_gpIsPopShell(node) || (node.classList && typeof node.classList.contains === 'function'
          && node.classList.contains('gp-em-body'))) {
        shells.push(node);
      }
      if (typeof document === 'undefined' || node === document.body ||
          node === document.documentElement || node === document) break;
      node = node.parentNode || null;
    }
    return shells;
  }
  function _syncGpPopCardClass(slotEl, rootOverride) {
    if (!slotEl || !slotEl.querySelector) return;
    // `rootOverride` is the walk root for a subtree that deliberately contains
    // NO pack card: the Edit Pack modal's Dead Weight tab paints its own list
    // into `[data-gp-em-main]`, so `slotEl.querySelector('.gp-card, .at-card')`
    // finds nothing and this used to return before it lifted anything — the
    // tab's row popovers had no way to escape the modal's scrolling box. The
    // override is explicit rather than a fallback on purpose: a slot that
    // simply has not mounted a card must keep returning here, or a call with no
    // popover in it would strip `gp-pop-open` from shells another popover owns.
    var card = rootOverride || slotEl.querySelector('.gp-card, .at-card');
    if (!card || !card.classList) return;
    var anyOpen = false;
    // BOTH popover families count. This used to scan `.gp-detail-pop` only, so
    // opening the STRATEGY menu (`.gp-strat-pop`, added with the chip in the
    // pack-context row) left `anyOpen` false: the shells never got
    // `gp-pop-open`, so they kept their clipping overflow and their own stacking
    // order, and the menu painted BEHIND the rows and cards below it (user
    // report). The lifting rule and the `gp-pop-open` contract are unchanged and
    // still one owner — this only stops a second popover from being invisible to
    // the check that drives it. A new popover must be added HERE or it will
    // silently not be lifted.
    var pops = card.querySelectorAll ? card.querySelectorAll('.gp-detail-pop, .gp-strat-pop') : [];
    // The card's ANCESTORS are only half the shells. A shell can also be a
    // DESCENDANT of the card and an ancestor of the menu — `.gp-pack-context`
    // is exactly that: the strategy chip's own container lives INSIDE the card
    // (`.gp-card > .gp-pack-context > .gp-pc-row1 > .gp-pc-strat >
    // .gp-strat-pop`), so the walk up from the card NEVER visits it. Its
    // `overflow:hidden` therefore stayed on for the whole time the menu was
    // open and clipped the menu against the panel's rounded edge, with the
    // rows below painting in the gap — which is the report ("shows behind
    // other elements"). Measured on the served app: 203px of a 295px menu cut
    // off, and 24 of 36 points sampled inside the menu rect owned by the
    // quick-add input / filter bar / group header underneath. Listing the
    // class in _gpIsPopShell and in the CSS rule is not enough on its own: the
    // class has to be APPLIED to each popover's own containers.
    //
    // Collected from EVERY popover, not only the open ones, because the same
    // list drives the REMOVAL: the close path walks the card's ancestors (no
    // open popover left to walk), so a container found only while open would
    // keep `gp-pop-open` — and the panel would stay `overflow:visible;
    // position:relative; z-index:60` for the rest of the session.
    var shells = _gpPopShells(card);
    for (var p = 0; p < pops.length; p++) {
      if (!pops[p]) continue;
      if (!pops[p].hidden) anyOpen = true;
      var extra = _gpPopShells(pops[p]);
      for (var ex = 0; ex < extra.length; ex++) {
        if (shells.indexOf(extra[ex]) === -1) shells.push(extra[ex]);
      }
    }
    for (var s = 0; s < shells.length; s++) {
      if (!shells[s] || !shells[s].classList) continue;
      try {
        if (anyOpen) shells[s].classList.add('gp-pop-open');
        else shells[s].classList.remove('gp-pop-open');
      } catch (_) {}
    }
  }

  // Is this node one of the shells _gpPopShells lifts while a popover is open?
  // Those get `overflow:visible`, so they do NOT clip the popover and must not
  // be mistaken for its boundary — the card's own box is taller than the row
  // and would let the flip open downward into the real clip.
  function _gpIsPopShell(node) {
    if (!node || !node.classList || typeof node.classList.contains !== 'function') return false;
    return node.classList.contains('gp-card') ||
      node.classList.contains('widget') ||
      node.classList.contains('at-card') ||
      node.classList.contains('gp-em-main') ||
      // The pack-context panel is the strategy chip's own container
      // (`.gp-pack-context > .gp-pc-row1 > .gp-pc-strat > .gp-strat-pop`), and
      // its `overflow:hidden` clipped the popover against the panel's own
      // rounded edge — the menu was cut off at the bottom of the card and the
      // user had no way to reach the choices below the fold (user report).
      //
      // Safe to lift: the `overflow:hidden` there is there to clip CHILDREN to
      // the rounded box, not to round the background — `border-radius` already
      // clips the background on its own, so making it `visible` while a popover
      // is open does not square off the panel's corners.
      node.classList.contains('gp-pack-context') ||
      node.classList.contains('at-insp-gear-pack-body');
  }

  // The box a detail popover must stay inside: the nearest ancestor that will
  // STILL clip it once the popover is open — the scroll container (the Edit-Pack
  // modal's .gp-em-body, the panel's scroller) — skipping the shells we un-clip.
  // The VIEWPORT is the wrong ruler: a row in the middle of the modal has
  // ~300px of screen below it but far less inside the body, so the popover used
  // to run past the body's edge (measured on the served app in
  // .freebuff/gp-em-pop-jump.cjs).
  function _gpPopClipBox(rowEl) {
    var node = rowEl ? rowEl.parentNode : null;
    var guard = 0;
    while (node && node.nodeType === 1 && guard < 20) {
      guard++;
      if (!_gpIsPopShell(node)) {
        try {
          var cs = window.getComputedStyle(node);
          var ov = cs && (cs.overflowY || cs.overflow);
          if (ov && ov !== 'visible') return node;
        } catch (_) {}
      }
      if (node === document.body || node === document.documentElement) break;
      node = node.parentNode;
    }
    return null;
  }

  // ── The strategy popover's open/close (PR-GP-1) ──────────────────────────
  // `hidden` is the state (the app-wide [hidden] contract owns it), the
  // trigger's `aria-expanded` mirrors it, and focus returns to the trigger on
  // close so a keyboard user is not dropped at the top of the card. One
  // popover at a time: opening a row's detail popover closes this one, the
  // same rule the row popovers already hold between themselves.
  function _strategyPopEls(slotEl) {
    if (!slotEl || !slotEl.querySelector) return { trigger: null, pop: null };
    return {
      trigger: slotEl.querySelector('#gp-strat-trigger'),
      pop: slotEl.querySelector('#gp-strat-pop')
    };
  }
  function _afPopEls(slotEl) {
    if (!slotEl || !slotEl.querySelector) return { trigger: null, pop: null };
    return {
      trigger: slotEl.querySelector('[data-gp-autofill]'),
      pop: slotEl.querySelector('#gp-af-pop')
    };
  }
  function _gpClosePop(slotEl, pop, trigger, restoreFocus) {
    if (!pop || pop.hidden) return false;
    pop.hidden = true;
    // Drop the open-time placement. The flip writes inline `top`/`bottom`, and
    // a stale `bottom` would survive into the next open — where the measure
    // step sets `top` and `bottom:auto` anyway, but only if the trigger can be
    // measured. Clearing here means the resting state is the stylesheet's, and
    // a menu that never gets measured (no layout, detached) is not left
    // half-positioned from the previous time it was open.
    if (pop.style) {
      pop.style.top = '';
      pop.style.bottom = '';
      pop.style.visibility = '';
    }
    if (trigger && trigger.setAttribute) trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && trigger && typeof trigger.focus === 'function') {
      try { trigger.focus(); } catch (_) {}
    }
    // Nothing is open any more, so the lifted shells go back to clipping.
    // Without this the panel stayed `overflow:visible` for the rest of the
    // session after one menu was closed.
    _syncGpPopCardClass(slotEl);
    return true;
  }
  function _closeStrategyPop(slotEl, restoreFocus) {
    var els = _strategyPopEls(slotEl);
    return _gpClosePop(slotEl, els.pop, els.trigger, restoreFocus);
  }
  function _closeAfPop(slotEl, restoreFocus) {
    // The dev-only list previews collapse with the sheet they belong to, so a
    // reopened menu never inherits an expanded diagnostic from the last open.
    try {
      var devLists = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-af-dev-list]') : [];
      for (var dl = 0; dl < devLists.length; dl++) {
        if (devLists[dl]) devLists[dl].hidden = true;
      }
      var devBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-af-dev]') : [];
      for (var db = 0; db < devBtns.length; db++) {
        if (devBtns[db] && devBtns[db].setAttribute) devBtns[db].setAttribute('aria-expanded', 'false');
      }
    } catch (_) {}
    var els = _afPopEls(slotEl);
    return _gpClosePop(slotEl, els.pop, els.trigger, restoreFocus);
  }
  function _gpOpenPop(slotEl, pop, trigger, focusSel) {
    if (!pop || !pop.hidden) return false;
    // Mutually exclusive with the row detail popovers, which are the pack's
    // other overlay.
    var rows = slotEl.querySelectorAll ? slotEl.querySelectorAll('.popover-open') : [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].classList) rows[i].classList.remove('popover-open');
    }
    var rowPops = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
    for (var p = 0; p < rowPops.length; p++) {
      if (rowPops[p] && rowPops[p].hidden === false) rowPops[p].hidden = true;
    }
    pop.hidden = false;
    if (trigger && trigger.setAttribute) trigger.setAttribute('aria-expanded', 'true');
    // Lift the shells BEFORE measuring, so nothing between the row and the
    // viewport clips or stacks over the menu (same `gp-pop-open` contract the
    // row popovers use) — and so the measurement reads the state the user
    // actually gets: `_gpPopClipBox` skips the lifted shells, so applying the
    // lift afterwards would let the flip reason about a box that is no longer
    // clipping by the time it paints.
    _syncGpPopCardClass(slotEl);
    // Place it, then reveal it. The row detail popovers have done this since
    // PR-GP-1: measure the popover against the box that ACTUALLY clips it and
    // flip it above the trigger when it does not fit below. The strategy
    // popover was added without that step, so it always opened downward from a
    // row that sits in the pack-context panel's TOP strip — which is the worst
    // possible place for it, and why it was reported as both cut off and
    // painted behind the rows below.
    //
    // The ruler is the clip box, never the viewport: the panel is a scroller,
    // so a row can have 300px of screen below it and almost none inside the
    // body. Same rule, same helper, same reason.
    if (pop.hidden === false && pop.getBoundingClientRect) {
      try {
        var anchor = trigger;
        var anchorRect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
        if (anchorRect) {
          var clipEl = _gpPopClipBox(anchor);
          var clipRect = (clipEl && clipEl.getBoundingClientRect) ? clipEl.getBoundingClientRect() : null;
          var roomBelow = ((clipRect ? clipRect.bottom : window.innerHeight) - 6) - anchorRect.bottom;
          var roomAbove = anchorRect.top - ((clipRect ? clipRect.top : 0) + 6);
          // Hidden from paint for the one measurement read, so nothing flashes
          // at the wrong place. `hidden` is already false, so `visibility` is
          // the only thing that changes and it is restored immediately.
          pop.style.visibility = 'hidden';
          pop.style.top = 'calc(100% + 6px)';
          pop.style.bottom = 'auto';
          var popH = pop.offsetHeight || 0;
          if (!popH && pop.getBoundingClientRect) popH = pop.getBoundingClientRect().height || 0;
          if (popH && roomBelow < popH && roomAbove > roomBelow) {
            pop.style.top = 'auto';
            pop.style.bottom = 'calc(100% + 6px)';
          }
          pop.style.visibility = '';
        }
      } catch (_) { try { pop.style.visibility = ''; } catch (_e) {} }
    }
    // Focus the first control, not the popover: it is the element a keyboard
    // user is choosing between.
    var first = (focusSel && pop.querySelector) ? pop.querySelector(focusSel) : null;
    if (first && typeof first.focus === 'function') {
      try { first.focus(); } catch (_) {}
    }
    return true;
  }
  function _toggleStrategyPop(slotEl) {
    var els = _strategyPopEls(slotEl);
    if (!els.pop) return false;
    if (!els.pop.hidden) return _closeStrategyPop(slotEl, true);
    _closeAfPop(slotEl, false);
    return _gpOpenPop(slotEl, els.pop, els.trigger, '[data-gp-autofill-seg]');
  }
  // THE AUTOFILL SHEET IS ITS OWN POPOVER (user request 2026-12-01: "the autofill
  // menu is different than the other (...) menu. in the autofill menu we only
  // need 2 CTAs … and a cancel"). The strategy menu beside it is the settings
  // menu (the lists, the switches, the clear); this one is the decision — add
  // one of the two lists — and nothing else. Two popovers, one open at a time.
  function _toggleAfPop(slotEl) {
    var els = _afPopEls(slotEl);
    if (!els.pop) return false;
    if (!els.pop.hidden) return _closeAfPop(slotEl, true);
    _closeStrategyPop(slotEl, false);
    return _gpOpenPop(slotEl, els.pop, els.trigger, '[data-gp-af-apply]');
  }
  // A row's detail popover opening closes the strategy popover (one overlay).
  function _openRowDetailPop(slotEl, rowEl, rootOverride) {
    if (!slotEl || !rowEl) return false;
    _closeStrategyPop(slotEl, false);
    var pop = rowEl.querySelector ? rowEl.querySelector('.gp-detail-pop') : null;
    var wasOpen = pop && !pop.hidden;
    var allPops = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
    for (var ppi = 0; ppi < allPops.length; ppi++) {
      if (allPops[ppi] && !allPops[ppi].hidden) allPops[ppi].hidden = true;
    }
    // The sweep is BY CLASS, not by row shape. `popover-open` is the pack's one
    // open-row marker and THIS function is its only writer, so "close every open
    // row" is exactly "drop the class from every row that carries it" — the same
    // walk `_closeDetailPopovers` and the outside-click cleanup already do. It
    // used to enumerate `.gp-item` rows instead, which silently skipped a row of
    // another shape (the Edit Pack modal's Dead Weight list): that row kept the
    // class for the rest of the session, and because the class is what drives the
    // highlight, the reveal and the `:has()` overflow lift, a stale marker meant
    // a highlight on a row whose popover was hidden. Enumeration by shape is the
    // bug; the class is the contract.
    var allRows = slotEl.querySelectorAll ? slotEl.querySelectorAll('.popover-open') : [];
    for (var ri = 0; ri < allRows.length; ri++) {
      if (allRows[ri] && allRows[ri].classList) allRows[ri].classList.remove('popover-open');
    }
    if (wasOpen) {
      if (pop) pop.hidden = true;
      // The clicked row is in the sweep above when it carried the class, and the
      // close path is the one place it may not have: a row opened and closed in
      // the same frame. Removing it here is idempotent, so the marker can never
      // survive its own popover.
      if (rowEl.classList && typeof rowEl.classList.remove === 'function') {
        rowEl.classList.remove('popover-open');
      }
      _syncGpPopCardClass(slotEl, rootOverride);
      return true;
    }
    // Click ownership: the popover stays open until its close control, an
    // action, or an outside click closes it.
    if (!wasOpen && pop) {
      // Reveal first so the popover can be MEASURED (its display:block comes
      // from the row's .popover-open, and a display:none box reports 0 height);
      // nothing paints before this task ends, so the measurement frame is not
      // visible. `visibility` hides it for that one read.
      pop.hidden = false;
      if (rowEl.classList) rowEl.classList.add('popover-open');
      try {
        // Reset whatever the PREVIOUS open left behind: a modal open lays out a
        // viewport-anchored fixed box, the card's open an absolutely-positioned
        // one, and the two must not inherit each other's geometry.
        pop.style.position = '';
        pop.style.maxHeight = '';
        pop.style.overflowY = '';
        if (rowEl.getBoundingClientRect) {
          var rowRect = rowEl.getBoundingClientRect();
          // ── INSIDE THE EDIT PACK MODAL'S SCROLL BODY ──────────────────────
          // `.gp-em-body` is `overflow:auto`, and its bottom edge IS the
          // footer's top edge — so a panel opened from a row down there was cut
          // off on exactly the line it vanished under, and read as "shows behind
          // the footer" (user report). While a row is open in there the panel is
          // anchored to the VIEWPORT instead: `position:fixed` sits outside that
          // scroll box and above the footer, and a bounded height keeps it on
          // screen whichever way it has to flip.
          var inModalBody = !!(rowEl.closest && rowEl.closest('.gp-em-body'));
          var vpW = (typeof window !== 'undefined' && window.innerWidth) || 0;
          var vpH = (typeof window !== 'undefined' && window.innerHeight) || 0;
          if (inModalBody && vpW && vpH) {
            // `position:fixed` escapes the body's scroll box, but it does NOT
            // always mean the VIEWPORT. The glass card above the row carries a
            // `backdrop-filter`, and that makes it the containing block for
            // fixed children — so an offset phrased in viewport pixels is
            // measured from the CARD instead. Measured on the served app:
            // `bottom:188px` painted the panel at y=594-899 while the footer
            // starts at 772 (187px low, straight under the footer) and the
            // arithmetic said 712. The origin is therefore MEASURED before it
            // is used: park the box at 0/0, read where that lands, then convert
            // every target back into this element's own coordinates. Correct
            // for a transformed ancestor, and identical to the plain viewport
            // case (origin 0,0).
            pop.style.position = 'fixed';
            pop.style.visibility = 'hidden';
            pop.style.right = 'auto';
            pop.style.bottom = 'auto';
            pop.style.maxHeight = 'none';
            pop.style.top = '0px';
            pop.style.left = '0px';
            var boxRect = pop.getBoundingClientRect ? pop.getBoundingClientRect() : null;
            var originTop = (boxRect && boxRect.top) || 0;
            var originLeft = (boxRect && boxRect.left) || 0;
            var boxW = (boxRect && boxRect.width) || pop.offsetWidth || 260;
            var boxH = (boxRect && boxRect.height) || pop.offsetHeight || 0;
            // The FOOTER's top edge is the floor: the panel may be drawn over
            // the list, never under the footer. Read live so the modal's own
            // footer decides, with the viewport as the fallback.
            var docRef = (typeof document !== 'undefined') ? document : null;
            var footEl = (docRef && typeof docRef.querySelector === 'function')
              ? docRef.querySelector('.gp-em-foot') : null;
            var footTop = (footEl && footEl.getBoundingClientRect)
              ? (footEl.getBoundingClientRect().top || 0) : 0;
            var MARGIN = 8;
            var floorY = (footTop > 0 ? footTop : vpH) - MARGIN;
            var belowTop = rowRect.bottom + 4;
            var aboveTop = rowRect.top - 4 - boxH;
            var topY;
            if (!boxH || belowTop + boxH <= floorY) topY = belowTop;
            else if (aboveTop >= MARGIN) topY = aboveTop;
            // NEITHER SIDE FITS: anchor it AT THE ROW and let the panel scroll.
            // The fallback used to pin the top to the viewport's top margin,
            // which is only right for a panel that FITS the band — a panel taller
            // than the whole modal body (the pack row's detail card at 900+px of
            // content) was shoved to the top of the screen, hundreds of pixels
            // from the row that opened it and over the modal header (user report
            // 2026-12-10: "it is showing offset").
            else topY = Math.max(MARGIN, Math.min(rowRect.top - 4, floorY - 80));
            var roomH = Math.max(80, floorY - topY);
            pop.style.maxHeight = Math.round(Math.min(roomH, vpH - 2 * MARGIN)) + 'px';
            pop.style.overflowY = 'auto';
            pop.style.top = Math.round(topY - originTop) + 'px';
            var rowRight = (typeof rowRect.right === 'number')
              ? rowRect.right : (rowRect.left + (rowRect.width || 0));
            var rightEdge = Math.min(rowRight - 4, vpW - MARGIN);
            pop.style.left = Math.round(Math.max(MARGIN, rightEdge - boxW) - originLeft) + 'px';
            pop.style.visibility = '';
            _syncGpPopCardClass(slotEl, rootOverride);
            return wasOpen;
          }
          var clipEl = _gpPopClipBox(rowEl);
          var clipRect = (clipEl && clipEl.getBoundingClientRect) ? clipEl.getBoundingClientRect() : null;
          var roomBelow = ((clipRect ? clipRect.bottom : window.innerHeight) - 6) - rowRect.bottom;
          var roomAbove = rowRect.top - ((clipRect ? clipRect.top : 0) + 6);
          // Measure, then decide: the old flip compared a fixed 220px guess
          // against the viewport, so a popover that did not fit its own
          // container still opened downward into the clip.
          pop.style.visibility = 'hidden';
          pop.style.top = 'calc(100% + 4px)';
          pop.style.bottom = 'auto';
          var popH = pop.offsetHeight || 0;
          if (!popH && pop.getBoundingClientRect) popH = pop.getBoundingClientRect().height || 0;
          // Below when it fits; otherwise ABOVE — and when it fits neither way,
          // the taller side is taken AND the panel's height is clamped to that
          // side's room.
          //
          // The flip alone was not enough on a SHORT card (user request: "keep
          // the detail panel inside the card too when the card is short,
          // flipping it above the row instead of clipping"). A panel taller than
          // the box it lives in still ran past the container's edge whichever
          // side it opened on: the container clips, and the reader lost the end
          // of the details with no way to reach it. `maxHeight` + `overflowY`
          // makes the panel exactly as tall as the room it has, so every line is
          // reachable by scrolling the PANEL instead of by moving the card.
          var FLIP_GAP = 10; // the 4px offset plus the panel's own breathing room
          if (popH && roomBelow < popH) {
            var openAbove = roomAbove > roomBelow;
            if (openAbove) {
              pop.style.top = 'auto';
              pop.style.bottom = 'calc(100% + 4px)';
            }
            var room = Math.floor((openAbove ? roomAbove : roomBelow) - FLIP_GAP);
            if (room > 0 && popH > room) {
              pop.style.maxHeight = room + 'px';
              pop.style.overflowY = 'auto';
            }
          }
          pop.style.visibility = '';
          // Click-open keeps the popover anchored to the row's right edge,
          // next to the ⋯ control that also opens it.
          pop.style.left = 'auto';
          pop.style.right = '4px';
        }
      } catch (_) { try { pop.style.visibility = ''; } catch (_e) {} }
      _syncGpPopCardClass(slotEl, rootOverride);
    }
    return wasOpen;
  }

  // Hide every open detail popover in this widget (used by the popover
  // actions — Swap / Edit / Full Details — so the item details disappear when
  // the user acts on them, same behavior the user asked for on swap as edit).
  function _closeDetailPopovers(slotEl) {
    var pops = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
    for (var pi = 0; pi < pops.length; pi++) {
      if (pops[pi] && !pops[pi].hidden) pops[pi].hidden = true;
    }
    var rows = slotEl.querySelectorAll ? slotEl.querySelectorAll('.popover-open') : [];
    for (var rj = 0; rj < rows.length; rj++) {
      if (rows[rj] && rows[rj].classList) rows[rj].classList.remove('popover-open');
    }
    _syncGpPopCardClass(slotEl);
  }

  // ── ONE outside-click owner for the row detail panel ─────────────────────
  // User request: "if clicking outside the popover we should dismiss it". Bound
  // to the DOCUMENT, because the panels live in two trees: the card inside the
  // slot (whose own click branch already closes them) and the Edit Pack modal,
  // which is teleported to <body> — a listener on the slot never sees the
  // second one, so a click on the footer or the backdrop left the panel open.
  //
  // The excluded targets are the ones whose own handler OWNS the toggle: the
  // panel itself, an open row, and the row shapes that open one. Everything
  // else (a footer button, the backdrop, another card, the page) dismisses —
  // without preventDefault, so the pressed control still does its job.
  var _gpDetailDocSlot = null;
  var _gpDetailDocWired = false;
  function _gpOutsideDetailTarget(t) {
    if (!t || !t.closest) return false;
    return !!(t.closest('.gp-detail-pop') || t.closest('.popover-open') ||
      t.closest('[data-gp-item]') || t.closest('.gp-qa-result') ||
      t.closest('.gp-em-dw-row') || t.closest('.gp-strat-pop') ||
      // The two MENUS and their triggers: a press on the chip toggles its own
      // menu (the card's handler owns that), so the document sweep must not
      // close it first and let the toggle reopen it.
      t.closest('#gp-strat-trigger') || t.closest('#gp-af-pop') ||
      t.closest('[data-gp-autofill]'));
  }
  // Close the pack-context menus on EVERY live mount. Called by the document's
  // outside-click owner: a press outside the card never reaches the card's own
  // handler, and the sweep that removed `gp-pop-open` left an open menu clipped
  // by `.gp-pack-context { overflow:hidden }` — the user saw a sliver of it
  // instead of nothing (report 2026-12-13: "tapping somewhere else … but I
  // still see a bit of it").
  function _gpCloseEveryMenu() {
    var live = _gpLiveMounts();
    for (var i = 0; i < live.length; i++) {
      try { _closeStrategyPop(live[i].slot, false); } catch (_) {}
      try { _closeAfPop(live[i].slot, false); } catch (_) {}
    }
    // …and the slot the detail owner remembered, which may no longer be a live
    // mount (a closed Edit Pack modal leaves its popover in the detached tree).
    if (_gpDetailDocSlot) {
      try { _closeStrategyPop(_gpDetailDocSlot, false); } catch (_) {}
      try { _closeAfPop(_gpDetailDocSlot, false); } catch (_) {}
    }
  }
  function _gpCloseEveryDetailPop() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var pops = document.querySelectorAll('.gp-detail-pop');
    for (var i = 0; i < pops.length; i++) {
      if (pops[i] && !pops[i].hidden) pops[i].hidden = true;
    }
    var rows = document.querySelectorAll('.popover-open');
    for (var r = 0; r < rows.length; r++) {
      if (rows[r] && rows[r].classList) rows[r].classList.remove('popover-open');
    }
    // The `gp-pop-open` lift goes with them, or the shells keep their
    // `overflow:visible; z-index:60` for the rest of the session.
    var shells = document.querySelectorAll('.gp-pop-open');
    for (var sh = 0; sh < shells.length; sh++) {
      if (shells[sh] && shells[sh].classList) shells[sh].classList.remove('gp-pop-open');
    }
  }
  function _gpOnDocDetailClick(e) {
    var t = e && e.target;
    if (!t) return;
    if (_gpOutsideDetailTarget(t)) return;
    // The menus FIRST: `_gpCloseEveryDetailPop` strips `gp-pop-open` from every
    // shell, and a menu still open at that point loses its lift and is clipped
    // down to a sliver (see `_gpCloseEveryMenu`).
    _gpCloseEveryMenu();
    _gpCloseEveryDetailPop();
  }

  // The SLOT a row answers: its category plus its subcategory caption, which is
  // the pair the checklist files a row under and the pair a swap keeps. The
  // subcategory is read through the ONE caption owner (`_subCaption`) so the
  // stored `Clothing>Static` shape and the normalised 'Static' agree.
  function _adviceSlotKeyOf(row) {
    var r = row || {};
    var cat = String(r.category || r.cat || '').split(/[>\u203a]/).pop().trim();
    var sub = '';
    try { sub = _subCaption(r) || ''; } catch (_) { sub = ''; }
    if (!sub) {
      var raw = r.subcategory;
      var token = Array.isArray(raw) ? String(raw[0] || '') : String(raw || '');
      var parts = token.split('>');
      sub = parts.length > 1 ? String(parts[parts.length - 1] || '').trim() : '';
    }
    return (cat + '|' + sub).toLowerCase();
  }

  // Does anything the pack already carries answer this row's slot?
  function _adviceSlotAnswered(layer, row, solvingRows) {
    var list = Array.isArray(solvingRows) ? solvingRows : [];
    if (!list.length) return false;
    var key = _adviceSlotKeyOf(row);
    // No filing to compare with → fall back to the engine's LAYER, which is the
    // job the row does. A row with neither is not matched here (its name was
    // already checked).
    var layerCls = (layer && layer.cls) || (row && row._layer && row._layer.cls) || '';
    for (var i = 0; i < list.length; i++) {
      var other = list[i] || {};
      if (key && key !== '|' && _adviceSlotKeyOf(other) === key) return true;
      // The row's layer FIELD when it has one, else the layer of the job it
      // does. A catalogue / recommendation row carries no `_layer` of its own,
      // so reading the field alone made the fallback blind to exactly the rows
      // the checklist displays most (a NOT IN CLOSET pick): the card then
      // offered a second shoe beside the shoe already standing in the list
      // (user report: "adds UL Storm Boots 300 g" over their ~230 g pair).
      var otherLayer = (other._layer && other._layer.cls) || '';
      if (!otherLayer) {
        try { otherLayer = (typeof _layer === 'function' && _layer(other) && _layer(other).cls) || ''; }
        catch (_) { otherLayer = ''; }
      }
      if (layerCls && otherLayer && otherLayer === layerCls) return true;
    }
    return false;
  }

  /**
   * THE PLAN'S MEALS ARE FILED UNDER COOK & HYDRATION > FOOD.
   *
   * The writer that put a picked meal on the checklist stated no category, so
   * the pack filed it by its unclassified fallback and drew a confirmed pack's
   * meal under Essentials · Accessory · Detail beside the water/tabs rows that
   * had stated their own (user report 2026-11: "it should be under cook and
   * hydration's from your meal plan's section"). The writer states the pair now;
   * this reaches the rows it already wrote.
   *
   * A meal is recognisable without a marker: it is a PLAN row with NO
   * subcategory (every derived water/electrolyte row carries one). Re-filed
   * through the ONE mutation, which owns the plan entry and its placeholder, and
   * idempotent — a row already filed this way is skipped before the write.
   */
  function _refilePlanMeals() {
    var changed = 0;
    try {
      var packedKeys = _packedKeySet(_getPackedState() || {});
      var seen = {};
      // A meal can be a plan entry (unpacked) or exist only as the packed
      // placeholder it was ticked into, so BOTH lists are read. The placeholder
      // is where a packed row keeps its filing, and it is the half the row's
      // detail popover states.
      var consider = function (rawName, category, sub, weight) {
        var nm = String(rawName || '');
        if (!nm || seen[nm]) return;
        seen[nm] = true;
        if (String(sub || '')) return;
        if (category === 'Cook & Hydration') return;
        try { if (!gearPackIsPlanRow(nm)) return; } catch (_) { return; }
        var packed = _packedKeyHas(packedKeys, nm);
        gearPackChecklistMutation('add', {
          name: nm,
          category: 'Cook & Hydration',
          sub: 'Food',
          weight: Number(weight) || 0,
          src: 'plan',
          ghost: true,
          packed: packed,
          unpacked: !packed,
          syncWeight: true,
        });
        changed++;
      };
      var items = (typeof _getGearItems === 'function') ? (_getGearItems() || []) : [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i] || {};
        consider(it._name || it.name || it.item, it.category, it.subcategory || it.sub, it.weight);
      }
      var ghosts = {};
      try { ghosts = _getGhostPacked() || {}; } catch (_) { ghosts = {}; }
      for (var gk in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, gk)) continue;
        var g = ghosts[gk] || {};
        if (g.src !== 'plan') continue;
        consider(gk, g.cat, g.sub, g.wt);
      }
    } catch (_) { changed = 0; }
    return changed;
  }

  /**
   * ONE ROW PER PLAN BASE — the repair for checklists a previous build left with
   * two spellings of the same plan row ("Water Carry 0.4L" beside "Water Carry
   * 0.7L").
   *
   * An amount is persisted in the row's NAME, so a writer that stated the new
   * spelling without MOVING the old one left both: two rows for one garment, and
   * the older is the row that keeps reporting the previous grams (user report:
   * the stepper said 0.7 L, the checklist said 400 g). The writers move the row
   * now (`addMealRow` takes `oldName`, and `syncPlanRows` collapses a plan
   * leftover); this reaches the checklists already written that way, on the next
   * mount, with no user action.
   *
   * WHICH SPELLING IS CURRENT is a fact the plan records: `td_gear_plan_rows` is
   * appended in the order the plan stated amounts, and a rename forgets the old
   * name before remembering the new one — so the LAST plan-authored spelling of
   * a base is the newest statement and is the row kept. Falls back to the packed
   * spelling, then the first, for a row no plan authored. The tick is carried
   * onto the survivor, never dropped.
   *
   * Removed through the ONE mutation, so the ghost / worn / used entries go with
   * the row. Idempotent: once a base has one spelling there is nothing to do, so
   * every mount may run it.
   */
  var _pruningStalePlanSpellings = false;
  function _pruneStalePlanSpellings() {
    if (_pruningStalePlanSpellings) return 0;
    _pruningStalePlanSpellings = true;
    var removed = 0;
    try {
      var bases = [];
      try {
        bases = [
          _tGp('widget.gearPack.waterCarry', 'Water Carry'),
          _tGp('widget.gearPack.foodRations', 'Food Rations'),
          _tGp('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'),
          _tGp('widget.gearPack.petWater', 'Pet Water'),
          _tGp('widget.gearPack.petFood', 'Pet Food')
        ];
      } catch (_) { bases = []; }
      if (!bases.length) { _pruningStalePlanSpellings = false; return 0; }
      var state = _getPackedState() || {};
      var planOrder = [];
      try { planOrder = gearPackPlanRowNames() || []; } catch (_) { planOrder = []; }
      // The shape after the base is what separates a PLAN row from the user's own
      // item that happens to start the same way ("Water Carry Bottle"): the plan
      // writes " 0.4L" / " 0.20kg" / " x2", and nothing else is its row.
      var baseOfKey = function (key) {
        var k = String(key || '');
        if (!k) return null;
        for (var bi = 0; bi < bases.length; bi++) {
          var b = String(bases[bi] || '');
          if (!b) continue;
          // A BASE WHOSE AMOUNT IS ONE HAS NO SUFFIX: the plan writes
          // "Electrolyte Tabs" at a single tab and only states " x2" above one,
          // so stepping DOWN from two tabs left the bare spelling beside the
          // suffixed one. Both are the same plan row.
          if (_normGearName(k) === _normGearName(b)) return b;
          if (k.indexOf(b) !== 0) continue;
          var rest = k.slice(b.length);
          if (/^ x\d+$/.test(rest) || /^ \d+(?:\.\d+)?(?:L|kg)$/.test(rest)) return b;
        }
        return null;
      };
      // The GHOST map is the other half of the same list. A row packed while it
      // is NOT in the closet lives in `td_gear_packed_missing` and is drawn by
      // `_mergeGhostRows` whether or not the checklist names it — so a base left
      // with several spellings was collapsed in `state` and still printed once
      // per placeholder by the pack and by its PDF (user report: the gear
      // checklist export listed Water Carry 1.0L, 0.7L and 0.4L together, and
      // the pack kept drawing the old amount after the planner stepped it). The
      // spellings considered below are the union of both maps.
      var ghosts = _getGhostPacked() || {};
      var hasGhost = function (name) {
        var gk = _checklistKeyFor(ghosts, name);
        return !!gk && Object.prototype.hasOwnProperty.call(ghosts, gk);
      };
      // A row is PACKED when the checklist ticks it, or when a placeholder says
      // it is in the bag — unless the checklist explicitly unticked it, which
      // `_mergeGhostRows` honours too (the tick beside the row must agree).
      var packedOf = function (name) {
        if (state[name] === true) return true;
        return state[name] !== false && hasGhost(name);
      };
      var byBase = {};
      var addSpelling = function (name) {
        var b = baseOfKey(name);
        if (!b) return;
        if (!byBase[b]) byBase[b] = [];
        if (byBase[b].indexOf(name) === -1) byBase[b].push(name);
      };
      for (var key in state) {
        if (!Object.prototype.hasOwnProperty.call(state, key)) continue;
        addSpelling(key);
      }
      for (var gkey in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, gkey)) continue;
        addSpelling(gkey);
      }
      for (var bn in byBase) {
        if (!Object.prototype.hasOwnProperty.call(byBase, bn)) continue;
        var spellings = byBase[bn];
        if (!spellings || spellings.length < 2) continue;
        var keep = null;
        // THE SPELLING THE ROW ON SCREEN STATES WINS (user report 2026-11-29: "I
        // used pack all but the last row here wasn't packed" — the electrolytes
        // row read x3 while the plan's order said x2). A derived row's amount can
        // be the PLANNER's, not the plan's: its stepper persists the figure and
        // the pack draws it (see the render loop's `_hydAdjRow`). Pack all ticks
        // exactly the drawn row, and this prune then deleted that spelling as
        // the stale one — the tick went with the row it belonged to and the
        // section drew it unticked again. Ask the planner FIRST: an amount it
        // states is current, whatever the plan's own order says.
        var statedRows = [];
        try {
          var _adjPanel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
          statedRows = (_adjPanel && typeof _adjPanel.packAdjustedRows === 'function'
            ? _adjPanel.packAdjustedRows() : null) || [];
        } catch (_) { statedRows = []; }
        for (var sti = 0; sti < statedRows.length && !keep; sti++) {
          var statedName = statedRows[sti] && statedRows[sti].name;
          if (!statedName) continue;
          for (var ssi = 0; ssi < spellings.length; ssi++) {
            if (_normGearName(spellings[ssi]) === _normGearName(statedName)) { keep = spellings[ssi]; break; }
          }
        }
        for (var pi = planOrder.length - 1; pi >= 0 && !keep; pi--) {
          for (var si = 0; si < spellings.length; si++) {
            if (_normGearName(planOrder[pi]) === _normGearName(spellings[si])) { keep = spellings[si]; break; }
          }
        }
        if (!keep) {
          for (var pk = 0; pk < spellings.length; pk++) {
            if (packedOf(spellings[pk])) { keep = spellings[pk]; break; }
          }
        }
        if (!keep) keep = spellings[0];
        var anyPacked = false;
        for (var ai = 0; ai < spellings.length; ai++) {
          if (packedOf(spellings[ai])) anyPacked = true;
        }
        if (anyPacked && state[keep] !== true) {
          try { gearPackChecklistMutation('set', { name: keep, packed: true }); } catch (_) {}
        }
        // The survivor's placeholder must state the AMOUNT its name does: a
        // spelling created at 0.7 L kept 700 g while the name said 1.0L, and the
        // row then weighed the old figure beside the new one.
        try {
          var keepGk = _checklistKeyFor(ghosts, keep);
          var keepEntry = keepGk ? ghosts[keepGk] : null;
          if (keepEntry && typeof keepEntry === 'object') {
            var amountMatch = /(?: x(\d+)| (\d+(?:\.\d+)?)(?:L|kg))$/.exec(String(keep));
            var keepGrams = amountMatch
              ? (amountMatch[1] != null
                ? Math.round(Number(amountMatch[1]) * 5)
                : Math.round(Number(amountMatch[2]) * 1000))
              : 0;
            if (keepGrams > 0 && Number(keepEntry.wt) !== keepGrams) {
              keepEntry.wt = keepGrams;
              _setGhostPacked(ghosts);
            }
          }
        } catch (_) { /* a bare harness keeps the stored weights */ }
        for (var ri = 0; ri < spellings.length; ri++) {
          if (spellings[ri] === keep) continue;
          try { if (gearPackChecklistMutation('remove', { name: spellings[ri] })) removed++; } catch (_) {}
        }
      }
    } catch (_) { /* a bare harness keeps the list as stored */ }
    _pruningStalePlanSpellings = false;
    return removed;
  }

  // ── "Start here" badge on the strategy chip ───────────────────────────
  // Onboarding chrome, not a setting: it introduces the one control a new
  // user has to touch first (which LIST the pack is built from) and then gets
  // out of the way for good. Same contract as the dashboard CTA hint
  // (src/views/DashboardView.mjs): two shows, counted in localStorage, checked
  // BEFORE anything paints so a retired badge never flashes.
  //
  // The count is per PAGE LOAD, not per render: this widget re-mounts on every
  // strategy switch and every gear edit, so counting renders would spend both
  // shows before the user had read one.
  var GP_STRAT_HINT_MAX_SHOWS = 2;
  var GP_STRAT_HINT_KEY = 'td_gear_strategy_hint_shown';
  // Same dwell as the dashboard CTA hint (DASH_CTA_ATTENTION_MS) and the
  // Trip Designer gate hint (TD_GATE_HINT_DISMISS_MS).
  var GP_STRAT_HINT_DISMISS_MS = 4800;
  var _gpStratHintAllowedThisPage = null;
  var _gpStratHintArmed = false;
  var _gpStratSpotlight = null; // { el, hint, targets, settleTimer, dismissTimer, docTap }
  function _gpStratHintAllowed() {
    if (_gpStratHintAllowedThisPage === null) {
      var n = GP_STRAT_HINT_MAX_SHOWS;
      try { n = parseInt(window.localStorage.getItem(GP_STRAT_HINT_KEY) || '0', 10) || 0; } catch (_) { n = GP_STRAT_HINT_MAX_SHOWS; }
      _gpStratHintAllowedThisPage = n < GP_STRAT_HINT_MAX_SHOWS;
      if (_gpStratHintAllowedThisPage) {
        try { window.localStorage.setItem(GP_STRAT_HINT_KEY, String(n + 1)); } catch (_) { /* best-effort */ }
      }
    }
    return _gpStratHintAllowedThisPage;
  }
  function _gpStratHintHtml() {
    if (!_gpStratHintAllowed()) return '';
    return '<span class="gp-strat-hint">'
      // The glyph is decoration — the words are the instruction, so the emoji
      // is hidden from the accessibility tree instead of being announced as
      // "backhand index pointing down".
      + '<span class="gp-strat-hint-ico" aria-hidden="true">\uD83D\uDC47</span>'
      + '<span>' + _esc(_tGp('widget.gearpack.strategy.startHere', 'Start here')) + '</span>'
      + '</span>';
  }

  // ── "Start here" spotlight (user request) ─────────────────────────────
  // Same technique as the dashboard hero hint (src/views/DashboardView.mjs)
  // and the Trip Designer gate hint (js/views/trip-designer/gate.mjs): a
  // full-screen dim whose element IS a transparent hole over the live target
  // rects; its huge spread box-shadow darkens everything else. The dim is the
  // shared `.cta-spotlight` primitive (stylesheet published by those two
  // views in the shell page) and is `pointer-events: none`, so it never eats
  // a tap. Appended to #shell so the card's own clip cannot cut it and it
  // dies with the workspace.
  function _gpStratSpotlightHost() {
    if (typeof document === 'undefined') return null;
    return document.getElementById('shell') || document.body || document.documentElement;
  }
  function _gpStratSpotlightSync() {
    var sp = _gpStratSpotlight;
    if (!sp || !sp.el || typeof window === 'undefined') return;
    var rects = [];
    for (var i = 0; i < sp.targets.length; i++) {
      var t = sp.targets[i];
      if (!t || typeof t.getBoundingClientRect !== 'function') continue;
      var r = t.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      rects.push(r);
    }
    if (!rects.length) return;
    var pad = 16;
    var left = Math.max(0, Math.min.apply(null, rects.map(function (r) { return r.left; })) - pad);
    var top = Math.max(0, Math.min.apply(null, rects.map(function (r) { return r.top; })) - pad);
    var right = Math.min(window.innerWidth, Math.max.apply(null, rects.map(function (r) { return r.right; })) + pad);
    var bottom = Math.min(window.innerHeight, Math.max.apply(null, rects.map(function (r) { return r.bottom; })) + pad);
    sp.el.style.left = left + 'px';
    sp.el.style.top = top + 'px';
    sp.el.style.width = Math.max(0, right - left) + 'px';
    sp.el.style.height = Math.max(0, bottom - top) + 'px';
  }
  function _gpStratHintHide() {
    var sp = _gpStratSpotlight;
    _gpStratSpotlight = null;
    if (!sp) return;
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', _gpStratSpotlightSync, true);
      window.removeEventListener('resize', _gpStratSpotlightSync);
      if (sp.settleTimer) { try { clearTimeout(sp.settleTimer); } catch (_) {} }
      if (sp.dismissTimer) { try { clearTimeout(sp.dismissTimer); } catch (_) {} }
    }
    if (sp.docTap && typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', sp.docTap, true);
    }
    if (sp.hint && sp.hint.classList) sp.hint.classList.add('gp-strat-hint-out');
    var el = sp.el;
    if (el) {
      el.classList.remove('is-on');
      // Drop after the CSS fade-out so a rapid re-show never stacks elements.
      setTimeout(function () {
        if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
          el.parentNode.removeChild(el);
        }
      }, 450);
    }
  }
  function _gpStratHintArm(slotEl) {
    // Once per PAGE LOAD: this widget re-mounts on every strategy switch and
    // gear edit, and re-arming would restart the dwell and re-dim the app.
    if (_gpStratHintArmed || _gpStratHintAllowedThisPage !== true) return;
    if (!slotEl || typeof slotEl.querySelector !== 'function' || typeof document === 'undefined') return;
    var hint = slotEl.querySelector('.gp-strat-hint');
    var target = slotEl.querySelector('#gp-strat-trigger');
    if (!hint || !target) return;
    _gpStratHintArmed = true;
    hint.classList.remove('gp-strat-hint-out');
    hint.classList.add('show');
    var host = _gpStratSpotlightHost();
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'cta-spotlight';
    el.setAttribute('aria-hidden', 'true');
    host.appendChild(el);
    _gpStratSpotlight = { el: el, hint: hint, targets: [target, hint] };
    // ANY tap anywhere dismisses the badge and the dim (user request). Both
    // are onboarding chrome with nothing to press, so there is no zone to
    // exempt the way the dashboard keeps its own CTA alive.
    var _onTap = function () { _gpStratHintHide(); };
    _gpStratSpotlight.docTap = _onTap;
    document.addEventListener('pointerdown', _onTap, true);
    _gpStratSpotlightSync();
    window.addEventListener('scroll', _gpStratSpotlightSync, true);
    window.addEventListener('resize', _gpStratSpotlightSync);
    requestAnimationFrame(function () {
      if (el.isConnected) el.classList.add('is-on');
    });
    _gpStratSpotlight.settleTimer = setTimeout(_gpStratSpotlightSync, 420);
    // A few seconds, then it gets out of the way on its own: an introduction,
    // not permanent chrome.
    _gpStratSpotlight.dismissTimer = setTimeout(_gpStratHintHide, GP_STRAT_HINT_DISMISS_MS);
  }

  /**
 * End a gear search. ONE seam: the quick-add bar's ✕ and the Escape key both land
 * here, so the two paths cannot drift — clear the query, dismiss the results,
 * drop the inline clear, release focus (the CSS reveal for the bar's ✕ keys off
 * that focus). The swap drawer's field resolves its own nodes and calls it too.
 */
function _dismissGearSearch(inp, res, clr) {
  if (inp) {
    try { inp.value = ''; } catch (_) { /* read-only host */ }
    if (typeof inp.blur === 'function') { try { inp.blur(); } catch (_) {} }
  }
  if (res) res.hidden = true;
  if (clr) clr.hidden = true;
}

function mountGearPackWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    // Simulator leftovers in the stored checklist are audited ONCE per mount,
    // before any row is read, and the log names each one removed (see
    // `gearPackPruneSimulatedRows`). Best-effort: a storage failure must not
    // stop the pack from mounting.
    try { gearPackPruneSimulatedRows(); } catch (_) {}
    // …and the plan rows an earlier build wrote into the checklist: the band
    // is a mirror now, so a stored copy is a leftover that still counted.
    try { gearPackPurgePlanChecklistRows(); } catch (_) {}
    // PLUGIN GATE, RE-READ WHEN THE BOOT RECONCILE LANDS (user report: "I don't
    // have the hydration and nutrition plugin on … you are nevertheless counting
    // them (water and electrolytes rows)"). The gate below IS respected at mount
    // — a pack that mounts with the plugin off derives nothing (measured). But
    // the plugin state is pulled from the server AFTER boot and applied by
    // `globalApplyPlugins`, which announces `td:plugins-applied`: a pack mounted
    // in the window before that reconcile drew the plan's Water Carry /
    // Electrolyte Tabs rows and counted them in the footer's denominator, and
    // stayed that way until a reload (the announcement is a re-read for whoever
    // listens, and the pack did not).
    var _gpHydGate = _isPluginEnabled('hydrationNutrition');
    if (typeof document !== 'undefined' && document.addEventListener) {
      try {
        if (slotEl.__gpHydGateOff) document.removeEventListener('td:plugins-applied', slotEl.__gpHydGateOff);
      } catch (_) {}
      slotEl.__gpHydGateOff = function () {
        var now = _isPluginEnabled('hydrationNutrition');
        if (now === _gpHydGate) return;
        _gpHydGate = now;
        try { mountGearPackWidget(slotEl, props); } catch (_) {}
      };
      document.addEventListener('td:plugins-applied', slotEl.__gpHydGateOff);
    }
    // THE CARD FOLLOWS THE WORKSPACE MODE. On resume the shell normalises to
    // `dashboard` before Active Trip flips it back to `deployed` (the same
    // race HydrationTrackerFullWidget documents); a pack painted in that gap
    // read the dashboard's simulator surface — simulator mirror rows and the
    // wrong meal bucket — and stayed stale until the meal planner opened and
    // remounted it (user report 2026-12-15). ONE subscription per slot,
    // re-armed by every mount and released on unmount.
    try {
      if (slotEl.__gpModeOff && typeof slotEl.__gpModeOff === 'function') {
        try { slotEl.__gpModeOff(); } catch (_) { /* already unsubscribed */ }
      }
      slotEl.__gpModeOff = null;
      slotEl.__gpMountProps = props;
      var _gpModeSeen = '';
      try { _gpModeSeen = (window.globalShellMode && window.globalShellMode.currentMode) || ''; } catch (_) { _gpModeSeen = ''; }
      slotEl.__gpModeSeen = _gpModeSeen;
      var _gpSm = (typeof window !== 'undefined') ? window.globalShellMode : null;
      if (_gpSm && typeof _gpSm.onChange === 'function') {
        slotEl.__gpModeOff = _gpSm.onChange(function () {
          var now = '';
          try { now = (_gpSm.currentMode) || ''; } catch (_) { now = ''; }
          var prev = slotEl.__gpModeSeen || '';
          if (now === prev) return;
          slotEl.__gpModeSeen = now;
          var wasDash = prev === 'dashboard';
          var isDash = now === 'dashboard';
          var wasDep = prev === 'deployed';
          var isDep = now === 'deployed';
          if (wasDash === isDash && wasDep === isDep) return;
          try { mountGearPackWidget(slotEl, slotEl.__gpMountProps || props); } catch (_) { /* the next paint still states it */ }
        });
      }
    } catch (_) { try { slotEl.__gpModeOff = null; } catch (_e) {} }
    // THE GOVERNANCE PASSES RUN WHEN THE ROW SET MOVES, not on every paint
    // (performance audit 2026-11-22: a single pack/unpack press re-mounts the
    // card, and each mount re-scanned the checklist, the ghost map and the
    // closet six times to reach the same answers). A tick changes a row's
    // VALUE; every pass is about which ROWS exist, the trip's shape, the plugin
    // gate or the closet — so one signature over exactly those lets an ordinary
    // press skip all six, while an add / remove / rename / date edit / plugin
    // toggle still runs them. See `_gpGovernanceSig`.
    var _govSig = _gpGovernanceSig();
    if (_govSig !== _gpGovernanceSeen) {
      _gpGovernanceSeen = _govSig;
      _gpRunGovernancePasses();
    }
    // A closet photo can 404 after it was saved. Reveal the item's own glyph
    // rather than leaving a broken-image box on a row the user is choosing from
    // — the same contract the Gear Optimizer applies to its own item photos.
    // `error` does not bubble, so this is capture-phase and introduces no
    // inline `onerror` (AGENTS.md §3.6). Bound to the SLOT and not to the rows,
    // because quick-add results are re-rendered on every keystroke. ONE
    // listener per slot: every re-render used to add another one and they all
    // piled up for the rest of the session.
    try {
      if (slotEl.__gpErrorHandler && typeof slotEl.removeEventListener === 'function') {
        slotEl.removeEventListener('error', slotEl.__gpErrorHandler, true);
      }
    } catch (_) { /* a slot without removeEventListener keeps its old handler */ }
    var _gpErrorHandler = function (ev) {
      var img = ev && ev.target;
      if (!img || !img.getAttribute || img.getAttribute('data-visual-fallback') == null) return;
      var fallback = img.getAttribute('data-visual-fallback') || '\u{1F4E6}';
      // Remember the URL for the rest of this page load. A shop CDN that
      // refuses a hotlink refuses it on every repaint, so each re-render made
      // the same request and logged the same OpaqueResponseBlocking error; the
      // renderer now draws the glyph directly for a remembered URL (user report
      // 2026-12-13).
      try { _rememberBrokenPhoto(img.getAttribute && img.getAttribute('src')); } catch (_) {}
      var host = img.parentNode;
      if (!host) return;
      if (typeof img.remove === 'function') img.remove();
      else if (typeof host.removeChild === 'function') host.removeChild(img);
      host.textContent = fallback;
    };
    slotEl.__gpErrorHandler = _gpErrorHandler;
    slotEl.addEventListener('error', _gpErrorHandler, true);
    // This slot's live mount record: its props (so the weight picker's confirm
    // re-renders THIS surface, never another)', and the category tab the user
    // chose last (kept across the re-mount every pack mutation triggers).
    var _mount = _gpMountEntry(slotEl, true);
    if (_mount) _mount.props = props;
    // The newest press handler for this slot. The SLOT's delegation (bound once,
    // below) calls through this field so it always runs the CURRENT mount's
    // closure — its props, its rows, its filter — never a previous render's.
    if (_mount) _mount.clickHandler = handleCardClick;
    var _slotFilter = _mount ? _mount.filter : 'all';
    // Current missing recommendations — per MOUNT so the checkbox toggle
    // handler resolves a ghost's closet match from the surface it was clicked
    // on, never from whichever pack mounted last.
    var _currentMissing = [];
    // The SAME list, published on this mount's record. The edit-modal
    // controller is built once at module scope, so the footer's resolver cannot
    // close over a per-mount local; the record is the per-mount channel. Kept in
    // step with every `_currentMissing` assignment below.
    if (_mount) _mount.missingItems = _currentMissing;
    var _publishMissing = function (list) {
      // A ROW THE USER REMOVED IS NOT PUBLISHED AGAIN (user report 2026-11-30:
      // "I cannot remove this … the recommendations are applied once! allow me
      // to remove recommendations"). The gap-fill scan is REBUILT on every
      // paint — `_detectMissingMandatory` answers from the trip again — so the
      // removal record has to hold at the ONE place every missing list is
      // published. Filtering the first build only let the ✨ row come straight
      // back on the next render, which read as "Remove does nothing".
      var kept = _gpDropExcluded(list);
      _currentMissing = kept;
      if (_mount) _mount.missingItems = kept;
    };
    // A ROW THE LIST ALREADY CARRIES IS NOT A RECOMMENDATION TO ADD (user report
    // 2026-12-01: "I tried to apply autofill → recommendations but it shows some
    // duplicated subcategories and weird recommendations"). The gap scan answers
    // "what does this CLOSET lack for these conditions?", and a row the autofill
    // just WROTE onto the checklist is still absent from the closet — so the pack
    // drew the same slot twice: the checklist row, and a ✨ row beside it for a
    // name already sitting on the list. Two rows for one slot read as a
    // duplicated subcategory, and the ticket beside them counts both.
    // The filter is by NAME on the checklist (the list's own key space), so it
    // cannot hide a row the user does not already have on the list.
    // …AND THE KEY MUST BE ON SCREEN, not merely in the checklist's keyspace.
    // A checklist entry is the LIST's record, and it outlives the row that
    // wrote it: unpacking a plan row leaves `"Sleep Leggings": false` behind
    // once the name is no longer drawn (it was never in the closet, so nothing
    // renders it and nothing clears it). Suppressing the gap row for that name
    // then left the Sleep group with an EMPTY "✚ Bottoms" section for ever —
    // the pack could not recommend a sleep bottom again on any trip (user
    // report 2026-12-07: "bottom subcategory is not added"). The duplicate the
    // filter exists to prevent is a row drawn TWICE (the checklist row beside
    // its own ✨ row), so the drawn rows are the set it may compare against.
    var _gpDropOnList = function (list, drawnRows) {
      if (!list || !list.length) return list || [];
      var keys = {};
      try {
        var st = _getPackedState() || {};
        for (var k in st) {
          if (!Object.prototype.hasOwnProperty.call(st, k)) continue;
          var nk = _normGearName(k);
          if (nk) keys[nk] = true;
        }
      } catch (_) { return list; }
      var onList = {};
      var drawn = Array.isArray(drawnRows) ? drawnRows : [];
      for (var di = 0; di < drawn.length; di++) {
        var drow = drawn[di] || {};
        var dk = _normGearName(drow._name || drow.name || drow.item || '');
        if (dk) onList[dk] = true;
      }
      var out = [];
      for (var ri = 0; ri < list.length; ri++) {
        var row = list[ri] || {};
        var nm = String(row.name || row._name || row.item || '');
        var nk2 = _normGearName(nm);
        if (nk2 && keys[nk2] && onList[nk2]) continue;
        out.push(list[ri]);
      }
      return out;
    };
    // The advice card's STARTERS, published on the same per-mount record for the
    // same reason (`missingItems`): the companion refresh is module-scoped and
    // cannot close over a per-mount local. The ROWS are the pack's own — see the
    // `_publishStarters` call where `strategyMissing` is built — so the card never
    // assembles a second set of "what this trip needs".
    var _publishStarters = function (list) {
      if (_mount) _mount.starterItems = list || [];
    };
    // Derived AUTO hydration rows (Water/Food/Electrolytes) — injected at mount
    // from the shared HydrationScenario service and NEVER persisted to the
    // checklist (the toggle / pack-all / worn handlers skip _derivedHydration
    // names). Rebuilt on every render, per mount.
    var _derivedHydrationNames = {};
    // MEAL rows the Hydration & Nutrition plan put on this checklist, by
    // normalized name. The panel's `addMealRow` is the only writer of these, and
    // it lands them UNPACKED — so the ghost a later pack creates would have no
    // way to know who added the row (user request: a plan meal packed as a
    // placeholder read "NOT IN CLOSET", which is true of the closet and false
    // of its origin). Module-level, because the bridge half of this file is
    // attached ONCE (outside the mount) and must see the same set.
    _planMealNames = {};
    _planMealFacts = {};
    // Quick-add context pill: when the search opens from an empty-sub chip or
    // a group ✚, a clearable pill carries the destination category (+ sub for
    // chips). It FILTERS the results to that category (the typed term narrows
    // further) and sets where a "Pack as new (not in closet)" ghost lands —
    // closet items keep their OWN category/subcategory (priority). Per-mount
    // so a stale pill can't leak across re-mounts into an unrelated search.
    var _qaPill = null;
    // Best-effort restore of the weather-banner fold state (guarded like the
    // Relevance is still remembered (a filter preference is a setting); the
    // weather panel is deliberately NOT — it is a dialog and opens closed.
    try {
      if (window.localStorage) {
        var _storedRel = window.localStorage.getItem(GP_QA_RELEVANCE_KEY);
        _qaRelevanceOn = _storedRel === null ? true : _storedRel === '1';
      }
    } catch (_) {}
    // A stale picker instance (open during a re-mount) would keep listeners
    // on detached DOM; destroy it up front. The overlay markup is rebuilt
    // below, so a fresh instance is inited on next open.
    if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') {
      try { _weightPickerApi.destroy(); } catch (_) {}
    }
    _weightPickerApi = null;
    // One td:gear-used-changed wire per document (listener wired far below).
    var _gpUsedDocWired = false;
    var showConfirm = props.showConfirm === true
      || (slotEl && typeof slotEl.id === 'string' && slotEl.id === 'slot-gearpack-at')
      || (slotEl && typeof slotEl.closest === 'function' && !!slotEl.closest('#at-canvas-grid, #at-inspector-panels'));

    var draft = _readDraft();
    var wxCtx = _getWeather(draft);
    // A REMOVAL HOLDS FOR THE LIST IT WAS MADE ON, not for every list afterwards
    // (see `_gpPackExclusionBasis`). Runs before anything reads the record, so a
    // re-planned pack draws its whole recommendation on THIS paint.
    try { gearPackSyncPackExclusions(_gpPackExclusionBasis(draft, wxCtx)); } catch (_) {}
    // A CONFIRMED PACK IS FROZEN (user request 2026-11-18): the recommendations
    // and the advisory read the conditions the pack was CONFIRMED against, not
    // today's forecast — a reading that moved while the user was away must not
    // re-plan, re-suggest or re-row what they already packed.
    var _recLock = null;
    try { _recLock = gearPackRecommendationLock(); } catch (_) { _recLock = null; }
    // …AND A STARTED TRIP reads the same record: its plan is frozen
    // (`frozenTripResult()`), so the conditions it was packed for are the
    // conditions it keeps, whether or not the user confirmed the gear step. A
    // forecast refresh mid-trip used to re-suggest rows on a pack already on the
    // user's back (user report 2026-11-22). The record is written by the render
    // below, so the FIRST render of a started trip still plans live and every
    // later one holds that basis.
    var _planFrozen = false;
    try { _planFrozen = !!frozenTripResult(); } catch (_) { _planFrozen = false; }
    // …AND A TRIP THAT IS RUNNING IS A FROZEN BASIS, plan or no plan (user report
    // 2026-11-23: "changing when I restart the app and resume the trip … freeze
    // this"). The basis below was only held when the HYDRATION plan happened to
    // be frozen, so a trip with no hydration rows re-planned its gear from
    // today's forecast on every mount: the conditions the user created the trip
    // against moved, and so did the suggestions and the strip.
    var _tripLive = _planFrozen;
    if (!_tripLive) {
      try { _tripLive = (typeof tripRunning === 'function' && !!tripRunning()); } catch (_) { _tripLive = false; }
    }
    var _recInputs = null;
    try { _recInputs = gearPackRecordedRecommendationInputs(); } catch (_) { _recInputs = null; }
    // …UNLESS the user asked for new ideas. That press is the ONE decision that
    // overrides a held basis (user request 2026-11-22): the default is the last
    // trip's conditions, and "New ideas" re-plans on today's. One-shot, so the
    // render below records the live conditions it then planned against.
    var _recBypass = false;
    try { _recBypass = gearPackTakeRecommendationBypass(); } catch (_) { _recBypass = false; }
    if (!_recBypass && _recLock && _recLock.locked && _recLock.wx) wxCtx = _recLock.wx;
    else if (!_recBypass && _tripLive && _recInputs && _recInputs.wx) wxCtx = _recInputs.wx;
    // The gate's inputs come from the ONE owner (`_gpWeatherState`), so the
    // mount's forced-manual decision and the side column's explanation of it
    // cannot disagree about whether a forecast is available.
    var _wxState = _gpWeatherState();
    var weatherPluginEnabled = _wxState.pluginEnabled;
    var isApiKeyMissing = _wxState.apiKeyMissing;
    var hasWeather = _wxState.available;

    // Pack strategy — mirrors the Gear Optimizer's Optimization Mode exactly
    // (manual / recommended / ultralight), because the pack IS the optimizer
    // filtered by weather, duration and activity: same vocabulary, same
    // results. Legacy 'balanced' (the pre-alignment default) maps to
    // 'recommended' — its auto-pack behavior is the closest semantic.
    // When weather or API key is not available, only manual mode is allowed.
    // Resolved EARLY (before missing detection) so manual mode can suppress
    // the suggestion/not-in-closet rows the way the optimizer does.
    // PR-GP-3, read site 2 of 2. These two reads live in two files and only the
    // Core one is the owner, so a HALF-flipped pair is the failure this change is
    // exposed to; the new test group asserts the two against each other in one
    // assertion rather than trusting either alone.
    // ABSENT falls back to RECOMMENDED (user request: show recommendations by
    // default), matching GearPackCore._gearMode — the owner's read. A no-forecast
    // card still drops to manual below, because suggestions need weather.
    // …AND A NEW TRIP CAN COME UP ON THE LIST THE USER CHOSE (see the autofill
    // preferences above). The fresh-trip bridge ARMS a one-shot mode; this is
    // where it is spent — BEFORE the applied mode is read, so the list painted
    // is the armed one. One-shot on purpose: a later mount (a Reset, a pick, a
    // relayout) must not re-apply a list the user has already moved away from.
    // Manual is never armed, and a checklist that already has ticks is the
    // user's own work — never overwritten.
    try {
      var _autoCreateMode = _gpAutofillTakeOnCreate();
      // THE SWITCH IS THE AUTHORITY AT SPEND TIME, not only at the moment the
      // trip was made (user report 2026-11-30: "I have this off and still you
      // applied the recommendations"). A creation while the switch was ON arms
      // the list; if that arm is still standing when the user turns the switch
      // OFF — no pack mounted in between, or the mount had ticks and declined
      // it — the next mount spent it and painted recommendations the switch
      // said no to. The one-shot is spent either way; OFF just discards it.
      if (!_gpAutofillPrefs().auto) _autoCreateMode = '';
      if (_autoCreateMode) {
        var _autoPackedState = _getPackedState() || {};
        var _autoTicks = 0;
        for (var _autoPk in _autoPackedState) {
          if (Object.prototype.hasOwnProperty.call(_autoPackedState, _autoPk) && _autoPackedState[_autoPk]) _autoTicks++;
        }
        if (!_autoTicks) {
          // ONCE, AT CREATION (user direction 2026-12-04: "it is ONLY when we
          // create the trip. not when we resume it! we only apply it once").
          // The list is written into the checklist, through the same write the
          // autofill press makes (the user's ticks survive). The pack KEEPS the
          // mode the list was applied in. It used to hand itself back to Manual
          // here, to stop a later mount re-deriving the list — but the rows are
          // on the checklist now, so nothing to re-derive, and the hand-back
          // hid a real gap: a running trip created with Recommendations then
          // read "Pack strategy: Manual" and drew NO recommendation rows, so
          // Clothing › Neck stayed empty ("✚ Neck") while the optimizer still
          // recommended a Buff / Neck Gaiter for the same trip (user report
          // 2026-12-14: "no NECK subcategory is filled in? … should be
          // recommended I reckon"). A pack that applied a list states that list.
          // The sheet's cached list belongs to the PREVIOUS paint (another trip):
          // it must not be spent on the new trip.
          try { delete _gpSheetLists[_autoCreateMode]; } catch (_) {}
          _gpOfferExtraRows = [];
          _gpOfferExtraMode = '';
          var _autoPrev = 'manual';
          try { _autoPrev = _gearMode(); } catch (_) { _autoPrev = 'manual'; }
          try { _gpWriteStrategyList(_autoCreateMode, _autoPrev); } catch (_) { /* the rows stay as they were */ }
        }
      }
    } catch (_) { /* the pack renders from whatever mode is already stored */ }
    var currentStrategy = 'recommended';
    try {
      var rawStrat = (window.localStorage && window.localStorage.getItem('td_gear_pack_strategy')) || 'recommended';
      currentStrategy = rawStrat === 'balanced' ? 'recommended' : rawStrat;
    } catch (_) {}
    if (!hasWeather) {
      currentStrategy = 'manual';
    }
    // …and the confirmed pack keeps the strategy it was confirmed with: the
    // mode key is device-wide and can be re-written elsewhere, which used to
    // flip a confirmed pack's list underneath it on the next mount.
    if (!_recBypass && _recLock && _recLock.locked && _recLock.strategy) currentStrategy = _recLock.strategy;
    // …but the STRATEGY is not part of that freeze (user request 2026-11-30:
    // "dont lock this anymore"). The chip is live at every phase, so a started
    // trip that snapped back to its recorded mode on every mount would be the
    // same lock wearing an enabled control — the recorded inputs hold the
    // CONDITIONS (weather, duration, activity), never the user's list choice.
    // The confirmed-pack freeze below is separate: it says the list is settled.
    // The retired stage key is cleared here (see `_gpRetireStagedKey`): a mount
    // is the one place every surface passes through, so a key left by the old
    // two-press flow cannot survive a card that no longer reads it.
    _gpRetireStagedKey();
    // Unlocked: remember what this render is planning against, so the NEXT
    // confirmation freezes exactly what the user is looking at.
    try { gearPackRememberRecommendationInputs(wxCtx, currentStrategy, { freezeOnce: _tripLive }); } catch (_) {}
    // Closet ∪ trip ∪ packed placeholders, overrides applied, ghosts merged —
    // the SAME builder (`_gpPackRows`) the Base Pack Weight advisory weighs, so
    // the list's rows and the summary above it cannot describe two packs. The
    // merge is Core's seam, not a local loop: the pack's own UNIVERSE counts
    // this same trip, and a scan that did not know about ghosts would report a
    // row the widget has already resolved.
    var allItems = _gpPackRows();
    // Nothing is auto-packed (user rule): the packed map comes straight from
    // the user's checklist — no hidden auto-pack flag ever fills it in.
    var packed = _getPackedState();

    // Manual mode is the user's OWN list (user request): the pack starts
    // EMPTY and gear is added by hand — the quick-add search, a category's
    // ✚ (or the card's Add to Pack action). Nothing is seeded from the
    // closet or from lastApiResult, so the list holds exactly what the user
    // put in it.
    //
    // PRESENCE puts a row on that list, never its tick: an added item the user
    // has not packed yet — the quick add writes exactly that — must be VISIBLE
    // and tickable, and unticking one must not delete it (user report: "gear
    // checklist should be able to show added items but unpacked; right now we
    // are removing elements when I unpack them"). The row renders unticked
    // from the very same map, so the list and the checkboxes can't disagree.
    // Applies however manual was reached: an explicit Manual pick and the
    // forced manual when weather (or the API key) is unavailable are the
    // same mode, and must not disagree.
    // The CLOSET universe the strategy switch rebuilds from. Manual mode
    // narrows `allItems`/`filtered` to the checklist's own rows, and the mode
    // switch used to be handed those narrowed lists — so picking Recommended
    // from Manual packed exactly the manual rows the user already had instead
    // of the trip's recommended gear (user report: "if I'm in manual mode with
    // 1 unpacked element, I click on recommend mode I see those same elements
    // now packed"). Computed from the full closet, before the narrowing.
    var strategySource = [];
    for (var ssI = 0; ssI < allItems.length; ssI++) {
      var ssIt = allItems[ssI];
      if (!ssIt) continue;
      var ssName = ssIt.name || ssIt.item || '';
      if (!ssName) continue;
      if (!_isCategoryAllowed(_catOfItem(ssIt), draft)) continue;
      ssIt._name = ssName;
      strategySource.push(ssIt);
    }

    if (currentStrategy === 'manual') {
      var _manualPresent = _checklistPresentSet(packed);
      var _manualItems = [];
      for (var _mli = 0; _mli < allItems.length; _mli++) {
        var _mlIt = allItems[_mli];
        if (!_mlIt) continue;
        var _mlName = _mlIt._name || _mlIt.name || _mlIt.item || '';
        if (!_mlName) continue;
        // A MERGED GHOST IS PACKED BY DEFINITION (`td_gear_packed_missing` means
        // "packed and not in your closet"), and the merge above already dropped
        // the ones the checklist explicitly unticked. Narrowing it away here
        // because the checklist map is SILENT about the name is the exact vanish
        // the merge exists to prevent — a plan-added placeholder the user can see
        // in their pack disappeared from a MANUAL list (user report: the packed
        // plan row "is not updated. and I keep seeing …"). Non-ghost rows still
        // need a checklist entry: manual mode is the user's own list.
        if (!_mlIt._ghost && !_packedKeyHas(_manualPresent, _mlName)) continue;
        _manualItems.push(_mlIt);
      }
      allItems = _manualItems;
    }

    // Detect missing mandatory gear. Manual mode = "your closet only" — the
    // Gear Optimizer shows NO suggestion chips in manual, so the pack must
    // not inject NOT-IN-CLOSET / MUST recommendation rows either (user
    // request: same behavior as the optimizer).
    // …AND A CONFIRMED PACK DRAWS NO NEW RECOMMENDATIONS (user report 2026-11-23:
    // "if gear is confirmed, don't show me new recommendations about my gear pack
    // unless the user unpacks"). The scan below still runs — it is the engine's
    // live opinion — but `gearPackVisibleRecommendations` drops its rows while
    // the confirmation holds, so a restart or a forecast refresh cannot put three
    // new ✨ rows beside a signed-off pack (30/30 → 30/33) and re-ask a review the
    // user already answered. Unpacking any row releases the confirmation
    // (`_invalidateGearConfirmation`), and the suggestions come back with it.
    var missingItems = _gpRecScope(gearPackVisibleRecommendations(
      currentStrategy === 'manual' ? [] : _gpDropOnList(_detectMissingMandatory(allItems, wxCtx, draft) || [], allItems),
      { allowNew: _recBypass }
    ));
    // Same reasoning as strategySource: a switch OUT of manual needs the
    // closet universe's missing recommendations (the manual list owns no
    // suggestions), so the auto row that says "still need" exists to be
    // packed as a ghost in the same click.
    //
    // ── …but a manual pack's ADVICE is the TRIP'S list, not the closet's gaps ──
    // `_detectMissingMandatory(strategySource, …)` answers "what does this
    // closet LACK for these conditions?" — and a well-stocked closet answers it
    // with NOTHING. So a manual checklist holding only the plan's water and food
    // read as "nothing to suggest" while the trip's own recommended clothing sat
    // one strategy switch away (user report: "it is not showing any
    // recommendations when in the gear checklist I don't have anything but
    // hydration and nutrition elements … it would be ideal that suggest some
    // clothing and other items (probably based on the recommendations/
    // ultralight)"). The advice is about the CHECKLIST, so it starts from the
    // list the trip RECOMMENDS — the same one-pick-per-layer selection
    // `selectStrategyItems` makes for Recommended mode, taken over the full
    // closet — and then adds the catalog rows for layers the closet cannot
    // answer at all.
    //
    // Nothing enters the manual LIST: `missingItems` above stays empty (manual
    // draws the user's own rows only), and these rows are published as the
    // card's STARTERS, which add on the user's press. Rows already on the
    // checklist are still dropped by the `_adviceListedNames` guard below.
    var _manualAdviceRows = [];
    if (currentStrategy === 'manual') {
      var _advIc = _gk();
      var _advBand = _advIc && typeof _advIc.bandForTemp === 'function'
        ? _advIc.bandForTemp(wxCtx && wxCtx.tempLow != null ? wxCtx.tempLow : (wxCtx ? wxCtx.tempHigh : null))
        : null;
      var _advCands = [];
      for (var _aci = 0; _aci < strategySource.length; _aci++) {
        var _acIt = strategySource[_aci];
        if (!_acIt) continue;
        _advCands.push({
          name: _acIt._name || _acIt.name || _acIt.item,
          category: _catOfItem(_acIt),
          layer: _layer(_acIt).cls,
          weight: _acIt.wt != null ? _acIt.wt : _acIt.weight,
          bestForTemp: _acIt.bestForTemp,
          bestForActivity: _acIt.bestForActivity
        });
      }
      var _advPicks = [];
      try {
        if (_advIc && typeof _advIc.selectStrategyItems === 'function' && _advBand && _advCands.length) {
          _advPicks = _advIc.selectStrategyItems({
            mode: 'recommended',
            tempKey: _advBand,
            actKey: _tripActivityKey(),
            shape: _tripShape(draft),
            closetItems: _advCands
          }) || [];
        }
      } catch (_) { _advPicks = []; }
      // The PICK is the engine's; the ROW is the closet's — the card needs the
      // item's own filing, weight and tier, which the projection maps away.
      var _advByName = {};
      for (var _abi = 0; _abi < strategySource.length; _abi++) {
        var _abIt = strategySource[_abi];
        if (!_abIt) continue;
        var _abKey = _normGearName(_abIt._name || _abIt.name || _abIt.item);
        if (_abKey && !_advByName[_abKey]) _advByName[_abKey] = _abIt;
      }
      var _advSeen = {};
      for (var _api = 0; _api < _advPicks.length; _api++) {
        var _apPick = _advPicks[_api] || {};
        var _apNm = _apPick._name || _apPick.name || _apPick.item || '';
        var _apKey = _normGearName(_apNm);
        if (!_apKey || _advSeen[_apKey]) continue;
        _advSeen[_apKey] = true;
        var _apRow = _advByName[_apKey] || _apPick;
        if (!_apRow._name) _apRow._name = _apRow.name || _apRow.item || _apNm;
        if (!_apRow._badge) { try { _apRow._badge = _tagItem(_apRow, wxCtx); } catch (_) {} }
        // A PICK came out of the closet projection, so it IS in the closet —
        // and a closet item carries no `_closetMatch` (that field belongs to the
        // missing scan). Without this flag the card would badge every manual
        // suggestion NOT IN CLOSET, which is the one claim the pack must never
        // make about gear the user owns.
        _apRow._inCloset = true;
        _manualAdviceRows.push(_apRow);
      }
      // The gap scan reads the rows the card will actually SHOW (`_advPicks`
      // mapped back to closet items), not the whole closet. A closet shoe whose
      // temperature rating does not fit this trip is not in the advice list, so
      // counting it as coverage left the trip with NO shoe recommendation at
      // all — this is the manual-mode form of the same "coverage and visibility
      // must be based on the SAME list" rule the auto list applies below
      // (user report 2026-11-24: "no shoes??? not even recommended?").
      var _advGaps = [];
      try { _advGaps = _detectMissingMandatory(_manualAdviceRows, wxCtx, draft) || []; } catch (_) { _advGaps = []; }
      for (var _agi = 0; _agi < _advGaps.length; _agi++) {
        var _agRow = _advGaps[_agi];
        if (!_agRow) continue;
        var _agKey = _normGearName(_agRow._name || _agRow.name || _agRow.item);
        if (!_agKey || _advSeen[_agKey]) continue;
        _advSeen[_agKey] = true;
        _manualAdviceRows.push(_agRow);
      }
    }
    // A confirmed pack's MANUAL advice is frozen too: the starters are the same
    // live opinion the auto rows are, and a signed-off pack must not sprout new
    // suggestions in either strategy.
    _manualAdviceRows = gearPackVisibleRecommendations(_manualAdviceRows, { allowNew: _recBypass });
    var strategyMissing = currentStrategy === 'manual' ? _manualAdviceRows : missingItems;
    // ── The advice card's starters ARE `strategyMissing` ──────────────────
    // An empty pack is the one state where the user needs to be told where to
    // start, and the engine's answer is already computed here: in MANUAL the
    // closet-universe set (exactly what switching to Recommended would list), in
    // an auto mode the live recommendation rows. The card renders them as
    // category starters, so clicking one adds what the pack's own "still need"
    // CTAs would add.
    //
    // Names are resolved through the ONE resolver (a recommendation with a closet
    // match packs the OWNED item's name, the same name the row checkbox and the
    // footer count), so a starter cannot add a ghost for gear the user already
    // owns under a different name.
    // ── What the checklist ALREADY lists is not advice ────────────────────
    // In an auto strategy `strategyMissing` is the same array the checklist
    // renders as its "still need" rows, so the advice block used to name items
    // that were already standing in the list — Sun Hoody recommended beside Sun
    // Hoody (user report: "do not recommend stuff that it is already in our
    // gear checklist"). Presence is read the way the checklist reads it
    // (`packed`, any tick state) plus the rows the checklist is showing from
    // this very array; a name in either set is not a suggestion.
    var _adviceListedNames = {};
    var _advicePresent = _checklistPresentSet(packed);
    for (var _apK in _advicePresent) {
      if (Object.prototype.hasOwnProperty.call(_advicePresent, _apK)) _adviceListedNames[_apK] = true;
    }
    for (var _apI = 0; _apI < (missingItems || []).length; _apI++) {
      var _apIt = missingItems[_apI] || {};
      var _apName = _apIt._name || _apIt.name || _apIt.item || '';
      if (!_apName) continue;
      var _apOne = {};
      _apOne[_apName] = true;
      var _apSet = _checklistPresentSet(_apOne);
      for (var _apN in _apSet) {
        if (Object.prototype.hasOwnProperty.call(_apSet, _apN)) _adviceListedNames[_apN] = true;
      }
    }
    // …and neither is a PACKED PLACEHOLDER. A ghost row is drawn from its OWN
    // map (`td_gear_packed_missing` — "packed and not in your closet"), so it has
    // no checklist entry to be present under: the card recommended Headlamp
    // beside the ticked Headlamp row the same pack was already carrying (user
    // report). A ghost is a statement that the row IS in the bag, so it belongs
    // in this set with everything else the checklist lists — read through the
    // name normaliser, the same key `_packedKeyHas` asks with.
    var _adviceGhosts = _getGhostPacked() || {};
    for (var _agN in _adviceGhosts) {
      if (!Object.prototype.hasOwnProperty.call(_adviceGhosts, _agN) || !_adviceGhosts[_agN]) continue;
      var _agKey = _normGearName(_agN);
      if (_agKey) _adviceListedNames[_agKey] = true;
    }
    // ── A SLOT THE PACK ALREADY ANSWERS IS NOT A STARTER ──────────────────
    // A recommendation for the same CATEGORY + SUBCATEGORY as a row the pack
    // already carries is not \"what this trip still needs\" — it is a
    // REPLACEMENT, and that is the swap block's job (user: \"if the user adds
    // some elements i.e. static jacket and then switches to Recommendations
    // mode, we shouldn't show a recommended item for the same
    // category+subcategory — that is what the pack advice swap feature is
    // for\"). Presence by NAME was already checked; this is presence by SLOT,
    // because the user's static jacket and the catalogue's are different names
    // for one job.
    var _adviceSolvingRows = [];
    for (var _asI = 0; _asI < (strategySource || []).length; _asI++) {
      var _asIt = strategySource[_asI] || {};
      var _asName = _resolvePackNameForRow(strategySource, _asIt._name || _asIt.name || _asIt.item || '');
      if (!_asName || !_packedKeyHas(_adviceListedNames, _asName)) continue;
      _adviceSolvingRows.push(_asIt);
    }
    for (var _asM = 0; _asM < (missingItems || []).length; _asM++) {
      var _asMiss = missingItems[_asM] || {};
      var _asMissName = _asMiss._name || _asMiss.name || _asMiss.item || '';
      if (_asMissName && _packedKeyHas(_adviceListedNames, _asMissName)) _adviceSolvingRows.push(_asMiss);
    }
    var starterRows = [];
    // THE ROW'S WEIGHT IS THE ENGINE'S ANSWER, and the published row states it.
    //
    // The source rows are layer REQUIREMENTS (Softshell, Merino Base Layer,
    // Trail Running Shoes, …), which the engine SYNTHESIZES from the trip's band
    // rather than picking out of the catalog — so most of them carried no weight
    // at all, and every Clothing row on the advice card read “—” under a caption
    // that said “weights unknown” (user report: “we are missing the estimated
    // weight for those”). The pack itself never showed that gap because its own
    // rows estimate through `_typicalWeight`; only this publish passed the
    // source's missing number straight through.
    //
    // Estimation is the ENGINE's job, not this card's: `GearKit.estimatedWeight`
    // answers with the catalog item's own grams first and the layer's typical
    // second, which is `_typicalWeight`'s documented order. One answer, so the
    // card's gutter, the row a press adds and the checklist that receives it
    // cannot state three different weights for one garment.
    function _starterWt(row) {
      var own = Number(row && (row.wt != null ? row.wt : row.weight)) || 0;
      if (own > 0) return own;
      try { return Number(_typicalWeight(row)) || 0; } catch (_) { return 0; }
    }

    // The band INDEX (not the temperature) is what `_satisfiesLayer` reads for
    // its band-aware headwear rule, and this is the same lookup the core's own
    // occupant scan does. It was referenced here as a bare `rank` — undeclared,
    // so the guard below threw and the surrounding catch silently kept the
    // heavier suggestion the guard exists to drop. `null` is the documented
    // "unknown band" answer, which that rule treats as neutral.
    var _adviceBand = null;
    try {
      var _gkR = _gk();
      var _adviceBandKey = (_gkR && typeof _gkR.bandForTemp === 'function' && _gpTripMin != null)
        ? _gkR.bandForTemp(Number(_gpTripMin)) : null;
      _adviceBand = (_gkR && _gkR.TEMP_IDX && _adviceBandKey != null && _gkR.TEMP_IDX[_adviceBandKey] != null)
        ? _gkR.TEMP_IDX[_adviceBandKey] : null;
    } catch (_) { /* unknown band keeps the layer + category match */ }

    for (var sri = 0; sri < (strategyMissing || []).length; sri++) {
      var sr = strategyMissing[sri];
      if (!sr) continue;
      var srRaw = sr._name || sr.name || sr.item || '';
      if (!srRaw) continue;
      var srName = _resolvePackNameForRow(strategyMissing, srRaw);
      if (_packedKeyHas(_adviceListedNames, srName)) continue;
      // …and a row whose SLOT is already answered is a swap, not a starter.
      if (_adviceSlotAnswered(sr._layer, sr, _adviceSolvingRows)) continue;
      // A recommendation HEAVIER than the kit already answering its layer is a
      // downgrade dressed as a suggestion (user report: "in recommended mode it
      // is even recommending heavier elements!"). The layer is the engine's own
      // answer (`_layer`), and the comparison is against the rows this pack
      // actually carries, so the card can only ever propose "as light or
      // lighter" for a job the user has already answered.
      // …and the comparison reads the ROWS THE CHECKLIST SHOWS, not just the
      // closet. A recommendation the pack displays without owning it (NOT IN
      // CLOSET, `missingItems`) lives outside `allItems`, so scanning the closet
      // alone could not see the ~230 g trail runners already standing in the
      // list and offered a 300 g pair above them (user report). `missingItems`
      // is still the full list at this point, so the heavier row is visible.
      try {
        var srLayer = null;
        if (typeof _layer === 'function') srLayer = sr._layer && sr._layer.cls ? sr._layer : _layer(sr);
        var srWt = Number(sr.wt != null ? sr.wt : sr.weight) || 0;
        if (srLayer && srLayer.cls && srWt > 0) {
          var srHeavier = false;
          var hwList = allItems.concat(Array.isArray(missingItems) ? missingItems : []);
          for (var hw = 0; hw < hwList.length; hw++) {
            var hi = hwList[hw];
            if (!hi || hi === sr) continue;
            if (!_satisfiesLayer(hi, srLayer.cls, _adviceBand, sr._displayCategory || _catOfItem(sr))) continue;
            var hwG = Number(hi.wt != null ? hi.wt : hi.weight) || 0;
            if (hwG > 0 && hwG < srWt) { srHeavier = true; break; }
          }
          if (srHeavier) continue;
        }
      } catch (_) { /* unreadable pack keeps the engine's suggestion */ }
      // THE ROW'S OWN FILING, carried to the card.
      //
      // The press writes through `applyGearPackAdviceStarters`, which hands the
      // mutation the row's `sub` so the checklist files it where the advice row
      // already shows it. The card reads that value off `subcategory`
      // (`_subCaption`), and this publish did not carry the field at all — so
      // every single-row press sent an empty sub and the pack re-derived one
      // from the NAME, filing "Cycling Buff" under the wrong subcategory (user
      // report: "again adding this with the wrong subcategory"). A bare token
      // is paired with the row's category here, because every caption reader
      // splits on '>'.
      var srCat = sr._displayCategory || _catOfItem(sr);
      var srSub = String(sr._displaySub || sr.subcategory || sr.subCategory || '').trim();
      if (!srSub) {
        var srSubBare = String(sr.sub || '').trim();
        if (srSubBare) srSub = srSubBare.indexOf('>') !== -1 ? srSubBare : (srCat + '>' + srSubBare);
      }
      starterRows.push({
        name: srName,
        cat: srCat,
        // Read by the card's `_subCaption`, and by the press as the row's `sub`.
        subcategory: srSub,
        // The layer is the card's fallback filing for a row with no subcategory
        // of its own (a catalog gap row), so it has to travel with the row.
        _layer: (sr._layer && sr._layer.cls) ? sr._layer : null,
        // The row's own number when it has one, else the engine's estimate — see
        // `_starterWt` for why a synthesized requirement row has none.
        wt: _starterWt(sr),
        // NOT IN YOUR CLOSET is a fact about the CLOSET, and only a row with no
        // closet match has it — a manual pick came FROM the closet, so it is
        // flagged in the builder above. The card prints the purple badge from
        // this flag and the (+) press warns from it, so the row, the press and
        // the checklist row it becomes tell one story (user request: the
        // recommendation is not in the closet, which is fine — say so, and say
        // so again when it is added).
        notInCloset: sr._inCloset === true ? false : !sr._closetMatch,
        must: sr._must === true,
        rec: sr._badge === _tierWord('OPTIONAL') && sr._must !== true,
        // The row's OWN sentence, written by the same code that produced the
        // row's tier and its entry in this list — so the card can explain a
        // recommendation without inventing a second reason. `trigger` is the
        // engine's token for WHY the layer was required ('base' | 'temp' |
        // 'weather' | 'shape' | 'optional'), which is what lets the card mark
        // the rows this trip's forecast added.
        why: sr._reason || '',
        trigger: sr._trigger || ''
      });
    }
    _publishStarters(starterRows);

    // Promote packed owned-match recommendations into the real item list so
    // they render as checked gp-item rows (data-gp-item) instead of staying as
    // missing rows. When the user packs their real closet item via the
    // recommendation checkbox, the row should move from "still need" to
    // "your gear – packed".
    var promoted = [];
    for (var pm = 0; pm < missingItems.length; pm++) {
      var mm = missingItems[pm];
      var match = mm._closetMatch;
      if (match && _packedKeyHas(_packedKeySet(packed), match.name || match.item || '')) {
        var mcName = match.name || match.item || '';
        var alreadyInList = false;
        for (var ali = 0; ali < allItems.length; ali++) {
          if ((allItems[ali].name || allItems[ali].item || '') === mcName) { alreadyInList = true; break; }
        }
        if (!alreadyInList) promoted.push(match);
      }
    }
    for (var pi = 0; pi < promoted.length; pi++) {
      promoted[pi]._name = promoted[pi].name || promoted[pi].item;
      promoted[pi]._badge = _tagItem(promoted[pi], wxCtx);
      allItems.push(promoted[pi]);
    }
    missingItems = missingItems.filter(function (m) {
      var mt = m._closetMatch;
      if (_gpIsPackExcluded((m && (m.name || m._name)) || (mt && (mt.name || mt.item)) || '')) return false;
      return !(mt && _packedKeyHas(_packedKeySet(packed), mt.name || mt.item || ''));
    });
    _publishMissing(missingItems);

    // Normalize names and keep EVERY gear item that belongs to an allowed category.
    var filtered = [];
    for (var i = 0; i < allItems.length; i++) {
      var item = allItems[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      if (_isAnyTempSleepAccessory(item)) item._displayCategory = 'Sleep';
      var cat = item._displayCategory || _catOfItem(item);
      if (!_isCategoryAllowed(cat, draft)) continue;
      item._name = name;
      // A PLACEHOLDER'S TIER IS THE ONE IT WAS PACKED FROM. The ghost stores the
      // tier (`tier`), and `_tagItem` deliberately answers NO tier for a ghost —
      // it is not judgeable against the trip's band. Recomputing it anyway
      // overwrote what the press recorded, so an autofill's OPTIONAL picks drew
      // bare while its RECOMMENDED picks kept the ✨ (user report 2026-12-02:
      // "those items were added by the recommendation engine. why some are
      // missing the recommendation badge?" — Sunscreen, Repair Kit / Tape). The
      // live matcher still wins when it HAS an answer, and manual mode still
      // clears every tier below.
      var _tagged = _tagItem(item, wxCtx);
      item._badge = (item._ghost && item._badge) ? item._badge : _tagged;
      // …but a MANUAL pack states NO engine tier on the user's own rows. A
      // manual pack is built item by item, and `strategyPlan` never answers for
      // its list, so "Recommended" on one of those rows is an opinion nobody
      // asked for. `_tagItem` alone cannot see that: it answers "does this item
      // FIT the trip's band × activity", and an item with no temperature rating
      // ("Any temp") fits EVERY band — which is how a heavy, off-trip jacket the
      // user added for testing wore ✨ Recommended (user report: "I added a
      // heavy and not for this trip down jacket … the app is marking it as
      // recommended"). Rows that state a real recommendation — the advice card's
      // starters ("what Recommended would list"), ghost/plan rows and the
      // summary's badges — carry their tier through their OWN path and are not
      // touched here.
      if (item._badge && currentStrategy === 'manual') item._badge = null;
      filtered.push(item);
    }

    // ── The auto modes' LIST rule (user request: "recommended mode must list
    // ONLY the user's manual (trip) items + the recommended ones (today it
    // lists every Gear Closet item and badges the recommended ones);
    // ultralight must do the same") ─────────────────────────────────────────
    // Rows are kept when they are the USER's (checklist PRESENCE — the very
    // test manual mode narrows with, so a ticked and an unticked own row both
    // survive) or when the recommendation engine badges them MUST/RECOMMENDED
    // for this trip (_badge — the same band × activity matcher that chose the
    // gear Recommended used to pack). Missing/NOT-IN-CLOSET rows are built
    // from `missingItems`, not from this list, so the recommendations
    // themselves always render.
    //
    // No trip temperature context (or no shared matcher) = no recommendation
    // to narrow against: the closet list stays whole rather than rendering an
    // empty card — a mode switch may never decide what a user owns.
    if (currentStrategy !== 'manual') {
      var _recCtx = !!(wxCtx && wxCtx.tripTempKnown && _gk()
        && typeof _gk().matchForBandActivity === 'function');
      if (_recCtx) {
        var _listPresent = _checklistPresentSet(packed);
        var _listRows = [];
        // A CONFIRMED PACK IS THE LIST THE USER SIGNED OFF (user report
        // 2026-11-23: "it is recommending different clothing and elements now
        // that the trip started and I did confirm the gear pack. we shouldn't
        // do that"). `gearPackVisibleRecommendations` already withholds the
        // gap-fill scan while the confirmation holds, but a row the user never
        // put on the checklist still reached this list through its ✨ badge —
        // so a forecast refresh, or the trip's frozen plan landing, re-picked
        // clothing after the pack was confirmed. A badged row that is NOT the
        // user's is a SUGGESTION, and a confirmed pack draws none: only
        // presence (the user's own statement, ticked or not), a merged ghost
        // (packed by definition) and the structural Backpack rail survive.
        // Unpacking a row releases the confirmation, and the picks return.
        var _recFrozen = !_recBypass && !!(_recLock && _recLock.locked);
        // A trip has one recommended item per category/layer. A checklist row
        // still wins when the user has already selected one, but compatible
        // owned alternatives are narrowed through GearKit's shared policy so
        // this list and the Gear Optimizer recommend the same item names.
        var _gkStrategy = _gk();
        var _sharedBand = _gkStrategy && typeof _gkStrategy.bandForTemp === 'function'
          ? _gkStrategy.bandForTemp(wxCtx.tempLow != null ? wxCtx.tempLow : wxCtx.tempHigh)
          : null;
        var _sharedSelected = null;
        // The SECTIONS (`category::sub`) the engine's picks landed in. Head /
        // Neck / Accessories are ONE engine layer but THREE optimizer columns,
        // so a per-LAYER pick may suppress only rows in its OWN section — see
        // the guard below.
        var _sharedSections = null;
        var _subsCache = {};
        var _subsOf = function (cat) {
          if (!_subsCache[cat]) {
            var tx = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
            _subsCache[cat] = (tx && typeof tx.subs === 'function') ? (tx.subs(cat) || []) : [];
          }
          return _subsCache[cat];
        };
        var _sectionKey = function (row) {
          var cat = _catOfItem(row);
          return cat + '::' + (_rowSub(row, false, _subsOf(cat)) || '');
        };
        if (_gkStrategy && typeof _gkStrategy.selectStrategyItems === 'function' && _sharedBand) {
          var _autoCandidates = [];
          for (var aci = 0; aci < filtered.length; aci++) {
            var _autoIt = filtered[aci];
            // EVERY badged row is a candidate, not just the OPTIONAL ones. A
            // required LAYER badges every owned item in it (`_tagItem` answers
            // "does this fit the band"), so the shell layer handed six shells
            // in and got six RECOMMENDED shells back — each claiming "Required
            // for this trip" — while the simulator showed the one item the plan
            // names (user report: "what is the app recommending me so much
            // clothing?"). Feeding both tiers to the selector is what makes
            // this a one-pick-per-layer decision instead of a per-item guess.
            if (!_autoIt || !_autoIt._badge) continue;
            // A WEIGHTLESS ITEM IS NOT A PACK ANSWER (user request 2026-11-24:
            // "gear optimizer → gear checklist. ignore elements that don't have
            // weight (0)"). It used to be the LIGHTEST candidate, so the
            // selector handed the layer a 0 g row and the real item dropped as
            // the alternative — a recommendation that adds nothing to the load.
            if (!(_gpGrams(_autoIt.weight) > 0)) continue;
            // GearKit's shared selector accepts mapped or raw records, but the
            // pack's canonical layer classifier also understands legacy
            // subcategory names. Project that layer explicitly so both
            // surfaces select the same Shelter/Clothing role.
            _autoCandidates.push({
              name: _autoIt._name || _autoIt.name || _autoIt.item,
              category: _catOfItem(_autoIt),
              layer: _layer(_autoIt).cls,
              weight: _autoIt.weight,
              bestForTemp: _autoIt.bestForTemp,
              bestForActivity: _autoIt.bestForActivity
            });
          }
          _sharedSelected = {};
          _sharedSections = {};
          var _rowsByName = {};
          for (var _rbn = 0; _rbn < filtered.length; _rbn++) {
            var _rbnIt = filtered[_rbn];
            if (!_rbnIt) continue;
            var _rbnName = _rbnIt._name || _rbnIt.name || _rbnIt.item;
            if (_rbnName && !_rowsByName[_rbnName]) _rowsByName[_rbnName] = _rbnIt;
          }
          var _sharedPicks = _gkStrategy.selectStrategyItems({
            mode: currentStrategy,
            tempKey: _sharedBand,
            actKey: _tripActivityKey(),
            // The trip's SHAPE goes with the band + activity: the engine removes
            // whole ROLES a day trip does not carry (kitchen, headlamp), and
            // without it this projection re-selected the owned stove/cookware
            // the optimizer's plan drops (user report).
            shape: _tripShape(draft),
            closetItems: _autoCandidates
          });
          for (var spi = 0; spi < _sharedPicks.length; spi++) {
            var _sharedName = _sharedPicks[spi] && (_sharedPicks[spi]._name || _sharedPicks[spi].name || _sharedPicks[spi].item);
            if (!_sharedName) continue;
            _sharedSelected[_sharedName] = true;
            // …and the ROW it picked, so its own FILING decides the section.
            // A pick the closet cannot name (a catalog suggestion) states no
            // section and suppresses nothing — exactly the optimizer's rule,
            // where a catalog chip sits in its column beside the owned ones.
            var _sharedSrc = _rowsByName[_sharedName];
            if (_sharedSrc) _sharedSections[_sectionKey(_sharedSrc)] = true;
          }
          // …AND THE SELECTION IS THE PICK, EVEN WHERE THE CATALOGUE NAMES NONE.
          // `_tagItem` sets `_pick` only inside a category the engine has a
          // requirement ladder for; a category it does not plan (the pack's own
          // Backpack rail) answered `OPTIONAL` with `_pick = false` for EVERY
          // row — including the one `selectStrategyItems` had just chosen — so
          // the trip's liner and pack cover listed bare beside the daypack's ✨
          // (user report 2026-11-30: "the 2 last rows missed the recommendation
          // badge … or they were recommended but the badge is missing?"). The
          // selection IS the pick: same matcher, same policy, both surfaces.
          for (var _pki = 0; _pki < filtered.length; _pki++) {
            var _pkIt = filtered[_pki];
            if (!_pkIt) continue;
            var _pkName = _pkIt._name || _pkIt.name || _pkIt.item || '';
            if (!_pkName || !_sharedSelected[_pkName]) continue;
            if (_pkIt._badge !== _tierWord('OPTIONAL')) continue;
            // ONLY THE PLAN-LESS RAIL. A planned category's OPTIONAL row can be
            // an item the band matcher admitted because it states NO rating at
            // all ("Any temp" fits every band) — that row must stay unmarked
            // (user report: "I added a heavy and not for this trip down jacket …
            // the app is marking it as recommended"). Backpack is the category
            // the engine has no ladder for, which is exactly where the pick had
            // no way to wear its own mark.
            var _pkLayer = _layer(_pkIt).cls;
            if (_pkLayer !== 'carry' && _pkLayer !== 'liner' && _pkLayer !== 'cover') continue;
            _pkIt._pick = true;
          }
        }
        var _carryRecommended = false;
        var _presentCarry = false;
        var _selectedBackpack = false;
        for (var sbi = 0; sbi < filtered.length; sbi++) {
          var sbIt = filtered[sbi];
          if (sbIt && sbIt._badge === _tierWord('OPTIONAL') && _sharedSelected &&
              _sharedSelected[sbIt._name || sbIt.name || sbIt.item || ''] &&
              _isCarryItem(sbIt)) {
            _selectedBackpack = true;
            break;
          }
        }
        var _backpackFallbackShown = false;
        for (var pli = 0; pli < filtered.length; pli++) {
          var pIt = filtered[pli];
          if (pIt && _layer(pIt).cls === 'carry'
              && _packedKeyHas(_listPresent, pIt._name || pIt.name || pIt.item || '')) {
            _presentCarry = true;
            break;
          }
        }
        for (var lri = 0; lri < filtered.length; lri++) {
          var lIt = filtered[lri];
          if (!lIt) continue;
          var lName = lIt._name || lIt.name || lIt.item || '';
          // A ROW THE USER REMOVED STAYS OFF THE LIST (user report 2026-11-30:
          // "I cannot remove the item from the gear checklist" — a ✨ daypack
          // the engine picked stayed after every ❌ because the list is
          // re-derived from the closet on each paint). The removal record is the
          // trip's own (`td_gear_pack_excluded`); adding or packing the row
          // clears it.
          if (_gpIsPackExcluded(lName)) continue;
          var lPresent = _packedKeyHas(_listPresent, lName);
          var lIsBackpack = _isCarryItem(lIt);
          // A WEIGHTLESS ROW IS NOT A CHECKLIST ROW (user request 2026-11-24).
          // It may have won a layer by being 0 g; it carries no load data, so
          // the list ignores it unless the user put it there themselves —
          // PRESENCE is their statement and always wins.
          if (!lPresent && lIt._badge && !(_gpGrams(lIt.weight) > 0)) continue;
          // Backpack is a first-class carry role, not an optional temperature-
          // rated clothing pick. If its stored bestFor metadata does not match
          // the current band, keep one owned Backpack row visible instead of
          // turning the always-rendered Backpack shell into "0 item".
          if (lIsBackpack && !lIt._badge && !lPresent) {
            if (_selectedBackpack || _backpackFallbackShown) continue;
            _backpackFallbackShown = true;
          }
          // ONE PICK PER LAYER (user report: six shells, every one of them
          // "Required for this trip"). `_tagItem` can only say "this item fits
          // the band"; which item the trip actually takes is the ENGINE's
          // selection, and `_sharedSelected` is that answer for this exact
          // mode × band × activity — the same policy the Gear Optimizer's
          // Recommended mode applies. A tiered row the selection did not pick
          // is an ALTERNATIVE, so it drops to OPTIONAL and the guard below
          // withholds it. One matcher, one selection, both surfaces.
          // ONE PICK PER SECTION, NOT PER LAYER (user report 2026-11-24: "the
          // gear optimizer recommends a clothing → neck accessory, static item
          // as well however in the gear checklist shows different
          // recommendations and missing data"). Head / Neck / Accessories are
          // ONE engine layer but THREE optimizer columns, and each owned
          // accessory is its column's answer. A per-layer pick named one of
          // them, and this guard then withheld the other — the checklist lost
          // a row the optimizer was still drawing. A row is an ALTERNATIVE only
          // when the engine's pick landed in its OWN section.
          // Only the ACCESSORY layer is column-split (Head / Neck /
          // Accessories). Every other layer keeps the per-layer rule exactly as
          // it was: their one column IS the layer, so a pick in the layer is a
          // pick in the section (and, e.g., a second Bivy in a Tent-picked
          // Shelter group is still the alternative it always was).
          var _lSection = _layer(lIt).cls === 'acc' ? _sectionKey(lIt) : null;
          var _pickInSection = _lSection === null || !!(_sharedSections && _sharedSections[_lSection]);
          if (lIt._badge === _tierWord('RECOMMENDED') && _sharedSelected && _pickInSection &&
              !_sharedSelected[lName] && !lPresent && !lIsBackpack) {
            lIt._badge = _tierWord('OPTIONAL');
          }
          // Presence is the user's explicit list choice and wins over the
          // automatic one-per-layer recommendation. Without this guard, an
          // unticked compatible alternative could not remain beside the pick
          // even when the user had already added it to the trip checklist.
          if (lIt._badge === _tierWord('OPTIONAL') && _sharedSelected && _pickInSection && !_sharedSelected[lName] && !lPresent) continue;
          // A BACKPACK ACCESSORY THE LIST DID NOT NAME IS NOT A CARD ROW (user
          // report 2026-12-15: the Waist Black Sport Belt — filed Backpack ›
          // Other, OPTIONAL — stayed on the card as a 21st row while autofill
          // said 20 and never named it). The Backpack group draws the pack the
          // list picks, its liner/cover pick, and rows already on the checklist;
          // an OPTIONAL belt or pouch the list never named is hidden.
          if (lIt._badge === _tierWord('OPTIONAL') && !lPresent && lIt._pick !== true
              && _catKey(_catOfItem(lIt)) === 'Backpack'
              && !_isCarryItem(lIt)) continue;
          if (lIt._badge === _tierWord('OPTIONAL') && _layer(lIt).cls === 'carry' && !lPresent) {
            if (_presentCarry || _carryRecommended) continue;
            _carryRecommended = true;
          }
          // A PACKED GHOST IS ON THE PACK IN BOTH MODES. Before confirmation
          // the rule read `badge || present || backpack`, and `_tagItem`
          // deliberately gives a ghost NO badge — so an unfrozen trip dropped
          // every ghost without a checklist entry of its own, and two packed
          // rows simply vanished from the list (user report 2026-11-25:
          // "there are 2 ghost rows not showing"). Presence, ghost and the
          // Backpack rail always survive; only an engine BADGE needs the
          // unfrozen mode (a confirmed pack draws no new ✨ pick).
          if (lPresent || lIsBackpack || lIt._ghost === true || (!!lIt._badge && !_recFrozen)) _listRows.push(lIt);
        }
        filtered = _listRows;
        // ONE RECOMMENDATION PER SUBCATEGORY (user request 2026-11-24: "don't
        // recommend multiple items for the same subcategory"). The rows are
        // already role-selected one per LAYER; two roles can still share the
        // visible section (a fleece and a sun hoody both filed Active Layer).
        // Presence wins unconditionally — a packed row is the user's choice —
        // and among the unpresented rows the engine's pick outranks an extra.
        if (currentStrategy !== 'manual') {
          var _subsByCat = {};
          filtered = gearPackOnePerSub(filtered, {
            subOf: function (row) {
              var cat = _catOfItem(row);
              if (!_subsByCat[cat]) {
                var tx = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
                _subsByCat[cat] = (tx && typeof tx.subs === 'function') ? (tx.subs(cat) || []) : [];
              }
              return _rowSub(row, false, _subsByCat[cat]) || '';
            },
            isPresent: function (row) {
              // A ghost is packed by definition — the same fact the list rule
              // above states — so one-per-sub must not drop a ghost in favour
              // of an engine pick sharing its section.
              if (row && row._ghost === true) return true;
              return _packedKeyHas(_listPresent, row._name || row.name || row.item || '');
            },
            isPick: function (row) {
              var nm = row._name || row.name || row.item || '';
              return !!(_sharedSelected && _sharedSelected[nm]);
            }
          });
        }

        // Coverage and visibility must be based on the SAME list. Before this,
        // the missing scan ran against the full allItems universe and treated
        // an owned quilt/bag as coverage, while the auto-list rule below then
        // withheld that same item because its bestFor rating did not fit the
        // current band. The result was no owned bag row AND no missing bag
        // recommendation — a required Sleep role disappeared entirely.
        if (currentStrategy !== 'manual') {
          // Frozen (confirmed) → no gap-fill rows, same rule as the scan above.
          missingItems = _gpRecScope(gearPackVisibleRecommendations(_gpDropOnList(_detectMissingMandatory(filtered, wxCtx, draft) || [], filtered), { allowNew: _recBypass }));

          // The gap-fill rows are the same strategy projection as the owned
          // rows above. Before this pass the missing scan kept every catalog
          // alternative for a role (for example a warm Bivy beside the
          // Recommended shelter system), so a blank Recommended list mixed
          // selected and non-selected recommendations. Ask GearKit to select
          // one row per category/layer using the SAME mode + band + activity;
          // the simulator already consumes this policy.
          var _visibleNames = {};
          var _visibleBases = {};
          for (var vni = 0; vni < filtered.length; vni++) {
            var vniName = filtered[vni] && (filtered[vni]._name || filtered[vni].name || filtered[vni].item);
            var vniKey = _normGearName(vniName);
            if (vniKey) {
              _visibleNames[vniKey] = true;
              var vniBase = _gearBaseName(vniName);
              if (vniBase) _visibleBases[vniBase] = true;
            }
          }
          if (_gkStrategy && typeof _gkStrategy.selectStrategyItems === 'function' && _sharedBand) {
            var _missingCandidates = [];
            for (var mci = 0; mci < missingItems.length; mci++) {
              var mciItem = missingItems[mci];
              if (!mciItem || !mciItem._layer) continue;
              // Same rule for catalog gap-fill rows: a role answered by a row
              // with no weight is a row that contributes 0 g to every total.
              if (!(_typicalWeight(mciItem) > 0)) continue;
              _missingCandidates.push({
                name: mciItem._name || mciItem.name || mciItem.item,
                category: _catOfItem(mciItem),
                // HEAD / NECK / ACCESSORIES are ONE engine layer but THREE
                // independent sections (user direction 2026-11-25). The
                // selector's cardinality is per category+layer, so projecting
                // them all under plain `acc` let it keep only one — and a
                // 3 °C trip with a beanie lost the buff row entirely (the
                // simulator still drew it). The SECTION is the role here,
                // exactly as `_sharedSections` already treats it for owned
                // rows.
                layer: (mciItem._layer.cls === 'acc' || mciItem._layer.cls === 'accessory')
                  ? 'acc:' + (_rowSub(mciItem, true, ['Head', 'Neck']) || 'Other')
                  : mciItem._layer.cls,
                weight: _typicalWeight(mciItem),
                bestForTemp: 'any',
                bestForActivity: 'any'
              });
            }
            var _missingPicks = _gkStrategy.selectStrategyItems({
              mode: currentStrategy,
              tempKey: _sharedBand,
              actKey: _tripActivityKey(),
              // Same shape as the owned-row projection above — one trip, one
              // role set for both halves.
              shape: _tripShape(draft),
              closetItems: _missingCandidates
            });
            var _missingSelected = {};
            for (var mps = 0; mps < _missingPicks.length; mps++) {
              var mpsName = _missingPicks[mps] && (_missingPicks[mps].name || _missingPicks[mps]._name || _missingPicks[mps].item);
              if (mpsName) _missingSelected[_normGearName(mpsName)] = true;
            }
            missingItems = missingItems.filter(function (m) {
              var mn = m && (m._name || m.name || m.item);
              if (!mn) return false;
              var mk = _normGearName(mn);
              // A visible owned/picked row is already the answer for its role;
              // never render its missing twin beside it — including the twin
              // that is the same ITEM under a role-qualified name.
              return !_itemAlreadyVisible(_visibleNames, _visibleBases, mn) && !!_missingSelected[mk];
            });
          } else {
            // Keep the no-GearKit fallback honest as well: a direct visible
            // row must not be duplicated by a same-named missing projection.
            missingItems = missingItems.filter(function (m) {
              var mn = m && (m._name || m.name || m.item);
              return !mn || !_itemAlreadyVisible(_visibleNames, _visibleBases, mn);
            });
          }
          // A ROLE THE LIST ALREADY ANSWERS IS NOT A GAP (user report
          // 2026-12-02: autofill wrote "Running Belt 1 L" for the carry slot and
          // the card still drew "Daypack 20–25 L" beside it, both placeholder
          // rows in the same Pack section). The scan answers "what does this
          // CLOSET lack?", and a row the press just wrote is still absent from
          // the closet — so the gap for its ROLE survives the name filter above
          // whenever the list answered the role with a different item. The
          // engine's own rule is one pick per role (`GearKit.SUGGEST` gives the
          // daypack, the running belt and the overnight pack the SAME `carry`
          // layer), so the list's row IS the trip's answer for that role.
          // Compared as category + layer — the pack's own definition of a role
          // (`_uncoveredRoles` below) — never by name.
          //
          // Only a ROW THE PRESS WROTE counts as the answer: a `list` placeholder
          // (a pick the closet cannot hold). A user's own closet row on the
          // checklist must NOT silence the scan — it may be a garment that does
          // not meet this trip's rating, and the gap is exactly that warning.
          try {
            var _heldRoles = {};
            var _heldPresent = _checklistPresentSet(packed);
            var _ghostMap = {};
            try { _ghostMap = _getGhostPacked() || {}; } catch (_) { _ghostMap = {}; }
            for (var hri = 0; hri < filtered.length; hri++) {
              var hRow = filtered[hri];
              if (!hRow || hRow._ghost !== true) continue;
              var hName = hRow._name || hRow.name || hRow.item || '';
              if (!hName || !_packedKeyHas(_heldPresent, hName)) continue;
              var hGhost = _ghostMap[hName];
              if (!hGhost || hGhost.list !== true) continue;
              var hCls = _layer(hRow).cls;
              if (hCls) _heldRoles[_gpRoleKey(hRow, hCls)] = true;
            }
            if (Object.keys(_heldRoles).length) {
              missingItems = missingItems.filter(function (m) {
                if (!m) return false;
                var mCls = _layer(m).cls;
                if (!mCls) return true;
                return !_heldRoles[_gpRoleKey(m, mCls)];
              });
            }
          } catch (_) { /* an unreadable list leaves the gaps as they were */ }
          _publishMissing(missingItems);
        }
      }
    }

    // ── A ROW THE SCAN JUST CALLED UNCOVERED IS NOT THAT ROLE'S ANSWER ──────
    // `_satisfiesLayer` is the app's own "does this item answer the ask"
    // rule — it is what decided this trip still NEEDS a row for a role — and
    // the list was not consulting it. So a junk closet item sitting in a role
    // the trip asks for was kept as that role's entry while the NOT IN CLOSET
    // row for the SAME role rendered beside it: listed, unmarked (no ✨ — it is
    // not the catalogue's pick), and impossible to remove, because the list is
    // re-derived from the closet on every paint (user report: a "test"
    // accessory in Recommended mode — "it is not even recommended and I am in
    // the recommended mode … I can't even remove it from the gear checklist").
    // What survives: the row the USER put on the checklist (presence is their
    // statement, and clearing it is what ✕ Remove does), the engine's MARKED
    // pick, the Backpack rail — and any row that states NO filing of its own.
    // A row with no subcategory is classified by its NAME, and that classifier
    // knows more than the fallback does: `_layer('Therm-a-Rest XTherm')` answer
    // 'accessory' is the DEFAULT, not a claim about the item, while
    // `_satisfiesLayer` happily counts the same row as the trip's pad. Only a
    // row whose FILING is in the role the scan reports uncovered is inventory in
    // that role; a default is not a statement.
    if (currentStrategy !== 'manual' && missingItems.length && filtered.length) {
      var _uncoveredRoles = {};
      for (var uri = 0; uri < missingItems.length; uri++) {
        var uRow = missingItems[uri] || {};
        var uCls = uRow._layer && uRow._layer.cls;
        if (!uCls) continue;
        _uncoveredRoles[_catOfItem(uRow) + '::' + uCls] = true;
      }
      var _keepPresent = _checklistPresentSet(packed);
      filtered = filtered.filter(function (row) {
        if (!row) return false;
        var rName = row._name || row.name || row.item || '';
        var rCls = _layer(row).cls;
        if (!rCls) return true;
        if (!_uncoveredRoles[_catOfItem(row) + '::' + rCls]) return true;
        var rFiled = String(row.subcategory || row.subCategory || row.sub || '').trim();
        if (!rFiled) return true;
        if (_packedKeyHas(_keepPresent, rName)) return true;
        // A MARKED row is the engine's pick for the role, and a badge of any
        // other tier is the user's own tag (RECOMMENDED) — neither is inventory.
        if (row._badge !== _tierWord('OPTIONAL') || row._pick === true) return true;
        if (_catOfItem(row) === 'Backpack') return true;
        return false;
      });
    }

    // A GEAR ROW THE USER REMOVED IS NOT DRAWN BACK — and THIS is where the
    // recommendations actually live (user report 2026-11-30: the clear "is
    // resetting and applying recommendations … we need to remove them all"). The
    // rows that came back are the engine's BADGED picks over the CLOSET, drawn
    // from this list — not the NOT-IN-CLOSET rows `_gpDropExcluded` already
    // filtered — so the removal record was written and never asked. Presence
    // wins over the record: a row on the checklist is this trip's list, because
    // packing or adding it again includes it (`_includePackRow`).
    if (filtered.length) {
      try {
        var _excludePresent = _checklistPresentSet(packed);
        filtered = filtered.filter(function (row) {
          if (!row) return false;
          var xName = row._name || row.name || row.item || '';
          if (!xName) return true;
          if (_packedKeyHas(_excludePresent, xName)) return true;
          if (_gpIsPackExcluded(xName)) return false;
          // The user removed this subcategory from the trip: its other
          // recommendations do not come back on the next paint either.
          return !_gpIsSectionExcluded(row);
        });
      } catch (_) { /* an unreadable removal record leaves the list as it was */ }
    }

    // Categorize — normalize ONLY canonical categories so emoji-suffixed item
    // keys ('Clothing 🧥') and bare missing-item keys ('Clothing') land in the
    // SAME group (one header, canonical label).
    var categorized = {};
    for (var fi = 0; fi < filtered.length; fi++) {
      var f = filtered[fi];
      var cat = f._displayCategory || _catOfItem(f);
      if (!categorized[cat]) categorized[cat] = [];
      categorized[cat].push(f);
    }

    // The gap-fill rows the list is about to draw, handed to Core so the pack's
    // progress count, its Pack All / Unpack All counters and the confirm CTA
    // name the same rows the list does. `missingItems` is FINAL here — the
    // strategy projection above has already dropped each role's non-picked
    // twins and every row a visible item already answers for, which is
    // exactly why this cannot be re-derived in Core (a second scan reports
    // those dropped twins back: `Flat Tarp` beside `Groundsheet`).
    var _renderedExtra = [];
    for (var mi = 0; mi < missingItems.length; mi++) {
      var mItem = missingItems[mi];
      if (!mItem) continue;
      var mRowName = mItem._name || mItem.name || mItem.item;
      var mcat = _catOfItem(mItem);
      if (!_isCategoryAllowed(mcat, draft)) continue;
      if (!categorized[mcat]) categorized[mcat] = [];
      // The ROW, not just its name: Core keeps the layer/tier/Counts-As off it so
      // a bulk Pack All can register the ghost that keeps this row on screen
      // (a published row has no closet twin by construction). Passing the name
      // alone still works, but the ghost's category would then be resolved from
      // nothing instead of from the layer the row was painted with.
      if (mRowName) _renderedExtra.push(mItem);
    }
    _publishDrawnExtras(_renderedExtra);

    // ALWAYS render the canonical main categories (GearTaxonomy ORDER) even
    // when empty (user request: "always show all the main categories, no
    // rules to hide any of them for now"). Legacy category keys that carry
    // items (Footwear, Accessory, Carry, …) still render their own groups
    // because they land in `categorized` from the items themselves.
    // 'Backpack' leads (user request: "we are missing the backpack filter … the
    // backpack filter should be shown first") — the same local extension the
    // Gear Optimizer's rail and the Gear Closet's chips make, because the pack
    // is the one carry every trip has and _catOfItem routes it here before any
    // canonical category. The order matches _catOrder()'s ranks exactly, so the
    // tab, the group and the summary row can never disagree.
    var MAIN_CATS = ['Backpack', 'Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
    for (var mc = 0; mc < MAIN_CATS.length; mc++) {
      var mck = MAIN_CATS[mc];
      if (!_isCategoryAllowed(mck, draft)) continue;
      if (!categorized[mck]) categorized[mck] = [];
    }

    // Derived AUTO rows (user request: Hydration & Nutrition ↔ Kitchen sync):
    // Water Carry / Food Rations / Electrolyte Tabs computed from the shared
    // HydrationScenario service (same calc as the planner). The AMOUNTS are
    // plan-calculated and re-derived on td:hydration-changed, but their packed
    // state is the USER's choice like every other row — nothing auto-packs.
    //
    // The planner's pack-sync mode decides whether they are part of this list
    // at all (user request: "if the pack sync is manual, do not add
    // automatically the nutrition or hydration to the gear pack"):
    //   AUTO   — the plan owns the rows; they render here as before.
    //   MANUAL — the user owns the list, so a derived row renders only once it
    //            is IN the checklist — which is exactly what the planner's own
    //            add actions write (the same `_recommendedNames` keys it
    //            derives). Presence, not packed: the planner writes added rows
    //            as unpacked, so `!== undefined` is the one test that separates
    //            "added" from "not added yet".
    _derivedHydrationNames = {};
    // Derived AUTO hydration rows are rows of the same list, so they join the
    // gap-fill rows already published above. A list of 30 under a "27 of 27
    // Packed" badge is the same disagreement the gap-fill rows used to cause.
    try {
      // Rows are user-facing copy, so the SAME flat-key resolver every other
      // pack string uses is passed in (they used to render English-only) — and
      // the same one the planner writes its checklist keys with.
      var _hydRows = _gpHydRows();
      // NO FOOD-ROW SUPPRESSION HERE, and nothing to suppress: the engine derives
      // the plan's food as the MEALS it lists, so `deriveHydrationRows` states no
      // aggregate rations row at all (user request: "we shouldn't add that generic
      // food row … remove it from the engine"). This mount used to decide whether
      // to drop that row by asking who wrote the checklist rows, which is a
      // question with no subject left. Stored rations entries an OLDER build wrote
      // are still taken off the checklist by `_prunePlanFoodRations` — a stored
      // row is not re-derived, so removing it needs that separate pass.
      var _hydChecklist = _getPackedState() || {};
      // THE PLAN'S OWN ROWS, BY BASE. A step WRITES the pack (it renames the
      // stored row); the derived row is the engine's re-computation from a
      // scenario a step never updates. When both name the same base they are
      // ONE row, and its amount is the stored one — drawing the twin beside it
      // printed two Water Carries (user report with a DOM: the meal planner
      // said 1.0 L, the checklist drew the derived 0.7L, the export listed
      // both). The DERIVED row owns the rendering (its 💧 glyph, plan badge and
      // hydration taxonomy), so it is drawn and the stored spelling is dropped
      // from the list — with the stored amount carried onto it.
      var _storedBaseRows = {};
      for (var _dfi = 0; _dfi < filtered.length; _dfi++) {
        var _dfRow = filtered[_dfi] || {};
        var _dfBase = _planBaseKeyOf(String(_dfRow._name || _dfRow.name || _dfRow.item || ''));
        if (!_dfBase) continue;
        if (!_storedBaseRows[_dfBase]) _storedBaseRows[_dfBase] = [];
        _storedBaseRows[_dfBase].push(_dfRow);
      }
      var _dropStoredBase = function (base) {
        var victims = _storedBaseRows[base];
        if (!victims || !victims.length) return 0;
        for (var vi = 0; vi < victims.length; vi++) {
          var vRow = victims[vi];
          var vAt = filtered.indexOf(vRow);
          if (vAt !== -1) filtered.splice(vAt, 1);
          for (var vCat in categorized) {
            if (!Object.prototype.hasOwnProperty.call(categorized, vCat)) continue;
            var vCatAt = categorized[vCat].indexOf(vRow);
            if (vCatAt !== -1) categorized[vCat].splice(vCatAt, 1);
          }
        }
        delete _storedBaseRows[base];
        return victims.length;
      };
      for (var hri = 0; hri < _hydRows.length; hri++) {
        var hr = _hydRows[hri];
        // THE CHECKLIST'S AMOUNT OUTRANKS THE ENGINE'S. The planner's stepper
        // renames the stored row ("Electrolyte Tabs x1" → "x2", see
        // `syncPlanRows`) and writes the grams into its ghost, and that stored
        // row is the only DURABLE record of the figure the user chose — the
        // engine re-derives from the scenario, which a step never writes. This
        // list used to redraw the plan's number over it, so a press read as lost
        // and the checklist kept saying "x1" (user report: "I added a unit from
        // 1 to 2. in the gear checklist I still see x1 only").
        // PRESENCE, never the AMOUNT: the stored row says the plan's row is on
        // the checklist (MANUAL mode renders only rows that are), but its
        // spelling must not replace the plan's figure. It used to, so a checklist
        // row an OLDER plan wrote ("Water Carry 0.3L" / 300 g) was drawn under a
        // plan of 0.9 L and the pack contradicted the planner — the same stale
        // spelling the planner itself stopped adopting (user report 2026-11-22).
        var _hydCarried = _derivedCarriedRow(hr, _hydChecklist);
        // …AND A ROW THAT IS PACKED KEEPS THE AMOUNT IT WAS PACKED WITH (user
        // report 2026-11-23: "when I restart the app and I resume the trip this
        // is showing different data than what it was before I packed. those item
        // has become unpacked and got different values"). The plan is re-derived
        // on every paint, and a resumed trip can quote a fresh requirement
        // ("Water Carry 0.3L") while the bag still holds the 0.9 L the user
        // packed: the stored spelling was dropped from the list and the new,
        // unticked figure drew in its place, so a packed item read as unpacked
        // with an amount nobody chose. The PACKED row is the durable statement
        // of what is in the bag — it outranks the plan's latest figure exactly as
        // the planner's own steps do, and before their session-only gate, because
        // a restart has no session. Unpacking the row hands it back to the plan.
        var _hydPackedRow = _derivedCarriedRow(hr, _hydChecklist, true);
        // A step the PERSON made is the PLANNER's record, never the checklist's
        // text: the planner publishes its rows (its own persisted `_packAdjust`
        // over the plan) on `packAdjustedRows`, and it also syncs the checklist
        // when it has one, which stamps the base here. So the amount can come
        // from either statement — and only from one of them: the checklist text
        // on its own is the row an older plan left behind, which is how the pack
        // came to say "Water Carry 0.3L" under a plan of 0.9 L.
        var _hydAdjRow = null;
        try {
          var _hydAdjRows = _gpPlannerPackRows();
          if (_hydAdjRows && _hydAdjRows.length) {
            var _hydKeyNow = String(hr._hydKey || '');
            var _hydBaseNorm = _normGearName(_derivedBaseOf(hr));
            for (var _hj = 0; _hj < _hydAdjRows.length; _hj++) {
              var _hjr = _hydAdjRows[_hj] || {};
              if (!_hjr.name) continue;
              var _hjrKey = String(_hjr._hydKey || '');
              if ((_hydKeyNow && _hjrKey && _hjrKey === _hydKeyNow)
                || _normGearName(_derivedBaseOf(_hjr)) === _hydBaseNorm) { _hydAdjRow = _hjr; break; }
            }
          }
        } catch (_) { /* no planner seam → the plan's own row stands */ }
        if (_hydAdjRow && _hydAdjRow.name) {
          hr.name = String(_hydAdjRow.name);
          if (Number(_hydAdjRow.weight) > 0) hr.weight = Math.round(Number(_hydAdjRow.weight));
        } else if (_hydPackedRow) {
          hr.name = String(_hydPackedRow.name);
          if (_hydPackedRow.grams > 0) hr.weight = _hydPackedRow.grams;
        } else if (_hydCarried && _hydPlannerStamped[_normGearName(_derivedBaseOf(hr))]) {
          hr.name = String(_hydCarried.name);
          if (_hydCarried.grams > 0) hr.weight = _hydCarried.grams;
        }
        var _hrBase = _planBaseKeyOf(String(hr.name || ''));
        // MANUAL PACK-SYNC STILL SHOWS THE PLAN (user request 2026-12-01: "even
        // in manual the hydration and nutrition section should be shown"). The
        // mode says who WRITES the checklist — the planner's own sync — not
        // whether the plan may be read: a derived row is never written by this
        // mount, so drawing it unpacked adds nothing to the user's list. It used
        // to `continue` here, which is why the whole band vanished with its
        // rows on a MANUAL pack (the section is drawn from the rows it holds).
        // The pack-sync mode is asked where it belongs: the planner's own write
        // path (`htfp_pack_mode`), never as a reason to hide the plan here.
        hr._name = hr.name;
        // NO layer forcing here. It used to pin every derived row to
        // LAYERS.food purely so all three shared ONE section, and that one
        // field is exactly why two of them read "Accessory — Detail": the
        // caption comes from the row's OWN subcategory (_subCaption), which a
        // forced layer cannot reach. The rows carry real taxonomy subs now
        // (Hydration / Nutrition), and that single answer drives BOTH the
        // section bucket (_rowSub matches the caption token first) and the
        // strip/colour (_layer classifies the same sub) — so the section
        // and the caption can no longer disagree.
        var hcat = _catOfItem(hr);
        if (!_isCategoryAllowed(hcat, draft)) continue;
        if (!categorized[hcat]) categorized[hcat] = [];
        // ONE ROW PER PLAN BASE: the derived row replaces the stored spelling of
        // the same base, so the plan's amount is drawn once, in the row that
        // carries the plan's glyph and badge (the stored twin would have drawn
        // the category icon and its own stale name).
        if (_hrBase) _dropStoredBase(_hrBase);
        var hdup = false;
        for (var hdi = 0; hdi < categorized[hcat].length; hdi++) {
          if (categorized[hcat][hdi]._derivedHydration && categorized[hcat][hdi]._hydKey === hr._hydKey) { hdup = true; break; }
        }
        if (!hdup) categorized[hcat].push(hr);
        _derivedHydrationNames[hr.name] = true;
        // Only a row that was really placed counts: a pack-mode-suppressed or
        // category-filtered row is not on screen, so it must not enter the
        // denominator either.
        if (!hdup) _renderedExtra.push(hr);
      }
    } catch (_) { /* scenario math is best-effort — the pack renders without it */ }

    // THE PLAN'S MEALS ARE ROWS TOO (user report 2026-11-24). They used to exist
    // only after the meal planner's automatic sync wrote them into the
    // checklist, so the pack opened first showed "Hydration & essentials" and no
    // Meals block at all. The picks are plan state, so they are derived here
    // like the hydration rows — never written, never packed — and a stored row
    // of the same name always wins (that row carries the user's tick, weight and
    // filing, and the panel may have repaired it).
    try {
      var _mealRows = _gpMealRows(draft);
      // MANUAL MEANS THE USER OWNS THE LIST — the same rule the derived hydration
      // rows above already keep (`htfp_pack_mode`). The pack's Reset empties the
      // list and hands the pack back to the user, so a plan-drawn meal nobody
      // added must not re-appear as a row of the list it just cleared (user
      // report 2026-11-30: "this should REMOVE the added gear checklist rows").
      // …AND MANUAL PACK-SYNC SHOWS THE MEALS TOO, for the same reason the
      // hydration rows above do: the mode governs the planner's WRITES, never
      // what the pack may read. A meal nobody added renders unpacked and enters
      // no checklist.
      if (_mealRows.length) {
        var _mealSeen = {};
        var _mealRemember = function (n) {
          var k = _normGearName(n);
          if (k) _mealSeen[k] = true;
        };
        for (var _mf = 0; _mf < filtered.length; _mf++) _mealRemember(filtered[_mf] && (filtered[_mf]._name || filtered[_mf].name || filtered[_mf].item));
        try {
          var _mealGhosts = _getGhostPacked() || {};
          for (var _mgk in _mealGhosts) {
            if (Object.prototype.hasOwnProperty.call(_mealGhosts, _mgk)) _mealRemember(_mgk);
          }
        } catch (_) { /* presence in the list is enough */ }
        // Do NOT dedupe against `gearPackPlanRowNames()`: that is the plan's
        // authorship record, and this mount writes the meal names into it
        // below. Reading it back dropped every derived meal on the next paint
        // (user report 2026-12-15: the band said "0 meals" while the planner
        // card listed three). Only real checklist rows and ghosts are deduped.
        for (var _mi = 0; _mi < _mealRows.length; _mi++) {
          var _mr = _mealRows[_mi] || {};
          var _mname = String(_mr.name || '');
          var _mkey = _normGearName(_mname);
          if (!_mname || !_mkey || _mealSeen[_mkey]) continue;
          _mealSeen[_mkey] = true;
          _mr._name = _mname;
          var _mcat = _catOfItem(_mr);
          if (!_isCategoryAllowed(_mcat, draft)) continue;
          if (!categorized[_mcat]) categorized[_mcat] = [];
          categorized[_mcat].push(_mr);
          _renderedExtra.push(_mr);
          // The row's FACTS, for the surfaces that pack it: the single tick and
          // the section's Pack all both go through the plan's write, which needs
          // the real grams/filing/glyph rather than a 0 g placeholder.
          _planMealNames[_mkey] = true;
          _planMealFacts[_mkey] = {
            name: _mname,
            weight: Math.round(Number(_mr.weight) || 0),
            category: 'Cook & Hydration',
            sub: 'Food',
            qty: Math.max(1, Math.round(Number(_mr.servings) || 1)),
            icon: _mr.icon || undefined,
            countsAs: 'consumable'
          };
        }
        // …and the names go into the plan's AUDIT record, which is what every
        // reader asks "did the plan write this" (the counters, the Active Trip's
        // row list, the companion card). Without it four meals counted as four
        // gear rows beside a band stating "1 row from the plan" (user report
        // 2026-12-11: "it is not grouping the hydration and nutrition elements,
        // and it is counting the [meals] as individual").
        try { gearPackRememberPlanRows(Object.keys(_planMealNames)); } catch (_) { /* the mount still renders */ }
      }
    } catch (_) { /* meal rows are best-effort — the gear list still renders */ }

    // ── THE DARK WINDOW'S LAMP IS A CHECKLIST ROW IN AN AUTO STRATEGY ────────
    // (user report 2026-11-29: "this shouldn't [be] recommended as a separated
    // element if the user is using the recommendation mode. it should be added
    // to the gear checklist list directly".)
    //
    // Recommended and Ultralight DRAW the list, so the lamp the clock asks for is
    // one of its rows: it belongs in the Essentials group beside everything else
    // this trip recommends — one list to pack, one row to tick — instead of a
    // suggestion card row carrying its own ＋ for the same lamp. MANUAL keeps it
    // in the advice card (`_withDarkLampRow`), because nothing enters a list the
    // user owns without their press.
    //
    // The row is the ADVICE module's own (`gearPackDarkLampRow`), not a second
    // composition here: it already answers "is it dark?", "is a light already
    // packed?" and "does the closet own one?", and the two surfaces must not be
    // able to disagree about the lamp. It is derived like the plan's rows — never
    // written by this injection — so packing it goes through the ordinary row
    // write (a ghost placeholder, exactly what the advice card's ＋ wrote).
    if (currentStrategy !== 'manual') {
      try {
        var _lampRow = (typeof gearPackDarkLampRow === 'function') ? gearPackDarkLampRow() : null;
        if (_lampRow && _lampRow.name) {
          var _lampNorm = _normGearName(_lampRow.name);
          // "A light is already listed" is the SHARED classifier's answer, not a
          // spelling of the word: the closet may hold it as Frontal, Torch or
          // NU25, and a name comparison would then draw a second lamp row beside
          // the one the trip already carries.
          var _lampRowIsLight = function (r) {
            var nm = String((r && (r._name || r.name || r.item)) || '');
            if (!nm) return false;
            if (_normGearName(nm) === _lampNorm) return true;
            // The ADVICE module's vocabulary, not this file's: it is the one that
            // decided a lamp is missing in the first place, so the two surfaces
            // cannot call different things a light. A taxonomy layer lookup
            // would say "light" about "Light Gloves / Liners" — a name test in
            // the same words `_ownsLight` uses is the narrower question.
            if (typeof gearPackIsLightName === 'function') return gearPackIsLightName(nm);
            return false;
          };
          var _lampListed = false;
          var _lampSrcs = [filtered, missingItems];
          for (var _lsi = 0; _lsi < _lampSrcs.length && !_lampListed; _lsi++) {
            var _lsl = _lampSrcs[_lsi] || [];
            for (var _lsi2 = 0; _lsi2 < _lsl.length; _lsi2++) {
              if (_lampRowIsLight(_lsl[_lsi2])) { _lampListed = true; break; }
            }
          }
          // …and the rows already placed in the groups this paint draws.
          for (var _lck in categorized) {
            if (_lampListed) break;
            if (!Object.prototype.hasOwnProperty.call(categorized, _lck)) continue;
            var _lcl = categorized[_lck] || [];
            for (var _lci = 0; _lci < _lcl.length; _lci++) {
              if (_lampRowIsLight(_lcl[_lci])) { _lampListed = true; break; }
            }
          }
          if (!_lampListed) {
            try {
              var _lampGhosts = _normGearName(_lampRow.name);
              var _lampPackedNow = _getPackedState() || {};
              for (var _lgk in _lampPackedNow) {
                if (!Object.prototype.hasOwnProperty.call(_lampPackedNow, _lgk)) continue;
                if (_normGearName(_lgk) === _lampGhosts) { _lampListed = true; break; }
              }
            } catch (_) { /* unreadable pack: the list check above stands */ }
          }
          var _lampCat = 'Essentials';
          if (!_lampListed && _isCategoryAllowed(_lampCat, draft)) {
            _lampRow._name = _lampRow.name;
            _lampRow.category = _lampCat;
            // The tier mark is the checklist's own (✨), so the row reads as the
            // recommendation it is rather than as gear the user chose.
            if (!_lampRow._badge) {
              try { _lampRow._badge = _tagItem(_lampRow, wxCtx) || _tierWord('RECOMMENDED'); }
              catch (_) { _lampRow._badge = _tierWord('RECOMMENDED'); }
            }
            if (!categorized[_lampCat]) categorized[_lampCat] = [];
            // A GEAR row, not a plan-owned extra: it is ticked and packed through
            // the ordinary row write (a ghost placeholder, exactly what the
            // advice card's ＋ used to write), so it must not enter the
            // `_renderedExtra`/plan bookkeeping those rows go through.
            categorized[_lampCat].push(_lampRow);
          }
        }
      } catch (_) { /* the clock is best-effort: the pack renders without it */ }
    }
    _publishDrawnExtras(_renderedExtra);

    var mustCount = 0, autoCount = 0;
    for (var bi = 0; bi < filtered.length; bi++) {
      if (filtered[bi]._badge === _tierWord('RECOMMENDED')) mustCount++;
      else if (filtered[bi]._badge === _tierWord('OPTIONAL')) autoCount++;
    }

    // The filter tabs must count the ROWS THE BODY RENDERS, which is a
    // superset of `categorized`: `_buildItems` draws the owned rows in
    // `categorized`, the gap-fill/recommendation rows from `missingItems`,
    // and the derived hydration rows that were pushed into `categorized`
    // above. Counting `filtered` alone — the intent stated at the call site —
    // silently dropped the missing rows, so a trip showing 24 rows sat under
    // an "All Categories 18" tab, and Clothing's own tab (5) disagreed with
    // its own group header ("0 packed · 6 left"). Same denominator bug the
    // pack footer's fraction had: one number, one collection.
    //
    // `categorized` is deliberately NOT mutated: "Pack all" on a category
    // reads the same map, and a row the user does not own yet must not
    // become packable just because it is now counted. So the counts are
    // computed beside it, from the same three sources the body walks.
    var _rowCounts = {};
    var _addRows = function (c, n) { _rowCounts[c] = (_rowCounts[c] || 0) + (n || 0); };
    // …and the same walk COLLECTS the rows themselves, in the order the body
    // paints them. This one list is the pack's SUBJECT: it is published to
    // GearPackCore below, so the badge, the category distribution and Pack All
    // count the rows on screen rather than the closet behind them (see
    // `_setRenderedSubjectRows`). Kept beside the counter rather than beside
    // `_summaryRows` on purpose — `_summaryRows` is the SUMMARY dialog's list,
    // which does not apply the draft's category filter, and a subject that is
    // wider than the body is the very split this exists to close.
    var _drawnRows = [];
    for (var rcCat in categorized) {
      if (!Object.prototype.hasOwnProperty.call(categorized, rcCat)) continue;
      var _rcList = categorized[rcCat] || [];
      var _tabRows = 0;
      for (var rcI = 0; rcI < _rcList.length; rcI++) {
        var _rcRow = _rcList[rcI];
        if (!_rcRow) continue;
        _drawnRows.push(_rcRow);
        // A tab is a GEAR tab: the plan's rows render in the plan section after
        // the groups (`_planSectionHtml`), which states its own count. Counting
        // them here put a number on the Cook & Hydration tab that its group —
        // and its own header — could not show (user report 2026-11-22: the tab
        // said 6 over a group whose body held 4).
        if (_rcRow._derivedHydration || _rcRow._planSource === true
          || gearPackIsPlanRow(_rcRow._name || '')) continue;
        _tabRows++;
      }
      _addRows(rcCat, _tabRows);
    }
    for (var mc2 = 0; mc2 < missingItems.length; mc2++) {
      var mRow = missingItems[mc2];
      if (!mRow) continue;
      var mRowCat = mRow._displayCategory || _catOfItem(mRow);
      if (!_isCategoryAllowed(mRowCat, draft)) continue;
      _addRows(mRowCat, 1);
      // A GAP-FILL RECOMMENDATION, not a checklist row (user report
      // 2026-12-14: pack advice offered to swap "Daypack 20–25 L" for a lighter
      // bag while the checklist held a different backpack). The row IS drawn
      // on the list, so it is part of the pack's subject — but the user never
      // put it there, so no surface may treat it as a slot to replace.
      mRow._gapFill = true;
      _drawnRows.push(mRow);
    }
    // The strip's own "All Categories" number is summed by the bar from the
    // tabs it draws (`_buildFilterBar`), so no total is computed here — a
    // second tally is how "All 25" came to sit over tabs summing to 19.
    // The pack's ONE subject, published before every read of the progress pair
    // below (the summary card's badge and the interactive card's own CTA both
    // read it) so no surface can state a different denominator than the list
    // above it.
    // …AND THE WATER'S SHARES ARE NOT IN IT (user report 2026-12-11: "pet water
    // 0.4l here it is a ghost row. it shouldn't be as it is included in the
    // water carry"). They are drawn as LINES under Water Carry, so a subject
    // that also counts them states a row the user cannot tick — "43 of 44"
    // over a list holding 43 ticks. Folded here, once, for every reader of the
    // subject: the badge, the progress pair, Pack All and the Active Trip's
    // pack debug all ask this list.
    _setRenderedSubjectRows(gearPackStripWaterShareRows(_drawnRows));

    // The rows the LIST DREW, for the surfaces that must not describe a
    // different collection than the body above them.
    //
    // The Packed Items Summary was handed `filtered` — the owned/recommended
    // list — so every OTHER row the body renders was missing from it: the
    // NOT-IN-CLOSET gap-fill recommendations and the HydrationScenario-derived
    // rows (Water Carry / Food Rations / Electrolyte Tabs). Those are exactly
    // the rows the user ticks, so a packed consumable appeared in the checklist
    // and in the "n of m packed" count and nowhere in the summary that is
    // supposed to list what is in the bag. Same denominator rule as the filter
    // tabs just above, one collection, three sources.
    var _summaryRows = filtered.slice();
    var _summarySeen = {};
    for (var sr0 = 0; sr0 < _summaryRows.length; sr0++) {
      var sr0n = _summaryRows[sr0] && (_summaryRows[sr0]._name || _summaryRows[sr0].name || _summaryRows[sr0].item);
      var sr0k = _normGearName(sr0n);
      if (sr0k) _summarySeen[sr0k] = true;
    }
    for (var sr = 0; sr < missingItems.length; sr++) {
      var sRow = missingItems[sr];
      if (!sRow) continue;
      var sName = sRow._name || sRow.name || sRow.item;
      var sKey = _normGearName(sName);
      if (!sName || !sKey || _summarySeen[sKey]) continue;
      _summarySeen[sKey] = true;
      _summaryRows.push(sRow);
    }
    for (var srx = 0; srx < _renderedExtra.length; srx++) {
      var sX = _renderedExtra[srx];
      if (!sX) continue;
      var sXn = sX._name || sX.name || sX.item;
      var sXk = _normGearName(sXn);
      if (!sXn || !sXk || _summarySeen[sXk]) continue;
      _summarySeen[sXk] = true;
      _summaryRows.push(sX);
    }

    var confirmState = _readConfirmState();
    // Read-only summary once packing is confirmed in the Active Trip
    // context (user request: the 3rd step shows Gear Pack as a summary), and
    // ALWAYS outside the Active Trip — the dashboard slot (slot-gearpack)
    // shows the compact summary/edit card with its ✏️ Edit Pack escape
    // (user request: "gear pack widget outside the active trip shows the
    // summary/edit version"); the full interactive checklist lives in the
    // edit modal there. forceEdit (the summary card's ✏️ Edit Pack escape)
    // re-opens the interactive checklist; the unconfirmed gear step stays
    // interactive.
    var isDashboardSlot = !!(slotEl && typeof slotEl.id === 'string' && slotEl.id === 'slot-gearpack');
    // User request: the Gear Pack widget inside an "Everything else" section
    // (the Active Trip's #ov-secondary-grid or the dashboard's
    // #dw-secondary-grid) is ALWAYS the compact read-only summary — packing
    // and editing happen in the Focus grid, the full-panel owner, or the
    // Edit Pack modal, never in place in a secondary grid. Grid membership
    // is detected here so the contract holds no matter what props a caller
    // passes (the AT canvas also sends mode:summary/readOnly, this is the
    // belt-and-suspenders guarantee at the widget seam).
    var isSecondarySlot = !!(slotEl && typeof slotEl.closest === 'function' &&
      (slotEl.closest('#ov-secondary-grid') || slotEl.closest('#dw-secondary-grid')));
    var isSummary = props.mode === 'summary' || props.readOnly === true ||
      isDashboardSlot || isSecondarySlot ||
      (showConfirm === true && confirmState.packedComplete === true && !props.forceEdit);
    if (isSummary) {
      _mountGearPackSummary(slotEl, props, allItems, packed, confirmState, draft, wxCtx, categorized, missingItems, _summaryRows, currentStrategy);
      return;
    }

    var totalItems = filtered.length;
    var packedCount = 0;
    var packedKeys = _packedKeySet(packed);
    for (var pi = 0; pi < filtered.length; pi++) {
      if (_packedKeyHas(packedKeys, filtered[pi]._name)) packedCount++;
    }
    var pct = totalItems > 0 ? Math.round((packedCount / totalItems) * 100) : 0;
    // The interactive card's own completion statements (mini preview, mobile
    // bar, confirm CTA) state the CHECKLIST pair — the same seam the Gear
    // Weight card and the v2 status card read, so every "N of M packed" in the
    // app is one number. `totalItems`/`packedCount` above stay the pack LIST
    // (the rows, the filter counts and the per-category badges).
    var progress = gearPackChecklistProgress();

    // V3 parity: mobile sticky summary needs a carry-weight (packed, non-worn)
    // figure mirroring GearWeightWidget's BPW line.
    var wornState = _getWornState();
    var carryWt = 0;
    for (var iw = 0; iw < filtered.length; iw++) {
      var itw = filtered[iw];
      if (!itw || !_packedKeyHas(packedKeys, itw._name)) continue;
      var itwType = _wtType(itw);
      if ((wornState[_checklistKeyFor(wornState, itw._name)] === true) || itwType === 'worn') continue;
      carryWt += Number(itw.weight || 0);
    }
    // Activity badge and subtitle profile chips (Mockup V2 Parity). Computed
    // BEFORE the body build — the profile chips render inside the weather
    // banner's "Trail Weather Triggers" body (integrated with the trigger
    // pills), and the activity badge goes in the card header title.
    var actKey = _tripActivityKey(draft);
    var actBadge = '';
    if (actKey && actKey !== 'any') {
      var actLabel = actKey.charAt(0).toUpperCase() + actKey.slice(1);
      actBadge = ' <span class="activity-badge alpine">&#129495; ' + _esc(actLabel) + '</span>';
    }
    if (draft && (draft.nights > 0 || draft.durationDays > 1)) {
      actBadge += ' <span class="activity-badge sub-activity">&#9978; ' + _esc(_nightsTxt(draft)) + '</span>';
    }

    // Build HTML
    var body = '';

    // ── Pack Context panel — ONE chrome box for strategy + weather ──────
    // (strategy segment, panel shortcuts and weather status/detail share
    // one border. The
    // shortcuts stay on the RIGHT of row 1 in every state, including the
    // no-forecast / weather-off variant.)
    var pcNoWx = !hasWeather || !weatherPluginEnabled || isApiKeyMissing;
    // Open/closed state is NOT the card's to keep: the rules live in the shell's
    // shared modal, so there is nothing here that could reopen over the card on
    // load (and, while an in-card dialog was visible, the shell treated the card
    // as modal and the search input could not be typed into).
    // The chip states the MODE, and now it is the ONLY place it is stated
    // (PR-GP-1): row 1 carries it beside the `⋯` that opens the mode choices,
    // and row 2's duplicate chip is gone. The mode changes the LIST'S UNIVERSE
    // (engine doc §16.2), so it is a fact about the screen, not a setting — a
    // user who cannot see it cannot explain their own checklist.
    // Row 2's leading glyph states the WEATHER context (a warning, or the
    // mode's own mark), which is a different claim from the mode chip in row 1
    // — so it keeps its own icon rather than borrowing the chip's.
    var pcIcon = pcNoWx ? '\u26A0\uFE0F' : (currentStrategy === 'manual' ? '\uD83C\uDF24\uFE0F' : '\u26A1');
    // Localised through the dictionary: this chip used to hardcode the three
    // English labels, so it rendered untranslated on a Spanish boot even though
    // `widget.gearpack.strategy.*` carries both locales. The fallback argument is
    // now each key's OWN English value — it used to be the short word
    // (`'Manual'`), which meant the chip rendered one vocabulary with the
    // dictionary present and another without it, and a mode label is a single
    // string. That disagreement is `audit:pack-mode-copy`'s static half, and the
    // rendered wording is unchanged either way because the dictionary resolves.
    var pcModeLbl = currentStrategy === 'manual'
      ? _tGp('widget.gearpack.strategy.manual', 'Manual')
      : (currentStrategy === 'ultralight'
        ? _tGp('widget.gearpack.strategy.ultralight', 'Ultralight focus')
        : _tGp('widget.gearpack.strategy.recommended', 'Normal recommendations'));
    // NO MODE ICON ON THE TRIGGER (user request 2026-11-30: "remove the stroke
    // svg and make the ... look like a button"). The pencil / layers / scale
    // glyph restated a mode the menu already shows as its CHECKED radio, and on a
    // two-glyph chip it read as a label glued to a stray ellipsis. The trigger is
    // one `\u22EF` on its own plate now; the mode stays in its accessible name and
    // tooltip. The locked (post-deploy) state keeps its lock glyph: that one
    // states why the control will not open.
    // Row 2 keeps ONE chip, and it is the no-forecast warning: the mode is no
    // longer repeated there, and a warning is a different claim from a label.
    var pcChip = pcNoWx
      ? '<span class="gp-pc-chip gp-pc-chip--warn">' + _esc(_tGp('widget.gearpack.strategy.needsForecast', 'Needs a forecast')) + '</span>'
      : '';
    var pcStatusTxt = pcNoWx
      ? '<b>' + _esc(!weatherPluginEnabled ? _tGp('widget.gearpack.strategy.weatherOff', 'Weather off') : (isApiKeyMissing ? _tGp('widget.gearpack.strategy.noWeatherKey', 'No weather key') : _tGp('widget.gearpack.strategy.noForecast', 'No forecast'))) + '</b> \u00b7 ' + _esc(_tGp('widget.gearpack.strategy.addKeyManualMode', 'add a key for live gear logic. Manual mode.'))
      : (currentStrategy === 'manual'
        ? _esc(_tGp('widget.gearpack.strategy.yourListAdvisoryOnly', 'Your list · weather is advisory only'))
        : '');
    // ONE name for one dialog: it explains the trip's rules — shape, companion,
    // activity, the forecast and the closet gap — not the weather alone (user
    // request). The manual mode reads the same door.
    var pcDiscloseLbl = _tGp('widget.gearpack.strategy.tripRules', 'Trip rules');
    // The `?` is ALWAYS offered: the dialog is the one home for the rules and
    // for why there are none ("Weather off", "No weather key"). A static card
    // needs that explanation just as much as a live one — it used to have it
    // printed in a status row of its own.
    var pcCanExpand = true;

    /* ONE ROW, and the detail behind a `?` (user request: "let's just have 1 line
       with the strategy component and then the pills … show the expanded
       version in just a dialog that can be accessed by a ? button"). The
       three-row panel this replaces put the readings on screen twice (a mini
       pill row, then a status row restating them, then the rule chips) and spent
       two rows of the card on chrome. The row now carries only the one control
       the card needs (which list), the pills that state the weather, and a `?`
       that opens the rules. */
    body += '<div class="gp-pack-context' + (pcNoWx ? ' gp-pc--static gp-pc--nw' : '') + '">';
    // Row 1 — the mode CHIP + the `⋯` that opens the mode choices, then the
    // panel shortcuts (always right) + the weather disclosure.
    //
    // PR-GP-1. The three-segment bar this replaces needed 543.5px to hold one
    // line, so it wrapped to 96px on every card under 544px — 41px of card
    // height for a control whose state was already printed in row 2, and whose
    // two other segments were `disabled` at 0.4 opacity in exactly the state a
    // first-run user meets. It also carried NO accessible state: a bare `div`
    // of plain buttons, so a screen reader heard three modes with no
    // indication which was on. The chip + `⋯` holds one line (55px) from 360px
    // and the modes are a real radiogroup (engine doc §16.4–16.5).
    // The row's TITLE is its accessible NAME and the one-line hint is its
    // DESCRIPTION, each named by id. Both halves are needed, and the browser's own
    // accessibility tree is what says so: `role="radio"` takes its name from
    // CONTENTS, so the hint was part of the name and a row announced as
    // "Show Recommendations The trip's own list for this forecast, one best pick
    // per layer." — role, checked state and position in the group only arriving
    // after 80 characters of help text. `aria-describedby` alone does NOT fix
    // that (measured in Chromium: the name kept the hint and the hint was then
    // announced TWICE — once in the name, once as the description); the name
    // needs its own source, so `aria-labelledby` points at the title span and the
    // hint is left to the description. Measured by `.freebuff/gp-strat-a11y.cjs`.
    // Per-mode pack weight for the menu rows: carry (that mode's plan picks)
    // + the trip's consumables, both from the engine (GearPackCore
    // `_strategyModeWeights`). Only computed when a forecast is live — without
    // one the engine rows are disabled, and a disabled row must not quote a
    // saving the mode cannot deliver.
    // THE ROWS THE CARD RECOMMENDS BUT NO PICK NAMES, FOR THE SHEET TO COUNT
    // (user direction 2026-12-13: we should say 19, we will add that element in
    // the gear checklist). The card draws the user's own gear that fits the
    // trip with the ✨ mark, and the engine's pick list only names the layers the
    // closet cannot answer — so a row like Blue Sunglasses (Clothing › Head) was
    // recommended on screen while the sheet promised one row fewer and the
    // press never wrote it. Published here, before the sheet reads
    // `_gpStrategyRows`, so the count, the preview and the press name ONE list.
    _gpOfferExtraRows = [];
    _gpOfferExtraMode = '';
    try {
      var _oeRec = _tierWord('RECOMMENDED');
      // A ROW ALREADY ON THE LIST IS NOT AN OFFER. Counting a present row as an
      // extra turned the sheet's own count up by one after every press (the
      // user's Waist Black Sport Belt: 20 promised, 21 on the list) and made
      // the next press rewrite the reader's own row.
      // ONLY A ROW THE CARD DRAWS AS RECOMMENDED IS AN OFFER: a RECOMMENDED row,
      // or an OPTIONAL row that IS the shared pick for its section (`_pick`,
      // the same pair `_wearsRecMark` prints ✨ for — that is Blue Sunglasses).
      // A plain OPTIONAL alternative is not an offer (user report 2026-12-15:
      // the Waist Black Sport Belt, OPTIONAL, made the sheet say 21 while the
      // preview the user counts lists 20).
      var _oeOpt = _tierWord('OPTIONAL');
      for (var _oe = 0; _oe < filtered.length; _oe++) {
        var _oeRow = filtered[_oe];
        if (!_oeRow || _oeRow._ghost || _oeRow._derivedHydration || _oeRow._planSource) continue;
        var _oeTier = _oeRow._badge;
        var _oeName = _oeRow._name || _oeRow.name || _oeRow.item;
        if (!_oeName) continue;
        // A ROW THE LIST OWNS IS PART OF THE LIST EVEN WHEN IT IS ALREADY ON
        // THE CHECKLIST: the sheet states every row the card draws as this
        // list's (including its OPTIONAL picks), so the count, the preview,
        // the carried weight and the checklist after the press are one set
        // (user report 2026-12-16: 20 promised while the checklist held 22
        // rows, with the two optional picks left out). A plain OPTIONAL
        // alternative with no pick — a compatible extra the list never chose
        // — is still not an offer.
        var _oePickTier = '';
        try { _oePickTier = gearPackPickTier(_oeName); } catch (_) { _oePickTier = ''; }
        var _oeListRow = _oeTier === _oeRec
          || (_oeTier === _oeOpt && _oeRow._pick === true)
          || _oeRow._recPick === true
          || _oePickTier === _oeRec
          || _oePickTier === _oeOpt;
        if (!_oeListRow) continue;
        _gpOfferExtraRows.push({
          name: _oeName,
          cat: _oeRow._displayCategory || _catOfItem(_oeRow),
          wt: Number(_oeRow.weight) || 0,
          layerCls: _layer(_oeRow).cls,
          must: false,
          tier: _oePickTier || _oeTier
        });
      }
      _gpOfferExtraMode = currentStrategy;
    } catch (_) { _gpOfferExtraRows = []; _gpOfferExtraMode = ''; }
    var stratWts = null;
    if (!pcNoWx) {
      // ONE pass for both modes. The sheet states the count and the carried
      // weight of the list its press writes, so `_gpOfferCounts` fills both
      // directly; calling `_strategyModeWeights` first only scanned the engine
      // lists again for figures this overwrote (user report 2026-12-16: the
      // checklist is slow to pack/unpack/delete).
      try { stratWts = _gpOfferCounts({ recommended: {}, ultralight: {} }); } catch (_) { stratWts = null; }
    }
    // `cls` lets the apply sheet print the SAME sentence in its own span
    // classes, so the settings menu's `.gp-strat-net` count stays one per row.
    var _stratWeightHtml = function (mode, cls, noItems) {
      var pre = cls || 'gp-strat';
      var w = stratWts && stratWts[mode];
      // A list narrowed to nothing states no weight: the figure describes rows
      // the press will not write (see `_gpOfferCounts`).
      if (!w || !(w.items > 0)) return '';
      var carried = _fmtWt(w.carryG);
      // EACH LIST STATES ITS OWN GEAR WEIGHT (user request 2026-11-29: "don't
      // mention the gear closet's total kg, it is not relevant"). The badge used
      // to be a DELTA against the pack currently on screen — "{delta} lighter
      // than your pack" — which made a row that offers a list answer a question
      // about the reader's closet, and against an empty, partial or unconfirmed
      // pack it was a comparison with something nobody had built.
      //
      // NO CONSUMABLES LINE (user request 2026-12-01: "don't mention here
      // hydration and nutrition consumables items"). The row offers GEAR rows;
      // the food and water the trip eats are the Hydration & Nutrition plan's
      // figures, and quoting them beside a gear list read as if choosing the list
      // chose them too. The plan-to-plan line below (Ultralight vs
      // Recommendations) stays: those are two complete gear lists, and the
      // difference between them is what the row is asking the reader to weigh.
      // ITEMS + WEIGHT IN ONE LINE (user request 2026-12-01: "with some brief
      // info about the weight and items added"). `items` is the engine's own
      // count — one pick per (category, layer), the same cardinality the plan
      // rows deliver — so the row states how many rows the list puts in the
      // pack, not how many candidates it considered.
      // The item count is NOT repeated where the caller already prints it (the
      // apply sheet's CTA says "Add 19 recommended gear rows"; a second "19
      // items" under it is the same fact twice — user report 2026-12-01).
      var net = (w.items > 0 && !noItems)
        ? _tGpFormat('widget.gearpack.strategy.itemsNetCarried',
          '{n} items \u00b7 \u2248 {wt} carried', { n: String(w.items), wt: carried })
        : _tGpFormat('widget.gearpack.strategy.netCarried',
          '\u2248 {wt} carried', { wt: carried });
      var rest = '';
      if (mode === 'ultralight' && stratWts.recommended &&
          stratWts.recommended.carryG > w.carryG) {
        rest = _tGpFormat('widget.gearpack.strategy.lighterLine',
          '{delta} lighter than Recommendations',
          { delta: _fmtWt(stratWts.recommended.carryG - w.carryG) });
      }
      return '<span class="' + pre + '-net">' + _esc(net) + '</span>'
        + (rest ? '<span class="' + pre + '-wt-rest">' + _esc(rest) + '</span>' : '');
    };
    // NO PHASE LOCK ON THE STRATEGY (user request 2026-11-30: "dont lock this
    // anymore"). The chip and the Autofill CTA used to go disabled the moment a
    // trip started — `_gpTripPhase() !== 'pre-deploy'` — which left a started
    // trip unable to change the list it was packed from. The trip's BASES still
    // freeze (conditions, recorded inputs); the choice of list does not.
    // The autofill switches, read once per render so the popover and the CTA
    // cannot disagree about which state is on.
    var afPrefs = _gpAutofillPrefs();
    var switchHtml = function (attr, on, label, tip) {
      // A switch whose OFF state changes what the LIST holds has to say the rule,
      // not only its name: the label names it, the tip states it (a `title` is
      // TEXT — never a markup fragment).
      return '<button type="button" class="gp-strat-switch' + (on ? ' is-on' : '') + '" role="switch"'
        + ' aria-checked="' + (on ? 'true' : 'false') + '"'
        + (tip ? ' title="' + _esc(tip) + '"' : '') + ' ' + attr + '>'
        + '<span class="gp-strat-switch-lbl">' + _esc(label) + '</span>'
        + '<span class="gp-strat-switch-track" aria-hidden="true"><span class="gp-strat-switch-knob"></span></span>'
        + '</button>';
    };
    // THE CTA IS ONE WORD, A CHEVRON, AND ONE JOB: IT OPENS THE MENU (user
    // request 2026-12-01: "should only say AUTO-FILL -> or similar" and "when
    // tapping on that CTA we show a popover with the apply recommendations or
    // apply ultralight mode"). It used to print the list it would fill and apply
    // it outright outside Manual, so the two lists could not be compared before
    // one of them rewrote the pack — and the plate carried the widest string in
    // the row. The press now always opens the same menu; the chevron says so and
    // the accessible name says what.
    // The segmented control's state: OFF when nothing is armed, else the list a
    // new trip starts on. `auto` and `mode` stay two prefs (the mode is what the
    // OFF state remembers), but they are one answer to the user.
    var afSegValue = afPrefs.auto ? (_gpListMode(afPrefs.mode) || 'recommended') : 'off';
    var afSeg = function (value, label) {
      var on = afSegValue === value;
      return '<button type="button" class="gp-strat-seg-btn' + (on ? ' is-active' : '') + '"'
        + ' data-gp-autofill-seg="' + value + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + _esc(label) + '</button>';
    };
    // WHAT THE CHOICE DOES, in one line (user request 2026-12-13: "add some
    // subtext mentioning how the fill new trips works"). "Recommendations" is a
    // name, not an explanation: nothing else in this menu says that the list
    // fills a trip you have not made yet, or where its rows come from. The line
    // follows the pressed segment, so the answer is always the selected one.
    var afSegHint = function (value) {
      if (value === 'off') return _tGp('widget.gearpack.autofill.hintOff',
        'Off \u2014 a new trip starts with an empty gear list.');
      if (value === 'ultralight') return _tGp('widget.gearpack.autofill.hintUltralight',
        'A new trip starts with the lightest gear from your closet that fits it.');
      return _tGp('widget.gearpack.autofill.hintRecommended',
        'A new trip starts with your own gear already picked from your closet for its weather and activity.');
    };
    var afCtaLbl = _tGp('widget.gearpack.autofill.cta', 'Auto Add Gear');
    var afCtaAria = _tGp('widget.gearpack.autofill.ctaMenuHint', 'Auto Add Gear \u2014 opens the pack list menu');
    // THE APPLY SHEET: two CTAs and a cancel, nothing else (user request
    // 2026-12-01). The count is the engine's own `items` for that list, so the
    // button promises the number of rows the press will add; the weight line
    // under it is the same badge the settings menu shows.
    var afAddLabel = function (mode) {
      var n = (stratWts && stratWts[mode] && stratWts[mode].items) || 0;
      if (n > 0) {
        return mode === 'ultralight'
          ? _tGpFormat('widget.gearpack.autofill.addUltralight', 'Add {n} ultralight gear rows', { n: String(n) })
          : _tGpFormat('widget.gearpack.autofill.addRecommended', 'Add {n} recommended gear rows', { n: String(n) });
      }
      return mode === 'ultralight'
        ? _tGp('widget.gearpack.autofill.addUltralightNoCount', 'Add ultralight gear rows')
        : _tGp('widget.gearpack.autofill.addRecommendedNoCount', 'Add recommended gear rows');
    };
    // Each list wears its own stroke icon and its own tint (user request
    // 2026-12-04: "use stroke svgs and tint if needed"): the sparkle is what an
    // auto-added row already wears, and the scale is the one thing that
    // separates this option from the other ("114 g lighter"). Both are
    // DECORATIVE — the row's own words are its accessible name — so a missing
    // icon set costs nothing. `_gpModalIcon` is the widget's one bridge onto
    // `window.UL_ICONS`, the same set every other surface draws from.
    var afSheetOpt = function (mode) {
      var w = _stratWeightHtml(mode, 'gp-af', true);
      var ultra = mode === 'ultralight';
      return '<button type="button" class="gp-af-opt gp-af-opt--' + mode + '" data-gp-af-apply="' + mode + '"'
        + (hasWeather ? '' : ' disabled aria-disabled="true"') + '>'
        + _gpModalIcon(ultra ? 'svgScale' : 'svgSparkle', 'gp-af-opt-ico')
        + '<span class="gp-af-opt-body">'
        + '<span class="gp-af-opt-t">' + _esc(afAddLabel(mode)) + '</span>'
        + (w ? '<span class="gp-af-opt-w">' + w + '</span>' : '')
        + '</span>'
        + '</button>';
    };
    // DEV-ONLY PREVIEW OF THE LIST THE PRESS WILL WRITE (user request
    // 2026-12-02). The Apply row says "Add 19 recommended gear rows"; a
    // developer reviewing the engine needs to see WHICH nineteen, filed where,
    // at what weight. It is a DISCLOSURE, not an action — the press still
    // happens on the Apply row above it — and it reads the same list that row
    // counts, so the two cannot describe different packs.
    var afDevPreview = function (mode) {
      var preview = null;
      try { preview = _gpStrategyDevPreview(mode); } catch (_) { preview = null; }
      if (!preview) return '';
      var n = preview.items.length;
      var rowsHtml = '';
      for (var pi = 0; pi < n; pi++) {
        rowsHtml += '<li class="gp-af-dev-row">'
          + '<span class="gp-af-dev-n">' + _esc(String(pi + 1)) + '</span>'
          + '<span class="gp-af-dev-name">' + _esc(preview.items[pi].name) + '</span>'
          + '<span class="gp-af-dev-meta">' + _esc(preview.items[pi].meta) + '</span>'
          + '</li>';
      }
      return '<button type="button" class="gp-af-dev" data-gp-af-dev="' + mode + '"'
        + ' aria-expanded="false" aria-controls="gp-af-dev-list-' + mode + '"'
        + ' aria-label="' + _esc(_tGpFormat('widget.gearpack.autofill.devPreviewAria',
          'Preview the {n} gear rows this list will add', { n: String(n) })) + '"'
        + ' title="' + _esc(preview.title) + '">'
        // A disclosure, so it wears an eye rather than a generic chip: the icon
        // turns accent-tinted while the list is open (aria-expanded, styled in
        // the sheet's own CSS) — the state and the glyph say the same thing.
        + _gpModalIcon('svgEye', 'gp-af-dev-ico')
        + '<span class="gp-af-dev-tag" aria-hidden="true">DEV</span>'
        + '<span class="gp-af-dev-lbl">'
        + _esc(_tGpFormat('widget.gearpack.autofill.devPreview', 'Preview {n} items', { n: String(n) }))
        + '</span></button>'
        + '<ol class="gp-af-dev-list" id="gp-af-dev-list-' + mode + '"'
        + ' data-gp-af-dev-list="' + mode + '" hidden>' + rowsHtml + '</ol>';
    };
    var afSheetHtml = '<div class="gp-strat-pop gp-af-pop" id="gp-af-pop" role="group"'
      + ' aria-label="' + _esc(_tGp('widget.gearpack.strategy.which', 'Autofill options')) + '" hidden>'
      + afSheetOpt('recommended')
      + afDevPreview('recommended')
      + afSheetOpt('ultralight')
      + afDevPreview('ultralight')
      + (hasWeather
        ? ''
        : '<p class="gp-af-note">' + _esc(_tGp('widget.gearpack.strategy.needsForecast', 'Needs a forecast')) + '</p>')
      // NO CANCEL ROW (user request 2026-12-07): the sheet decides nothing until
      // one of the two lists is pressed, and a press on the CTA that opened it —
      // or Escape — closes it again, so the row was a second way out of a
      // question that had not been answered.
      + '</div>';
    var stratAria = _tGpFormat('widget.gearpack.strategy.chipAria', 'Pack strategy: {mode}', { mode: pcModeLbl });
    body += '<div class="gp-pc-row1 gp-pc-row1--combined">' +
      '<div class="gp-pc-actions">'
      + '<div class="gp-plan-split">'
      + '<button type="button" class="gp-autofill-btn" data-gp-autofill="1"'
      + ' aria-haspopup="true" aria-controls="gp-af-pop" aria-expanded="false"'
      + ' aria-label="' + _esc(afCtaAria) + '" title="' + _esc(afCtaAria) + '">'
      // THE RECOMMENDATION MARK ITSELF, so the control and the rows it writes
      // state the same thing: ✨ is what an applied row wears (user direction
      // 2026-12-02: "the rule is that if something is added by the autofill
      // option, it should have the recommendation badge … replace the emoji
      // here"). Decorative — the button already has its own accessible name.
      + '<span class="gp-autofill-btn-ico" aria-hidden="true">\u2728</span>'
      + '<span class="gp-autofill-btn-lbl">' + _esc(afCtaLbl) + '</span>'
      + '<span class="gp-autofill-btn-go" aria-hidden="true">\u203A</span>'
      + '</button>'
      + afSheetHtml
      + '<div class="gp-plan-opts">'
      + _gpStratHintHtml()
      + '<button type="button" class="gp-strat-chip gp-strat-chip--cta gp-autofill-opts" id="gp-strat-trigger"'
      + ' data-gp-strat-menu="1" aria-expanded="false" aria-controls="gp-strat-pop"'
      + ' aria-label="' + _esc(stratAria) + '"'
      + ' title="' + _esc(stratAria) + '">'
      // A MENU TRIGGER, NOT A LABEL (user request 2026-11-29: "make this a (...)
      // button, keep the style and everything"). The chip used to print the
      // applied mode beside the Autofill CTA — a second, longer copy of a state
      // the menu already shows as its checked radio, and the widest string in
      // the row (it wrapped and clipped in Spanish). It is a `\u22EF` trigger now,
      // like the card's other `\u22EF` menus; the mode stays named in the accessible
      // name and tooltip (`stratAria`) and in the checked radio once open.
      + '<span class="gp-strat-chip-dots" aria-hidden="true">\u22EF</span>'
      + '</button>'
      + '<div class="gp-strat-pop" id="gp-strat-pop" role="group"'
      + ' aria-label="' + _esc(_tGp('widget.gearpack.strategy.menu', 'Pack strategy options')) + '" hidden>'
      // ONE WORD, because the pop's own aria-label already names it and the
      // three controls below say what they do (user request 2026-12-02:
      // "try to make it more concise"). The old heading repeated "options" over
      // a list of options; every word in this pop now costs a line of Spanish
      // in the narrow card popover.
      + '<h2 class="gp-strat-pop-h" id="gp-strat-pop-h">' + _esc(_tGp('widget.gearpack.autofill.autoCreate', 'Fill new trips')) + '</h2>'
      // THREE OPTIONS, NOT A FORM (user request 2026-12-01: "we just need to have
      // a segmented control with off, recommendations and ultralight options.
      // the show pack advice card toggle and the remove all items. we only needs
      // those 3 options"). The two LIST rows moved to the Autofill apply sheet,
      // where they are the press that adds them; what is left here is the two
      // preferences the sheet cannot express and the clear. Manual is still a
      // mode (an empty pack, and what "Remove all items" leaves behind), but it
      // is not a choice in this menu — it is what the segmented control's OFF
      // says about the NEXT trip.
      + '<div class="gp-strat-row">'
      + '<div class="gp-strat-seg" role="group" aria-label="' + _esc(_tGp('widget.gearpack.autofill.autoCreate', 'Fill new trips')) + '">'
      + afSeg('off', _tGp('widget.gearpack.autofill.segOff', 'Off'))
      + afSeg('recommended', _tGp('widget.gearpack.autofill.segRecommended', 'Recommendations'))
      + afSeg('ultralight', _tGp('widget.gearpack.autofill.segUltralight', 'Ultralight'))
      + '</div>'
      + '</div>'
      // …and the line that says what the pressed cell DOES (see afSegHint).
      // Polite, because pressing a segment announces the new answer.
      + '<p class="gp-strat-hint" data-gp-strat-hint="1" aria-live="polite">'
      + _esc(afSegHint(afSegValue)) + '</p>'
      + switchHtml('data-gp-advice-show="1"', afPrefs.advice,
        _tGp('widget.gearpack.autofill.advice', 'Pack advice card'))
      // NO CLOSET-LIMIT SWITCH (user request 2026-12-11: "remove Gear outside my
      // closet"). The trip's own answer is the catalogue pick, so recommending
      // gear the reader does not own is the default and not a question the menu
      // asks. The preference itself stays readable (`afPrefs.outside`) because a
      // record stored before this change still narrows the list it narrowed.
      + '<button type="button" class="gp-strat-reset" data-gp-reset-checklist="1">'
      + _esc(_tGp('widget.gearpack.resetChecklist', 'Clear all items from your gear checklist'))
      + '</button>'
      + '</div>'
      + '</div>'
      + '</div>'
      + '</div>'
      + '<span class="gp-pc-pills">' + _triggerStrip(wxCtx, draft, hasWeather, true) + pcChip + '</span>' +
      '<div class="gp-pc-right">' +
        _getGearShortcutsHtml() +
        (pcCanExpand
          ? '<button type="button" class="gp-pc-help" data-gp-wx-open="1"'
            + ' aria-haspopup="dialog"'
            + ' aria-label="' + _esc(pcDiscloseLbl) + '" title="' + _esc(pcDiscloseLbl) + '">?</button>'
          : '') +
      '</div>' +
    '</div>';
    // THE RULES ARE A REAL DIALOG (user request: "show this in a dialog"), and
    // the SHELL owns it: `globalShowSharedModal` brings the backdrop, the ✕,
    // Escape, the focus trap and the restoration to this `?`. The card therefore
    // paints no dialog of its own — a visible dialog-role node inside a card is
    // what the shell treats as a modal, which is how this panel once made the
    // search field untypeable.
    //
    // The content is built ONCE, here, into a <template>: the opener copies its
    // markup, so the rules have one renderer and the card carries no open state
    // that a re-mount could disagree with.
    if (pcCanExpand) {
      body += '<template data-gp-wx-template="1">'
        // THE LEAD IS A SENTENCE, not an icon holder. It rendered with only the
        // decorative glyph whenever the recommended list had no status text, so
        // a lone ⚡ floated above the advisory (user report: "⚡ is shows
        // isolated"). No sentence, no line — the readiness HUD below already
        // states the verdict in words.
        // ONE SENTENCE, ONE HOME (user report 2026-11-12: "remove
        // duplication"): in the no-weather state the lead and the banner below
        // said the same thing word for word ("No weather key · … Manual mode"),
        // so the lead stands down and the banner — the one with the icon, the
        // tint and the plugin/key/forecast variants — owns that statement.
        + (pcStatusTxt && !pcNoWx
          ? '<p class="gp-wx-dialog-lead"><span class="gp-pc-status-ic" aria-hidden="true">' + pcIcon + '</span>'
            + '<span>' + pcStatusTxt + '</span></p>'
          : '')
        + _weatherContext(wxCtx, mustCount, autoCount, missingItems, hasWeather, currentStrategy === 'manual', !weatherPluginEnabled, isApiKeyMissing, draft)
        + '</template>';
    }
    body += '</div>';

    // Quick Add Search
    body += _buildQuickAddBar();

    // Backpack-as-gear capacity advisory moved OFF the checklist body — it
    // now paints as an own gc-card sibling on the Edit Pack modal side
    // (see _refreshEditModalCompanion).

    // Filter Tabs — counted over the rows the body actually renders
    // (`_rowCounts`, built above from the owned rows, the gap-fill rows and the
    // derived hydration rows), so a tab can never promise a number its own group
    // is not showing, nor understate one.
    //
    // Built AFTER the list on purpose: the list's builder is what counts the
    // plan's own band, and its pill states that same number (`_lastPlanCount`)
    // instead of a second tally that could disagree with the band beside it.
    // …and the SAME removal record holds for the rows the card draws. The list
    // above was re-derived from the engine, so this is where a ✕ actually
    // becomes visible in the pack.
    // …AND THE ONES THIS TRIP REMOVED ARE STATED, not silently absent. The row
    // is still what the trip's plan asks for, so its section names the decision
    // and offers the way back; it is NOT a pack row (nothing to tick, Pack All
    // cannot add it, the counters do not see it).
    var _removedRecs = _gpExcludedRows(missingItems);
    missingItems = _gpDropExcluded(missingItems);
    var _itemsHtml = _buildItems(categorized, packed, wxCtx, missingItems, draft,
      currentStrategy === 'manual', _slotFilter,
      { t: _tGp, canCreateCloset: _gpCanCreateCloset(), removedItems: _removedRecs });
    // "ALL CATEGORIES" IS THE SUM OF THE GEAR TABS, not the list's total (user
    // report 2026-12-13: "all categories got the wrong badge counter number — I
    // think it is taking into account hydration and nutrition rows"). The bar
    // used to be handed `_totalRows` plus the H&N plan band's count, so a card
    // with 19 gear rows and 6 planner mirror rows read "All 25" over tabs that
    // summed to 19 — and since the band's own pill was removed (2026-12-12) the
    // six rows behind the gap had nothing naming them. The band states its rows
    // in its own header; the strip counts the gear groups it filters.
    body += _buildFilterBar(categorized, _rowCounts, _slotFilter);
    body += _itemsHtml;

    // Manual mode starts empty (see the list filter above): with nothing added
    // yet there are no groups to render at all, and a body that is just the
    // search bar reads as a broken card — say where the rows would be.
    // The message is the ACTION too (user request): with an empty pack the
    // next step is the gear search, so tapping the sentence sends the user
    // there — same seam the group ✚ uses (scroll + focus + flash the bar) and
    // the same affordance, rather than a dead end that only states the problem.
    // A real <button>, so it is reachable and operable from the keyboard.
    if (currentStrategy === 'manual' && filtered.length === 0) {
      var emptyTxt = _tGp('widget.gearpack.manualEmpty', 'Your pack is empty \u2014 add gear from your closet.');
      var emptyCta = _tGp('widget.gearpack.manualEmptyAction', 'Search your closet');
      body += '<button type="button" class="gp-empty gp-empty--action" data-gp-qa-empty="1"'
        + ' aria-label="' + _esc(emptyTxt + ' ' + emptyCta) + '"'
        + ' title="' + _esc(emptyCta) + '">'
        + '<span class="gp-empty-ico" aria-hidden="true">&#10010;</span>'
        + '<span class="gp-empty-txt">' + _esc(emptyTxt) + '</span>'
        + '<span class="gp-empty-go" aria-hidden="true">' + _esc(emptyCta) + ' \u2192</span>'
        + '</button>';
      // NO SECOND "Reset" BELOW IT (user request 2026-11-30: remove the
      // `[data-gp-autofill-reset]` CTA). The empty-state sentence is already the
      // action — search the closet — and the removal that empties a pack lives in
      // the autofill menu, where it says what it does.
    }

    var confirmState = _readConfirmState();
    var preDeploy = confirmState.tripState !== 'active' && confirmState.tripState !== 'complete';
    // NO CONFIRM CTA ON THE CARD (user request 2026-11-29: "remove <div
    // class=\"gp-confirm-wrap\">…"). The card used to carry its own green
    // "Confirm Gear Packed (n/N)" button plus a hint line; the Active Trip hero
    // already owns that step (`#at-confirm-gear-cta`), so the card duplicated a
    // gate the step machine draws. When confirmed, keep the lock notice.
    if (showConfirm && confirmState.packedComplete) {
      var lockTxt = _tGp('widget.gearpack.lockedNotice',
        'Packed and confirmed — the forecast no longer changes this list.');
      body += '<div class="gp-confirm-hint">' + _esc(lockTxt) + '</div>';
    }

    // Card wrapper (gp-card = widget-scoped hook so injected position:relative
    // never overrides the shell's .at-card for other consumers). currentStrategy
    // was resolved early (above) so manual mode gates missing-detection.
    var html = '<div class="at-card widget gp-card">' +
      '<div class="gp-main-header w-h">' +
        '<div class="gp-main-left">' +
          '<h3 class="gp-main-title">&#127754; Gear Pack' + actBadge + '</h3>' +
        '</div>' +
        '<div class="gp-main-actions">' +
          // Canonical Demo data / DEMO badge — top-right of the widget when the
          // weather key is missing or weather is disabled (opens the shared
          // demo dialog). The strategy segment inside gp-pack-context is the only
          // switcher; the legacy dropdown and manual advisory mode buttons are gone.
          _weatherDemoBadge() +
        '</div>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — the collapsed reading, shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default. Built
      // by the SAME seam the read-only summary card uses (gpMiniPreviewHtml),
      // so the two Gear Pack surfaces can never state a collapsed card
      // differently. The recommended count is passed only when a strategy
      // drives the pack: the missing scan is already empty in Manual mode, and
      // the caller says so explicitly rather than letting a manual list borrow
      // the word "recommended".
      gpMiniPreviewHtml({
        icon: (wxCtx && wxCtx.icon && /<svg[\s>]/i.test(String(wxCtx.icon)) ? wxCtx.icon : null),
        t: _tGp,
        total: progress.total,
        packed: progress.packed,
        confirmNeeded: !!(showConfirm && preDeploy && !confirmState.packedComplete),
        recommendedMissing: currentStrategy === 'manual' ? 0 : (missingItems || []).length
      }) +
      body +
      // V3 parity: Gear Picker swap dialog — SHARED drawer
      // (GearSwapDialog.mjs, window bridge). The SAME dialog the Gear
      // Optimizer opens on its Swap action (user request). Card-scoped
      // overlay by default; the --modal variant + teleport-to-body apply at
      // open. The shell is static; the widget fills the dynamic cells
      // (compare cards, tbody rows, context pill) and binds its own
      // interactions below.
      (window.GearSwapDialog && typeof window.GearSwapDialog.shell === 'function' ? window.GearSwapDialog.shell() : '<div class="gp-swap-overlay" hidden></div>') +
      // Inline weight picker overlay (V3 parity) — card-scoped so it closes
      // cleanly on re-mount; edits persist via the weight-override map.
      '<div class="gp-weight-overlay" hidden data-gp-weight-overlay>' +
        '<div class="gp-weight-popover" role="dialog" aria-modal="true" aria-label="' + _esc(_tGp('widget.gearpack.editItemWeight', 'Edit item weight')) + '">' +
          '<div class="gwp-head"><span class="gwp-title">&#9878;&#65039; ' + _esc(_tGp('widget.gearpack.itemWeight', 'Item Weight')) + '</span>' +
            '<button type="button" class="gwp-close" data-gp-weight-cancel aria-label="' + _esc(_tGp('common.close', 'Close')) + '">&#10005;</button></div>' +
          _weightPickerBodyHtml(slotEl) +
        '</div>' +
      '</div>' +
      // Quick packed-items summary (user request) — the checklist uses the
      // SAME canonical `.pack-summary-modal` view as the Gear Optimizer,
      // including item photos, category sections, and the active strategy.
      // Teleports to <body> while open (true viewport modal, same as the
      // swap dialog — the .at-card backdrop-filter is a containing block).
      _gpSummaryOverlayHtml(_summaryRows, packed, currentStrategy) +
      // Review pack vs. closet (user review: drift checker runs passively —
      // this footer action shows the SAME diff — weight changes, ghosts now
      // in the closet, lighter alternatives — in ONE place instead of 3
      // separate toasts). Teleports to <body> while open (true viewport
      // modal, same as the swap/summary dialogs).
      '<div class="gp-drift-overlay" hidden data-gp-drift-overlay>' +
        '<div class="gp-drift-modal" role="dialog" aria-modal="true" aria-label="' + _esc(_tGp('widget.gearpack.reviewPackCloset', 'Review pack vs. closet')) + '">' +
          '<div class="gp-drift-head"><h3>&#128270; ' + _esc(_tGp('widget.gearpack.packVsCloset', 'Pack vs. Closet')) + '</h3>' +
            '<button type="button" class="gp-sd-close" data-gp-drift-close aria-label="' + _esc(_tGp('common.close', 'Close')) + '">&#10005;</button></div>' +
          '<div class="gp-drift-body" data-gp-drift-body></div>' +
        '</div>' +
      '</div>' +
    '</div>';

    // Re-mount: the subtree below is about to be replaced, so remember which
    // control had focus and hand focus back to its rebuilt twin afterwards.
    var _gpFocusKey = _gpCaptureFocusKey(slotEl);

    slotEl.innerHTML = html;
    // The generation this paint states (see `_gpRefreshLiveCards`): a card that
    // just drew this list is not re-mounted by the deferred delivery of its own
    // write — one action, one full render.
    slotEl.__gpPaintedGen = gearPackListGeneration();
    // Onboarding spotlight over the strategy chip (user request): dim the
    // app, float the badge, then retire both after a few seconds or on the
    // first tap anywhere. Guarded, so the re-mounts this widget does
    // constantly cannot restart it.
    try { _gpStratHintArm(slotEl); } catch (_) {}
    // The pack summary's Export PDF action (shared builder,
    // `GearPackRender._wirePackSummaryActions`). Bound on the OVERLAY itself,
    // not the card: the overlay is teleported to <body> when it opens, and a
    // listener on the node travels with it, so the action keeps working in
    // modal position without a second binding. The rows are handed over with the
    // binding — the same list the modal above was built from — so the exported
    // document states the pack the user is looking at.
    try {
      var gpSumOv = _findSummaryOverlay(slotEl);
      if (gpSumOv) {
        _wirePackSummaryActions(gpSumOv, { title: _tGp('widget.gearpack.summary.title', 'Packed Items Summary'), gear: _summaryRows });
        _bindSummaryOverlayDismiss(slotEl, gpSumOv);
      }
    } catch (_) {}
    _gpRestoreFocusKey(slotEl, _gpFocusKey);
    // Restore the AT slot's span-2 (full-width) class when the interactive
    // checklist mounts after a read-only summary (the summary mount removed
    // it so the compact card fits a normal 1-column slot).
    try {
      if (slotEl.classList && typeof slotEl.classList.add === 'function' &&
          typeof slotEl.getAttribute === 'function' &&
          slotEl.getAttribute('data-gp-slot-span2') === '1') {
        slotEl.classList.add('span-2');
        slotEl.removeAttribute('data-gp-slot-span2');
      }
    } catch (_) {}
    _updateMobileBar(progress.packed, progress.total, carryWt, slotEl);

    // ── Wire event handlers ────────────────────────────────────────────
    var card = slotEl.querySelector('.at-card');
    if (!card) return;

    // Shared demo-data dialog (user request: "gear pack demo badge doesn't
    // show the demo dialog"). The badge's "Add API key" deep-links to the
    // OpenWeather config right panel — same canonical surface as Forecast /
    // Score / Insights / Pitch. Falls back to the legacy modal path when the
    // shared module isn't loaded.
    function _openGearPackDemoDialog() {
      if (typeof window === 'undefined') return;
      // Weather PLUGIN disabled: the badge's action is "manage plugins" —
      // jump straight to the plugins panel (the demo dialog's primary action
      // deep-links to the API-key config, which doesn't fit a disabled
      // plugin). Key-missing (plugin ON) goes to the shared demo dialog.
      var wxPluginOn = false;
      try { wxPluginOn = _isPluginEnabled('weather'); } catch (_) {}
      if (!wxPluginOn) {
        try {
          if (typeof window.globalOpenPreferencesModal === 'function') {
            window.globalOpenPreferencesModal('plugins');
          } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('preferences', { section: 'sec-plugins' });
          }
        } catch (_) {}
        return;
      }
      if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
        try {
          window.DemoDataDialog.open({
            providerKey: 'openweather',
            icon: '🎒',
            accent: '#06b6d4',
            accent2: '#0e7490',
            accentSoft: 'rgba(6,182,212,0.14)',
            accentBorder: 'rgba(6,182,212,0.4)',
            titleKey: 'widget.gearpack.demo.dialog.title',
            titleFallback: 'Demo gear recommendations',
            bodyKey: 'widget.gearpack.demo.dialog.body',
            bodyFallback: 'Gear picks are estimated from typical trip profiles, not live conditions, because an OpenWeather API key isn\u2019t connected yet. Add your free key to match layers and pack weight to real weather at your destination.',
            actionKey: 'widget.gearpack.demo.action.apiKey',
            actionFallback: 'Add API key',
            dismissKey: 'widget.gearpack.demo.dialog.dismiss',
            dismissFallback: 'Got it'
          });
          return;
        } catch (_) { /* fall through to the API-key deep link */ }
      }
      if (typeof window.DemoDataDialog === 'object' &&
          typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
        try { window.DemoDataDialog.openApiKeyConfig('openweather'); return; } catch (_) {}
      }
      try {
        if (typeof window.globalOpenWeatherApiKeyConfig === 'function') {
          window.globalOpenWeatherApiKeyConfig();
        } else if (typeof window.globalOpenPreferencesModal === 'function') {
          window.globalOpenPreferencesModal('apikeys');
        } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
        }
      } catch (_) {}
    }


    function handleCardClick(e) {
      // ONE PRESS, ONE RUN. This handler is delegated on the CARD and on the SLOT
      // that contains it (see the slot binding below): a press bubbles through
      // both, so the second must skip what the first already did.
      if (e) {
        if (e.__gpHcHandled) return;
        try { e.__gpHcHandled = true; } catch (_) {}
      }
      // Forecast strip expand/collapse. One attribute flip on the strip: every
      // pill is already in the DOM and the CSS decides what paints, so the
      // widget is NOT re-mounted and the strip keeps its state (and the card's
      // scroll position) while the reader opens it.
      var fcToggle = e.target.closest && e.target.closest('[data-gp-fc-toggle]');
      if (fcToggle) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        var fcStrip = fcToggle.closest && fcToggle.closest('.gp-fc-strip');
        if (!fcStrip) return;
        var fcCollapsed = fcStrip.getAttribute('data-gp-fc-collapsed') !== '1';
        fcStrip.setAttribute('data-gp-fc-collapsed', fcCollapsed ? '1' : '0');
        fcToggle.setAttribute('aria-expanded', fcCollapsed ? 'false' : 'true');
        var fcMore = fcToggle.getAttribute('data-gp-fc-more') || '';
        var fcLbl = fcCollapsed
          ? _tGpFormat('widget.gearpack.fcShowMore', 'Show {n} more conditions', { n: fcMore })
          : _tGp('widget.gearpack.fcShowLess', 'Show fewer conditions');
        fcToggle.setAttribute('aria-label', fcLbl);
        fcToggle.setAttribute('title', fcLbl);
        var fcNum = fcToggle.querySelector ? fcToggle.querySelector('.gp-fc-toggle-n') : null;
        if (fcNum) fcNum.textContent = fcCollapsed ? '+' + fcMore : _tGp('widget.gearpack.fcLess', 'Less');
        return;
      }

      // Plan mirror expand/collapse (UI-only). The mirror is read-only; collapsing
      // only hides its rows/note and persists the preference locally.
      var planToggle = e.target.closest && e.target.closest('[data-gp-plan-toggle]');
      if (planToggle) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        var planMirror = planToggle.closest && planToggle.closest('.gp-plan-mirror');
        if (!planMirror) return;
        var planCollapsed = planMirror.getAttribute('data-gp-collapsed') === '1';
        var nextCollapsed = !planCollapsed;
        planMirror.setAttribute('data-gp-collapsed', nextCollapsed ? '1' : '0');
        planToggle.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
        var planBody = planMirror.querySelector && planMirror.querySelector('.gp-plan-mirror-body');
        if (planBody) {
          if (nextCollapsed) planBody.setAttribute('hidden', '');
          else planBody.removeAttribute('hidden');
        }
        try { if (window.localStorage) window.localStorage.setItem('td_gp_plan_mirror_collapsed', nextCollapsed ? '1' : '0'); } catch (_) {}
        return;
      }

      var feelPill = e.target.closest && e.target.closest('.gp-fc-pill-feel[data-feel-kind="active"][data-feel-explain]');
      if (feelPill) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        try {
          var raw = feelPill.getAttribute('data-feel-explain') || '';
          var data = raw ? JSON.parse(decodeURIComponent(raw)) : null;
          if (data && window.WeatherFeelDisplay && typeof window.WeatherFeelDisplay.showRealFeelExplanation === 'function') {
            window.WeatherFeelDisplay.showRealFeelExplanation(data);
          } else if (data && typeof window.globalShowSharedModal === 'function') {
            window.globalShowSharedModal({ id: 'fc-active-temp-explain', title: 'Trip Dialer Real Feel', bodyHtml: '<div style="padding:8px 0;">Real feel ' + (data.activeC != null ? Math.round(data.activeC) + '°' : '—') + '</div>' });
          }
        } catch (_) {}
        return;
      }

      // Demo badge → shared demo dialog (canonical surface for demo states)
      var demoBadge = e.target.closest && e.target.closest('[data-gp-action="demo-api-keys"]');
      if (demoBadge) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        _openGearPackDemoDialog();
        return;
      }

      // Close any open detail popover when clicking elsewhere in the card.
      // A row click is excluded because its later branch owns the toggle.
      if (e.target.closest && !e.target.closest('.gp-detail-pop') && !e.target.closest('.gp-item')) {
        var popList = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
        for (var pci = 0; pci < popList.length; pci++) {
          if (popList[pci] && !popList[pci].hidden) popList[pci].hidden = true;
        }
        var rowList = slotEl.querySelectorAll ? slotEl.querySelectorAll('.popover-open') : [];
        for (var rli = 0; rli < rowList.length; rli++) {
          if (rowList[rli] && rowList[rli].classList) rowList[rli].classList.remove('popover-open');
        }
        _syncGpPopCardClass(slotEl);
      }

      // Weight cell → open the inline weight picker (V3 parity)
      var wtEl = e.target.closest && e.target.closest('.gp-weight');
      if (wtEl) {
        if (e.stopPropagation) e.stopPropagation();
        var wtName = wtEl.getAttribute ? wtEl.getAttribute('data-gp-wt-name') : '';
        var wtGrams = Number((wtEl.getAttribute && wtEl.getAttribute('data-gp-wt')) || 0);
        if (wtName) _openWeightPicker(slotEl, props, wtName, wtGrams);
        return;
      }

      // Weight picker −10 / +10 steppers
      var wtStepEl = e.target.closest && e.target.closest('[data-gp-weight-step]');
      if (wtStepEl) {
        if (e.stopPropagation) e.stopPropagation();
        _weightNudge(slotEl, wtStepEl.getAttribute ? wtStepEl.getAttribute('data-gp-weight-step') : 0);
        return;
      }

      // Weight picker cancel / ✕ close
      if (e.target.closest && e.target.closest('[data-gp-weight-cancel]')) {
        if (e.stopPropagation) e.stopPropagation();
        _closeWeightPicker(slotEl);
        return;
      }

      // Weight picker confirm → persist override and re-render (shared
      // commit also offers the one-time closet sync — user review: weight
      // overrides never promote to the closet).
      if (e.target.closest && e.target.closest('[data-gp-weight-confirm]')) {
        if (e.stopPropagation) e.stopPropagation();
        _weightConfirmOpen(slotEl);
        return;
      }

      // Weight picker backdrop click (outside the popover card)
      if (e.target.closest && e.target.closest('[data-gp-weight-overlay]') && !e.target.closest('.gp-weight-popover')) {
        _closeWeightPicker(slotEl);
        return;
      }

      // Pack Summary open (the 🎒 button in the progress row, and the card's
      // `Summary` shortcut — both through the one opener above).
      if (e.target.closest('[data-gp-summary]')) {
        _openSummaryModal(slotEl);
        return;
      }
      // Pack Summary close (✕ button or backdrop click)
      if (e.target.closest('[data-gp-summary-close]') || (e.target.classList && e.target.classList.contains('gp-summary-overlay'))) {
        _closeSummaryModal(slotEl);
        return;
      }

      // Review pack vs. closet (user review: drift checker runs passively —
      // this footer action shows the unified diff — weight changes, ghosts
      // now in the closet, lighter alternatives — in one place instead of 3
      // separate toasts). Runs the same check the passive toasts use.
      if (e.target.closest('[data-gp-review-drift]')) {
        var driftOv = _findDriftOverlay(slotEl);
        if (driftOv) {
          var driftBody = slotEl.querySelector ? slotEl.querySelector('[data-gp-drift-body]') : null;
          // The review states the checklist pair from the SAME seam the card
          // behind it uses (computed once at mount as `progress`), so the
          // pack-vs-closet panel has no count of its own.
          if (driftBody) driftBody.innerHTML = _buildDriftReviewHtml(gearPackCheckClosetDrift(), progress);
          // True viewport modal: teleport to <body> so the .at-card containing
          // block can't clip it (same pattern as the swap/summary dialogs).
          _gpDriftOvHome = driftOv.parentNode || null;
          try { if (driftOv.classList) driftOv.classList.add('gp-drift-overlay--modal'); } catch (_) {}
          if (typeof document !== 'undefined' && document.body && driftOv.parentNode !== document.body) {
            try { document.body.appendChild(driftOv); } catch (_) {}
          }
          driftOv.removeAttribute('hidden');
        }
        return;
      }
      // Review pack vs. closet close (✕ button or backdrop click)
      if (e.target.closest('[data-gp-drift-close]') || (e.target.classList && e.target.classList.contains('gp-drift-overlay'))) {
        var driftOv2 = _findDriftOverlay(slotEl);
        if (driftOv2) {
          driftOv2.setAttribute('hidden', '');
          try { if (driftOv2.classList) driftOv2.classList.remove('gp-drift-overlay--modal'); } catch (_) {}
          if (_gpDriftOvHome && driftOv2.parentNode !== _gpDriftOvHome) {
            try { _gpDriftOvHome.appendChild(driftOv2); } catch (_) {}
          }
        }
        return;
      }
      // Category filter tabs
      var catTab = e.target.closest('[data-gp-filter-cat]');
      if (catTab) {
        var targetCat = catTab.getAttribute('data-gp-filter-cat') || 'all';
        if (_mount) _mount.filter = targetCat;
        var allTabs = slotEl.querySelectorAll ? slotEl.querySelectorAll('.cat-tab') : [];
        for (var ti = 0; ti < allTabs.length; ti++) {
          if (allTabs[ti].getAttribute('data-gp-filter-cat') === targetCat) allTabs[ti].classList.add('active');
          else allTabs[ti].classList.remove('active');
        }
        var allGroups = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-group') : [];
        for (var gi = 0; gi < allGroups.length; gi++) {
          var grpCat = allGroups[gi].getAttribute('data-gp-cat') || '';
          if (targetCat === 'all' || grpCat === targetCat || _catKey(grpCat) === _catKey(targetCat)) {
            allGroups[gi].style.display = '';
          } else {
            allGroups[gi].style.display = 'none';
          }
        }
        // The plan's band is not a gear group — it carries no `data-gp-cat`, so
        // the loop above cannot show it and a plan filter would stare at an
        // empty list. One rule for all three cases: the plan pill shows the band
        // and nothing else, a gear category hides it, All shows everything.
        var planSecs = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-sub-plan]') : [];
        for (var psi = 0; psi < planSecs.length; psi++) {
          planSecs[psi].style.display = (targetCat === GEAR_PACK_PLAN_SECTION || targetCat === 'all') ? '' : 'none';
        }
        return;
      }

      // Clear all packed button
      if (e.target.closest('[data-gp-clear-all]')) {
        gearPackChecklistMutation('clear');
        _capturePackSnapshot();
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
        if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.toast.checklistCleared','↺ Checklist cleared'), _tGp('widget.gearpack.toast.allItemsUnmarked','All items unmarked.'));
        return;
      }

      // The `⋯` opens the mode popover (PR-GP-1). It is CARD-LOCAL and uses the
      // trigger's own open/close discipline, mirroring the row detail popover:
      // ESC closes and returns focus to the trigger, and an outside click
      // closes.
      // ── AUTOFILL BAR + SWITCHES ───────────────────────────────────────────
      // These sit beside the strategy menu, and they must be handled before the
      // outside-click dismissal for the same reason the radios are: the
      // switches live INSIDE the popover, so a click on one is never an outside
      // click.
      // THE APPLY SHEET'S TWO CTAS, and its cancel. One press adds that list;
      // the confirm the settings menu's rows use asks first when the pack already
      // holds ticks.
      // THE DEV PREVIEW IS NOT AN ACTION ON THE PACK (user request
      // 2026-12-02): it discloses the list the Apply row above writes. Handled
      // before the Apply row for the same reason the switches are — it lives
      // INSIDE the sheet, so its press must never be read as an outside click.
      var afDevBtn = e.target.closest('[data-gp-af-dev]');
      if (afDevBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var afDevMode = afDevBtn.getAttribute('data-gp-af-dev');
        var afDevList = (slotEl.querySelector && afDevMode)
          ? slotEl.querySelector('[data-gp-af-dev-list="' + afDevMode + '"]')
          : null;
        if (afDevList) {
          var afDevWasOpen = !afDevList.hidden;
          afDevList.hidden = afDevWasOpen;
          if (afDevBtn.setAttribute) afDevBtn.setAttribute('aria-expanded', afDevWasOpen ? 'false' : 'true');
        }
        return;
      }
      var afSheetApply = e.target.closest('[data-gp-af-apply]');
      if (afSheetApply) {
        if (e.stopPropagation) e.stopPropagation();
        var afSheetMode = afSheetApply.getAttribute('data-gp-af-apply');
        if ((afSheetMode === 'recommended' || afSheetMode === 'ultralight') && hasWeather) {
          try { _gpSetAutofillPref('mode', afSheetMode); } catch (_) {}
          _gpApplyStrategyConfirmed(slotEl, props, afSheetMode, afSheetApply);
        }
        return;
      }
      var afBar = e.target.closest('[data-gp-autofill]');
      if (afBar) {
        if (afBar.disabled) return;
        if (e.stopPropagation) e.stopPropagation();
        // THE CTA OPENS THE APPLY SHEET, IT DOES NOT APPLY (user request
        // 2026-12-01: "we only need 2 CTAs … and a cancel"). The press used to
        // apply a list outright outside Manual, which answered a question the
        // user had not been asked — the two lists and what each weighs ARE the
        // question, and the sheet is where it is put. One door in every mode.
        _toggleAfPop(slotEl);
        return;
      }
      // THE AUTOFILL SEGMENTED CONTROL (user request 2026-12-01: "we just need to
      // have a segmented control with off, recommendations and ultralight"). One
      // control, one answer: OFF disarms a new trip, the two lists arm it with
      // that list. Nothing is applied to THIS pack by this press — it is a
      // preference about the next one, which is why it is safe here.
      var afSegBtn = e.target.closest('[data-gp-autofill-seg]');
      if (afSegBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var afSegVal = afSegBtn.getAttribute('data-gp-autofill-seg');
        var afSegPrefs;
        if (afSegVal === 'off') {
          afSegPrefs = _gpSetAutofillPref('auto', false);
          // A list an earlier creation armed is disarmed with it: the control
          // governs every later spend, not just future creations.
          _gpAutofillOnCreate = '';
          _gpAutofillOnCreateTrip = '';
        } else if (afSegVal === 'recommended' || afSegVal === 'ultralight') {
          _gpSetAutofillPref('mode', afSegVal);
          afSegPrefs = _gpSetAutofillPref('auto', true);
        } else {
          return;
        }
        var afSegEls = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-autofill-seg]') : [];
        for (var afsi = 0; afsi < afSegEls.length; afsi++) {
          var afSegEl = afSegEls[afsi];
          if (!afSegEl || typeof afSegEl.getAttribute !== 'function') continue;
          var afSegOn = afSegEl.getAttribute('data-gp-autofill-seg') === afSegVal;
          afSegEl.setAttribute('aria-pressed', afSegOn ? 'true' : 'false');
          if (afSegEl.classList) {
            if (afSegOn) afSegEl.classList.add('is-active');
            else afSegEl.classList.remove('is-active');
          }
        }
        // The hint follows the pressed cell, so it always describes what a NEW
        // trip will do (the toast is about this press; the line is the standing
        // answer).
        try {
          var afHintEl = slotEl.querySelector ? slotEl.querySelector('[data-gp-strat-hint]') : null;
          if (afHintEl) afHintEl.textContent = afSegHint(afSegVal);
        } catch (_) { /* no live popover to update */ }
        if (window.globalShowToast) {
          window.globalShowToast(
            afSegPrefs.auto
              ? '\u2728 ' + _tGp('widget.gearpack.autofill.autoOnTitle', 'Autofill on trip creation')
              : '\u21BA ' + _tGp('widget.gearpack.autofill.autoOffTitle', 'Autofill off'),
            afSegPrefs.auto
              ? _tGpFormat('widget.gearpack.autofill.autoOnBody',
                'A new trip will start on the {mode} list \u2014 no need to choose it again.',
                { mode: afSegVal === 'ultralight'
                  ? _tGp('widget.gearpack.strategy.ultralight', 'Ultralight focus')
                  : _tGp('widget.gearpack.strategy.recommended', 'Normal recommendations') })
              : _tGp('widget.gearpack.autofill.autoOffBody',
                'A new trip waits for Autofill, as before.'));
        }
        return;
      }
      var afAdviceSw = e.target.closest('[data-gp-advice-show]');
      if (afAdviceSw) {
        if (e.stopPropagation) e.stopPropagation();
        var afShow = _gpSetAutofillPref('advice', !_gpAutofillPrefs().advice);
        afAdviceSw.setAttribute('aria-checked', afShow.advice ? 'true' : 'false');
        if (afAdviceSw.classList) {
          if (afShow.advice) afAdviceSw.classList.add('is-on');
          else afAdviceSw.classList.remove('is-on');
        }
        // The dock may be open right now in the Edit Pack modal, so the switch
        // is honoured immediately as well as on the next mount.
        var afDocks = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-em-advice]') : [];
        for (var afi = 0; afi < afDocks.length; afi++) {
          if (afDocks[afi]) afDocks[afi].hidden = !afShow.advice;
        }
        // …and the modal's dock is painted by the CONTROLLER, not by this slot,
        // so the class above finds nothing there. Asking it to repaint is what
        // makes the card appear (or go) on the press itself instead of on the
        // next time the popover is closed (user request 2026-12-13: "apply the
        // Pack advice card changes directly, do not wait until we close the
        // popover").
        try { _refreshEditModalForSlot(slotEl); } catch (_) {}
        return;
      }

      var stratTrigger = e.target.closest('[data-gp-strat-menu]');
      if (stratTrigger) {
        _toggleStrategyPop(slotEl);
        return;
      }

      var resetChecklistBtn = e.target.closest('[data-gp-reset-checklist]');
      if (resetChecklistBtn) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        // CLOSE FIRST. The press used to reset and only then dismiss, so a
        // failure inside the reset was both swallowed (the `try` had an empty
        // catch) and invisible: the menu stayed open over an unchanged list and
        // the button read as inert (user report 2026-11-30: "Restablecer
        // checklist doesn't work"). Dismissing first means the answer is always
        // visible, and the outcome is now stated instead of assumed.
        _closeStrategyPop(slotEl, false);
        var resetScope = (typeof gearPackIsSimulatorSurface === 'function' && gearPackIsSimulatorSurface()) ? 'simulator' : 'trip';
        // NOTHING IS READ OFF THE CARD BEFORE THE REPAINT. This press used to
        // collect every row the list was holding (drawn · checklist · published)
        // so it could record a per-row veto for each — see the veto note in
        // `doClearAll`. The plan's rows are the Hydration & Nutrition card's and
        // stay put (user instruction 2026-11-30: "leave alone as this is sync
        // with the hydration nutrition, only unpack it if reset but that is, do
        // not remove items here"), which `keepPlanRows` already states.
        var doClearAll = function () {
          var clearedOk = true;
          try { _resetTripPack(resetScope, { keepPlanRows: true }); } catch (_) { clearedOk = false; }
          // AN EMPTY LIST NEEDS THE MODE THAT HAS NO SUGGESTIONS (user report
          // 2026-11-30: "it is resetting and applying recommendations … we need
          // to remove them all (except hydration group)"). Emptying the
          // checklist was not enough: in Recommended/Ultralight the engine picks
          // again from the closet on the next paint — and a role the removed row
          // used to cover comes back as a NOT-IN-CLOSET row — so the list filled
          // itself in. Manual is the mode that means "my own list, no
          // suggestions"; the plan section is untouched (its mode is
          // `htfp_pack_mode`, a different key), and Autofill names a list to come
          // back to.
          try { _setGearMode('manual'); } catch (_) { /* the cleared list still stands */ }
          // …AND NO PER-ROW VETO IS WRITTEN. This press recorded every row it
          // emptied in `PACK_EXCLUDED_KEY`, turning ONE list decision into N
          // "never suggest this again" decisions — and they outlived the press:
          // the mode switch above is what keeps an empty list empty (manual draws
          // no suggestions), so the vetoes bought nothing here and silently
          // truncated the NEXT Recommended/Ultralight list. That is how an empty
          // closet drew four rows beside a sheet offering nineteen (user report
          // 2026-12-01: "the gear engine is not adding the right recommendations
          // … it adds just 4 items"). A row's own ✕ still records: that IS a
          // statement about one row.
          try { gearPackClearPackExclusions(); } catch (_) { /* the clear above still stands */ }
          // Repaint from the keys that were just emptied. A failed mount must not
          // leave the OLD ticks on screen while storage is empty — that mismatch
          // is what reads as "the press did nothing".
          try { mountGearPackWidget(slotEl, props); } catch (_) {
            try {
              if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function' && window.dispatchEvent) {
                window.dispatchEvent(new window.CustomEvent('td:gear-closet-changed'));
              }
            } catch (_e) {}
          }
          try { _refreshSideWidgets(); } catch (_) {}
          try { _refreshEditModalForSlot(slotEl); } catch (_) {}
          try {
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              if (clearedOk) {
                window.globalShowToast(_tGp('widget.gearpack.resetDone', 'Checklist emptied'),
                  _tGp('widget.gearpack.resetDoneMsg', 'Every gear row was removed \u2014 your plan rows stay, unpacked.'));
              } else {
                window.globalShowToast(_tGp('widget.gearpack.resetFailed', 'Could not remove the items'),
                  _tGp('widget.gearpack.resetFailedMsg', 'Reload the app and try again.'));
              }
            }
          } catch (_) {}
        };
        // IT ASKS FIRST (user request 2026-11-30: "don't say reset, we need to
        // remove all items in the gear checklist if pressing this button (with a
        // confirm dialog of course)"). Removing every row of a pack is not an
        // undo-on-toast action — the dialog states the consequence and the press
        // is the only thing that clears. No dialog helper (a test VM, a partial
        // boot) still clears: the press is the answer there, and the button's own
        // label states what it does.
        var clearTitle = _tGp('widget.gearpack.clearAllTitle', 'Remove every item?');
        var clearMsg = _tGp('widget.gearpack.clearAllMsg',
          'Every gear row leaves this checklist. Your Hydration & Nutrition plan rows stay \u2014 they sync with the plan, and this only unpacks them.');
        var clearConfirm = _tGp('widget.gearpack.clearAllConfirm', 'Clear all items');
        var clearCancel = _tGp('widget.gearpack.clearAllCancel', 'Keep my list');
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
            window.globalShowConfirmDialogV2({
              title: clearTitle,
              message: clearMsg,
              confirmLabel: clearConfirm,
              cancelLabel: clearCancel,
              danger: true,
              onConfirm: doClearAll,
              onCancel: function () {}
            });
            return;
          }
          if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
            window.globalShowConfirmDialog(clearTitle, clearMsg, clearConfirm, clearCancel, doClearAll);
            return;
          }
        } catch (_) { /* a dialog that cannot open must not be a dead press */ }
        doClearAll();
        return;
      }

      // A click inside the popover that is not one of the controls above is
      // still not an outside click — the header, the gap between radios.
      if (e.target.closest && e.target.closest('.gp-strat-pop')) return;

      // Outside click: closes it. Only now, with every control handled.
      // ONE outside-click owner for BOTH menus in this row: whichever is open is
      // dismissed, and the press does not fall through to the card's other
      // handlers. Closing both (rather than short-circuiting on the first) is
      // what keeps the apply sheet from surviving a click that dismissed the
      // settings menu beside it.
      var _gpClosedStrat = _closeStrategyPop(slotEl);
      var _gpClosedAf = _closeAfPop(slotEl);
      if (_gpClosedStrat || _gpClosedAf) return;

      // Weather shortcut actions: Enable Weather Plugin / Add API Key / Weather Settings
      var enableWxBtn = e.target.closest('[data-gp-action="enable-weather-plugin"]');
      if (enableWxBtn) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        try {
          if (typeof window !== 'undefined') {
            if (window.localStorage) window.localStorage.setItem('plugin_weather', 'true');
            if (window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
              window.globalAppEventBus.emit('plugin:toggled', { pluginId: 'weather', pluginIds: ['weather'] });
            }
            if (typeof window.globalOpenPreferencesModal === 'function') {
              window.globalOpenPreferencesModal('plugins');
            } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('preferences', { section: 'sec-plugins' });
            }
          }
        } catch (_) {}
        mountGearPackWidget(slotEl, props);
        return;
      }

      // Quick add item click (shared add-to-checklist helper). ＋ Add lands the
      // candidate UNPACKED (user request) — the user ticks it when it is
      // actually in the bag.
      var qaAddBtn = e.target.closest('[data-gp-qa-add]');
      if (qaAddBtn) {
        _addItemToPack(slotEl, props,
          qaAddBtn.getAttribute('data-gp-qa-add'),
          qaAddBtn.getAttribute('data-gp-qa-cat') || 'Essentials',
          Number(qaAddBtn.getAttribute('data-gp-qa-wt') || 100),
          allItems,
          qaAddBtn.getAttribute('data-gp-qa-sub') || '',
          { unpacked: true });
        return;
      }

      // Quick add no-match "add as new" (not-in-closet ghost)
      var qaAddGhostBtn = e.target.closest('[data-gp-qa-add-ghost]');
      if (qaAddGhostBtn) {
        // The ghost lands in the context pill's category + subcategory (the
        // destination picked from a sub-chip or group ✚) instead of 'Other' —
        // closet items keep their OWN category/subcategory (priority).
        var qaPillCtx = _qaPill || null;
        _addGhostItemToPack(slotEl, props,
          qaAddGhostBtn.getAttribute('data-gp-qa-add-ghost'),
          (qaPillCtx && qaPillCtx.cat) || 'Other', 0, allItems,
          (qaPillCtx && qaPillCtx.sub) || '');
        return;
      }

      // Quick add swap click → SWAP NOW (user request 2026-12-10: "it should
      // swap directly without showing the swap dialog"). The row already names
      // both halves — the row it replaces and the candidate the user picked — so
      // opening the Gear Picker only asked the same question a second time. The
      // edit is the picker's own transition (`_swapPackRow`), so the checklist,
      // the ghost/worn state and the toast cannot differ between the two paths.
      var qaSwapBtn = e.target.closest('[data-gp-qa-swap]');
      if (qaSwapBtn) {
        var oldItemName = qaSwapBtn.getAttribute('data-gp-qa-swap');
        var newItemName = qaSwapBtn.getAttribute('data-gp-qa-swap-new');
        var newCat = qaSwapBtn.getAttribute('data-gp-qa-cat') || 'Essentials';
        var newWt = Number(qaSwapBtn.getAttribute('data-gp-qa-wt') || 0);
        if (!newItemName) return;
        var oldItem = _findFilteredItem(oldItemName, filtered)
          || { name: oldItemName, _name: oldItemName, category: newCat, weight: 0 };
        // The CLOSET row is the candidate when there is one: its own category and
        // weight are what the row will carry, exactly as the picker would use.
        var candidateQ = null;
        try {
          var closetQ = _getAllClosetItems();
          for (var qsi = 0; qsi < closetQ.length; qsi++) {
            if ((closetQ[qsi].name || closetQ[qsi].item || '') === newItemName) { candidateQ = closetQ[qsi]; break; }
          }
        } catch (_) {}
        var qaSwapWt = Number(candidateQ && candidateQ.weight) || newWt;
        var qaSwapCat = (candidateQ && candidateQ.category) || newCat;
        // The search has done its job — close it as the row is replaced, so the
        // pack shows the swap instead of a dropdown listing what is now gone.
        try {
          var qaInpSwap = slotEl.querySelector('.gp-qa-input');
          var qaResSwap = slotEl.querySelector('.gp-qa-results');
          var qaClrSwap = slotEl.querySelector('.gp-qa-clear');
          if (typeof _dismissGearSearch === 'function') _dismissGearSearch(qaInpSwap, qaResSwap, qaClrSwap);
        } catch (_) { /* the re-mount below repaints the bar anyway */ }
        _swapPackRow(slotEl, props, oldItem, newItemName, qaSwapCat, qaSwapWt, allItems, false);
        return;
      }

      // THE RULES OPEN THE SHELL'S DIALOG (user request: "show this in a
      // dialog"). The card hands the shared modal the markup it built into its
      // <template> and keeps no open state: `globalShowSharedModal` owns the
      // backdrop, the ✕, Escape, the focus trap and the return to this `?`, so
      // the rules get the app's real dialog semantics instead of a floating div.
      var wxOpenBtn = e.target.closest ? e.target.closest('[data-gp-wx-open]') : null;
      if (wxOpenBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var wxScope = wxOpenBtn.closest ? wxOpenBtn.closest('.gp-pack-context') : null;
        var wxTpl = (wxScope && wxScope.querySelector) ? wxScope.querySelector('[data-gp-wx-template]') : null;
        var wxBodyHtml = wxTpl ? wxTpl.innerHTML : '';
        var wxTitle = wxOpenBtn.getAttribute ? (wxOpenBtn.getAttribute('aria-label') || '') : '';
        if (wxBodyHtml && typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
          try {
            window.globalShowSharedModal({
              id: 'gp-wx-rules',
              title: wxTitle,
              localMount: true,
              bodyHtml: wxBodyHtml
            });
          } catch (_) { /* the modal helper is the shell's; a failure must not eat the click */ }
        }
        return;
      }

      // View summary button
      if (e.target.closest('[data-gp-action="view-summary"]')) {
        mountGearPackWidget(slotEl, Object.assign({}, props, { mode: 'summary' }));
        return;
      }

      // (Detail popover ✕ close is handled further down with the other
      // detail-pop branches: it must ALSO drop the row's .popover-open class
      // — hidden alone can't hide the pop, because the row-open rule uses
      // display:block !important which overrides the hidden attribute.)

      // Trip-fit toggle (data-gp-qa-rel) — flip relevance, persist, repaint
      // the control + re-run the open search so the new filter applies now.
      if (e.target.closest('[data-gp-qa-rel]')) {
        if (e.stopPropagation) e.stopPropagation();
        _qaRelevanceOn = !_qaRelevanceOn;
        try {
          if (window.localStorage) window.localStorage.setItem(GP_QA_RELEVANCE_KEY, _qaRelevanceOn ? '1' : '0');
        } catch (_) {}
        _renderQaRel();
        var relInp = slotEl.querySelector('.gp-qa-input');
        if (typeof renderQaResults === 'function') renderQaResults(relInp ? relInp.value : '');
        return;
      }

      // Context pill ✕ (data-gp-qa-pill-clear) → drop the category/sub pill
      // AND the prefilled term, restoring the pristine unfiltered search.
      if (e.target.closest('[data-gp-qa-pill-clear]')) {
        _qaPill = null;
        _renderQaPill();
        var pillInp = slotEl.querySelector('.gp-qa-input');
        if (pillInp) {
          pillInp.value = '';
          if (pillInp.focus) pillInp.focus();
          if (typeof renderQaResults === 'function') renderQaResults('');
        }
        return;
      }

      // Quick-add CLOSE (the right-justified ✕): end the search. The embedded
      // clear empties the field but keeps focus in it, so the dropdown is one
      // click away from returning; this one hides the results, drops the query
      // and blurs, which also releases the CSS that shows the button. Also clear
      // any active category pill so the search resets fully.
      if (e.target.closest('[data-gp-qa-close]')) {
        _qaPill = null;
        _renderQaPill();
        _dismissGearSearch(
          slotEl.querySelector('.gp-qa-input'),
          slotEl.querySelector('.gp-qa-results'),
          slotEl.querySelector('.gp-qa-clear'));
        return;
      }

      // Quick add clear button
      if (e.target.closest('.gp-qa-clear')) {
        var qaInp = slotEl.querySelector('.gp-qa-input');
        if (qaInp) {
          qaInp.value = '';
          var resBox = slotEl.querySelector('.gp-qa-results');
          if (resBox) resBox.hidden = true;
          var clrBtn = slotEl.querySelector('.gp-qa-clear');
          if (clrBtn) clrBtn.hidden = true;
          qaInp.focus();
        }
        return;
      }

      /** The plan row for a name, for the ONE place that needs the item's own
       *  `weightType` as a DEFAULT (the pill cycle). Read from the pack's own
       *  item list, not from `window.lastApiResult` \u2014 that is the trip RESULT,
       *  which is re-fetched, so writing the chosen Counts-As there was writing
       *  to a value the next render replaces. Returns null when there is no
       *  matching row, and `_countsAs` then falls back to the stored Counts-As,
       *  which is the honest answer for a row outside this trip's plan. */
      function _planItemNamed(name, items) {
        try {
          var list = items || [];
          for (var i = 0; i < list.length; i++) {
            var it = list[i];
            if (it && _normGearName(it.name || it.item || it._name || '') === _normGearName(name)) return it;
          }
        } catch (_) { /* no plan \u2014 fall back to the stored Counts-As */ }
        return null;
      }

  /** The RECOMMENDATION row a pill names, plus its closet match. One
       *  lookup for the three things a row's Counts-As needs (the row, the owned
       *  item behind it, and so whether a heuristic may apply), so the pill cycle
       *  and the pack-time capture cannot walk the list differently. `name` may
       *  be either the recommendation's own name or the OWNED name a matched
       *  row's pill carries — `data-gp-worn` is the owned name in that
       *  case, so matching on the recommendation's name alone would miss it. */
      function _recRow(name) {
        var rows = _currentMissing || [];
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r) continue;
          var rn = r._name || r.name || r.item;
          var match = r._closetMatch || null;
          var mn = match && (match.name || match.item);
          if (_normGearName(rn || '') === _normGearName(name || '')
            || (mn && _normGearName(mn) === _normGearName(name || ''))) {
            return { row: r, match: match };
          }
        }
        return null;
      }

  // Counts-as cycle (user request): Carry → Worn → Consumed, mirroring
      // the pill labels. ONE writer (`_setCountsAs`) persists the choice to the
      // pack's own Counts-As map; the Weight/Category side widgets re-mount via
      // _refreshSideWidgets and read the same resolver, so they cannot
      // disagree with the pill.
      // Simple mode (data-gp-worn-simple — unowned recommendation rows):
      // toggles Worn ↔ Carry only, since there is no real closet item to
      // carry a consumable weightType.
      var wornBtn = e.target.closest('[data-gp-worn]');
      if (wornBtn) {
        e.stopPropagation();
        var wName = wornBtn.getAttribute('data-gp-worn');
        // Derived AUTO rows are fixed Consumed — the Counts-As cycle must not
        // persist a type change on a computed row.
        if (wName && _derivedHydrationNames[wName]) {
          mountGearPackWidget(slotEl, props);
          return;
        }
        if (wName) {
          /* ONE reader and ONE writer. This used to read the type by hand (the
             worn map, then `window.lastApiResult.totalList[].weightType`) and
             write it back to BOTH — which meant "Consumed" was persisted to a
             RESULT, not to storage: it was gone on the next render, and every
             surface that decided base weight re-read the item's own
             `weightType` and disagreed with the pill (user report: "as soon as
             I pack it. then it changes the type to 'carried'"). `_countsAs` and
             `_setCountsAs` are the only spellings of this decision now. */
          /* `_rowCountsAs`, NOT `_countsAs`: an unowned recommendation row
             has no closet item to carry a `weightType`, so its Worn comes from
             the layer heuristic — and the heuristic lived in the
             RENDERER alone. The pill therefore read `carry` for a row it was
             painting Worn, so the first click stored `worn` (no visible change)
             and the row needed two clicks to leave Worn. Same defect, opposite
             end: the row and the control that edits it disagreed about what the
             row currently was. */
          var wRow = _recRow(wName);
          var curType = _rowCountsAs(wName, _planItemNamed(wName, allItems), {
            hasClosetMatch: !!(wRow && wRow.match),
            layerCls: wRow && wRow.row && wRow.row._layer && wRow.row._layer.cls
          });
          // Simple mode (an unowned recommendation) cycles the two roles that
          // make sense for it. It USED to be a hard Worn ↔ Carry pair, on the
          // stated ground that "there is no real closet item to carry a
          // consumable weightType" — which stopped being true when the ghost
          // payload began carrying the Counts-As (§9.1j). Left as it was, the new
          // Consumable default would have been a TRAP: a row the engine says is
          // food, reading Consumable, with no single click able to change it.
          //
          // A consumed row therefore cycles Consumed ↔ Carried, and everything
          // else keeps the worn/carry pair. Worn is deliberately NOT offered for
          // food: it is not a state a meal has.
          var nextType;
          if (wornBtn.getAttribute('data-gp-worn-simple') === '1') {
            nextType = _isConsumedLayer(wName)
              ? (curType === 'consumable' ? 'carry' : 'consumable')
              : (curType === 'worn' ? 'carry' : 'worn');
          } else {
            nextType = (curType === 'carry' ? 'worn' : (curType === 'worn' ? 'consumable' : 'carry'));
          }
          _setCountsAs(wName, nextType);
          mountGearPackWidget(slotEl, props);
          _refreshSideWidgets();
        }
        return;
      }

      // Accordion header toggle. The ✚ add-icon (data-gp-focus-qa) lives
      // INSIDE the group header, so exclude it here — otherwise clicking ✚
      // would collapse the group before the focus handler below runs.
      // The plan section's OWN Pack all / Unpack all (user report 2026-11-22:
      // "pack all don't pack this section"). The plan's rows render outside
      // every gear group, so a group's Pack all cannot reach them and no group
      // header owns them. This writes the rows the section DRAWS, through the
      // same per-name write the checkboxes use — `packAll` for the pack
      // direction, `set ... packed:false` for the unpack one (a toggle would
      // invert whatever a row already held).
              var planPackBtn = e.target.closest('[data-gp-plan-pack]');
      var planUnpackBtn = planPackBtn ? null : e.target.closest('[data-gp-plan-unpack]');
      // The plan band is a read-only mirror and renders no control, so this
      // path has nothing to read (user request 2026-12-12).
      var planSecCb = null;
      if (planPackBtn || planUnpackBtn) {
        // The section's subject, from the same sources the render draws it
        // from: the plan's derived rows (the hydration engine's names) and the
        // meals the planner wrote into this checklist. NOT the whole Pack All
        // target — that one includes gear, and a section button must never
        // pack anything outside the section it sits on.
        var planNames = [];
        var planDerived = [];
        var addPlanName = function (n, derived) {
          var nm = String(n || '');
          if (!nm || planNames.indexOf(nm) !== -1) return;
          planNames.push(nm);
          if (derived) planDerived.push(nm);
        };
        try {
          var planState = _getPackedState() || {};
          for (var psk in planState) {
            if (!Object.prototype.hasOwnProperty.call(planState, psk)) continue;
            if (gearPackIsPlanRow(psk)) addPlanName(psk, gearPackIsHydrationPlanName(psk) === true);
            else if (gearPackIsHydrationPlanName(psk) === true) addPlanName(psk, true);
          }
        } catch (_) { /* the derived list below is still a valid subject */ }
        // …AND the placeholders that are the only record of a row the plan
        // packed: a meal is not in the closet, so its ghost IS the row. The
        // band draws those rows, so the button must reach them — an Unpack all
        // that skipped a row the section lists leaves the control half true.
        try {
          var planGhosts = _getGhostPacked() || {};
          for (var pgn in planGhosts) {
            if (!Object.prototype.hasOwnProperty.call(planGhosts, pgn)) continue;
            var pgEntry = planGhosts[pgn];
            if (pgEntry && pgEntry.src === 'plan') addPlanName(pgn, false);
          }
        } catch (_) { /* the plan's own storage answer stands */ }
        try {
          for (var pmn in _planMealNames) {
            if (Object.prototype.hasOwnProperty.call(_planMealNames, pmn) && _planMealNames[pmn]) addPlanName(pmn, false);
          }
        } catch (_) { /* no planner names */ }
        try {
          var planRowsNow = _gpHydRows() || [];
          for (var prn = 0; prn < planRowsNow.length; prn++) {
            if (planRowsNow[prn] && planRowsNow[prn].name) addPlanName(planRowsNow[prn].name, true);
          }
        } catch (_) { /* the plan's own storage answer stands */ }
        // …and the plan's picked meals this paint DERIVED (they may not be on the
        // checklist yet — the pack states them before the planner's sync has
        // run). Their facts are registered with the rows, so Pack all writes the
        // same grams/filing/glyph the row's own tick does.
        try {
          for (var _pmk in _planMealNames) {
            if (!Object.prototype.hasOwnProperty.call(_planMealNames, _pmk) || !_planMealNames[_pmk]) continue;
            var _pmFact = _planMealFacts[_pmk];
            addPlanName((_pmFact && _pmFact.name) || _pmk, false);
          }
        } catch (_) { /* the checklist answer still packs what it names */ }
        // …AND THE SPELLINGS THE SECTION DRAWS (user report 2026-11-29: "I used
        // pack all but the last row here wasn't packed" — the electrolytes row
        // on screen read x3 while the engine's row read x2). Every source above
        // names the PLAN's rows, but the row on screen may wear a spelling the
        // plan does not: the planner's stepped amount (`packAdjustedRows`), or
        // the spelling the row was packed with. Pack all then wrote the engine's
        // name, the drawn row asked for its own, and the section stayed
        // half-ticked through a button that had done exactly what it was told.
        // The section is the subject, so ASK THE SECTION: the rows it draws by
        // the identity `data-gp-item` carries are the rows this press packs.
        try {
          var planSecEl = e.target.closest('[data-gp-sub-plan]');
          if (planSecEl && typeof planSecEl.querySelectorAll === 'function') {
            var drawnEls = planSecEl.querySelectorAll('[data-gp-item]');
            for (var drn = 0; drn < drawnEls.length; drn++) {
              var drawnEl = drawnEls[drn];
              if (!drawnEl || typeof drawnEl.getAttribute !== 'function') continue;
              var drawnNm = String(drawnEl.getAttribute('data-gp-item') || '');
              if (!drawnNm) continue;
              // A MIRRORED SCENARIO ROW IS NOT PACKED BY THIS PRESS. The band
              // shows the plan the card shows, but a row read from the
              // simulator's bucket is a what-if: writing it here would put a
              // simulation in the bag (AGENTS.md §8).
              if (typeof drawnEl.hasAttribute === 'function' && drawnEl.hasAttribute('data-gp-plan-sim')) continue;
              // A derived row's Counts-As is a fact about the row (~the hydration
              // engine's water/electrolyte/pet rows), so the drawn element says
              // so; a bulk write that guessed would file it as Carry.
              var drawnDerived = typeof drawnEl.hasAttribute === 'function'
                && drawnEl.hasAttribute('data-gp-derived-hydration');
              addPlanName(drawnNm, drawnDerived);
            }
          }
        } catch (_) { /* the derivation above is still a valid subject */ }
        if (!planNames.length) return;
        _capturePackSnapshot();
        // PAINT THE PRESS IN THIS FRAME (user report 2026-12-11: "it takes like
        // 2-3 seconds to pack"). The write is instant, but the card is re-mounted
        // right after it, and until that finishes the band the user just pressed
        // showed the OLD state — the press read as a 2-3 second job. The band's
        // rows and its own checkbox ARE the visible answer, so they flip now;
        // the re-mount below stays the authority and repaints every counter.
        var _secPackedNow = !planUnpackBtn;
        try {
          var _secBandEl = (planSecCb && planSecCb.closest) ? planSecCb.closest('[data-gp-sub-plan]') : null;
          if (_secBandEl && _secBandEl.querySelectorAll) {
            var _secBandRows = _secBandEl.querySelectorAll('[data-gp-item]');
            for (var _sbr = 0; _sbr < _secBandRows.length; _sbr++) {
              var _sbrEl = _secBandRows[_sbr];
              // A shared-water note (cooking / pet) is a mirror of the carry,
              // not a row of its own: it is never struck either way.
              if (!_sbrEl || !_sbrEl.classList || _sbrEl.classList.contains('gp-item--share')) continue;
              _sbrEl.classList.toggle('gp-checked', _secPackedNow);
            }
          }
          if (planSecCb && planSecCb.setAttribute) {
            planSecCb.setAttribute('aria-checked', _secPackedNow ? 'true' : 'false');
            if (planSecCb.classList) planSecCb.classList.toggle('gp-checked', _secPackedNow);
          }
        } catch (_) { /* the re-mount still states the press */ }
        // ONE STORAGE WRITE, ONE ANNOUNCEMENT (user report 2026-12-11: "packing
        // and unpacking takes too long"). Each mutation used to persist, invalidate
        // the confirmation, re-hydrate the AT chrome and fire two change signals —
        // and every signal re-rendered this card. Six rows meant six of those
        // before the caller's own re-mount. The batch collapses them.
        try {
          gearPackChecklistBatch(function () {
            if (planUnpackBtn) {
              for (var pui = 0; pui < planNames.length; pui++) {
                try { gearPackChecklistMutation('set', { name: planNames[pui], packed: false }); } catch (_) { /* one row cannot block the rest */ }
              }
            } else {
              try { _gpRunPackAll(planNames, { derivedNames: planDerived, planNames: _planMealNames }); } catch (_) { /* the pack owns the write */ }
            }
            // ONE KEY STATES THE SECTION (user instruction 2026-12-11: "the
            // hydratation and nutrition section is the whole ROW the whole thing
            // is counted as 1 … the subrows … informative purposes only"). The
            // rows above are the MIRROR the band draws; this key is the pack's
            // answer, and it is what the band, the counters and the confirmation
            // read (`gearPackPlanSectionPacked`). Written LAST, inside the same
            // batch, so the section can never disagree with its own press.
            try { gearPackSetPlanSectionPacked(!planUnpackBtn); }
            catch (_) { /* the rows above still state the press */ }
          });
        } catch (_) { /* a failed batch still leaves the rows the loop reached */ }
        // THE RE-MOUNT WAITS FOR THE FRAME (same report). It is the authority —
        // it repaints the counters, the group heads and the trip gate from what
        // was actually written — but it is also the expensive half, and running
        // it before the browser has painted the tick above is what made the
        // press feel slow. One remount per frame, no matter how many presses
        // land in it.
        var _secRemount = function () {
          _gpSecRemountQueued = false;
          try { mountGearPackWidget(slotEl, props); } catch (_) {}
          try { _refreshSideWidgets(); } catch (_) {}
        };
        if (_gpSecRemountQueued) {
          // A remount is already scheduled; it reads the state as it is by then.
          return;
        }
        _gpSecRemountQueued = true;
        try {
          // No rAF (a test host, an old shell) re-mounts at once: the paint
          // above has already happened, and a host that cannot schedule a frame
          // must not be left with a card stating the old counters.
          if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(_secRemount);
          } else {
            _secRemount();
          }
        } catch (_) { _secRemount(); }
        return;
      }

      var headerToggle = e.target.closest('[data-gp-toggle]');
      if (headerToggle && !e.target.closest('[data-gp-pack-cat]') && !e.target.closest('[data-gp-focus-qa]')) {
        var groupEl = headerToggle.closest('.gp-group');
        if (groupEl) {
          groupEl.classList.toggle('gp-collapsed');
          var chev = groupEl.querySelector('.gp-chevron');
          if (chev) {
            var collapsedNow = groupEl.classList.contains('gp-collapsed');
            chev.classList.toggle('gp-chev-open', !collapsedNow);
            // The disclosure state goes to the button that owns it, so a screen
            // reader hears "collapsed" instead of silence.
            if (chev.setAttribute) chev.setAttribute('aria-expanded', collapsedNow ? 'false' : 'true');
          }
        }
        return;
      }

      // Checkbox toggle (standard items use data-gp-cb; missing-item
      // checkboxes use data-gp-cb-pack — both toggle pack state). Regular item
      // rows carry data-gp-item; missing/recommendation rows carry data-gp-missing.
      var cb = e.target.closest('[data-gp-cb]');
      var recCb = cb ? null : e.target.closest('[data-gp-cb-pack]');
      if (cb || recCb) {
        var itemEl = (cb || recCb).closest('[data-gp-item]');
        // Missing/recommendation rows use data-gp-missing instead of data-gp-item
        if (!itemEl) itemEl = (cb || recCb).closest('[data-gp-missing]');
        if (!itemEl) return;
        // `data-gp-key` is the row's stated CHECKLIST KEY — the matched owned
        // item's name on a recommendation row. `data-gp-item` / `data-gp-missing`
        // stay the row IDENTITY the lookup below needs; packing by identity
        // instead of by key wrote the recommendation's name while the row
        // displayed the owned item's.
        var rowRawName = itemEl.getAttribute('data-gp-item') || itemEl.getAttribute('data-gp-missing');
        var itemName = itemEl.getAttribute('data-gp-key') || rowRawName;
        if (!itemName) return;
        // A recommendation row with a CLOSET MATCH (the user owns a suitable
        // item) must pack the REAL owned item's name, not the recommendation
        // name: the mount-time promotion (packed[match.name] → the row moves
        // into the real checked list) and the pack count both key on the
        // owned name, and ghosting under the rec name would pack a phantom
        // (audit fix: the "Pack adidas t shirt blue" checkbox packed a
        // 'Merino Base Layer' ghost instead of the owned t-shirt).
        // The one resolver (see _resolvePackNameForRow): a recommendation row
        // with a closet match packs the OWNED name, not the recommendation's.
        // The match object is still needed here for the tier/layer fields, so
        // this walk stays — but it no longer decides the NAME, which is what the
        // footer's counts are derived from.
        var matchItem = null;
        var matchIsCloset = false;
        if (!cb && itemEl.getAttribute('data-gp-missing')) {
          for (var _rci = 0; _rci < _currentMissing.length; _rci++) {
            if (_currentMissing[_rci] && _currentMissing[_rci]._name === rowRawName) {
              matchItem = _currentMissing[_rci];
              matchIsCloset = !!(matchItem._closetMatch);
              if (matchIsCloset) itemName = _resolvePackNameForRow(_currentMissing, rowRawName);
              break;
            }
          }
        }
        // Derived hydration rows (Water/Food/Electrolytes) are user-toggleable
        // like every other row — the amounts are plan-calculated, but packing
        // is the user's choice, so they fall through to the normal persist
        // path (nothing is auto-packed).
        var inCloset = matchIsCloset;
        if (!inCloset) {
          var ownedChecklistItems = _getOwnedClosetItems();
          for (var ownI = 0; ownI < ownedChecklistItems.length; ownI++) {
            var ownedName = ownedChecklistItems[ownI] && (ownedChecklistItems[ownI].name || ownedChecklistItems[ownI].item);
            if (ownedName && _normGearName(ownedName) === _normGearName(itemName)) { inCloset = true; break; }
          }
        }
        var _planFacts = null;
        try { _planFacts = _planMealFacts[_normGearName(itemName)] || null; } catch (_) { _planFacts = null; }
        // A DERIVED ROW STATES ITS CHECKLIST KEY (user request 2026-12-10:
        // "allow me to pack this" — the Water Carry row drew `aria-checked="false"`
        // under every press because the tick was written under the CAPTION while
        // the checklist, the "n of m packed" count and the row's own
        // `data-sync-id` all speak `hyd:water`: one press, two answers, and the
        // row never stayed ticked). The row already carries the key it is read
        // by; the press hands that same key to the one writer.
        var rowSyncKey = (typeof itemEl.getAttribute === 'function')
          ? String(itemEl.getAttribute('data-sync-id') || '') : '';
        var toggleOpts = {
          name: itemName,
          syncKey: rowSyncKey || undefined,
          item: matchItem,
          missing: !!recCb,
          inCloset: inCloset,
          // The RESOLVED category, but only when the row STATES one. The
          // fallback was reached by every NOT-IN-CLOSET recommendation (the row
          // is engine-derived and has no closet record to inherit a category
          // from), and a bare seed with no subcategory beside it cannot be
          // reclassified — so the ghost was stored under Clothing whatever the
          // item actually was. `undefined` is an honest answer here; the ghost
          // builder re-derives from the row and its layer.
          category: (matchItem && _statedCategory(matchItem)) || undefined,
          layer: matchItem && matchItem._layer && matchItem._layer.cls,
          // A DERIVED plan meal states its facts here (it is not in the closet and
          // has no match object): without them the packed placeholder weighed 0 g
          // and was filed under Essentials instead of Cook & Hydration > Food.
          weight: _planFacts ? _planFacts.weight : undefined,
          // The row's OWN stated subcategory when it has one (a kit
          // recommendation filed through the taxonomy carries it), so the ghost
          // is stored in the same sub the row displays instead of losing it and
          // having the packed row re-file itself by layer (user report
          // 2026-11-28: "it changes to essentials category when packing").
          sub: _planFacts ? _planFacts.sub
            : ((matchItem && matchItem.subcategory)
              ? String(String(matchItem.subcategory).split(';')[0]).split('>').pop().trim() || undefined
              : undefined),
          servings: _planFacts ? _planFacts.qty : undefined,
          icon: _planFacts ? _planFacts.icon : undefined,
          must: matchItem && matchItem._must === true,
          // The recommendation's own tier travels with the ghost so a packed
          // suggestion keeps its RECOMMENDED badge (not just its identity).
          // `rec` can only say "optional", so the PICK's own word rides beside
          // it — without that, packing an engine pick stored neither flag and
          // the ✨ disappeared on the next render (user report 2026-11-28).
          rec: !!(matchItem && matchItem._badge === _tierWord('OPTIONAL') && matchItem._must !== true),
          tier: (matchItem && matchItem._badge) || undefined,
          // The plan that added this row, when the panel did (see
          // `_planMealNames`). Carried onto the ghost so the row names its
          // author instead of only the closet gap.
          src: _planMealNames[_normGearName(itemName)] ? 'plan' : undefined,
          // The Counts-As the row was PAINTING with, captured at the moment it
          // becomes a ghost. Without it the pack records
          // `_countsAs(name, item)`, which for an unowned recommendation
          // answers `carry` even while the row reads Worn — so packing an
          // item silently changed its type (user report: "as soon as I pack an
          // item that it is 'worn' it becomes carried"). A ghost payload
          // cannot rebuild the layer heuristic, so the default has to be
          // materialised here or lost.
          countsAs: _rowCountsAs(itemName, matchItem, {
            hasClosetMatch: matchIsCloset,
            layerCls: matchItem && matchItem._layer && matchItem._layer.cls
          })
        };
        // …and a DERIVED plan meal fills the filing the match object would
        // otherwise supply. Kept off the literal above so the row checkbox
        // still forwards a STATED category and never a classification fallback.
        if (_planFacts) {
          toggleOpts.category = _planFacts.category;
          toggleOpts.weight = _planFacts.weight;
          toggleOpts.sub = _planFacts.sub;
          toggleOpts.servings = _planFacts.qty;
          toggleOpts.icon = _planFacts.icon;
        }
        var toggleResult = gearPackChecklistMutation('toggle', toggleOpts);
        // A pack ACTIONS answers with a tick: only when the row ENDED packed —
        // an un-tick is not a pack, and the sound would be a lie.
        if (toggleResult && toggleResult.checklist &&
            toggleResult.checklist[_checklistKeyFor(toggleResult.checklist, itemName)] === true) {
          _gpPlaySound('click');
        }
        if (recCb && toggleResult.checklist[_checklistKeyFor(toggleResult.checklist, itemName)] === true && !matchIsCloset) {
          if (window.globalShowToast) {
            var ghostInfo = toggleResult.ghosts[itemName] || {};
            window.globalShowToast(_tGp('widget.gearpack.toast.packedNotInCloset','⚠ Packed — not in your closet'), {
              message: _tGp('widget.gearpack.toast.packedNotInClosetBody','{name} isn’t in your gear closet ({weight}). Add it there to track it properly.').replace('{name}', String(itemName || '')).replace('{weight}', _fmtWt(ghostInfo.wt || 0)),
              variant: 'warn'
            });
          }
        }
        // Re-render
        mountGearPackWidget(slotEl, props);
        // Refresh side widgets
        _refreshSideWidgets();
        return;
      }

      // Pack-all / Unpack-all button — ONLY the group-header button
      // (.gp-pack-btn). The missing/owned-match rows ALSO carry
      // data-gp-pack-cat (rowPackAttr, used by the group query to count
      // missing items per category); exclude them here so clicking a row
      // doesn't trigger the whole-group pack. The button LABEL toggles
      // between "Pack all" and "Unpack all" (item 31): when every row in the
      // category is already packed, clicking it must UNPACK the category,
      // not no-op by repacking everything.
      var packCatBtn = e.target.closest('.gp-pack-btn[data-gp-pack-cat]');
      if (packCatBtn) {
        var packCat = packCatBtn.getAttribute('data-gp-pack-cat');          if (packCat) {
          // The category's RECOMMENDATION rows are part of the same subject: the
          // group header counts them ("N left"), so Pack all must cover them or
          // the counter it sits beside can never reach zero (user report: the
          // recommended rows "aren't automatically packed"). Each one then packs
          // through the same transition as its own checkbox — the closet match
          // for an owned row, a ghost placeholder otherwise.
          var packCatRecs = [];
          for (var pcr = 0; pcr < (missingItems || []).length; pcr++) {
            var pcrRow = missingItems[pcr];
            if (!pcrRow) continue;
            if ((pcrRow._displayCategory || _catOfItem(pcrRow)) !== packCat) continue;
            packCatRecs.push(pcrRow);
          }
          // PACK WHAT THE GROUP SHOWS, AND NOTHING ELSE (user report
          // 2026-11-30: "pack all should pack ONLY the items added in this
          // group. in this case 2 items"). This used the category's whole
          // pool — every trip/closet row filed under the category, including
          // rows this group is not drawing — so a header reading "2 left"
          // beside two rows could write a dozen entries into the checklist.
          // The button sits in a header that counts RENDERED rows, so its
          // subject is those rows; `categorized[packCat]` is exactly them, and
          // the recommendation/missing rows the header also counts are
          // `packCatRecs`.
          // …and the PLAN's rows are not this group's either: Water Carry and
          // the tabs are drawn in the plan band (its own "Pack all",
          // `data-gp-plan-pack`), so a category press that swept them up packed
          // rows the reader never saw under this header. `categorized` still
          // holds them (the band reads from it), hence the filter.
          var _packCatShown = (categorized[packCat] || []).filter(function (pcs) {
            return pcs && !pcs._derivedHydration && pcs._planSource !== true;
          });
          var categoryResult = gearPackChecklistMutation('category', {
            items: _packCatShown,
            recs: packCatRecs,
            category: packCat
          });
          var pAnyUnpacked = categoryResult.anyUnpacked;
          _capturePackSnapshot();
          mountGearPackWidget(slotEl, props);
          _refreshSideWidgets();
          if (window.globalShowToast) {
            window.globalShowToast(pAnyUnpacked ? '\u2713 Category packed' : '\uD83D\uDD04 Category unpacked',
              pAnyUnpacked ? 'All ' + _catLabel(packCat) + ' items marked packed.' : 'All ' + _catLabel(packCat) + ' items unmarked.');
          }
        }
        return;
      }

      // Pack single IN-CLOSET recommended item: updates checklist AND
      // totalList (if present), exactly like the missing-row Pack CTA.
      var packBtn = e.target.closest('[data-gp-pack]');
      if (packBtn) {
        _addItemToPack(slotEl, props,
          packBtn.getAttribute('data-gp-pack'),
          packBtn.getAttribute('data-gp-pack-cat') || 'Essentials',
          Number(packBtn.getAttribute('data-gp-pack-wt') || 100),
          allItems);
        return;
      }

      // Swap a MISSING recommended item with a closet alternative. Must run
      // before the open-gear-closet branch: the swap button lives inside the
      // missing row whose container also carries data-gp-action.
      var missSwapBtn = e.target.closest('[data-gp-missing-swap]');
      if (missSwapBtn) {
        var msName = missSwapBtn.getAttribute('data-gp-missing-swap') || '';
        var msItem = _resolveSwapSource(msName, filtered, missingItems);
        // Enrich unmatched missing recommendations so the swap drawer shows
        // translated name, estimated weight, and subcategory instead of raw
        // internal data.
        if (msItem && !msItem._closetMatch && (msItem._reason || msItem._layer)) {
          var _msEst = Number(_typicalWeight(msItem)) || 0;
          msItem = Object.assign({}, msItem, {
            _displayName: _locSuggestName(msItem._name || msItem.name),
            weight: (Number(msItem.weight) > 0 ? Number(msItem.weight) : _msEst),
            _estWeight: !(Number(msItem.weight) > 0) && _msEst > 0,
            category: _catOfItem(msItem) || msItem.category || 'Essentials',
            subcategory: _subCaption(msItem) || msItem.subcategory || ''
          });
        }
        // The swap button lives INSIDE the item-details popover — close it
        // before the drawer opens (user: swap must hide the item details).
        _closeDetailPopovers(slotEl);
        if (msItem) _openSwapDrawer(slotEl, msItem, filtered, wxCtx);
        return;
      }

      // ⚙️ Gear Optimizer (qa-panel button + strategy menu row): open the
      // matrix as a FULL panel over the view (opts.fullscreen expands the
      // inspector sheet to full width — user request: "open the gear
      // optimizer in full panel mode over the active trip").
      var optLink = e.target.closest('[data-gp-action="open-gear-optimizer"]');
      if (optLink) {
        if (typeof window !== 'undefined') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-optimizer', {}, { fullscreen: true }); return; } catch (_) {}
            try { window.globalRightInspector.mountPanel('gear-optimizer'); return; } catch (_) {}
          }
          if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('gear-optimizer'); return; } catch (_) {}
          }
        }
        return;
      }

      // Open gear closet link in pin row
      var pinLink = e.target.closest('[data-gp-action="open-gear-closet"]');
      if (pinLink) {
        // + Add to Closet on a missing mandatory item: open the Add Gear
        // dialog PRE-FILLED with the item's name + category so the user only
        // fills in the weight and saves (dialog-based creation, same as the
        // Gear Closet toolbar). Plain "Open Gear Closet" links (pin row)
        // keep opening the gear panel below.
        // GP-6: a SELF-ADDRESSING action carries the item it is for, and is
        // preferred over the ancestry resolution so a button outside a row (the
        // ghost list's modal, teleported to <body>) still opens the pre-filled
        // create dialog rather than the closet panel. The ancestry path below
        // is unchanged, so every existing site keeps working unmodified.
        // Read defensively: `closest()` can return any element-like object (the
        // suite's doubles are bare `{}`), and a create action that cannot be
        // addressed must fall back to the ancestry path rather than throw.
        var attrOf = function (el, name) {
          try { return (el && el.getAttribute) ? (el.getAttribute(name) || '') : ''; }
          catch (_) { return ''; }
        };
        var addrName = attrOf(pinLink, 'data-gp-add-closet-name');
        var addrCat = attrOf(pinLink, 'data-gp-add-closet-cat');
        var addrWt = Number(attrOf(pinLink, 'data-gp-add-closet-wt')) || 0;
        // Launched FROM the body-teleported ghost modal? Its save callbacks
        // re-confirm the row with ✓ Saved in place (the modal owns that UX);
        // card/missing-row buttons pass false and behave exactly as before.
        var fromGhostOv = !!(pinLink && pinLink.closest && pinLink.closest('[data-gp-ghost-overlay]'));
        var missingRow = addrName ? null : (pinLink.closest ? pinLink.closest('.gp-item-missing') : null);
        if (addrName || missingRow) {
          // Ghost rows carry data-gp-item (not data-gp-missing): the ghost
          // row is a packed placeholder, and "+ Add to Closet" promotes it
          // to a real closet item — the name comes from data-gp-item (user
          // review: reuse the ghost name + delete the ghost map entry on
          // save, not on the next drift check).
          var missingName = addrName
            || (missingRow.getAttribute('data-gp-missing') || missingRow.getAttribute('data-gp-item') || '');
          // null on the ADDRESSED path (GP-6): a self-addressing action has no
          // row ancestor to read a group from, and the attributes carry the same
          // facts — so this must tolerate a null row rather than dereference it.
          var groupEl = (missingRow && missingRow.closest) ? missingRow.closest('.gp-group') : null;
          // Bivy is displayed in the Sleep checklist group but remains
          // canonically Shelter. The row carries its real category so Add to
          // Closet does not create a Shelter system as Sleep clothing.
          var missingCat = addrCat
            || (missingRow
              ? (missingRow.getAttribute('data-gp-missing-cat')
                || (groupEl ? groupEl.getAttribute('data-gp-cat') : ''))
              : '');
          // globalShowAddGearModalWithPrefilledItem opens the Add Gear dialog
          // in CREATE mode with the name + category pre-filled (_forceCreate
          // keeps the "➕ Create New Gear Item" chrome + add RPC even though a
          // name is present); _defaultGearSaveRefresh inside it invalidates the
          // gear cache before our callback, so the re-mount picks up the item.
          // GP-7: the create path APPENDS (the dialog is opened with
          // `_forceCreate`, and the server's add has no uniqueness check), so a
          // name that already normalizes to an owned row would leave two rows
          // the pack's name-keyed lookup cannot tell apart — a ticked row that
          // reads as unpacked (audit §3.1, §14.3). Ask BEFORE launching, in the
          // pack rather than in the shared dialog: the dialog is the closet
          // layer's surface, and teaching it the pack's normalization would put
          // pack knowledge in the closet.
          //
          // Both choices stay honest: pack the one you own (a PACK action), or
          // create the variant anyway (exactly today's launch). A name the user
          // typed themselves never comes through here, so the prompt cannot
          // fire for something they did not ask to create.
          var ownedTwin = _gpOwnedTwinOf(missingName);
          if (ownedTwin) {
            _gpAskDuplicateCreate(slotEl, props, missingName, missingCat, addrWt, ownedTwin, fromGhostOv);
            return;
          }
          if (missingName && typeof window.globalShowAddGearModalWithPrefilledItem === 'function') {
            try {
              // Rich prefill: the missing row's SUGGEST entry (when the pick
              // matches the shared catalog) carries the recommended weight +
              // rated temp/activity span + layer, so the create dialog opens
              // fully populated — name, grams, subcategory, rated conditions.
              // Non-catalog rows (e.g. Active Baselayer) fall back to the
              // name + category only.
              var prefill = {
                name: missingName,
                category: missingCat || 'Essentials 🧭'
              };
              var sug = _suggestForName(missingName);
              if (sug) {
                var sg = parseFloat(String(sug.wt || '')) || 0;
                if (sg) prefill.weight = sg;
                if (sug.temp && sug.temp.length) {
                  var toks = [];
                  var gk2 = _gk();
                  for (var ti2 = 0; ti2 < sug.temp.length; ti2++) {
                    toks.push((gk2 && gk2.TEMP_TOKEN_BY_KEY && gk2.TEMP_TOKEN_BY_KEY[sug.temp[ti2]]) || sug.temp[ti2]);
                  }
                  prefill.bestForTemp = toks.join(';');
                }
                if (sug.act && sug.act.length) prefill.bestForActivity = sug.act.join(';');
                var sub = GP_LAYER_SUB[sug.layer];
                // The accessory layer is shared by Clothing (Head / Neck) and
                // Sleep (Accessories), and the ROW's own name knows which
                // filing it belongs to — the same `accessorySubForName` owner
                // the pack sections by. Without this, "+ Add to Closet" on a
                // buff opened the dialog on a general Accessories sub that
                // Clothing no longer declares (2026-11-30).
                if (sug.layer === 'acc') {
                  var accSub = '';
                  try {
                    var accTax = (typeof window !== 'undefined') ? window.GearTaxonomy : null;
                    if (accTax && typeof accTax.accessorySubForName === 'function') accSub = accTax.accessorySubForName(missingName) || '';
                  } catch (_) { accSub = ''; }
                  if (!accSub) accSub = String(missingCat || '').indexOf('Sleep') !== -1 ? 'Accessories' : 'Head';
                  sub = accSub;
                }
                if (sub) prefill.subcategory = sub;
                // The pack's own spec travels with the recommendation: liters
                // and comfort load are the closet's pack columns, and the
                // dialog opens with the Backpack Specs drawer filled instead
                // of two empty boxes (user request 2026-12-02).
                if (gk2 && typeof gk2.packSpecFor === 'function') {
                  var packSpec = gk2.packSpecFor(sug);
                  if (packSpec) {
                    if (packSpec.isBackpack) prefill.isBackpack = true;
                    if (packSpec.capacityL != null) prefill.capacityL = packSpec.capacityL;
                    if (packSpec.comfortWeightG != null) prefill.comfortWeightG = packSpec.comfortWeightG;
                  }
                }
              }
              // Ghost context carry (user: chip → quick-add → ghost → closet):
              // a ghost created from a chip-prefilled search stored its sub
              // in the ghost map — keep it when prefilling the create dialog.
              if (!prefill.subcategory) {
                var ghostCtx = _getGhostPacked()[missingName];
                if (ghostCtx && ghostCtx.sub) prefill.subcategory = ghostCtx.sub;
              }
              // The addressed action KNOWS the row's weight
              // (data-gp-add-closet-wt — the ghost's own grams), and a
              // non-catalog row has no SUGGEST entry to fill it: carry the
              // attribute as the weight fallback so the dialog never opens
              // empty for a row whose weight the button already stated.
              if (!prefill.weight && Number(addrWt) > 0) prefill.weight = Number(addrWt);
              window.globalShowAddGearModalWithPrefilledItem(prefill, function () {
                // Auto-pack the item the user just created so the missing row
                // is resolved AND checked in one step ("how do I pack it?" —
                // add-to-closet now packs too).
                try {
                  gearPackChecklistMutation('autoPack', { name: missingName });
                } catch (_) {}
                // Re-mount so the newly added item replaces its missing row.
                try { mountGearPackWidget(slotEl, props); } catch (_) {}
                _refreshSideWidgets();
                // Ghost-modal launches confirm the row ✓ Saved in the modal.
                _gpGhostConfirmSaved(fromGhostOv, missingName, missingCat, addrWt);
                _gpRepaintAfterClosetWrite(slotEl, props);
              });
            } catch (launchErr) {
              // A swallowed throw here used to be a SILENT dead button — the
              // click opened nothing, told nobody, and `return`ed (user report:
              // "+ Add to Closet does nothing"). Log it through the sanctioned
              // seam so the failure is diagnosable instead of invisible.
              try {
                if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
                  globalThis._Logger.warn('[GearPack] add-to-closet launch failed', { name: missingName, error: String(launchErr && launchErr.message || launchErr) });
                }
              } catch (_) { /* logging must never break the flow */ }
            }
            return;
          }
          // Legacy fallback: the prefill helper isn't loaded yet.
          if (missingName && typeof window.globalShowEditGearModal === 'function') {
            try {
              window.globalShowEditGearModal({
                brand: '',
                name: missingName,
                displayName: '',
                category: missingCat || 'Essentials 🧭',
                weight: 0,
                price: '',
                desc: '',
                imgUrl: '',
                url: '',
                bestForTemp: 'any',
                bestForActivity: 'any',
                weightType: 0,
                quantity: 1,
                unit: 'g',
                tags: []
              }, function () {
                // Legacy fallback: same auto-pack as the prefill helper path,
                // plus the immediate ghost-map reconciliation (user review:
                // a ghost promoted to the closet must leave the ghost map on
                // the spot, not on the next drift check).
                try {
                  gearPackChecklistMutation('autoPack', { name: missingName });
                } catch (_) {}
                try { mountGearPackWidget(slotEl, props); } catch (_) {}
                _refreshSideWidgets();
                // Ghost-modal launches confirm the row ✓ Saved in the modal.
                _gpGhostConfirmSaved(fromGhostOv, missingName, missingCat, addrWt);
                _gpRepaintAfterClosetWrite(slotEl, props);
              });
            } catch (_) {}
            return;
          }
        }
        // Plain "Open Gear Closet" (qa-panel 🛎 button + strategy menu row):
        // open the gear closet as a FULL panel over the view (opts.fullscreen
        // expands the inspector sheet to full width — user request: "open the
        // gear closet in full panel mode over the active trip"). Missing-row
        // / ghost "+ Add to Closet" buttons keep the prefilled create dialog
        // above — they never reach this branch.
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('gear', {}, { fullscreen: true });
          } else if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('gear');
          }
        } catch (_) {}
        return;
      }

      // UX audit Rec 4: Confirm Gear Packed
      if (e.target.closest('[data-gp-confirm]')) {
        // Confirming is unconditional: the gear pack is OPTIONAL, so an empty
        // pack confirms through the same path as a full one (user request —
        // the "1 element must be packed" validation is removed).
        if (window.globalFinishPacking && typeof window.globalFinishPacking === 'function') {
          try { window.globalFinishPacking(); } catch (_) {}
        } else {
          _persistConfirm({ packedComplete: true });
          try {
            if (window.globalShowToast) {
              window.globalShowToast(_tGp('widget.gear.toast.packed','✓ Gear packed'), _tGp('widget.gear.toast.allPackedReady','All recommended gear is packed. You’re ready to start!'));
            }
          } catch (_) {}
        }
        // Baseline the pack for the closet-drift toasts on the next return.
        _capturePackSnapshot();
        mountGearPackWidget(slotEl, props);
        return;
      }

      // Swap item (detail-popover button): the rules-based LogicTuner is
      // retired (Gear Optimizer is now a matrix derived from the Gear Closet),
      // so swap always uses the in-widget swap drawer with closet alternatives.
      var swapBtn = e.target.closest('[data-gp-swap]');
      if (swapBtn) {
        var swName = swapBtn.getAttribute('data-gp-swap');
        var swItem = swName ? _findFilteredItem(swName, filtered) : null;
        // Swap button lives inside the item-details popover — close the
        // popover before the drawer opens (user request, same as Edit).
        _closeDetailPopovers(slotEl);
        if (swItem) _openSwapDrawer(slotEl, swItem, filtered, wxCtx);
        return;
      }

      // Edit the packed item in the canonical GearEditDialog (user request:
      // the popover ✏️ Edit previously only opened the gear panel). Mirrors
      // GearClosetPanel._openEditForm — same item payload, and the widget
      // re-mounts on save so the pack reflects the edit.
      var editBtn = e.target.closest('[data-gp-edit]');
      if (editBtn) {
        // Edit leaves the popover behind (the modal opens over it) — close
        // the item details explicitly, same as Swap (user request).
        _closeDetailPopovers(slotEl);
        var editName = editBtn.getAttribute('data-gp-edit');
        var editItem = editName ? _findFilteredItem(editName, filtered) : null;
        if (editItem && typeof window.globalShowEditGearModal === 'function') {
          var oldEditName = editItem._name || editItem.name || editItem.item || '';
          try {
            window.globalShowEditGearModal(_itemForDialog(editItem), function (savedItem) {
              // A RENAME is a persisted-key change, not just a label: the
              // checklist, Counts-As, used state and weight override are keyed
              // by NAME, and the manual list only draws rows the checklist names
              // — so the entries move FIRST, or the edited row disappears from
              // the pack instead of updating in it.
              var savedName = savedItem ? String(savedItem.item || savedItem.name || '') : '';
              if (savedName && oldEditName && _normGearName(savedName) !== _normGearName(oldEditName)) {
                try {
                  gearPackChecklistMutation('rename', { name: oldEditName, newName: savedName });
                } catch (_) { /* the checklist is not writable here — the row is still drawn */ }
              }
              try { mountGearPackWidget(slotEl, props); } catch (_) {}
              _refreshSideWidgets();
              _refetchClosetAfterEdit(slotEl, props);
            });
          } catch (_) {}
        }
        return;
      }

      // Full Details (detail-popover): open the canonical item modal — it
      // shows every field (photo, brand, category, weight, temp, tags, link).
      var fullBtn = e.target.closest('[data-gp-detail-full]');
      if (fullBtn) {
        // Full Details opens the item modal — close the popover too.
        _closeDetailPopovers(slotEl);
        var fullName = fullBtn.getAttribute('data-gp-detail-full');
        var fullItem = fullName ? _findFilteredItem(fullName, filtered) : null;
        if (fullItem && typeof window.globalShowEditGearModal === 'function') {
          try { window.globalShowEditGearModal(_itemForDialog(fullItem)); } catch (_) {}
        }
        return;
      }

      var missingSwapBtn = e.target.closest('[data-gp-missing-swap]');
      if (missingSwapBtn) {
        var msName = missingSwapBtn.getAttribute('data-gp-missing-swap');
        if (msName) {
          var msItem = _resolveSwapSource(msName, filtered, missingItems)
            || { _name: msName, name: msName, category: 'Clothing' };
          if (msItem && !msItem._closetMatch && (msItem._reason || msItem._layer)) {
            var _msEst2 = Number(_typicalWeight(msItem)) || 0;
            msItem = Object.assign({}, msItem, {
              _displayName: _locSuggestName(msItem._name || msItem.name),
              weight: (Number(msItem.weight) > 0 ? Number(msItem.weight) : _msEst2),
              _estWeight: !(Number(msItem.weight) > 0) && _msEst2 > 0,
              category: _catOfItem(msItem) || msItem.category || 'Essentials',
              subcategory: _subCaption(msItem) || msItem.subcategory || ''
            });
          }
          // Swap inside the item-details popover — close it first (user).
          _closeDetailPopovers(slotEl);
          _openSwapDrawer(slotEl, msItem, filtered, wxCtx);
        }
        return;
      }

      // Close detail popover button
      if (e.target.closest('[data-gp-detail-close]')) {
        if (e.stopPropagation) e.stopPropagation();
        var pRow = e.target.closest('.gp-item');
        if (pRow) {
          pRow.classList.remove('popover-open');
          var pPop = pRow.querySelector('.gp-detail-pop');
          if (pPop) pPop.hidden = true;
        }
        _syncGpPopCardClass(slotEl);
        return;
      }

      // Gear Picker row → select candidate (mockup parity)
      var pickRow = e.target.closest && e.target.closest('[data-gp-pick]');
      if (pickRow) {
        if (e.stopPropagation) e.stopPropagation();
        var pcName = pickRow.getAttribute('data-gp-pick-name');
        var pc = null;
        var curName2 = (_swapActiveItem && (_swapActiveItem._name || _swapActiveItem.name)) || '';
        try {
          var closetAll = _getAllClosetItems();
          for (var pci = 0; pci < closetAll.length; pci++) {
            if ((closetAll[pci].name || closetAll[pci].item || '') === pcName) { pc = closetAll[pci]; break; }
          }
        } catch (_) {}
        if (!pc && pcName) pc = { name: pcName, category: pickRow.getAttribute('data-gp-pick-cat') || '', weight: Number(pickRow.getAttribute('data-gp-pick-wt') || 0) };
        if (pc) {
          _gpPicked = pc;
          _gpUpdateSelected(slotEl, pc, curName2);
          _renderSwapPicker(slotEl, _findSwapOverlay(slotEl), _swapActiveItem, filtered, wxCtx);
        }
        return;
      }

      // Sort column (name/category/weight/delta)
      var sortBtn = e.target.closest && e.target.closest('[data-gp-sort]');
      if (sortBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var fld = sortBtn.getAttribute('data-gp-sort');
        if (_gpSort === fld) _gpSortAsc = !_gpSortAsc; else { _gpSort = fld; _gpSortAsc = fld === 'delta'; }
        var ovS = _findSwapOverlay(slotEl);
        if (ovS) {
          var sBtns = ovS.querySelectorAll ? ovS.querySelectorAll('[data-gp-sort]') : [];
          for (var si2 = 0; si2 < sBtns.length; si2++) {
            var ind2 = sBtns[si2].querySelector ? sBtns[si2].querySelector('.gp-sort-ind') : null;
            if (ind2) ind2.textContent = (sBtns[si2].getAttribute('data-gp-sort') === _gpSort) ? (_gpSortAsc ? '\u2191' : '\u2193') : '\u21C5';
          }
          _renderSwapPicker(slotEl, ovS, _swapActiveItem, filtered, wxCtx);
        }
        return;
      }

      // Filter chips
      var chipCat = e.target.closest && e.target.closest('[data-gp-chip-cat]');
      if (chipCat) {
        if (e.stopPropagation) e.stopPropagation();
        var _next = !(_gpChipCat && _gpChipSub);
        _gpChipCat = _next;
        _gpChipSub = _next;
        chipCat.className = 'gp-chip' + (_next ? ' on' : '');
        if (chipCat.setAttribute) chipCat.setAttribute('aria-pressed', _next ? 'true' : 'false');
        var ovC2 = _findSwapOverlay(slotEl);
        if (ovC2) _renderSwapPicker(slotEl, ovC2, _swapActiveItem, filtered, wxCtx);
        return;
      }
      var chipPacked = e.target.closest && e.target.closest('[data-gp-chip-packed]');
      if (chipPacked) {
        if (e.stopPropagation) e.stopPropagation();
        _gpChipPacked = !_gpChipPacked;
        chipPacked.className = 'gp-chip' + (_gpChipPacked ? ' on' : '');
        if (chipPacked.setAttribute) chipPacked.setAttribute('aria-pressed', _gpChipPacked ? 'true' : 'false');
        var ovC3 = _findSwapOverlay(slotEl);
        if (ovC3) _renderSwapPicker(slotEl, ovC3, _swapActiveItem, filtered, wxCtx);
        return;
      }
      var chipActivity = e.target.closest && e.target.closest('[data-gp-chip-activity]');
      if (chipActivity) {
        if (e.stopPropagation) e.stopPropagation();
        _gpChipActivity = !_gpChipActivity;
        chipActivity.className = 'gp-chip' + (_gpChipActivity ? ' on' : '');
        if (chipActivity.setAttribute) chipActivity.setAttribute('aria-pressed', _gpChipActivity ? 'true' : 'false');
        var ovCA = _findSwapOverlay(slotEl);
        if (ovCA) _renderSwapPicker(slotEl, ovCA, _swapActiveItem, filtered, wxCtx);
        return;
      }

      // Clear search
      var clearBtn = e.target.closest && e.target.closest('[data-gp-clear]');
      if (clearBtn) {
        if (e.stopPropagation) e.stopPropagation();
        _gpQuery = '';
        var ovCl = _findSwapOverlay(slotEl);
        // Scope the input lookup to the drawer — while open it lives in
        // <body>, not under the card, so slotEl.querySelector misses it.
        var sInp2 = ovCl ? ovCl.querySelector('[data-gp-search]') : null;
        if (sInp2) { sInp2.value = ''; if (sInp2.focus) { try { sInp2.focus(); } catch (_) {} } }
        clearBtn.hidden = true;
        if (ovCl) _renderSwapPicker(slotEl, ovCl, _swapActiveItem, filtered, wxCtx);
        return;
      }

      // Cancel
      var cancelBtn = e.target.closest && e.target.closest('[data-gp-cancel]');
      if (cancelBtn) {
        if (e.stopPropagation) e.stopPropagation();
        _closeSwapDrawer(slotEl);
        return;
      }

      // Replace item → reuse the proven swap persistence (same contract as
      // the old option buttons: name/category/weight/temp-warn attrs).
      var applyBtn = e.target.closest && e.target.closest('[data-gp-apply]');
      if (applyBtn) {
        if (e.stopPropagation) e.stopPropagation();
        if (!_gpPicked) return;
        var syBtn = {
          getAttribute: function (a) {
            if (a === 'data-gp-swap-name') return _gpPicked.name;
            if (a === 'data-gp-swap-cat') return _gpPicked.category || (_swapActiveItem ? _swapActiveItem.category : 'Essentials');
            if (a === 'data-gp-swap-wt') return String(Number(_gpPicked.weight) || 0);
            if (a === 'data-gp-temp-warn') return _gpTempWarn(_gpPicked) ? '1' : '0';
            return null;
          }
        };
        _applySwap(slotEl, props, syBtn, filtered);
        return;
      }

      // Close swap drawer (✕ button or backdrop)
      if (e.target.closest('[data-gp-swap-close]') || (e.target.classList && e.target.classList.contains('gp-swap-overlay'))) {
        if (e.stopPropagation) e.stopPropagation();
        _closeSwapDrawer(slotEl);
        return;
      }

      // Empty state "Add new gear item" → the GEAR CLOSET create dialog
      // (canonical create surface), prefilled with the swapped item's
      // category. The drawer stays open; after the item is saved the
      // candidates re-render so the fresh item is pickable — Replace then
      // puts it into the checklist. This gives the button a clear
      // destination instead of the old dead markup.
      var addItemBtn = e.target.closest && e.target.closest('[data-gp-add-item]');
      if (addItemBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var addCat = (_swapActiveItem && _swapActiveItem.category) || '';
        function _onGearCreated() {
          var ovA = _findSwapOverlay(slotEl);
          if (!ovA) return;
          _gpQuery = '';
          var sInpA = ovA.querySelector ? ovA.querySelector('[data-gp-search]') : null;
          if (sInpA) sInpA.value = '';
          var clrA = ovA.querySelector ? ovA.querySelector('[data-gp-clear]') : null;
          if (clrA) clrA.hidden = true;
          _renderSwapPicker(slotEl, ovA, _swapActiveItem, filtered, wxCtx);
        }
        if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') {
          window.globalShowAddGearModalWithPrefilledCategory(addCat, _onGearCreated);
        } else if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal(_onGearCreated);
        }
        return;
      }

      // Delete item from pack
      var delBtn = e.target.closest('[data-gp-delete]');
      if (delBtn) {
        _deleteItemFromPack(slotEl, props, delBtn.getAttribute('data-gp-delete'));
        return;
      }

      // Bring a REMOVED recommendation back (the Undo in its section). It clears
      // the trip's removal record only — the row returns as the engine's
      // recommendation, unpacked, exactly as it stood before the ✕.
      var restoreBtn = e.target.closest && e.target.closest('[data-gp-restore-rec]');
      if (restoreBtn) {
        var restoreName = restoreBtn.getAttribute('data-gp-restore-rec');
        // …AND THE ROW'S SECTION, when the removal also closed its subcategory:
        // clearing the name alone would leave the section record standing and
        // the Undo would appear to do nothing. The row's own section is read from
        // the published gap list, the same row the button was drawn from.
        var restoreSection = '';
        try {
          for (var rsi = 0; rsi < _currentMissing.length; rsi++) {
            var rsRow = _currentMissing[rsi];
            var rsName = rsRow && (rsRow.name || rsRow._name || '');
            if (rsName && _normGearName(rsName) === _normGearName(restoreName)) {
              restoreSection = _gpSectionKey(rsRow);
              break;
            }
          }
        } catch (_) { restoreSection = ''; }
        try { _includePackRow(restoreName, { section: restoreSection }); } catch (_) {}
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
        try {
          if (window.globalShowToast) window.globalShowToast(_tGp('widget.gearpack.removedRecRestored', 'Recommendation restored'));
        } catch (_) {}
        return;
      }

      // Clicking the item row itself opens its details. Interactive controls
      // above (checkbox, worn toggle, weight, and action buttons) return
      // before reaching this branch, so their behavior stays independent.
      var itemRow = e.target.closest && e.target.closest('.gp-item');
      if (itemRow) {
        // A removed recommendation is a statement about the trip, not gear: it
        // has no details to open (its only control is the Undo handled above).
        if (itemRow.getAttribute && itemRow.getAttribute('data-gp-removed-rec') != null) return;
        _openRowDetailPop(slotEl, itemRow);
        return;
      }

      // The `.gp-group-h` click used to ALSO flash + scroll the matching row in
      // the Category Distribution card (the "bidirectional side-panel
      // highlight"). That card no longer shares a surface with this list at all:
      // it renders in the 🎒 Packed Items Summary (`[data-gp-summary-category]`,
      // mounted by GearPackRender's own pair), so a row this click would target
      // does not exist here — and a swallowed `catch` would have made that
      // invisible. The group's own collapse is NOT here: it is the
      // `[data-gp-toggle]` handler above, which owns the `gp-collapsed` class and
      // its chevron.

      // Subcategory add (data-gp-add-sub on an EMPTY sub's chip) → jump to
      // the quick-add-from-closet search prefilled with the subcategory, so
      // the user picks an existing closet item (or packs a new not-in-closet
      // placeholder) for the empty slot (user request: the chip should go to
      // the quick add and prefill the subcategory instead of opening the
      // create-new-item dialog).
      //
      // CATEGORY add (data-gp-add-cat) is the same journey for a group with no
      // canonical subcategories at all — Backpack and Other, whose `subs()` is
      // empty. It is one handler, not a copy: the only difference is an EMPTY
      // sub, because a sub of "Backpack" is a subcategory that does not exist
      // and would filter the search to nothing. The search input is left EMPTY
      // for the same reason (prefilling it with the category name would search
      // the closet for the literal word "Backpack").
      var addSubBtn = e.target.closest('[data-gp-add-sub],[data-gp-add-cat]');
      if (addSubBtn) {
        var isCatAdd = !!addSubBtn.getAttribute('data-gp-add-cat');
        var addSubLabel = isCatAdd ? '' : (addSubBtn.getAttribute('data-gp-add-sub') || '');
        var addSubGrp = addSubBtn.closest ? addSubBtn.closest('.gp-group') : null;
        var addSubCat = isCatAdd
          ? (addSubBtn.getAttribute('data-gp-add-cat') || '')
          : (addSubGrp ? (addSubGrp.getAttribute('data-gp-cat') || '') : '');
        if (addSubCat || addSubLabel) {
          // The pill carries the chip's category + sub: it filters results to
          // that category, sets where a "Pack as new (not in closet)" ghost
          // lands (kept through reloads + the Add-to-Closet prefill), and is
          // clearable — closet items picked from the results keep their OWN
          // category/subcategory (priority).
          _qaPill = {
            cat: _catKey(addSubCat) || 'Other',
            sub: addSubLabel
          };
          _renderQaPill();
          var qaInp2 = slotEl.querySelector('.gp-qa-input');
          if (qaInp2) {
            // The pill IS the filter — the same rule the group ✚ follows. The
            // sub label used to be typed into the box, which made the box a
            // SECOND, text-based filter: a tent named without the word "Tent"
            // vanished from the Tent list, while "Tent Stakes" (a name that
            // contains it) stayed.
            qaInp2.value = '';
            if (qaInp2.focus) qaInp2.focus();
            if (qaInp2.scrollIntoView) { try { qaInp2.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {} }
            if (typeof renderQaResults === 'function') renderQaResults(qaInp2.value);
          }
        }
        return;
      }

      // Empty-sub chip row background (data-gp-qa-jump) → scroll to and focus
      // the quick-add-from-gear search, so tapping the row (which sits at the
      // bottom of a long category) brings the search bar into view. The chips
      // inside the row matched [data-gp-add-sub] ABOVE and already opened the
      // create dialog, so this only fires for row-background taps.
      // The empty-pack message rides the same seam (data-gp-qa-empty) — it
      // points at the SAME search, and clears any category pill so an empty
      // pack offers the whole closet.
      var qaEmpty = e.target.closest ? e.target.closest('[data-gp-qa-empty]') : null;
      if (qaEmpty) { _focusQuickAdd({ clearPill: true }); return; }
      var qaJump = e.target.closest ? e.target.closest('[data-gp-qa-jump]') : null;
      if (qaJump) {
        _focusQuickAdd();
        return;
      }

      // Group header add-icon (✚) → focus the quick-add search prefilled with
      // the group's category, so the user can pick a closet item to add there.
      var addIcon = e.target.closest('[data-gp-focus-qa]');
      if (addIcon) {
        var addGrp = addIcon.closest ? addIcon.closest('.gp-group') : null;
        var addCat = addGrp ? (addGrp.getAttribute('data-gp-cat') || '') : '';
        // Category pill: filters the results to this category. The input is
        // left EMPTY — the pill IS the filter — so every closet item in the
        // category is listed, the user can type to narrow, or clear the pill
        // to search everything.
        _qaPill = { cat: _catKey(addCat) || 'Other', sub: null };
        _renderQaPill();
        // Same destination as every other "go add gear" affordance: the one
        // seam scrolls, focuses and flashes the bar (the inline focus here
        // used to leave the bar unhighlighted while the pill pointed at it).
        _focusQuickAdd();
        return;
      }
    }
    card.addEventListener('click', handleCardClick);
    // ── THE SLOT IS THE STABLE ROOT; THE CARD IS NOT ───────────────────────
    // Every control in this list — the row Remove, the strategy menu and its
    // "Reset checklist" CTA included — is served by `handleCardClick`. Binding
    // that one handler to the card alone meant a host that repaints the card's
    // container replaced the node and its listener with it: the markup stayed
    // correct and every control inside it went dead (user report 2026-11-30,
    // in the Edit Pack modal: rows could not be removed and Reset did nothing).
    // The slot outlives those repaints and events bubble to it, so the press
    // still finds a handler. The trampoline reads the LIVE mount record so a
    // re-mount never leaves an old closure answering; bound once per slot.
    try {
      if (slotEl.addEventListener && !slotEl.__gpSlotClickWired) {
        slotEl.__gpSlotClickWired = true;
        slotEl.addEventListener('click', function (ev) {
          var ent = _gpMountEntry(slotEl, false);
          if (ent && typeof ent.clickHandler === 'function') ent.clickHandler(ev);
        });
      }
    } catch (_) { /* a slot without delegation keeps the card binding */ }
    // The ghost summary modal is ALSO teleported to <body> — capture the
    // handler so the modal can bind it on itself at open time (same seam as
    // the swap drawer below; delegation from `card` never reaches <body>).
    _gpGhostCardClick = handleCardClick;
    // The swap drawer is TELEPORTED to <body> while open (viewport modal),
    // so card-level delegation can't see its clicks — bind the same handler
    // on the drawer element itself. The drawer lives in the card markup when
    // closed (recreated with each render, so the binding happens per mount)
    // and is moved to <body> when open (listeners travel with the node).
    try {
      var swapOvBind = slotEl.querySelector ? slotEl.querySelector('.gp-swap-overlay') : null;
      if (swapOvBind && swapOvBind.addEventListener) {
        swapOvBind.addEventListener('click', handleCardClick);
      }
    } catch (_) {}
    // Demo badge keyboard operation (role=button + tabindex): Enter / Space
    // open the shared demo dialog, same as the click path.
    // ESC closes the strategy popover and returns focus to its trigger, so a
    // keyboard user is never left inside a dismissed dialog (PR-GP-1). Arrow
    // keys move the radiogroup, because it is a real radiogroup and a
    // screen-reader user will send them.
    card.addEventListener('keydown', function (e) {
      if (!e) return;
      var popEl = slotEl.querySelector ? slotEl.querySelector('#gp-strat-pop') : null;
      var popOpen = !!(popEl && popEl.hidden === false);
      if (e.key === 'Escape') {
        if (popOpen) {
          if (e.stopPropagation) e.stopPropagation();
          _closeStrategyPop(slotEl, true);
        } else if (_closeAfPop(slotEl, true)) {
          if (e.stopPropagation) e.stopPropagation();
        }
        return;
      }
    });
    card.addEventListener('keydown', function (e) {
      if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
      var badge = e.target && e.target.closest ? e.target.closest('[data-gp-action="demo-api-keys"]') : null;
      if (!badge) return;
      if (e.preventDefault) e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      _openGearPackDemoDialog();
    });
    // Hydration sync bridge — the once-bound document listeners fan out to
    // every live mount (registered above), and are bound on first mount.
    _gpWirePackListChannel();
    _gpWireEnvelopeChannel();
    // The detail panel's outside-click owner (see `_gpOnDocDetailClick`): the
    // slot is remembered so a card mount is enough to arm it, and the flag keeps
    // one binding for the session however often the pack re-renders.
    _gpDetailDocSlot = slotEl;
    if (typeof document !== 'undefined' && document.addEventListener && !_gpDetailDocWired) {
      _gpDetailDocWired = true;
      document.addEventListener('click', _gpOnDocDetailClick, true);
    }
    if (typeof document !== 'undefined' && document.addEventListener && !_gpHydDocWired) {
      _gpHydDocWired = true;
      document.addEventListener('td:hydration-changed', _gpHydOnChange);
      document.addEventListener('td:hydration-hover', _gpHydOnHover);
      // THE PANEL ANNOUNCES ON `window` — the pack used to listen on `document`
      // only, so every plan announcement the Hydration & Nutrition panel made
      // (freeze, recalculate, step) went unheard and the plan section kept the
      // plan it painted at mount (user report 2026-11-25: the pack "shows stale
      // rows … this section should always show the same as the hydration and
      // nutrition plugin"). The panel itself listens on BOTH targets; the pack
      // does the same, and the handlers are idempotent.
      try { window.addEventListener('td:hydration-changed', _gpHydOnChange); } catch (_) { /* no event seam */ }
      // A meal pick and a stepped amount are plan ANSWER changes too, each with
      // its own announcement. Without these the section kept the meals/amounts
      // it mounted with until some other surface remounted the card.
      try { window.addEventListener('td:meals-changed', _gpOnDraftSaved); } catch (_) { /* no event seam */ }
      try { window.addEventListener('td:hnp-plan-adjust-changed', _gpOnDraftSaved); } catch (_) { /* no event seam */ }
      // CONSUMPTION IS A PLAN ANSWER TOO (user instruction 2026-12-05: the band
      // must autosync when the reader adds or removes meals, adds water via a
      // resupply stop, or consumes water). The Log tab's tick writes the intake
      // store, whose announcement is the only thing that says the day moved —
      // without it the band kept the rows and counts it mounted with.
      try { window.addEventListener('td:hnp-consumption-changed', _gpOnDraftSaved); } catch (_) { /* no event seam */ }
      try { document.addEventListener('td:hnp-consumption-changed', _gpOnDraftSaved); } catch (_) { /* no event seam */ }
      try { window.addEventListener('at:draft_saved', _gpOnDraftSaved); } catch (_) { /* no event seam */ }
    }
    // The used/unused map is canonical pack state (the Edit Pack dead-weight
    // tab reads it), so when the store announces a change the side stack is
    // refreshed — but NOT the whole widget: that would steal focus from the
    // row the user just toggled. (The Packed Items card this listener also
    // used to refresh was removed at the user's request.)
    function _onGearUsedChanged() {
      try { _refreshSideWidgets(); } catch (_) {}
    }
    if (typeof document !== 'undefined' && document.addEventListener && !_gpUsedDocWired) {
      _gpUsedDocWired = true;
      document.addEventListener('td:gear-used-changed', _onGearUsedChanged);
    }
    var progressHost = _resolveProgressHost(props);
    if (progressHost && !progressHost.__gpClickWired && progressHost.addEventListener) {
      progressHost.__gpClickWired = true;
      progressHost.addEventListener('click', handleCardClick);
    }

    // Wire quick-add input searching
    var qaInput = slotEl.querySelector('.gp-qa-input');
    var qaResults = slotEl.querySelector('.gp-qa-results');
    var qaClear = slotEl.querySelector('.gp-qa-clear');
    var allCloset = _getAllClosetItems();

    // Trip-fit toggle paint: aria-pressed mirrors the module flag, and the
    // label states what the current state MEANS (never a bare icon). The
    // control is permanent — it is never hidden, only restyled.
    function _renderQaRel() {
      var relEl = slotEl.querySelector ? slotEl.querySelector('.gp-qa-rel') : null;
      if (!relEl) return;
      relEl.setAttribute('aria-pressed', _qaRelevanceOn ? 'true' : 'false');
      if (_qaRelevanceOn) {
        // "For this trip", not "Trip fit" (user request): the label states the
        // QUESTION the filter answers — what belongs on THIS trip — in the words
        // a person uses, rather than naming the filter mechanism.
        relEl.innerHTML = '<span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1.5"></circle></svg></span> ' + _esc(_tGp('widget.gearpack.forThisTrip', 'For this trip'));
        relEl.title = _tGp('widget.gearpack.forThisTripHint', 'Only gear that fits this trip’s activity and temperature') + ' — ' + _tGp('common.clickToShowAll', 'click to show all gear');
        relEl.setAttribute('aria-label', _tGp('widget.gearpack.forThisTripAria', 'For this trip — only gear that fits this trip’s activity and temperature') + '. ' + _tGp('common.clickToShowAll', 'Click to show all gear'));
      } else {
        relEl.innerHTML = '<span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1.5"></circle></svg></span> ' + _esc(_tGp('widget.gearpack.allGear', 'All gear'));
        relEl.title = _tGp('widget.gearpack.forThisTripOffHint', 'Showing every closet item — click to fit this trip’s activity and temperature');
        relEl.setAttribute('aria-label', _tGp('widget.gearpack.forThisTripOffAria', 'Trip fit filter off — showing every closet item. Click to fit this trip’s activity and temperature'));
      }
    }
    _renderQaRel();

    // Renders the context pill into the quick-add bar (chip → cat+sub,
    // group ✚ → cat only; hidden when there is no context). The pill is a
    // button — clicking it (delegated data-gp-qa-pill-clear) clears it.
    function _renderQaPill() {
      var pillEl = slotEl.querySelector ? slotEl.querySelector('.gp-qa-pill') : null;
      if (!pillEl) return;
      if (_qaPill) {
        var pLabel = _catLabel(_qaPill.cat) + (_qaPill.sub ? ' \u203A ' + _qaPill.sub : '');
        pillEl.innerHTML = _catIcon(_qaPill.cat) + ' ' + _esc(pLabel) + ' <span class="gp-qa-pill-x" aria-hidden="true">\u2715</span>';
        pillEl.title = 'Adding to ' + pLabel + ' — click to clear';
        pillEl.setAttribute('aria-label', 'Filtering to ' + pLabel + ' — click to clear');
        pillEl.hidden = false;
      } else {
        pillEl.hidden = true;
        pillEl.innerHTML = '';
      }
    }

    // ONE seam for "send me to the gear search": scroll the quick-add BAR into
    // view, focus its input and flash the bar. Shared by every affordance that
    // points at the search — the empty pack message, the group ✚
    // (data-gp-focus-qa) and the empty-sub chip row (data-gp-qa-jump) — so no
    // call site can drift into focusing an off-screen bar, which reads as
    // "nothing happened". `opts.clearPill` starts a PRISTINE search (the empty
    // pack says "add gear from your closet", not "add to the category you
    // filtered to three screens ago").
    function _focusQuickAdd(opts) {
      opts = opts || {};
      try {
        if (opts.clearPill) {
          _qaPill = null;
          _renderQaPill();
        }
        var inp = slotEl.querySelector ? slotEl.querySelector('.gp-qa-input') : null;
        if (inp) {
          if (opts.clearPill) inp.value = '';
          try { if (inp.scrollIntoView) inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
          if (inp.focus) inp.focus();
          if (typeof renderQaResults === 'function') renderQaResults(inp.value);
        }
        // Highlight the destination: a scrolled-to bar below a long list is
        // easy to miss, and the flash is what tells the user where the focus
        // went. Restart the animation when a second click arrives mid-flash.
        var bar = slotEl.querySelector ? slotEl.querySelector('.gp-quick-add-bar') : null;
        if (bar && bar.classList && typeof bar.classList.add === 'function') {
          bar.classList.remove('gp-qa-flash');
          // Force a style flush so the class re-add restarts the animation.
          try { void bar.offsetWidth; } catch (_) {}
          bar.classList.add('gp-qa-flash');
          if (typeof setTimeout === 'function') {
            setTimeout(function () {
              try { bar.classList.remove('gp-qa-flash'); } catch (_) {}
            }, 1500);
          }
        }
      } catch (_) { /* chrome stub — the search simply stays put */ }
    }

    // "Pack \u2018X\u2019 as new (not in closet)" — ONE builder for both places
    // the quick-add search offers the provisional ghost (user request: it must
    // also sit at the TOP of the result list, not only in the no-match state;
    // a term that matched something unrelated used to leave the user with no
    // way to pack what they typed). The label claims "not in your closet", so
    // it is withheld when the typed name IS an exact closet item — that row's
    // own \u2795 Add is the honest action there.
    // Mark the part of a result the QUERY matched (user request: "highlight the
    // elements that are matching"). Each segment is escaped on its own, so an
    // item name can never inject the <mark> that marks it; an empty query leaves
    // the text exactly as `_esc` left it. Case-insensitive and all occurrences —
    // the comparison the filter itself made, nothing cleverer.
    function _qaHl(text, term) {
      var str = String(text == null ? '' : text);
      var q = String(term == null ? '' : term).trim();
      if (!q) return _esc(str);
      var lower = str.toLowerCase();
      var needle = q.toLowerCase();
      var out = '', from = 0, at;
      while ((at = lower.indexOf(needle, from)) !== -1) {
        out += _esc(str.slice(from, at)) + '<mark class="gp-qa-hl">' + _esc(str.slice(at, at + q.length)) + '</mark>';
        from = at + q.length;
      }
      return out + _esc(str.slice(from));
    }

    function _qaGhostAddHtml(rawTerm) {
      if (!rawTerm) return '';
      var key = String(rawTerm).toLowerCase();
      for (var gi = 0; gi < allCloset.length; gi++) {
        var gItem = allCloset[gi] || {};
        var gName = String(gItem.name || gItem.item || '').toLowerCase();
        if (gName && gName === key) return '';
      }
      return '<button type="button" class="gp-qa-add-new" data-gp-qa-add-ghost="' + _esc(rawTerm) + '" title="Adds this item to your gear checklist, NOT packed — and it is not in your gear closet yet">Add "' + _esc(rawTerm) + '" to checklist (not in closet)</button>';
    }

    // Accent- and case-insensitive search fold (user request 2026-11-30: "when
    // filtering ignore accents … any search input"). The app's ONE rule lives
    // on `window._sharedPanel`; this module keeps a local copy for a harness
    // mounted without the shell bridge, because a classic include cannot
    // import it.
    function _foldSearch(value) {
      var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
      if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
      var s = String(value == null ? '' : value);
      try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
      return s.toLowerCase().trim();
    }

    function renderQaResults(term) {
      if (!qaResults) return;
      var rawTerm = (term || '').trim();
      term = _foldSearch(rawTerm);
      // Empty term only hides the dropdown when there is NO context pill —
      // with a pill (group ✚ / sub-chip) an empty term means "show everything
      // in this category".
      if (!term && !_qaPill) {
        qaResults.hidden = true;
        if (qaClear) qaClear.hidden = true;
        return;
      }
      /* THE TRIP'S OWN BAND, read ONCE: the relevance filter below and the
         best-fit ranking under it must answer about the same trip. Temperature
         is applied only from REAL context (live weather or explicit draft
         temps) — `_getWeather` always fills intensity-derived defaults when a
         draft exists, and filtering on those would pin the list to one band. */
      var qaFitGk = _gk();
      var qaFitAct = _tripActivityKey();
      var qaFitBand = null;
      try {
        var qaHasLive = !!(wxCtx && wxCtx.tripTempKnown && wxCtx.hasLive);
        var qaHasExplicit = !!(draft && (draft.tempHigh != null || draft.tempLow != null));
        if ((qaHasLive || qaHasExplicit) && qaFitGk && typeof qaFitGk.bandForTemp === 'function') {
          // The LIVE low outranks the draft's, and the draft's own temps are read
          // when the forecast has not landed — the trip states a temperature even
          // before the weather does, so the ranking can state a fit.
          var qaBandTemp = (wxCtx && wxCtx.tempLow != null) ? wxCtx.tempLow
            : ((draft && draft.tempLow != null) ? draft.tempLow
              : ((wxCtx && wxCtx.tempHigh != null) ? wxCtx.tempHigh
                : ((draft && draft.tempHigh != null) ? draft.tempHigh : null)));
          qaFitBand = qaBandTemp != null ? qaFitGk.bandForTemp(qaBandTemp) : null;
        }
      } catch (_) { qaFitBand = null; }
      var matches = allCloset.filter(function (it) {
        // Context pill filter (user request): when the search opened from a
        // sub-chip or group ✚, only items of that category are offered — the
        // typed term narrows further, and closet items keep their OWN
        // category/subcategory when added (priority).
        if (_qaPill && _catOfItem(it) !== _qaPill.cat) return false;
        // …and the SUB half of the pill is a FILTER, not just a hint for the
        // text box (user report 2026-12-06: "in this case it shouldn't show
        // anything else but shelter->tent subcategory items"). The sub only
        // prefilled the search, so "Shelter › Tent" narrowed by CATEGORY and
        // then matched the word "Tent" in every name: tent stakes, a stake
        // bag and a tent footprint all came back. The comparison is the item's
        // OWN subcategory tail — the token the result row prints beside its
        // category — so a Tent filter lists tents and nothing else.
        if (_qaPill && _qaPill.sub) {
          var wantSub = _foldSearch(String(_qaPill.sub));
          var capSub = _foldSearch(_subCaption(it) || '');
          var rawSub = String(it.subcategory == null ? '' : it.subcategory);
          var tailSub = _foldSearch(rawSub.indexOf('>') !== -1 ? rawSub.split('>').pop() : rawSub);
          // …AND THE SECTION THE PACK DRAWS IT IN ANSWERS TOO (user report
          // 2026-12-13: "I'm sure we got some clothing->static gear, but it is
          // not shown here in the search"). The pack buckets a row by its ROLE
          // first — a fleece filed `Clothing>Active Layer` is drawn under Static
          // (`_rowSub`'s role-first rule) — while this filter only read the
          // STORED filing, so the section the search was opened from listed
          // nothing. The role's own sub (`LAYER_CLS_SUB`: a fleece's
          // `insulation` class IS 'Static') and the name split the two Clothing
          // accessory subs share now count too, so opening Clothing › Static
          // lists what that section holds — which is what the reader asked.
          var roleSub = '';
          try { roleSub = _foldSearch(LAYER_CLS_SUB[(_layer(it) || {}).cls] || ''); } catch (_) { roleSub = ''; }
          var accSub = '';
          try { accSub = _foldSearch(_accessorySubForName(it) || ''); } catch (_) { accSub = ''; }
          if (capSub !== wantSub && tailSub !== wantSub && roleSub !== wantSub && accSub !== wantSub) return false;
        }
        // Trip-fit filter (user request): when the permanent toggle is ON
        // (default), only items GearKit rates for this trip are offered —
        // the SAME matcher as the optimizer / swap ranking, never a private
        // predicate. Temperature is applied only from REAL context (live
        // weather or explicit draft temps): _getWeather always fills
        // intensity-derived defaults when a draft exists, and filtering on
        // those would pin the dropdown to one band and starve the closet.
        // Activity-only still filters whenever the trip names one.
        // Fail-open when GearKit or trip context is missing so a blank
        // search never starves.
        if (_qaRelevanceOn) {
          var relGk = qaFitGk;
          if (relGk && typeof relGk.matchForBandActivity === 'function') {
            var relAct = qaFitAct;
            var relBand = qaFitBand;
            if (relBand && !relGk.matchForBandActivity(it, relBand, relAct)) return false;
            if (!relBand && relAct && relAct !== 'any') {
              var relActs = Array.isArray(it.act) ? it.act
                : relGk.splitMulti(it.bestForActivity).map(relGk.normActivityId);
              if (relActs.indexOf('any') === -1 && relActs.indexOf(relAct) === -1) return false;
            }
          }
        }
        var nm = _foldSearch(it.name || it.item || '');
        // Category match reads the RESOLVED label as well as the raw stored
        // value. The user types the category they SEE on the pack — "Cook &
        // Hydration" — while the closet may still store the pre-
        // reclassification form ("Cook"), so matching the raw field alone
        // made the canonical name find nothing. Same seam the pack groups by,
        // and a superset of the old match set, so no existing hit is lost.
        var cat = _foldSearch(String(it.category || '') + ' ' + _catLabel(_catOfItem(it)));
        // Subcategory match (user request: the empty-sub chip prefills the
        // search with the sub label, so results must match items by their
        // subcategory — the normalized caption ('Static', via _subCaption,
        // which folds the pre-rename 'Camp Layer' onto it) or the raw
        // display token).
        var sub = _foldSearch(_subCaption(it) || (it.subcategory ? String(it.subcategory) : ''));
        return nm.indexOf(term) >= 0 || cat.indexOf(term) >= 0 || sub.indexOf(term) >= 0;
      });
      /* BEST FIT FIRST (user request 2026-12-10: "sort by best fit"). The list
         used to be lightest-first, which is a good tiebreak and a bad ranking:
         a search opened beside a Pack Liner offered eight backpacks and put the
         one that merely weighed least on top. Fit, in the order a reader means
         it:
           1. the SUB this search came from — the row it would replace (or the
              sub chip it was opened from), so the list leads with things of the
              kind being edited;
           2. what THIS TRIP recommends (the same ✨ set the pack's advice draws);
           3. what the trip's own band and activity admit (GearKit's matcher —
              the same one the relevance toggle uses, never a private opinion).
         Weight stays underneath as the tiebreak, exactly as before, so two
         equally fitting rows still come out lightest-first and the order is
         deterministic. */
      // The recommendation set the ranking below reads, built BEFORE it: whether
      // THIS TRIP recommends the item (the same ✨ set the advice list draws —
      // the engine's pick per layer plus its gap-fill, and the trip's starters in
      // Manual mode, keyed by the closet item's own name for an owned pick).
      var _qaRecSet = {};
      try {
        var _qaRecRows = (typeof strategyMissing !== 'undefined' && strategyMissing) || [];
        for (var _qri = 0; _qri < _qaRecRows.length; _qri++) {
          var _qaRecRow = _qaRecRows[_qri] || {};
          var _qaRecOwn = _qaRecRow._closetMatch && (_qaRecRow._closetMatch.name || _qaRecRow._closetMatch.item);
          var _qaRecName = _qaRecOwn || _qaRecRow._name || _qaRecRow.name || _qaRecRow.item;
          if (_qaRecName) _qaRecSet[_normGearName(_qaRecName)] = true;
        }
      } catch (_) {}
      var qaWantSub = '';
      try {
        if (_qaPill && _qaPill.sub) qaWantSub = _foldSearch(String(_qaPill.sub));
      } catch (_) { qaWantSub = ''; }
      var qaFitScore = function (it) {
        var score = 0;
        var rawSub = String(it.subcategory == null ? '' : it.subcategory);
        var tailF = _foldSearch(rawSub.indexOf('>') !== -1 ? rawSub.split('>').pop() : rawSub);
        var capF = _foldSearch(_subCaption(it) || '');
        var roleF = '';
        try { roleF = _foldSearch(LAYER_CLS_SUB[(_layer(it) || {}).cls] || ''); } catch (_) { roleF = ''; }
        var accF = '';
        try { accF = _foldSearch(_accessorySubForName(it) || ''); } catch (_) { accF = ''; }
        if (qaWantSub && (capF === qaWantSub || tailF === qaWantSub || roleF === qaWantSub || accF === qaWantSub)) score += 8;
        if (_qaRecSet[_normGearName(it.name || it.item || '')] === true) score += 4;
        if (qaFitBand && qaFitGk && typeof qaFitGk.matchForBandActivity === 'function'
          && qaFitGk.matchForBandActivity(it, qaFitBand, qaFitAct)) score += 2;
        return score;
      };
      var qaRanked = matches.map(function (it) { return { it: it, s: qaFitScore(it) }; });
      qaRanked.sort(function (a, b) {
        var d = b.s - a.s;
        if (d) return d;
        var wa = Number(a.it.weight) || 0, wb = Number(b.it.weight) || 0;
        if (wa !== wb) return wa - wb;
        return String(a.it.name || a.it.item || '').localeCompare(String(b.it.name || b.it.item || ''));
      });
      matches = qaRanked.map(function (e) { return e.it; });
      if (qaClear) qaClear.hidden = !rawTerm;
      qaResults.hidden = false;
      if (qaInput && qaResults) {
        try {
          var rect = qaInput.getBoundingClientRect();
          if (window.innerHeight - rect.bottom < 360) {
            qaResults.style.top = 'auto';
            qaResults.style.bottom = 'calc(100% + 4px)';
          } else {
            qaResults.style.top = 'calc(100% + 4px)';
            qaResults.style.bottom = 'auto';
          }
        } catch (_) {}
      }
      if (!matches.length) {
        // No-match → offer ONE action: add the typed item to the CHECKLIST
        // without packing it (the button is explicit about both, so the user
        // knowingly acknowledges the not-in-closet state). It is deliberately
        // the only control offered here — which is why the message below names
        // only it.
        qaResults.innerHTML = '<div class="gp-qa-empty">' + _esc(_tGp('widget.gearpack.noMatchingClosetBase', 'No matching items in your gear closet')) +
          // Only ONE action exists here — the quick-add button below — so the copy
          // names that one and nothing else. It used to promise "or add it to
          // the closet first", but no such control is offered in this empty
          // state (user report), and to say "pack" after the quick-add stopped
          // packing was a second lie in the same sentence.
          (rawTerm ? ' ' + _esc(_tGp('widget.gearpack.noMatchingClosetAdd', '— you can still add “{term}” to your checklist below.').replace('{term}', rawTerm)) : (_qaPill ? ' ' + _esc(_tGp('widget.gearpack.noMatchingClosetCat', 'in {cat} — nothing to add from the closet yet.').replace('{cat}', _catLabel(_qaPill.cat))) : ' ' + _esc(_tGp('widget.gearpack.noMatchingClosetTry', '— try a different search.')))) + '</div>' +
          _qaGhostAddHtml(rawTerm);
        return;
      }
      var rHtml = '';
      // ONE membership read for the whole list: is each result already on
      // the user's gear checklist? (See the note on each row below.)
      var presentSet = _checklistPresentSet(_getPackedState());
      matches.slice(0, 20).forEach(function (m) {
        var mName = m.name || m.item || '';
        var mCat = _catLabel(m.category || 'Essentials');
        var mSub = _subCaption(m) || (m.subcategory ? String(m.subcategory) : '');
        var mWt = Number(m.weight || 0);

        // Collision check with current pack items
        var collisionItem = null;
        var mSubLower = mSub.toLowerCase().trim();
        var mLyr = _layer(m);
        for (var fi = 0; fi < filtered.length; fi++) {
          var fItem = filtered[fi];
          if (!fItem) continue;
          var fSub = _subCaption(fItem) || (fItem.subcategory ? String(fItem.subcategory) : '');
          var fSubLower = fSub.toLowerCase().trim();
          if (mSubLower && fSubLower && (mSubLower.indexOf(fSubLower) >= 0 || fSubLower.indexOf(mSubLower) >= 0)) {
            collisionItem = fItem;
            break;
          } else if (mLyr && mLyr.cls !== 'accessory' && _layer(fItem).cls === mLyr.cls) {
            collisionItem = fItem;
            break;
          }
        }

        var inChecklist = presentSet[_normGearName(mName)] === true;
        var inRec = _qaRecSet[_normGearName(mName)] === true;

        var actionBtns = '';
        if (inChecklist) {
          // Already on the list → do NOT offer an add that would duplicate it.
          // The state is stated instead of inferred: the user could otherwise
          // only work it out by cross-reading the checklist below.
          actionBtns = '<span class="gp-qa-btn gp-qa-btn-done" title="Already in your gear checklist">✓ In checklist</span>';
        } else if (collisionItem && collisionItem._name !== mName) {
          var colDelta = mWt - Number(collisionItem.weight || 0);
          var deltaLabel = _fmtDelta(colDelta);
          var deltaCls = colDelta <= 0 ? 'saved' : 'heavier';
          actionBtns = '<div class="gp-qa-actions-multi">' +
            '<button type="button" class="gp-qa-btn gp-qa-btn-swap ' + deltaCls + '" data-gp-qa-swap="' + _esc(collisionItem._name) + '" data-gp-qa-swap-new="' + _esc(mName) + '" data-gp-qa-cat="' + _esc(m.category || 'Essentials') + '" data-gp-qa-wt="' + mWt + '" title="Swap out ' + _esc(collisionItem._name) + ' (' + deltaLabel + ')">&#128260; Swap</button>' +
            '<button type="button" class="gp-qa-btn gp-qa-btn-second" data-gp-qa-add="' + _esc(mName) + '" data-gp-qa-cat="' + _esc(m.category || 'Essentials') + '" data-gp-qa-wt="' + mWt + '" data-gp-qa-sub="' + _esc(mSub) + '" title="Add as 2nd item of this subcategory">&#xFF0B; 2nd</button>' +
          '</div>';
        } else {
          actionBtns = '<button type="button" class="gp-qa-btn" data-gp-qa-add="' + _esc(mName) + '" data-gp-qa-cat="' + _esc(m.category || 'Essentials') + '" data-gp-qa-wt="' + mWt + '" data-gp-qa-sub="' + _esc(mSub) + '">\uFF0B Add</button>';
        }

        // Best-for temp + activity chips on the row (user request): temp via
        // the existing picker `_gpTempInfo` (GearKit bands), activity via
        // `_gpActBadgesHtml` (GearKit.actBadgeLabel) — never a private label.
        var tempI = _gpTempInfo(m);
        // Badges sit INLINE to the right of name + cat (row layout on
        // .gp-qa-info); clicking the result row opens the same item-details
        // popover the pack rows use (_buildQaDetailHtml → _detailPopover).
        rHtml += '<div class="gp-item gp-qa-result">' +
          // The item's OWN visual, not the category glyph (user report: two
          // backpacks both read 🎒). Resolved by the same owner the pack rows
          // and the detail popover use, so a row and its popover cannot show
          // two different pictures of one item.
          '<span class="gp-qa-ico">' + _itemVisual(m, _catOfItem(m), { cls: 'gp-qa-img' }) + '</span>' +
          // Both texts the filter searched carry the mark, so a hit on the
          // SUBCATEGORY ("cook") explains itself on a row whose name does not
          // contain the word ("Jetboil Flash").
          '<div class="gp-qa-info"><strong class="gp-qa-name">' + _qaHl(mName, rawTerm) + '</strong><span class="gp-qa-cat">' + _qaHl(mSub ? mSub + ' · ' + mCat : mCat, rawTerm) + '</span>' +
          '<span class="gp-qa-badges">' +
            // ONE badge owner: `_recBadge` is the same ✨ the pack rows, the
            // ghost rows and the summary print, so the search result can never
            // describe the trip's recommendation differently from the list.
            (inRec ? _recBadge() : '') +
            (inChecklist ? '<span class="gp-qa-badge gp-qa-badge-inlist" title="Already in your gear checklist">✓ In checklist</span>' : '') +
            '<span class="gp-qa-badge gp-qa-badge-temp" style="background:' + tempI.bg + ';border-color:' + tempI.bd + ';color:' + tempI.tx + ';">' + _esc(tempI.icon + ' ' + tempI.label) + '</span>' +
            _gpActBadgesHtml(m) +
          '</span></div>' +
          '<span class="gp-qa-wt">' + _fmtWt(mWt) + '</span>' +
          actionBtns +
          _buildQaDetailHtml(m, { name: mName, cat: mCat, sub: mSub, wt: mWt, collision: collisionItem && collisionItem._name !== mName ? collisionItem : null }) +
        '</div>';
      });
      // The ghost option leads the list (user request: "we need to show also
      // <button class=gp-qa-add-new> when at the gp-qa-results. place it at the
      // top") — a typed item that is not in the closet is one click away even
      // while other matches are on screen.
      qaResults.innerHTML = _qaGhostAddHtml(rawTerm) + rHtml;
    }

    if (qaInput) {
      qaInput.addEventListener('input', function () { renderQaResults(qaInput.value); });
      // Clicking the input is a SHOW, never a dismiss — the ✕ clear button
      // (data-gp-qa-clear) is the one way to dismiss the dropdown. Focus used
      // to re-render only when a term was already typed, so a click on the
      // input while results were open (or after a partial clear) could leave
      // the panel out of sync with what the bar was offering.
      qaInput.addEventListener('focus', function () { renderQaResults(qaInput.value); });
      qaInput.addEventListener('click', function () { renderQaResults(qaInput.value); });
      // ESCAPE ends the search exactly like the bar's ✕ (user request): keyboard
      // users had no way out of the results at all — the ✕ is the pointer path,
      // and every other overlay in this card already closes on Escape.
      qaInput.addEventListener('keydown', function (e) {
        if (!e || e.key !== 'Escape') return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        _dismissGearSearch(qaInput, qaResults, qaClear);
      });
    }

    // Gear Picker search — live filter while the swap drawer is open.
    var gpSearch = slotEl.querySelector ? slotEl.querySelector('[data-gp-search]') : null;
    if (gpSearch && gpSearch.addEventListener) {
      gpSearch.addEventListener('input', function () {
        var ov = _findSwapOverlay(slotEl);
        if (!ov || ov.hidden) return;
        _gpQuery = gpSearch.value || '';
        var clr = slotEl.querySelector ? slotEl.querySelector('[data-gp-clear]') : null;
        if (clr) clr.hidden = !_gpQuery;
        _renderSwapPicker(slotEl, ov, _swapActiveItem, filtered, wxCtx);
      });
      // Same contract in the gear picker: Escape is the keyboard way out of a
      // narrowed candidate list, and it uses the drawer's own clear path.
      gpSearch.addEventListener('keydown', function (e) {
        if (!e || e.key !== 'Escape') return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        _gpQuery = '';
        var ovEsc = _findSwapOverlay(slotEl);
        _dismissGearSearch(
          gpSearch,
          null,
          ovEsc && ovEsc.querySelector ? ovEsc.querySelector('[data-gp-clear]') : null);
        if (ovEsc) _renderSwapPicker(slotEl, ovEsc, _swapActiveItem, filtered, wxCtx);
      });
    }

    // Weight picker slider + numeric input keep the popover value in sync.
    var wtSlider = slotEl.querySelector('[data-gp-weight-slider]');
    var wtNum = slotEl.querySelector('[data-gp-weight-num]');
    if (wtSlider && wtSlider.addEventListener) {
      wtSlider.addEventListener('input', function () { _setWeightPopoverValue(slotEl, parseInt(wtSlider.value, 10)); });
    }
    if (wtNum && wtNum.addEventListener) {
      wtNum.addEventListener('input', function () { _setWeightPopoverValue(slotEl, parseInt(wtNum.value, 10)); });
    }

    // Keyboard
    card.addEventListener('keydown', function (e) {
      // A11y: Esc closes the swap drawer and restores focus to the trigger.
      if (e.key === 'Escape') {
        var ovK = _findSwapOverlay(slotEl);
        if (ovK && !ovK.hidden) { _closeSwapDrawer(slotEl); return; }
      }
      if (e.key === 'Enter' || e.key === ' ') {
        // The `?` is a real button, but Enter/Space comes through the same
        // delegated click path this handler already owns.
        var wxOpenKey = e.target.closest('[data-gp-wx-open]');
        if (wxOpenKey) { e.preventDefault(); wxOpenKey.click(); return; }
        var cb = e.target.closest('[data-gp-cb]');
        // Recommendation-row pack checkboxes (data-gp-cb-pack) behave like
        // the real ones: Enter/Space clicks them, and the click bubbles to
        // the row's action (Pack / Add to Closet).
        var recCb = cb ? null : e.target.closest('[data-gp-cb-pack]');
        if (cb || recCb) { e.preventDefault(); (cb || recCb).click(); }
      }
    });
  }

  // ── Focus survives this widget's OWN re-mounts ──────────────────────
  // Every pack action (tick, add, unpack, quick-add) ends by calling
  // mountGearPackWidget again, and that replaces slotEl.innerHTML wholesale.
  // The control the user just activated is destroyed with it, so focus falls
  // to <body> and a keyboard user has to Tab back from the top of the card
  // after every single change — the visible "jump" behind the flashing.
  //
  // The card's controls carry stable data-* identities, so record WHICH
  // control had focus before the rewrite and re-focus its rebuilt twin after.
  // Deliberately best-effort: if the twin is gone (the row was deleted, the
  // control moved) focus is simply left alone, which is what a browser does
  // for a removed element anyway.
  //
  // Identity is resolved by SCANNING for the attribute and comparing the
  // VALUE, never by interpolating it into a selector — item names are user
  // data, and a quoted selector is an injection seam.
  var GP_FOCUS_KINDS = [
    { kind: 'cb', own: 'data-gp-cb', host: 'data-gp-item' },
    { kind: 'cbpack', own: 'data-gp-cb-pack', host: 'data-gp-item' },
    { kind: 'cbmissing', own: 'data-gp-cb-pack', host: 'data-gp-missing' },
    { kind: 'wx', own: 'data-gp-wx-open', host: null },
    { kind: 'act', own: 'data-gp-action', host: null },
  ];

  function _gpAttrValue(el, attr) {
    try { return el && typeof el.getAttribute === 'function' ? el.getAttribute(attr) : null; }
    catch (_) { return null; }
  }
  function _gpClosest(el, sel) {
    try { return el && typeof el.closest === 'function' ? el.closest(sel) : null; } catch (_) { return null; }
  }
  // Find an element under `root` whose `attr` equals `value` (no selector
  // interpolation). Returns null when absent.
  function _gpFindByAttr(root, attr, value) {
    var nodes = null;
    try { nodes = root && root.querySelectorAll ? root.querySelectorAll('[' + attr + ']') : null; } catch (_) { return null; }
    if (!nodes) return null;
    for (var i = 0; i < nodes.length; i++) {
      if (_gpAttrValue(nodes[i], attr) === value) return nodes[i];
    }
    return null;
  }
  // Snapshot the focused control as a small, stable descriptor (or null).
  function _gpCaptureFocusKey(slotEl) {
    try {
      if (typeof document === 'undefined') return null;
      var active = document.activeElement;
      if (!active || !slotEl) return null;
      // Only OUR slot's controls — never steal focus from another surface.
      if (active !== slotEl && !_gpClosest(active, '.at-card')) return null;
      for (var k = 0; k < GP_FOCUS_KINDS.length; k++) {
        var spec = GP_FOCUS_KINDS[k];
        var own = _gpAttrValue(active, spec.own);
        if (own === null) continue;
        // data-gp-cb is a valueless marker; a keyed
        // attribute (action / item name) is the identity.
        var keyVal = own === '' ? null : own;
        if (spec.host) {
          var hostEl = _gpClosest(active, '[' + spec.host + ']');
          var hostVal = _gpAttrValue(hostEl, spec.host);
          if (hostVal === null) continue;
          return { kind: spec.kind, host: spec.host, hostVal: hostVal, val: keyVal };
        }
        return { kind: spec.kind, host: null, hostVal: null, val: keyVal };
      }
    } catch (_) {}
    return null;
  }
  function _gpRestoreFocusKey(slotEl, key) {
    if (!slotEl || !key) return;
    try {
      var target = null;
      for (var k = 0; k < GP_FOCUS_KINDS.length; k++) {
        var spec = GP_FOCUS_KINDS[k];
        if (spec.kind !== key.kind) continue;
        var ownEls = slotEl.querySelectorAll ? slotEl.querySelectorAll('[' + spec.own + ']') : null;
        if (!ownEls) return;
        for (var i = 0; i < ownEls.length; i++) {
          if (key.host) {
            // The host identity must match too, so two rows' checkboxes with
            // the same marker value never cross-focus.
            var h = _gpClosest(ownEls[i], '[' + key.host + ']');
            if (_gpAttrValue(h, key.host) !== key.hostVal) continue;
          }
          if (key.val !== null && _gpAttrValue(ownEls[i], spec.own) !== key.val) continue;
          target = ownEls[i];
          break;
        }
        break;
      }
      if (target && typeof target.focus === 'function') target.focus();
    } catch (_) {}
  }

  // Weather-envelope sync — the pack's weather band is widened by the trip's
  // ROUTE-WIDE worst hour (`GearPackCore._envelopeTripHazard`), so a pack built
  // before the envelope landed is built from the origin's weather alone: the
  // gear recommendations, the trigger pills and the weight advice all describe
  // a narrower trip than the one the user is walking.
  //
  // The envelope resolves asynchronously and now resolves at EVERY boot (see
  // src/services/TripEnvelopeService.mjs), so the mount that renders first is
  // reliably the mount that renders too early. Bound once and fanned out to
  // every LIVE mount, exactly like the hydration bridge above, because the
  // dashboard pack card and the Active Trip inspector's pack can both be on
  // screen and must never disagree about the trip's weather.
  var _gpEnvWired = false;
  function _gpWireEnvelopeChannel() {
    try {
      if (_gpEnvWired || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
      _gpEnvWired = true;
      var evt = (window.TripEnvelope && window.TripEnvelope.EVENT) || 'td:weather-envelope-updated';
      window.addEventListener(evt, function () {
        var live = _gpLiveMounts();
        for (var i = 0; i < live.length; i++) {
          try { mountGearPackWidget(live[i].slot, live[i].props || {}); } catch (_) { /* best-effort */ }
        }
      });
    } catch (_) { /* no event seam — the pack reads the value on its next render */ }
  }

  function unmountGearPackWidget(slotEl) {
    // The plugin-gate wire is per slot and must not outlive it: a detached card
    // listening for `td:plugins-applied` would re-mount itself into nothing.
    try {
      if (slotEl && slotEl.__gpHydGateOff && typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('td:plugins-applied', slotEl.__gpHydGateOff);
        slotEl.__gpHydGateOff = null;
      }
    } catch (_) {}
    // The shell-mode subscription is per slot too: a detached card must not try
    // to re-mount itself when the workspace crosses dashboard ⇄ deployed.
    try {
      if (slotEl && slotEl.__gpModeOff && typeof slotEl.__gpModeOff === 'function') {
        slotEl.__gpModeOff();
      }
      if (slotEl) { slotEl.__gpModeOff = null; slotEl.__gpModeSeen = ''; }
    } catch (_) { try { if (slotEl) slotEl.__gpModeOff = null; } catch (_e) {} }
    // Drop this slot's live-mount record FIRST: a later td:hydration-changed
    // must not re-mount a torn-down surface (the contract
    // HydrationTrackerWidget's unmount already follows), and an entry left
    // behind keeps the detached slot + its props alive.
    _gpDropMount(slotEl);
    // The inline weight picker is a shared modal destroyed again on the next
    // mount — too late: its instance and trigger element would outlive the
    // card. Release it only when THIS slot owns it (another surface may have
    // the modal open).
    if (_weightPickerSlot === slotEl) {
      if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') {
        try { _weightPickerApi.destroy(); } catch (_) { /* best-effort */ }
      }
      // A teleported overlay would outlive the card it belongs to (it lives on
      // <body> while open, and its home is this slot's now-discarded markup).
      if (_gpWeightOv && _gpWeightOv.parentNode && typeof _gpWeightOv.remove === 'function') {
        try { _gpWeightOv.remove(); } catch (_) { /* best-effort */ }
      }
      _gpWeightOv = null;
      _gpWeightOvHome = null;
      _weightPickerApi = null;
      _weightPickerSlot = null;
      _weightActiveName = null;
      _weightPickerProps = null;
      _weightTriggerEl = null;
    }
    // If THIS surface's Edit Pack modal is open (teleported to <body> with a
    // document keydown Escape listener), close it FIRST — _closeEditPackModal
    // removes the body node AND removes the keydown listener, so unmounting
    // mid-edit can never leak a global listener or an orphaned modal. Only the
    // owner closes it: another surface may have the modal open (the AT tool
    // panel's modal while the AT canvas card unmounts), and closing that one
    // would re-mount a slot this unmount is tearing down.
    if (_gearPackEditModalController.ownsSlot(slotEl)) {
      try { _gearPackEditModalController.close({ remount: false, slot: slotEl }); } catch (_) { /* best-effort */ }
    }
    // The hint and its dim live on #shell, not in the slot, so the wipe below
    // cannot reach them — retire them here so an unmounted card never leaves a
    // darkened app behind a badge pointing at nothing.
    try { _gpStratHintHide(); } catch (_) {}
    if (slotEl) slotEl.innerHTML = '';
    // If a dialog is open (teleported to <body>), the card wipe above can't
    // reach it — detach it explicitly so no orphaned modal survives. Ownership
    // is per surface: another mounted pack (the AT tool panel beside this AT
    // canvas card) may have the dialog open, and destroying it would close a
    // session this unmount has no business touching.
    if (_gpOverlayOwnedBy(_gpSwapOvHome, slotEl)) {
      if (_gpSwapOv && _gpSwapOv.parentNode) {
        try { _gpSwapOv.parentNode.removeChild(_gpSwapOv); } catch (_) {}
      }
      // …and release the scroll lock its modal held, or a torn-down card leaves
      // the page frozen with no dialog on it.
      try { if (window.GearSwapDialog && window.GearSwapDialog.lockScroll) window.GearSwapDialog.lockScroll(false); } catch (_) {}
      _gpSwapOv = null;
      _gpSwapOvHome = null;
    }
    if (_gpOverlayOwnedBy(_gpSummaryOvHome, slotEl)) {
      if (_gpSummaryOv && _gpSummaryOv.parentNode) {
        try { _gpSummaryOv.parentNode.removeChild(_gpSummaryOv); } catch (_) {}
      }
      _gpSummaryOv = null;
      _gpSummaryOvHome = null;
    }
    if (_gpOverlayOwnedBy(_gpDriftOvHome, slotEl)) {
      if (_gpDriftOv && _gpDriftOv.parentNode) {
        try { _gpDriftOv.parentNode.removeChild(_gpDriftOv); } catch (_) {}
      }
      _gpDriftOv = null;
      _gpDriftOvHome = null;
    }
    _removeMobileBar(slotEl);
  }

  // ── Inject styles ────────────────────────────────────────────────────
  var STYLE_ID = 'gp-widget-styles';
  if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '.widget .w-h.gp-main-header { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding-bottom:0; border-bottom:none; position:relative; } ' +
      // The 16px lead-in belongs to the EXPANDED card only. In the collapsed
      // (mini) state the header is a FIXED 30px band whose box the mini
      // contract owns, and a widget may not restate a box property on the
      // card, its header band or the preview row (AGENTS §4.3). Shipped
      // unguarded this margin was THE reason the Gear Pack mini cut its own
      // content off: header 30px + 16px margin ate 46px of the 58px interior,
      // leaving the preview row 12px of its 28 (measured on the served app —
      // user report: "gear pack widget -> active trip mini. shows some
      // elements offscreen or cutoff").
      '.widget:not([data-widget-state="mini"]) .w-h.gp-main-header { margin-bottom:16px; } ' +
      // V3 parity: the shell's .widget .w-h chrome (0,2,0) would beat the
      // plain .gp-main-header (0,1,0) and add a divider + bottom padding that
      // pushes the row's visual center off. Scoped under .widget .w-h so this
      // rule WINS the cascade; the ⋯ trigger centers via margin-left:auto.
      // Title block (🌊 Gear Pack + activity/night badges) is hidden (user
      // request: not needed). Markup stays so the mockup-parity map and any
      // string checks keep resolving; the header still hosts gp-main-actions.
      '.gp-main-left { display:none; } ' +
      '.gp-main-title { font-family:Sora,sans-serif; font-weight:850; font-size:15px; line-height:1.1; letter-spacing:0.8px; text-transform:uppercase; color:var(--text-primary,#f8fafc); margin:0; display:flex; align-items:center; gap:8px; flex-wrap:wrap; } ' +
      '.activity-badge { font-size:10px; font-weight:800; font-family:Plus Jakarta Sans,sans-serif; padding:2px 8px; border-radius:20px; display:inline-flex; align-items:center; gap:4px; text-transform:uppercase; letter-spacing:0.4px; } ' +
      '.activity-badge.alpine { background:rgba(6,182,212,0.18); color:var(--accent,#06b6d4); border:1px solid rgba(6,182,212,0.4); } ' +
      '.activity-badge.sub-activity { background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.3); } ' +
      // Backpack advisory rides an OWN gc-card on the modal side — chrome
      // (border/pad/bg/radius) comes from .gc-card; this class only stacks
      // cap + chips and hides when the slot has nothing to measure.
      '.gp-bp-advisory { display:flex; flex-direction:column; gap:7px; } ' +
      '.gp-bp-verdicts { display:flex; flex-direction:column; gap:7px; } ' +
      '.gp-em-side [data-gp-em-advisory]:empty { display:none; } ' +
      // ── The pack advice card (GearAdviceWidget) ─────────────────────────
      // It rides the same `.gc-card` side-panel chrome as the advisory beside
      // it, and takes the ADVICE tint (the purple token) rather than the
      // card's default amber top edge. Two classes, not one: `.gc-card` is
      // injected by GearCategoryWidget's own style payload, so a single-class
      // override would be decided by style-element insertion order.
      '.gp-em-side [data-gp-em-advice]:empty { display:none; } ' +
      '.gc-card.gpa-card { border-top-color:var(--accent-purple,#a78bfa); background:linear-gradient(180deg,rgba(167,139,250,0.08),rgba(255,255,255,0.02)); } ' +
      // SWAP rows (Pack advice, user request: guide the pack you already hold).
      // A swap is TWO STACKED LINES (user request: "lets have 2 rows, on the top
      // the old item, and below the new item and a delta and swap button to the
      // right (just an icon)"). Line 1 is the item leaving the pack, line 2 the
      // one taking its place, and each carries its OWN weight at its own right
      // edge — "450 g" belongs to the name above it, "130 g" to the one below.
      // The saving and the press keep their own columns right of both lines.
      // TWO CLASSES, deliberately: `.gpa-row` below sets `display:flex` and
      // is emitted LATER in this payload, so at equal specificity it won the
      // cascade and every column here was inert — the row packed left and
      // neither the weights nor the ⇄ press reached the right edge. The pair
      // selector makes the column layout win on specificity, not on order.
      '.gpa-row.gpa-row--swap { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; column-gap:8px; padding:6px 0; } ' +
      '.gpa-row--swap .gpa-swap-lines { min-width:0; display:flex; flex-direction:column; gap:2px; } ' +
      '.gpa-row--swap .gpa-swap-lines[data-gpa-open-swap], .gpa-row--swap .gpa-swap-lines[data-gpa-open-swap-from] { cursor:pointer; border-radius:8px; padding:2px 4px; margin:-2px -4px; } ' +
      // NO HOVER TINT on the press target (user request 2026-11-20: "remove the
      // highlighting when hovering"). The two lines are already the row's name
      // and its replacement, and the row paints its own marker when the swap
      // costs fit — a grey box under the cursor added a second highlight that
      // said nothing. The cursor and the focus ring still say it is a press.
      '.gpa-row--swap .gpa-swap-lines[data-gpa-open-swap]:focus-visible, .gpa-row--swap .gpa-swap-lines[data-gpa-open-swap-from]:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:1px; } ' +
      '.gpa-row--swap .gpa-swap-line { display:flex; align-items:baseline; gap:8px; min-width:0; font-size:11px; line-height:1.35; } ' +
      // A line's weight never wraps: a number broken after its unit reads as a
      // different value (user report: "-195 g shows in 2 lines whereas 230 g is
      // shown in 1, so it feels weird").
      '.gpa-row--swap .gpa-swap-line .gpa-wt { margin-left:auto; flex:none; font-size:10px; font-variant-numeric:tabular-nums; color:var(--text-tertiary,#94a3b8); white-space:nowrap; } ' +
      '.gpa-row--swap .gpa-swap-old .gpa-name { min-width:0; overflow-wrap:anywhere; } ' +
      '.gpa-row--swap .gpa-swap-new .gpa-to { min-width:0; overflow-wrap:anywhere; color:var(--text-primary,#f8fafc); font-weight:650; } ' +
      // BOTH weights share ONE right edge, so the two figures read as a
      // column instead of drifting with the length of the name beside them.
      // The base row lets the candidate name grow (right for the old
      // single-line shape) — which ate every pixel the weight's
      // `margin-left:auto` needed, leaving `130 g` floating mid-row under a
      // flush `450 g` (caught on the rendered card, not by the numbers).
      '.gpa-row--swap .gpa-swap-line .gpa-name, .gpa-row--swap .gpa-swap-line .gpa-to { flex:0 1 auto; } ' +
      // The arrow belongs to the REPLACEMENT line, so the lower line reads as
      // "what takes over" — and it stays a style, not text to be narrated.
      '.gpa-row--swap .gpa-swap-new .gpa-to::before { content:"\u2192"; margin-right:6px; color:var(--text-muted,#64748b); font-weight:400; } ' +
      // One unbroken figure, for the same reason as the weights.
      '.gpa-row--swap .gpa-save { justify-self:end; align-self:center; white-space:nowrap; } ' +
      // Icon-only, still a 44px target: the two lines above already name what is
      // swapped, so the press states it to assistive tech and shows the glyph.
      '.gpa-row--swap .gpa-swap-ico { font-family:inherit; justify-self:end; align-self:center; width:44px; min-width:44px; height:44px; min-height:44px; padding:0; margin:0; display:inline-flex; align-items:center; justify-content:center; font-size:16px; line-height:1; } ' +
      // The MODE-TRADE swap row keeps its Swap tag, so the tag takes the first
      // column and the two lines share the rest. Without this the tag landed in
      // the lines' column (the base rule is 1fr|auto|auto) and the names were
      // squeezed into a weight cell.
      '.gpa-row.gpa-row--tagged { grid-template-columns:auto minmax(0,1fr) auto; } ' +
      // The glyph that stands in for "swapped for": a direction, not a sentence,
      // so it is painted rather than translated \u2014 the swap lines carry the same
      // one for the same reason.
      '.gpa-to--arrow::before { content:"\u2192"; margin-right:6px; color:var(--text-muted,#64748b); font-weight:400; } ' +
      '.gpa-wt--before { opacity:0.55; text-decoration:line-through; font-variant-numeric:tabular-nums; } ' +
      '.gpa-save { color:var(--success,#34d399); font-variant-numeric:tabular-nums; font-weight:750; white-space:nowrap; } ' +
      '.gpa-btn--mini { font-family:inherit; min-height:44px; min-width:44px; padding:6px 12px; font-size:11px; } ' +
      '.gpa-head { display:flex; align-items:center; gap:8px; } ' +
      '.gpa-title { font-weight:800; font-size:12.5px; color:var(--text-primary,#f8fafc); } ' +
      '.gpa-mode { margin-left:auto; font-size:10.5px; color:var(--text-tertiary,#94a3b8); } ' +
      // The caption is the head's spacer: it carries `margin-left:auto`, so a
      // card that states NO caption (manual) would have pulled the collapse
      // switch up against the title. The toggle owns the edge in its own right,
      // so the header keeps its shape whether or not there is a caption.
      '.gpa-head .br-card-toggle { margin-left:auto; } ' +
      '.gpa-body { margin-top:9px; display:flex; flex-direction:column; gap:8px; } ' +
      '.gpa-block { display:flex; flex-direction:column; gap:8px; } ' +
      // The starters block is walled off by a hairline on each edge (user
      // request 2026-11: "add a top and bottom horizontal separator line") —
      // it is the one block that asks for an ACTION, not a report.
      '.gpa-block.gpa-starters { padding:8px 0; border-top:1px solid rgba(255,255,255,0.07); border-bottom:1px solid rgba(255,255,255,0.07); } ' +
      '.gpa-headline { font-family:Sora,Inter,sans-serif; font-weight:800; font-size:12.5px; line-height:1.35; color:var(--text-primary,#f8fafc); } ' +
      // ── A swap that may not suit the trip is MARKED ON ITS OWN ROW (user
      // request 2026-11-18): amber, not red — it still saves real weight, it
      // just costs fit. The row states which swap, the ⚠ opens its reason
      // underneath, and there is no separate summary to match back by name.
      // The warn row is the dialog trigger now (user request 2026-11-20), so it
      // reads as pressable and keeps a visible focus ring — the ⚠ button and the
      // inline reason are gone.
      '.gpa-row.gpa-row--warn { position:relative; flex-wrap:wrap; border-left:2px solid rgba(251,191,36,0.55); background:rgba(251,191,36,0.06); cursor:pointer; padding-left:8px; } ' +
      // The corner mark: a stroke triangle pinned to the row's top-left, on
      // the tinted edge itself. It states WHY the row is tinted, so the warning
      // is not carried by colour alone (user request 2026-12-13).
      '.gpa-row--warn .gpa-warn-corner { position:absolute; top:0; left:-2px; display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; border-bottom-right-radius:5px; background:rgba(251,191,36,0.95); color:#1c1917; pointer-events:none; } ' +
      '.gpa-row--warn .gpa-warn-corner svg { display:block; } ' +
      '.gpa-row--warn:hover { background:rgba(251,191,36,0.11); } ' +
      '.gpa-row--warn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; } ' +
      '.gpa-note { margin:0; font-size:11px; line-height:1.45; color:var(--text-tertiary,#94a3b8); } ' +
      '.gpa-rows { margin:0; padding:0; list-style:none; display:flex; flex-direction:column; } ' +
      // CONDENSED (user request: "in this case we could save some height can
      // you make it more condensed?"). A row's tall element is its 44px press,
      // so the row's own padding and typography were pure overhead on top of
      // it: the row is now exactly as tall as the control it must contain
      // (44px instead of 50px), with the same touch target and hairline.
      '.gpa-row { display:flex; align-items:center; gap:6px; padding:0; font-size:11px; border-top:1px solid rgba(255,255,255,0.05); } ' +
      '.gpa-row:first-child { border-top:0; } ' +
      // The per-row ADD press, for a trade the block will not write as a list.
      // Same icon-only 44px target as the swap press, and the weight keeps its
      // own `margin-left:auto` edge to its left.
      '.gpa-row .gpa-add-ico { font-family:inherit; flex:none; width:44px; min-width:44px; height:44px; min-height:44px; padding:0; margin:0; display:inline-flex; align-items:center; justify-content:center; font-size:16px; line-height:1; } ' +
      '.gpa-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-primary,#f8fafc); } ' +
      // The pick that takes a dropped row's place, behind a CSS arrow. It
      // shrinks like the name does rather than pushing the weight off the row.
      '.gpa-to { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:10.5px; color:var(--text-tertiary,#94a3b8); } ' +
      '.gpa-wt { margin-left:auto; flex:none; font-variant-numeric:tabular-nums; color:var(--text-tertiary,#94a3b8); } ' +
      '.gpa-tag { flex:none; font-size:8.5px; font-weight:800; letter-spacing:.04em; text-transform:uppercase; padding:1px 6px; border-radius:99px; } ' +
      '.gpa-tag--drop { color:#fca5a5; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.30); } ' +
      '.gpa-tag--add { color:#6ee7b7; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.30); } ' +
      // A SWAP is neither half: one slot trading its row for a lighter one. Its
      // own tint keeps it from reading as "this pack gains an item" (green) or
      // "this pack loses gear" (red) — the two ways the same row was misread.
      '.gpa-tag--swap { color:#93c5fd; background:rgba(96,165,250,0.14); border:1px solid rgba(96,165,250,0.35); } ' +
      '.gpa-acts { display:flex; align-items:center; gap:8px; flex-wrap:wrap; } ' +
      '.gpa-btn { margin:0; width:auto; min-height:44px; display:inline-flex; align-items:center; gap:6px; padding:8px 13px; border-radius:9px; border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.05); color:var(--text-primary,#f8fafc); font:inherit; font-size:11.5px; font-weight:700; cursor:pointer; } ' +
      '.gpa-btn:hover { background:rgba(255,255,255,0.10); } ' +
      '.gpa-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gpa-btn--primary { font-family:inherit; background:rgba(167,139,250,0.20); border-color:rgba(167,139,250,0.55); font-weight:800; } ' +
      // The Ultralight shortcut is a SECONDARY action beside the card's primary
      // one, so it states what it does without the filled treatment that means
      // "this is the write" (`gpa-btn--primary`).
      '.gpa-btn--ghost { background:rgba(167,139,250,0.10); border-color:rgba(167,139,250,0.40); color:#c4b5fd; } ' +
      '.gpa-btn--ghost:hover { background:rgba(167,139,250,0.18); } ' +
      // REVERSE action (Undo). It is deliberately NOT `--primary`: it co-exists
      // with the write in every state it appears in (`canUndo` renders it after
      // the body), so promoting it would put two primaries on one card. And
      // leaving it on the bare base was what made it read as DISABLED —
      // rgba(255,255,255,0.05) on a 0.14 border is the disabled treatment (spec
      // §9.1o). A third hue is what makes the hierarchy legible without counting
      // fills: purple is the write, purple-ghost a secondary forward action, and
      // amber — the app's reversal/caution hue — this one.
      //
      // The fill sits BELOW `--primary`'s 0.20 on purpose. Present enough to be
      // clearly pressable, quiet enough that it never competes with the write.
      // Starter chips: the closet's own empty-row chip shape (`\u271A Pack`) at
      // the card's scale. 44px target, `margin:0` so the shared form-control
      // reset stays the only owner of the margin (§5.1).
      //
      // They are a compact ROW of SELECTORS now, not columns of previews: the
      // chip picks which category the one list below shows, and that list's own
      // button is the write. Measured reason — five `flex-wrap` preview columns
      // rendered at 138/109/160/126px across three ragged rows in a 360px side
      // column, with a different left border on each (`.freebuff/gp-starters-measure.cjs`).
      '.gpa-chips { display:flex; flex-wrap:wrap; gap:4px; } ' +
      '.gpa-chip { margin:0; width:auto; min-height:32px; display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border-radius:8px; border:1px solid rgba(6,182,212,0.42); background:rgba(6,182,212,0.10); color:#7dd3fc; font:inherit; font-size:10.5px; font-weight:700; cursor:pointer; } ' +
      '.gpa-chip:hover { background:rgba(6,182,212,0.20); color:#e0f2fe; } ' +
      '.gpa-chip:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      // The SELECTED chip is filled, not merely tinted: with the list below it,
      // "which of these am I looking at" has to be answerable at a glance.
      '.gpa-chip[aria-pressed="true"] { background:rgba(6,182,212,0.30); border-color:rgba(6,182,212,0.75); color:#e0f2fe; } ' +
      '.gpa-chip-n { font-size:9.5px; font-variant-numeric:tabular-nums; padding:1px 6px; border-radius:99px; background:rgba(6,182,212,0.22); color:#a5f3fc; } ' +
      '.gpa-chip-wt { font-size:9.5px; font-weight:600; font-variant-numeric:tabular-nums; color:var(--text-tertiary,#64748b); } ' +
      // ONE list, full width, for the selected category.
      //
      // The weight is `flex:none` at the right edge and the name is `flex:1`, so
      // the grams form a GUTTER that lines up down the column — which is what the
      // old five-column layout could not do, and the reason one category with no
      // weights used to look broken next to one with weights everywhere.
      '.gpa-items-wrap { display:flex; flex-direction:column; gap:8px; margin-top:10px; } ' +
      '.gpa-items-cap { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; font-size:11px; color:var(--text-secondary,#94a3b8); } ' +
      '.gpa-items-cat { font-weight:700; color:var(--text-primary,#f8fafc); } ' +
      '.gpa-items { margin:0; padding:0; list-style:none; display:flex; flex-direction:column; min-width:0; } ' +
      // The row reads left to right as "what it is, what it is called and why,
      // how much it weighs": the badge is the FIRST cell, the name with its
      // reason underneath is the second, and the grams stay a gutter at the right
      // edge so they line up down the column.
      //
      // CENTRED, not baseline-aligned: the middle cell is two lines tall
      // (name + its reason), and a baseline row pinned the single-line glyph and
      // the grams to the NAME's baseline, so both sat high against the block
      // (user report: "the emoji icon and the weight field aren't vertically
      // centered"). A one-line row centres the same as it baselined, so nothing
      // moves where the reason is absent.
      '.gpa-item { display:flex; align-items:center; gap:9px; min-width:0; padding:5px 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:11.5px; line-height:1.4; color:var(--text-secondary,#94a3b8); } ' +
      '.gpa-item-meta { flex:none; display:inline-flex; flex-wrap:wrap; align-items:baseline; gap:4px; } ' +
      // The row's tier badge. ONE word and ONE tint (amber): the word is the
      // claim, the tint only ranks it.
      // The forecast mark. Copy, not chrome, so the word carries it — the tint is
      // only there to make the few forecast-added rows findable at a glance.
      '.gpa-item-fc { flex:none; font-size:9px; font-weight:800; letter-spacing:0.04em; padding:1px 5px; border-radius:4px; color:#fcd34d; border:1px solid rgba(245,158,11,0.40); background:rgba(245,158,11,0.10); } ' +
      // Secondary, not tertiary: this is a sentence the user is meant to READ, and
      // tertiary composites to 3.71:1 at this size — the same measurement that put
      // the grams on secondary above.
      '.gpa-item-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      // The name and its \u2728 badge are one line, so the mark trails the name
      // the way the checklist rows print it instead of leading the row.
      '.gpa-item-name-line { display:flex; align-items:center; gap:5px; min-width:0; } ' +
      '.gpa-item-name-line .gp-badge { flex:none; } ' +
      '.gpa-item-why { min-width:0; font-size:10.5px; color:var(--text-secondary,#94a3b8); } ' +
      '.gpa-done { display:flex; flex-direction:column; gap:5px; } ' +
      // The meals step is a rule-separated aside: adjacent advice, not another
      // verdict about the pack above it.
      '.gpa-meals-nudge { padding-top:9px; border-top:1px solid rgba(255,255,255,0.06); } ' +
      '.gpa-item:last-child { border-bottom:0; } ' +
      '.gpa-item-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      // Tertiary is RIGHT here and it is measured, not lazy: composited against
      // the card's real background `#64748b` is **3.71:1** and `#94a3b8` is
      // **6.88:1** at the same 11px. Grams are a lookup aid beside a name the
      // user is reading, not the payload — but they still have to clear AA, so
      // they take the same tier as the names rather than the note's.
      '.gpa-item-wt { flex:none; font-variant-numeric:tabular-nums; } ' +
      '.gpa-item-wt--none { color:var(--text-tertiary,#64748b); } ' +
      // The row's glyph, in the same gutter the checked rows use for their emoji
      // so a name never starts at a different edge depending on its icon.
      '.gpa-item-ico { flex:none; width:1.25em; text-align:center; font-size:12.5px; line-height:1.4; } ' +
      // ONE ROW, ONE PRESS. Sized as the card's other mini presses (26px) rather
      // than the 44px global target: this is a dense helper list beside the
      // category-wide press, and every row it sits on is still reachable through
      // that one press \u2014 a 44px control here would double the list's height
      // and push the category write off screen.
      '.gpa-item-add { flex:none; align-self:center; width:26px; height:26px; min-width:26px; padding:0; margin:0; display:inline-flex; align-items:center; justify-content:center; border-radius:7px; border:1px solid rgba(6,182,212,0.35); background:rgba(6,182,212,0.12); color:#22d3ee; font-family:inherit; font-size:13px; font-weight:900; line-height:1; cursor:pointer; transition:background 0.14s ease, border-color 0.14s ease; } ' +
      '.gpa-item-add:hover { background:rgba(6,182,212,0.24); border-color:#06b6d4; } ' +
      '.gpa-item-add:focus-visible { outline:2px solid #22d3ee; outline-offset:2px; } ' +
      '.gpa-note--total { margin:10px 0 0; } ' +
      '.gpa-empty { display:flex; flex-direction:column; gap:5px; } ' +
      '.gpa-empty-t { font-weight:700; font-size:12px; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-bp-cap { display:flex; justify-content:space-between; align-items:center; gap:10px; font-size:11.5px; color:var(--text-secondary,#94a3b8); font-weight:600; } ' +
      '.gp-bp-cap b { color:var(--accent,#06b6d4); font-weight:800; } ' +
      '.gp-bp-chip { display:flex; align-items:center; gap:9px; font-size:11.5px; padding:8px 11px; border-radius:9px; border:1px solid; line-height:1.35; } ' +
      '.gp-bp-chip .ic { font-size:15px; flex-shrink:0; } ' +
      '.gp-bp-chip .right { margin-left:auto; white-space:nowrap; font-weight:800; font-size:11px; } ' +
      '.gp-bp-chip--switch { align-items:flex-start; } ' +
      '.gp-bp-chip--switch .ic { margin-top:2px; } ' +
      '.gp-bp-chip-content { display:flex; flex-direction:column; gap:8px; flex:1 1 auto; min-width:0; } ' +
      '.gp-bp-chip-text { min-width:0; } ' +
      '.gp-bp-chip-actions { display:flex; gap:8px; flex-wrap:wrap; } ' +
      '.gp-bp-chip-actions .gpa-btn { flex:1 1 9.5rem; justify-content:center; min-height:40px; } ' +
      // The mode-delta chip is a BUTTON (it opens the item-by-item comparison),
      // so it carries the resets the legacy unscoped `button { width:100%;
      // margin-top }` rules would otherwise impose, the app's focus ring, and a
      // target at least as tall as the rest of this card's controls. Scoped to
      // the class — never a bare element rule (AGENTS.md §5.1).
      'button.gp-bp-chip { width:100%; margin:0; padding:8px 11px; font-family:inherit; font-size:11.5px; font-weight:inherit; text-align:left; cursor:pointer; min-height:44px; transition:background 0.14s ease, border-color 0.14s ease; } '+
      'button.gp-bp-chip:hover:not(:disabled):not([aria-disabled="true"]) { border-color:rgba(110,231,183,0.6); background:rgba(16,185,129,0.14); } '+
      'button.gp-bp-chip:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } '+
      'button.gp-bp-chip:disabled, button.gp-bp-chip[aria-disabled="true"] { opacity:.55; cursor:not-allowed; } '+
      '.gp-bp-chip--ok { background:rgba(16,185,129,0.08); border-color:rgba(16,185,129,0.3); color:#6ee7b7; } ' +
      '.gp-bp-chip--amber { background:rgba(245,158,11,0.08); border-color:rgba(245,158,11,0.35); color:#fcd34d; } ' +
      '.gp-bp-chip--red { background:rgba(239,68,68,0.08); border-color:rgba(239,68,68,0.35); color:#fca5a5; } ' +
      '.gp-bp-chip--info { background:rgba(59,130,246,0.07); border-color:rgba(59,130,246,0.3); color:#93c5fd; } ' +
      // The Base Pack Weight advice the card absorbed from the weight card's
      // retired ⓘ popover: a warning tone that reads as "do this", not "this is
      // bad news" (the red variant is reserved for an over-comfort load).
      // width:auto + margin:0 + flex:0 0 auto neutralize the legacy unscoped
      // `button { width:100%; margin-top:25px }` / `input, select, button {
      // width:100%; margin-top:10px; padding:20px; font-size:20px }` from
      // forms.css — the filter CTA stretches full-width and gets
      // pushed down (same pattern as the .gp-action-btn reset above).
      // The bar itself does NOT scroll (user report: the strip scrolled
      // VERTICALLY as well as horizontally). It used to carry
      // `overflow-x:auto`, which makes the visible y-axis compute to `auto`
      // — and the tabs' deliberate `margin:-22px 0` port-growth below then
      // became 22px of vertical scroll on the row (measured in Chromium:
      // scrollHeight 68 > clientHeight 46). With overflow visible the
      // overhang simply paints — the intent of that negative margin — and
      // horizontal scrolling lives ONLY on .gp-category-tabs, where the
      // grown scroll port is.
      // RESKIN (user request: "the bg and border is all wrong, can you redo, reskin
      // and do it again"). The bar used to paint its own gradient wash AND the
      // strip inside it painted a second, lighter one on top — two backdrops for
      // one control, a dark halo around a pill that was already a surface, and a
      // border on neither. The bar is now layout only; the STRIP is the single
      // surface, with one hairline border and the slate the panels use.
      // GAP ABOVE AND BELOW (user request: "add some top and bottom gap"). The
      // spacing is the BAR's margin, not its padding, on purpose: the strip
      // inside it is grown by 14px top and bottom (its `margin:-14px 0` scroll
      // port, which is what keeps the 44px tap expander unclipped). Padding here
      // would be eaten by that overhang — the strip would paint straight over it
      // and the visible gap would be 14px smaller than declared. An outer margin
      // is unaffected by anything the child does.
      '.gp-filter-bar { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:0; margin:4px 0 8px; background:none; border:0; } ' +
      //  The strip SCROLLS, and a scroll container clips hit testing, so the
      //  tap target and the visible row have to be reconciled. CONDENSED (user
      //  request: "make this more condensed (less height)"): the chip is a
      //  30px pill again, and the 44px target comes from the transparent
      //  `::after` expander plus a grown scroll port — 7px of vertical padding
      //  cancelled by an equal negative margin, so the port is 44px while the
      //  strip still measures 30px on screen and clips nothing.
      // MINIMAL RESKIN (user request: "a bit more similar to .stats-cat-chip …
      // so it is a bit more minimalistic"). The strip is layout only — no slab,
      // no inset sheen — and each tab is its own bordered chip: 999px radius,
      // hairline edge on a 3% wash, cyan edge + tint when active, and a plain
      // faint count in parentheses instead of a filled mono badge. overflow-y
      // is stated `hidden`: horizontal scrolling only, by contract.
      '.gp-category-tabs { display:flex; align-items:center; gap:6px; background:none; border:0; box-shadow:none; border-radius:0; padding:7px 0; margin:-7px 0; overflow-x:auto; overflow-y:hidden; scrollbar-width:none; } ' +
      // TONED DOWN (user request 2026-11): the filter row is wayfinding, not a
      // control panel. Same 30px pill and 44px tap expander, but a hairline edge
      // on a 2% wash and a lighter label so the catalogue below leads.
      '.cat-tab { position:relative; min-height:30px; padding:4px 10px; border:1px solid rgba(255,255,255,0.07); border-radius:999px; background:rgba(255,255,255,0.02); color:var(--text-secondary,#94a3b8); font-size:10px; font-weight:650; font-family:inherit; cursor:pointer; display:inline-flex; align-items:center; gap:5px; white-space:nowrap; transition:background .15s ease,border-color .15s ease,color .15s ease; width:auto; margin:0; flex:0 0 auto; } ' +
      '.cat-tab:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.07); } ' +
      '.cat-tab:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.cat-tab.active { background:rgba(6,182,212,0.10); color:var(--accent,#06b6d4); border-color:rgba(6,182,212,0.45); box-shadow:none; } ' +
      '.cat-tab .tab-count { font-size:9.5px; font-family:inherit; opacity:0.7; background:none; padding:0; border-radius:0; } ' +
      '.cat-tab .tab-count::before { content:"("; } ' +
      '.cat-tab .tab-count::after { content:")"; } ' +
      // The actions row right-justifies (margin-left:auto absorbs the
      // header's free space). The SHARED .widget .w-h .wam-trigger rule also
      // sets margin-left:auto — neutralize it in this header scope, or the
      // ⋯ would steal the auto space and the buttons would hug the title
      // instead of the right edge. margin-top/bottom:0 too: the ⋯ is a
      // <button>, so the same legacy `button { margin-top:25px }` rule that
      // pushed the action buttons down would leave it misaligned against them.
      '.widget .w-h.gp-main-header .wam-trigger { margin-left:0; margin-top:0; margin-bottom:0; } ' +
      '.gp-main-actions { display:flex; align-items:center; gap:6px; flex-shrink:0; margin-left:auto; } ' +
      // width:auto + margin:0 + flex:0 0 auto + white-space:nowrap neutralize
      // the legacy unscoped `button { width:100%; margin-top:25px }` /
      // `input, select, button { width:100%; margin-top:10px; padding:20px;
      // font-size:20px }` from _forms.css — otherwise the buttons stretch
      // full-width and get pushed down inside the row (same pattern as the
      // .gp-qa-btn reset below).
      '.gp-action-btn { font-size:9.5px; font-weight:800; letter-spacing:0.5px; padding:5px 12px; border-radius:6px; border:1px solid rgba(255,255,255,0.06); background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); cursor:pointer; transition:all 0.15s; text-transform:uppercase; user-select:none; width:auto; margin:0; flex:0 0 auto; white-space:nowrap; font-family:inherit; } ' +
      '.gp-action-btn:hover { background:rgba(255,255,255,0.08); color:var(--text-primary,#f8fafc); border-color:rgba(255,255,255,0.15); } ' +
      '.gp-btn-clear { color:#fca5a5; border-color:rgba(239,68,68,0.2); background:rgba(239,68,68,0.05); } ' +
      '.gp-btn-clear:hover { background:rgba(239,68,68,0.12); border-color:rgba(239,68,68,0.35); color:#fca5a5; } ' +
      '.gp-btn-summary { color:#93c5fd; border-color:rgba(96,165,250,0.25); background:rgba(96,165,250,0.07); } ' +
      '.gp-btn-summary:hover { background:rgba(96,165,250,0.14); border-color:rgba(96,165,250,0.45); color:#93c5fd; } ' +
      // Packed-items summary overlay — teleported to <body> while open (the
      // .at-card backdrop-filter is a containing block, so in-card absolute
      // can't escape): a true viewport modal above the app shell.
      '.gp-summary-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-summary-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(0,0,0,0.55); backdrop-filter:blur(3px); align-items:center; } ' +
      '.gp-summary-overlay[hidden] { display:none; } ' +
      '.gp-summary-modal { width:min(460px,100%); margin:auto; background:#0f1629; border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:18px; box-shadow:0 20px 50px rgba(0,0,0,0.7); max-height:82%; overflow-y:auto; } ' +
      '.gp-sm-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gp-sm-header h3 { font-family:Sora,sans-serif; font-size:14px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; margin:0; } ' +
      // Summary close — the CANONICAL close-button treatment (same as the
      // swap picker's .gp-close and the shared dialog's .dh-close: bordered
      // centered ✕ with red hover). margin:0/padding:0/width:30px neutralize
      // the legacy `button { margin-top:25px; width:100%; padding:20px }`
      // leak (Styles.html _forms.css) that was pushing it down.
      '.gp-sm-header .gp-sd-close { margin:0; padding:0; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; font-family:inherit; line-height:1; } ' +
      '.gp-sm-header .gp-sd-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gp-sm-metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin-bottom:14px; } ' +
      '.gp-sm-metric { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:8px; padding:8px 6px; text-align:center; } ' +
      '.gp-sm-metric .lbl { display:block; font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-sm-metric .val { display:block; font-size:12px; font-weight:800; color:var(--text-primary,#f8fafc); margin-top:2px; font-family:Sora,sans-serif; } ' +
      '.gp-sm-cat { margin-bottom:12px; } ' +
      '.gp-sm-cat-head { display:flex; align-items:center; justify-content:space-between; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); margin-bottom:6px; } ' +
      '.gp-sm-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); margin-bottom:6px; } ' +
      '.gp-sm-row .nm { display:flex; align-items:center; gap:6px; min-width:0; font-size:11.5px; font-weight:600; color:var(--text-primary,#f8fafc); } ' +
      '.gp-sm-row .nm .ell { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-sm-row .right { display:flex; align-items:center; gap:8px; flex:0 0 auto; } ' +
      '.gp-sm-row .wt { font-size:11px; font-weight:700; font-family:Sora,sans-serif; color:var(--text-secondary,#94a3b8); white-space:nowrap; } ' +
      '.gp-sm-role { font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:2px 5px; border-radius:4px; } ' +
      '.gp-sm-role.role-worn { background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); } ' +
      '.gp-sm-role.role-packed { background:rgba(96,165,250,0.12); color:#93c5fd; border:1px solid rgba(96,165,250,0.35); } ' +
      '.gp-sm-role.role-consumable { background:rgba(245,158,11,0.14); color:#fcd34d; border:1px solid rgba(245,158,11,0.4); } ' +
      '.gp-sm-empty { font-size:11px; color:var(--text-secondary,#94a3b8); padding:14px; text-align:center; } ' +
      // Review pack vs. closet overlay — same card-scoped pattern as the
      // summary overlay; the unified drift diff (weight changes / now-in-
      // closet ghosts / lighter alternatives) replaces 3 separate toasts.
      '.gp-btn-drift { color:#a5b4fc; border-color:rgba(129,140,248,0.25); background:rgba(129,140,248,0.07); } ' +
      '.gp-btn-drift:hover { background:rgba(129,140,248,0.16); border-color:rgba(129,140,248,0.45); color:#c7d2fe; } ' +
      // Pack-vs-closet review overlay — teleported to <body> while open (the
      // .at-card backdrop-filter is a containing block): true viewport modal.
      '.gp-drift-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-drift-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(0,0,0,0.55); backdrop-filter:blur(3px); } ' +
      '.gp-drift-overlay[hidden] { display:none; } ' +
      '.gp-drift-modal { width:min(460px,100%); margin:auto; background:#0f1629; border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:18px; box-shadow:0 20px 50px rgba(0,0,0,0.7); max-height:82%; overflow-y:auto; } ' +
      '.gp-drift-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gp-drift-head h3 { font-family:Sora,sans-serif; font-size:14px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; margin:0; } ' +
      '.gp-drift-head .gp-sd-close { margin:0; padding:0; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; font-family:inherit; line-height:1; } ' +
      '.gp-drift-head .gp-sd-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      // The review's checklist pair (rendered by GearPackRender when the
      // caller hands it the canonical read): the same number as the card's
      // badge, stated once at the top of the dialog.
      '.gp-drift-pair { font-size:11px; font-weight:750; color:var(--text-secondary,#94a3b8); padding:6px 10px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); margin-bottom:10px; } ' +
      '.gp-drift-sec { margin-bottom:14px; } ' +
      '.gp-drift-sec-h { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); margin-bottom:6px; } ' +
      '.gp-drift-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); margin-bottom:6px; } ' +
      '.gp-drift-row .nm { min-width:0; font-size:11.5px; font-weight:600; color:var(--text-primary,#f8fafc); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-drift-row .dl { font-size:11px; font-weight:700; font-family:Sora,sans-serif; color:var(--text-secondary,#94a3b8); white-space:nowrap; flex:0 0 auto; } ' +
      '.gp-drift-row .tag { font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:2px 5px; border-radius:4px; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); white-space:nowrap; flex:0 0 auto; } ' +
      '.gp-drift-empty { font-size:11px; color:var(--text-secondary,#94a3b8); padding:14px; text-align:center; } ' +
      '.gp-btn-balance { color:var(--accent,#06b6d4); border-color:rgba(6,182,212,0.2); background:rgba(6,182,212,0.06); } ' +
      '.gp-btn-balance:hover { background:rgba(6,182,212,0.14); border-color:rgba(6,182,212,0.4); color:var(--accent,#06b6d4); } ' +
      '.gp-wx-enable-btn { display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:700; color:var(--accent,#06b6d4); background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.3); border-radius:6px; padding:3px 8px; cursor:pointer; transition:all 0.15s; } ' +
      '.gp-wx-enable-btn:hover { background:rgba(6,182,212,0.22); border-color:rgba(6,182,212,0.5); } ' +
      '.gp-weight { cursor:pointer; border:0; border-bottom:1px dashed rgba(255,255,255,0.15); background:none; transition:all 0.15s; padding-bottom:1px; } ' +
      '.gp-weight:hover { border-bottom-color:var(--accent,#06b6d4); color:var(--text-primary,#f8fafc); } ' +
      // The dashed purple row already says "not in closet"; the old infinite
      // pulse made it the loudest thing on the checklist. Static keeps the
      // signal without the motion.

      // ONE CONTROL GROUP. The field is `.gp-qa-wrap`, not the input: the wrap
      // owns the border, the surface and the focus ring, so the icon, the
      // context chip, the text and the clear ✕ all live INSIDE the box. The
      // trip-fit toggle then continues the field's right edge (no gap, one
      // silhouette) instead of sitting beside it as a second button.
      '.gp-quick-add-bar { position:relative; margin-bottom:14px; display:flex; align-items:center; gap:0; } ' +
      // The bar's own ✕, parked at the right edge past the trip-fit pill. It is
      // VISIBILITY-gated by the bar's state (focus inside, or results open) in
      // CSS rather than by JS toggles: the field already owns that state, and a
      // second copy in a handler is how an always-on button appears beside an
      // empty search. 44×44 keeps the touch target, border+radius continue the
      // control group's silhouette.
      '.gp-qa-close { display:none; flex:0 0 auto; margin-left:8px; width:44px; height:44px; align-items:center; justify-content:center; box-sizing:border-box; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.18); border-radius:var(--radius,12px); color:var(--text-secondary,#cbd5e1); cursor:pointer; font-family:inherit; padding:0; } ' +
      '.gp-quick-add-bar:focus-within .gp-qa-close, .gp-quick-add-bar:has(.gp-qa-results:not([hidden])) .gp-qa-close { display:inline-flex; } ' +
      '.gp-qa-close:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.12); border-color:rgba(255,255,255,0.3); } ' +
      '.gp-qa-close:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      // 44px min-height keeps the field a full touch target; the left 36px
      // reserves the 🔍 (absolute at left:12px) and the right 40px reserves the
      // clear ✕ (absolute at right:8px), matching the canonical search field.
      '.gp-qa-wrap { position:relative; z-index:1; flex:1; min-width:0; display:flex; align-items:center; gap:6px; min-height:46px; box-sizing:border-box; padding:0 40px 0 36px; background:var(--surface,rgba(0,0,0,0.35)); border:1px solid rgba(255,255,255,0.34); border-radius:var(--radius,12px) 0 0 var(--radius,12px); } ' +
      // The input has no chrome of its own, so the focus ring moves to the wrap
      // and mirrors .search-input-canonical:focus exactly (same colour, same
      // 3px halo) — this field focuses like every other canonical search.
      '.gp-qa-wrap:focus-within { border-color:rgba(6,182,212,0.55); box-shadow:0 0 0 3px rgba(6,182,212,0.15); } ' +
      // The canonical input contributes typography + placeholder colour only.
      // z-index on the search control: no sibling popover may sit over the field
      // it belongs to — an overlay above it would eat the caret's clicks.
      '.gp-qa-wrap .search-input-canonical { margin:0; flex:1; min-width:0; width:100%; height:44px; padding:0; border:0; border-radius:0; background:transparent; } ' +
      '.gp-qa-wrap .search-input-canonical:focus { border:0; box-shadow:none; } ' +
      '.gp-qa-icon { position:absolute; left:12px; top:50%; transform:translateY(-50%); font-size:14px; opacity:0.7; flex-shrink:0; color:var(--accent,#06b6d4); line-height:1; pointer-events:none; } ' +
      // The quick-add input IS the canonical search input
      // (.search-input-canonical from _shared-ui.css), so it matches every
      // other search field in the app (icon left, clear right, focus ring).
      // .gp-qa-input stays as the JS/audit hook; margin:0 here neutralizes
      // the legacy unscoped `input, select, button { margin-top:10px }` from
      // _forms.css (the canonical class doesn't set margin — panels scope
      // the same neutralizer, e.g. .cel-full-toolbar input).
      // Audit note: `.quick-add-bar input` remains skipped in
      // audit-mockup-parity because the mockup renders the input as a
      // transparent flex-bar child while the real impl is the boxed
      // canonical input (deliberate technique deviation, same visual).
      '.gp-quick-add-bar .search-input-canonical { margin:0; } ' +
      // Clear button follows the canonical pill (mockup .qa-clear): subtle
      // surface bg, hover lift, absolutely positioned over the input's right
      // padding. Shown only while there is a search term (hidden attr).
      // Clear pill: no longer absolutely over the input — it's a flex item
      // between the input and the panel icons (right edge). Keeps its hidden
      // toggle (only while typing) and the small pill surface.
      // Embedded in the search component: absolutely positioned over the
      // input's reserved right padding (canonical input pads right 40px), so
      // it hides under the input while typing and travels with the wrap.
      // No display rule here — the hidden attribute keeps working.
      '.gp-qa-clear { position:absolute; right:8px; top:50%; transform:translateY(-50%); width:auto; margin:0; background:rgba(255,255,255,0.06); border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:10px; font-weight:800; padding:4px 6px; border-radius:6px; font-family:inherit; line-height:1; } ' +
      '.gp-qa-clear:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.12); } ' +
      // Context chip (sub-chip / group ✚): a compact chip with the category
      // icon + label (+ sub) and a ✕, INSIDE the search field (user request:
      // "integrate with the search bar those class=gp-qa-pill"). It is a flex
      // item of .gp-qa-wrap between the 🔍 and the text, so the filter reads as
      // part of the query it narrows. Clicking it clears the filter
      // (data-gp-qa-pill-clear). Same legacy-leak neutralizers as the other gp
      // buttons (margin:0; width:auto vs the unscoped `button` rules).
      '.gp-qa-pill { width:auto; margin:0; flex:0 0 auto; align-self:center; box-sizing:border-box; display:inline-flex; align-items:center; gap:4px; font-size:9.5px; font-weight:800; letter-spacing:0.3px; color:#7dd3fc; background:rgba(6,182,212,0.14); border:1px solid rgba(6,182,212,0.35); padding:3px 8px; border-radius:999px; cursor:pointer; font-family:inherit; line-height:1; white-space:nowrap; transition:all 0.15s; } ' +
      '.gp-qa-pill[hidden] { display:none !important; } /* display:inline-flex above would override the hidden attribute */ ' +
      '.gp-qa-pill:hover { background:rgba(6,182,212,0.22); border-color:rgba(6,182,212,0.6); color:#fff; } ' +
      '.gp-qa-pill:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; } ' +
      '.gp-qa-pill-x { opacity:0.65; font-size:9px; margin-left:2px; } ' +
      '.gp-qa-pill:hover .gp-qa-pill-x { opacity:1; } ' +
      // Trip-fit toggle — same pill chrome as .gp-qa-pill (permanent, right of
      // the field) but never removable: aria-pressed alone carries the state
      // (no [hidden] guard — the control is always on screen). ON paints cyan
      // like the context chip; OFF goes neutral so the active filter is the one
      // that pops. Square on its left edge (it continues the field's border),
      // rounded on the right, pulled 1px over the wrap so the two 1px borders
      // read as one seam.
      '.gp-qa-rel { width:auto; margin:0 0 0 -1px; flex:0 0 auto; align-self:stretch; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; font-size:9.5px; font-weight:800; letter-spacing:0.3px; color:#7dd3fc; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.35); border-left:0; padding:4px 10px; border-radius:0 8px 8px 0; cursor:pointer; font-family:inherit; line-height:1; white-space:nowrap; transition:all 0.15s; } ' +
      '.gp-qa-rel[aria-pressed="false"] { color:var(--text-tertiary,#64748b); background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.14); } ' +
      '.gp-qa-rel:hover { background:rgba(6,182,212,0.22); border-color:rgba(6,182,212,0.6); color:#fff; } ' +
      '.gp-qa-rel[aria-pressed="false"]:hover { background:rgba(255,255,255,0.12); border-color:rgba(255,255,255,0.28); color:var(--text-primary,#f8fafc); } ' +
      // Panel-shortcut icons (🧰 Gear Closet / ⚙️ Gear Optimizer): compact
      // square buttons matching the canonical search-input chrome, with the
      // same legacy-leak neutralizers as the other gp buttons (width:auto +
      // margin:0 vs the unscoped `button { width:100%; margin-top:25px }`).
      '.gp-qa-panel { width:auto; margin:0; flex:0 0 auto; display:flex; align-items:center; justify-content:center; width:34px; height:34px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); cursor:pointer; font-size:14px; line-height:1; transition:all 0.12s; font-family:inherit; } ' +
      '.gp-qa-panel:hover { color:var(--text-primary,#f8fafc); border-color:rgba(6,182,212,0.4); background:rgba(6,182,212,0.12); } ' +
      '.gp-qa-results { position:absolute; top:calc(100% + 4px); left:0; right:0; background:#0f172a; border:1px solid rgba(6,182,212,0.25); border-radius:var(--radius-sm,8px); padding:6px; display:flex; flex-direction:column; gap:4px; z-index:40; box-shadow:0 12px 28px rgba(0,0,0,0.5); min-height:140px; max-height:340px; overflow-y:auto; } ' +
      // A row's detail popover is position:absolute INSIDE this box —
      // overflow-y:auto would clip it. Lift overflow while a QA row popover
      // is open, but KEEP the same min/max height: dropping max-height made
      // the whole dropdown jump to full list height on every ⋯ open/close
      // (user: "height of this component increases or decreases … annoying").
      // The .popover-open class is the same one _openRowDetailPop manages.
      '.gp-qa-results:has(.gp-qa-result.popover-open) { overflow:visible; } ' +
      // display:flex above would override the `hidden` attribute (author CSS
      // beats the UA [hidden] rule), leaving a permanently visible blank box
      // before the user types. Explicit guard keeps `hidden` authoritative.
      '.gp-qa-results[hidden] { display:none; } ' +
      // gp-item provides the row layout (flex, centered, gap, padding,
      // hover/active); gp-qa-result keeps only its dropdown-specific
      // surface props (user request: all rows share the gp-item contract).
      '.gp-qa-result { border-radius:8px; background:rgba(255,255,255,0.02); transition:background 0.12s; } ' +
      '.gp-qa-result > * { margin-top:0; margin-bottom:0; } ' +
      '.gp-qa-result:hover { background:rgba(6,182,212,0.08); } ' +
      '.gp-qa-ico { width:30px; height:30px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); display:flex; align-items:center; justify-content:center; font-size:14px; flex-shrink:0; } ' +
      // The item's own photo, inside the same 30px box the glyph used. Sized
      // down from the box (not stretched to it) so the chip keeps its rounded
      // border and the row does not change height when a picture replaces a
      // glyph. `object-fit:cover` so a square product photo does not letterbox.
      '.gp-qa-ico .gp-qa-img { width:22px; height:22px; border-radius:6px; object-fit:cover; display:block; background:rgba(255,255,255,0.04); } ' +
      '.gp-qa-info { flex:1; min-width:0; display:flex; flex-direction:row; flex-wrap:wrap; align-items:center; gap:2px 6px; } ' +
      '.gp-qa-name { display:block; font-size:12px; font-weight:600; color:var(--text-primary,#f8fafc); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; } ' +
      // The matched run inside a result. Cyan on the dropdown's dark surface at the
      // same weight as the accent the field's focus ring uses, so the mark reads as
      // part of the search control rather than as a new badge — and `mark` carries
      // the meaning for a screen reader, no colour-only signal.
      '.gp-qa-hl { background:rgba(6,182,212,0.30); color:#fff; border-radius:3px; padding:0 1px; box-decoration-break:clone; -webkit-box-decoration-break:clone; } ' +
      '.gp-qa-cat { font-size:10px; font-weight:600; color:var(--text-tertiary,#64748b); text-transform:uppercase; letter-spacing:0.3px; white-space:nowrap; } ' +
      // Best-for chips sit INLINE after name + cat (row flex on .gp-qa-info) —
      // compact pills, same shape family as the Gear Picker's `.gp-temp` chip
      // (rows stay one-line-ish and the 340px dropdown scrolls if they wrap).
      '.gp-qa-badges { display:flex; flex-wrap:wrap; gap:3px; margin-top:0; min-width:0; align-items:center; } ' +
      '.gp-qa-badge { display:inline-flex; align-items:center; font-size:9px; font-weight:700; letter-spacing:0.2px; padding:1px 6px; border-radius:99px; border:1px solid rgba(148,163,184,0.3); background:rgba(148,163,184,0.10); color:var(--text-secondary,#94a3b8); white-space:nowrap; max-width:100%; overflow:hidden; text-overflow:ellipsis; line-height:1.4; } ' +
      '.gp-qa-wt { font-family:ui-monospace,monospace; font-size:10px; font-weight:700; color:var(--text-tertiary,#64748b); margin-right:4px; flex-shrink:0; } ' +
      '.gp-qa-btn { width:auto; margin:0; font-size:10px; font-weight:800; padding:5px 10px; border-radius:6px; border:1px solid rgba(6,182,212,0.3); background:rgba(6,182,212,0.12); color:var(--accent,#06b6d4); cursor:pointer; transition:all 0.12s; flex-shrink:0; white-space:nowrap; font-family:inherit; } ' +
      '.gp-qa-btn:hover { background:rgba(6,182,212,0.25); color:#fff; border-color:var(--accent,#06b6d4); } ' +
      '.gp-qa-empty { font-size:11px; color:var(--text-tertiary,#64748b); text-align:center; padding:10px 12px; } ' +
      // The ghost CTA sits at the top of the result list as often as below the
      // empty message, so its spacing is the container's own flex gap (margin:0)
      // — a one-sided margin would double the gap in exactly one of the two
      // placements.
      '.gp-qa-add-new { display:block; width:100%; margin:0; padding:8px 12px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(168,85,247,0.12); border:1px dashed rgba(168,85,247,0.4); color:#c4b5fd; font-family:inherit; transition:all 0.15s; } ' +
      '.gp-qa-add-new:hover { background:rgba(168,85,247,0.22); border-color:rgba(168,85,247,0.6); color:#ddd6fe; } ' +
      // ── Pack Context (one chrome box: strategy + weather status/detail) ──
      // QUIET SHELL (2026-11): the pack context is a control row, not a banner.
      // The cyan gradient wash competed with the checklist it introduces; one
      // neutral surface plus a hairline leaves the strategy chip and weather
      // pills as the only coloured things on the line.
      '.gp-pack-context { display:flex; flex-direction:column; margin-bottom:14px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.07); border-radius:var(--radius,12px); overflow:hidden; } ' +
      '.gp-pack-context.gp-pc--nw { background:rgba(245,158,11,0.035); border-color:rgba(245,158,11,0.14); } ' +
      // ONE ROW (user request): strategy, then the weather pills, then the `?`
      // and the panel shortcuts. No bottom rule — there is no second row under
      // it any more, and a divider with nothing beneath it reads as a seam.
      '.gp-pc-row1 { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 12px; } ' +
      '.gp-pc-row1--combined { justify-content:flex-start; gap:10px; } ' +
      '.gp-pc-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; flex:0 0 auto; padding-right:10px; border-right:1px solid rgba(255,255,255,0.1); } ' +
      // position:relative is the popover's CONTAINING BLOCK. `.gp-strat-pop`
      // positions itself with `top:calc(100% + 8px); left:0`, which only means
      // "below the chip" when it resolves against this row — without it the box
      // anchored to whatever ancestor happened to be positioned (the card),
      // which put it over the quick-add bar and the rows below.
      '.gp-pc-strat { position:relative; display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap; } ' +
      '.gp-pc-strat-lbl { font-size:11px; font-weight:750; color:var(--text-secondary,#94a3b8); } ' +
      // THE AUTOFILL CTA + BAR (user request): the chip is now an action ("Autofill")
      // that names the list it will apply, and the bar below the row carries the
      // same action plus Reset. Purple is the app's "generated for you" tint
      // (the HNP plan bar uses it too), so a filled pack reads as a plan rather
      // than as the user's own typing.
      '.gp-strat-chip--cta { border-color:rgba(168,85,247,0.45); background:rgba(139,92,246,0.14); } ' +
      '.gp-strat-chip--cta:hover:not([disabled]) { border-color:rgba(192,132,252,0.7); background:rgba(139,92,246,0.22); } ' +
      // The `\u22EF` that replaced the mode label: sized like the chevron it sits
      // where, so the chip keeps its height and its place in the row.
      // THE ELLIPSIS IS THE CONTROL, AND IT LOOKS LIKE ONE (user request
      // 2026-11-30: "make the ... look like a button"). It used to be 11px of
      // 0.8-opacity text wedged against an icon, i.e. two marks inside one pill.
      // It now sits on its own inset plate sized as a press (22px tall, same as
      // the row's mini controls), so the chip reads as one button whose whole
      // surface is the glyph.
      '.gp-strat-chip-dots { display:inline-flex; align-items:center; justify-content:center; min-width:22px; height:22px; padding:0 4px; border-radius:7px; background:rgba(255,255,255,0.12); box-shadow:inset 0 0 0 1px rgba(255,255,255,0.20); font-size:14px; font-weight:850; line-height:1; letter-spacing:1px; color:#faf5ff; } ' +
      '.gp-strat-chip--cta:hover:not([disabled]) .gp-strat-chip-dots { background:rgba(255,255,255,0.20); } ' +
      '.gp-plan-bar { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:0 12px 10px; } ' +
      '.gp-plan-split { display:inline-flex; align-items:stretch; gap:0; position:relative; } ' +
      '.gp-plan-opts { position:relative; display:inline-flex; } ' +
      '.gp-plan-split .gp-autofill-btn { border-radius:999px 0 0 999px; border-right-width:0; } ' +
      '.gp-plan-split .gp-autofill-opts { min-height:32px; padding:6px 10px; border-radius:0 999px 999px 0; border:1px solid rgba(192,132,252,0.55); background:rgba(168,85,247,0.14); color:#f3e8ff; font:700 11px/1 Sora,Inter,sans-serif; gap:5px; } ' +
      '.gp-plan-split .gp-autofill-opts:hover:not([disabled]) { border-color:rgba(192,132,252,0.85); background:rgba(168,85,247,0.24); color:#faf5ff; } ' +
      '.gp-autofill-btn { display:inline-flex; align-items:center; gap:6px; min-height:32px; padding:6px 12px; border-radius:999px; border:1px solid rgba(192,132,252,0.55); background:rgba(168,85,247,0.22); color:#f3e8ff; font:800 11px/1 Sora,Inter,sans-serif; cursor:pointer; position:relative; } ' +
      '.gp-autofill-btn:hover:not([disabled]) { border-color:rgba(192,132,252,0.85); background:rgba(168,85,247,0.34); color:#faf5ff; } ' +
      '.gp-autofill-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-autofill-btn[disabled] { opacity:0.45; cursor:not-allowed; } ' +
      // Manual has no list to fill: the CTA greys out instead of applying the
      // user\u2019s own pack to itself (user request 2026-11-29).
      '.gp-autofill-btn-ico { display:inline-flex; } ' +
      '.gp-autofill-btn::after { content:""; position:absolute; left:0; right:0; top:50%; height:44px; transform:translateY(-50%); } ' +
      // The divider under the options and the two switches. A switch is a
      // BUTTON with role=switch (native semantics would be a checkbox, but the
      // popover has no form around it and the row is the label + the track).
      '.gp-strat-sep { height:1px; margin:3px 2px; background:rgba(255,255,255,0.12); } ' +
      // THE SEGMENTED CONTROL (2026-12-01): OFF | Recommendations | Ultralight,
      // one row, three equal cells. It replaces the on/off switch plus a
      // separate "which list" memory, so the preference is one answer.
      '.gp-strat-row { display:grid; gap:5px; margin:0; padding:2px 4px; } ' +
      '.gp-strat-row-lbl { display:block; color:var(--text-primary,#f8fafc); font:650 11px/1.3 Inter,system-ui,sans-serif; } ' +
      '.gp-strat-seg { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:3px; padding:3px; border-radius:10px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.09); } ' +
      '.gp-strat-seg-btn { min-height:44px; margin:0; padding:6px 4px; border:0; border-radius:8px; background:transparent; color:var(--gp-strat-fg-dim,#a3b2c6); font-family:Inter,system-ui,sans-serif; font-size:11px; font-weight:700; line-height:1.15; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } ' +
      '.gp-strat-seg-btn:hover { color:var(--gp-strat-fg,#f8fafc); background:rgba(255,255,255,0.07); } ' +
      '.gp-strat-seg-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-strat-seg-btn.is-active { background:linear-gradient(120deg,rgba(6,182,212,0.30),rgba(6,182,212,0.10)); color:#e0f7ff; box-shadow:inset 0 0 0 1px rgba(6,182,212,0.5); } ' +
      // The line under the segmented control: the answer to "what does this
      // do?". Dimmer than the labels, wrapping, and never wider than the pop.
      '.gp-strat-hint { margin:2px 4px 6px; padding:0; color:var(--gp-strat-fg-dim,#a3b2c6); font:500 10.5px/1.4 Inter,system-ui,sans-serif; } ' +
      '.gp-strat-switch { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; min-height:44px; margin:4px 0; padding:8px 4px; border:0; border-top:1px solid rgba(148,163,184,0.18); border-bottom:1px solid rgba(148,163,184,0.18); background:transparent; color:var(--text-primary,#f8fafc); font:650 11px/1.3 Inter,system-ui,sans-serif; text-align:left; cursor:pointer; } ' +
      '.gp-strat-switch:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; border-radius:8px; } ' +
      '.gp-strat-switch-lbl { flex:1 1 auto; min-width:0; } ' +
      '.gp-strat-switch-track { position:relative; flex:0 0 auto; width:34px; height:20px; border-radius:999px; background:rgba(148,163,184,0.35); border:1px solid rgba(255,255,255,0.18); transition:background 0.15s ease, border-color 0.15s ease; } ' +
      '.gp-strat-switch-knob { position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:#f8fafc; transition:transform 0.15s ease; } ' +
      '.gp-strat-switch.is-on .gp-strat-switch-track { background:rgba(168,85,247,0.75); border-color:rgba(192,132,252,0.9); } ' +
      '.gp-strat-switch.is-on .gp-strat-switch-knob { transform:translateX(16px); } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-strat-switch-track, .gp-strat-switch-knob { transition:none; } } ' +
      '.gp-strat-reset { display:flex; align-items:center; justify-content:flex-end; width:100%; min-height:44px; margin:0; padding:2px 4px; border:0; border-radius:8px; background:transparent; color:var(--critical,#f87171); font:650 11px/1.3 Inter,system-ui,sans-serif; text-align:right; cursor:pointer; } ' +
      '.gp-strat-reset:hover { background:rgba(248,113,113,0.08); } ' +
      '.gp-strat-reset:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-autofill-btn-go { margin-left:2px; font-size:13px; line-height:1; opacity:0.8; } ' +
      '[data-gp-em-advice][hidden] { display:none; } ' +
      // "Start here" badge (user request): onboarding chrome for a new user,
      // pointing at the strategy chip. Amber, like the unset home-base badge
      // and the dashboard CTA hint, so "act here" reads the same everywhere.
      //
      // It is an OVERLAY, not a chip in the row: absolutely positioned over the
      // chip's top edge (so the row never shifts and the label/chip stay
      // readable), pointer-events:none, and hidden until the mount arms it
      // with `.show` — the badge and its `.cta-spotlight` dim arrive together
      // and leave together (few-second timer / first tap anywhere). The bob is
      // the only looping motion and it is off under reduced motion, along with
      // the fades.
      '.gp-strat-hint { position:absolute; left:0; top:-9px; z-index:45; display:inline-flex; align-items:center; gap:3px; padding:1px 7px; border-radius:999px; font-size:9px; font-weight:800; letter-spacing:0.3px; text-transform:uppercase; color:#fbbf24; background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.35); white-space:nowrap; pointer-events:none; opacity:0; visibility:hidden; transform:translateY(3px); transition:opacity 0.3s ease, transform 0.3s ease, visibility 0s linear 0.3s; } ' +
      '.gp-strat-hint.show { opacity:1; visibility:visible; transform:none; transition:opacity 0.3s ease, transform 0.3s ease; } ' +
      '.gp-strat-hint.gp-strat-hint-out { opacity:0; transform:translateY(-3px); } ' +
      '.gp-strat-hint-ico { display:inline-block; font-size:10px; line-height:1; animation:gp-strat-hint-bob 1.8s ease-in-out infinite; } ' +
      '@keyframes gp-strat-hint-bob { 0%, 100% { transform:translateY(-1px); } 50% { transform:translateY(1px); } } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-strat-hint-ico { animation:none; } .gp-strat-hint, .gp-strat-hint.show { transition-duration:0.01ms; } } ' +
      // A VERTICAL RULE to the right of the strategy chip: "which list" and
      // "what weather" are two claims, and the line says they are siblings
      // rather than one sentence. A pseudo-element keeps it glued to the chip
      // (and moves with it when the row wraps) without a second node for a
      // screen reader to meet; it is not painted when there are no readings to
      // separate it from.
      '.gp-pc-strat::after { content:""; width:1px; height:18px; flex:0 0 auto; margin-left:2px; background:rgba(255,255,255,0.16); } ' +
      '.gp-pc-row1:has(> .gp-pc-pills:empty) .gp-pc-strat::after { display:none; } ' +
      // Shortcuts stay pinned to the RIGHT of row 1 in every state (incl. no forecast).
      '.gp-pc-right { display:flex; align-items:center; gap:6px; margin-left:auto; flex-shrink:0; } ' +
      // The `?` that opens the weather dialog: a round icon button, not a wordy
      // disclosure — the row's job is to stay one line.
      '.gp-pc-help { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; margin:0; border:1px solid rgba(255,255,255,0.14); border-radius:999px; background:rgba(255,255,255,0.05); color:var(--text-secondary,#94a3b8); font:850 12px/1 Sora,Inter,sans-serif; cursor:pointer; flex:0 0 auto; } ' +
      '.gp-pc-help:hover { border-color:rgba(6,182,212,0.45); color:#fff; } ' +
      '.gp-pc-help:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      // TAP AREA vs VISUAL SIZE (audit §9.1q). Four control families here are
      // 19–28px tall, below the 44px target, with no enclosing row to fall back on:
      // the category tabs, the "+ Add gear" sub-section chips, the strategy chip and
      // the weather-rules disclosure.
      //
      // A transparent, absolutely-positioned `::after` extends the target to 44px
      // WITHOUT taking layout space or painting a pixel, so the card's density is
      // unchanged. Vertical only: they sit in horizontal rows with ~6px gaps, so a
      // vertical hit area spills into the gap and cannot reach a neighbour — a
      // square 44x44 box would overlap the chips beside it and steal their taps.
      '.cat-tab, .gp-sub-chip, .gp-strat-chip, .gp-pc-help { position:relative; } ' +
      '.cat-tab::after, .gp-sub-chip::after, .gp-strat-chip::after, .gp-pc-help::after { content:""; position:absolute; left:0; right:0; top:50%; height:44px; transform:translateY(-50%); } ' +
      '.gp-pc-chev { font-size:9px; opacity:0.55; transition:transform 0.2s ease; display:inline-block; } ' +
      '.gp-pc-status-ic { font-size:12px; line-height:1; flex-shrink:0; } ' +
      '.gp-pc-chip { font-size:8.5px; font-weight:800; letter-spacing:0.4px; text-transform:uppercase; padding:1px 6px; border-radius:999px; white-space:nowrap; } ' +
      '.gp-pc-chip--rec { background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.3); color:#6ee7b7; } ' +
      '.gp-pc-chip--manual { background:rgba(6,182,212,0.15); border:1px solid rgba(6,182,212,0.3); color:#38bdf8; } ' +
      '.gp-pc-chip--warn { background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.3); color:#fbbf24; } ' +
      '.gp-pc-pills { display:flex; flex-wrap:wrap; gap:5px; min-width:0; flex:1 1 auto; align-items:center; } ' +
      '.gp-pc-pills:empty { display:none; } ' +
      // THE DIALOG'S CHROME LIVES IN THE SHELL now (globalShowSharedModal), so
      // only the CONTENT is styled here — the lead line the modal body starts
      // with. The `.gp-wx-dialog*` box this replaced was the card pretending to
      // be a dialog, which the shell could neither trap focus in nor dismiss.
      '.gp-wx-dialog-lead { display:flex; align-items:center; gap:6px; margin:0 0 4px; font-size:11px; color:var(--text-secondary,#94a3b8); } ' +
      // READINESS HUD (user request: the optimizer has a score button; this dialog
      // needs the same quick verdict). Same ring geometry as `.sim-hud-score`.
      '.gp-wx-hud { display:flex; align-items:center; gap:12px; padding:10px 12px; margin:0 0 8px; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); } ' +
      '.gp-wx-hud-gauge { position:relative; width:54px; height:54px; flex:0 0 auto; } ' +
      '.gp-wx-hud-gauge svg { width:54px; height:54px; transform:rotate(-90deg); } ' +
      '.gp-wx-hud-bg { fill:none; stroke:rgba(255,255,255,0.12); stroke-width:3; } ' +
      '.gp-wx-hud-val { fill:none; stroke-width:3; stroke-linecap:round; stroke-dasharray:94.25; } ' +
      '.gp-wx-hud-pct { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font:800 13px/1 Sora,Inter,sans-serif; font-variant-numeric:tabular-nums; } ' +
      '.gp-wx-hud-txt { display:flex; flex-direction:column; gap:2px; min-width:0; font-size:10.5px; line-height:1.4; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-wx-hud-txt strong { font-size:12px; font-weight:850; } ' +
      '.gp-wx-hud-counts { font-variant-numeric:tabular-nums; } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-wx-hud-val { transition:none; } } ' +
      // SECTIONS: one heading per claim (trip / weather / gap), so the dialog
      // reads as three answers instead of one wall of chips.
      '.gp-wx-section { display:flex; flex-direction:column; gap:6px; margin:0 0 10px; } ' +
      '.gp-wx-section > h4 { margin:0; font-size:9.5px; font-weight:850; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-tertiary,#64748b); } ' +
      '.gp-wx-trip-triggers { grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); } ' +
      '.gp-wx-rule-val { flex:0 0 auto; font-size:10px; font-weight:800; color:var(--text-primary,#f8fafc); } ' +
      '.gp-wx-gap-row { display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:6px 9px; border-radius:8px; background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.07); font-size:10px; line-height:1.4; } ' +
      '.gp-wx-gap-cat { flex:0 0 auto; font-weight:800; color:var(--text-primary,#f8fafc); } ' +
      '.gp-wx-gap-items { min-width:0; text-align:right; color:var(--text-secondary,#94a3b8); overflow-wrap:anywhere; } ' +
      '.gp-wx-gap-none { margin:0; font-size:10.5px; color:var(--success,#10b981); } ' +
      '.gp-wx-dialog-lead b { color:var(--text-primary,#f8fafc); font-weight:700; } ' +
      '.gp-fc-strip--mini { flex-wrap:wrap; } ' +
      '.gp-fc-strip--mini .gp-fc-pill { flex:0 0 auto; padding:3px 8px; } ' +
      '.gp-fc-strip--mini .gp-fc-l { font-size:8px; } ' +
      '.gp-fc-strip--mini .gp-fc-v { font-size:9.5px; } ' +
      // Inside the pack-context detail the advisory is a plain text row.
      // The advisory row is an icon beside a sentence, and the sentence is what
      // the eye follows — so the glyph centres on it instead of topping a tall
      // line (user report: "the components of this row should be vertically
      // centered"). The bottom margin is the gap that separates the advisory
      // from the Trip rules card under it.
      '.gp-wx-ctx { display:flex; gap:12px; align-items:center; margin:0 0 10px; } ' +
      // Strategy label inside row 1 — same visual weight as the old bar label.
      '.gp-pc-row1 .strategy-segment { margin:0; } ' +
      // Manual advisory's four trail-weather triggers. The wrapper's grid used
      // to be an INLINE style in the generator and the chips had no rules at
      // all (reported: "wx-rule-chip … missing css"), so the readings + badges
      // rendered as bare stacked text.
      //
      // Everything is scoped under .gp-wx-manual-triggers: this stylesheet is
      // injected into document.head ONCE and shared with every surface, and
      // `.card-badge` is also rendered by the Weather Timeline widget (which
      // injects its own base + cyan/green/purple variants). One owning
      // ancestor keeps this surface's amber/freeze/critical states from
      // restyling anyone else's badges, and keeps the chips working whether or
      // not that widget ever mounted.
      '.gp-wx-ctx--manual { display:flex; flex-direction:column; gap:8px; width:100%; align-items:stretch; } ' +
      '.gp-wx-manual-triggers { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:6px; width:100%; } ' +
      '.gp-wx-manual-triggers .wx-rule-chip { display:flex; flex-direction:column; gap:4px; min-width:0; padding:7px 9px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); } ' +
      '.gp-wx-manual-triggers .wx-rule-top { display:flex; align-items:center; justify-content:space-between; gap:6px; min-width:0; font-size:10.5px; font-weight:800; color:var(--text-primary,#f8fafc); } ' +
      // The reading is the only part that may give way (a place-specific value
      // can be long); the state badge keeps its width.
      '.gp-wx-manual-triggers .wx-rule-top > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:inline-flex; align-items:center; gap:4px; } ' +
      '.gp-wx-manual-triggers .wx-rule-action { font-size:10px; line-height:1.4; color:var(--text-secondary,#94a3b8); overflow-wrap:anywhere; } ' +
      // Chip badges — the base plus the four states this advisory uses: green
      // NOMINAL/CALM/DRY, cyan MILD, amber FREEZE/HEAT/GUSTY, critical RAIN.
      '.gp-wx-manual-triggers .card-badge { flex:0 0 auto; font-size:8px; font-weight:800; letter-spacing:0.05em; text-transform:uppercase; padding:2px 7px; border-radius:99px; white-space:nowrap; border:1px solid transparent; } ' +
      '.gp-wx-manual-triggers .card-badge.green { color:var(--success,#10b981); background:rgba(16,185,129,0.12); border-color:rgba(16,185,129,0.35); } ' +
      '.gp-wx-manual-triggers .card-badge.cyan { color:var(--accent,#06b6d4); background:rgba(6,182,212,0.12); border-color:rgba(6,182,212,0.3); } ' +
      '.gp-wx-manual-triggers .card-badge.amber { color:var(--warning,#f59e0b); background:rgba(245,158,11,0.12); border-color:rgba(245,158,11,0.35); } ' +
      '.gp-wx-manual-triggers .card-badge.critical { color:var(--critical,#ef4444); background:rgba(239,68,68,0.12); border-color:rgba(239,68,68,0.4); } ' +
      '.gp-summary-actions { display:flex; align-items:center; gap:8px; } ' +
      '.gp-summary-edit-btn { font-size:11px; padding:3px 10px; border-radius:99px; background:rgba(255,255,255,0.1); color:#fff; cursor:pointer; border:none; font-family:inherit; width:auto; margin:0; white-space:nowrap; } ' +
      '.gp-summary-edit-btn:hover { background:rgba(255,255,255,0.15); } ' +
      '.gp-summary-badge { font-size:10.5px; font-weight:700; color:#10b981; background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.3); padding:2px 8px; border-radius:99px; white-space:nowrap; } ' +
      '.gp-summary-card { padding:14px; display:flex; flex-direction:column; gap:10px; } ' +
      // Compact 2x2 metrics: the read-only summary is designed for a normal
      // 1-column slot (the AT focus grid marks the gearpack slot span-2 only
      // while interactive — the summary mount removes it), so four-across
      // tiles would be cramped. 2x2 keeps every metric readable at ~160px
      // per tile, collapsing to a single column on phones.
      // Read-only (summary) mode is a single column (user request): the
      // four weight tiles stack vertically as label→value rows instead of
      // a 2-across grid — the card sits in a normal 1-column slot, so a
      // 2-col inner grid was cramped.
      '.gp-summary-metrics { display:grid; grid-template-columns:1fr; gap:6px; } ' +
      // ── Gear Pack v2 (confirmation + shortcut card) ─────────────────────
      // The card states the checklist's CONFIRMATION, its item count and five
      // full-screen shortcuts — nothing else. `.gp-summary-card` already owns
      // the card padding + outer gap, so `.gp2` only stacks.
      //
      // SCOPED to the v2 card on purpose: every rule lands in ONE global
      // cascade (this style is injected into document.head and shared by all
      // surfaces), and the AT panel's own gear card already renders .gp2-*
      // markup scoped under `.atf-gear-v2`. Unscoped rules here would silently
      // leak into it — borrowed properties the panel never asked for — while
      // the panel's `.atf-gear-v2 …` rules would keep winning wherever both
      // declare, which is exactly the cascade drift AGENTS §5.1 forbids. One
      // ancestor each, no cross-talk either way.
      '.gp-summary-card--v2 .gp2 { display:flex; flex-direction:column; gap:10px; min-width:0; } ' +
      // Confirmation block — green once the checklist is confirmed, amber while
      // it is not, neutral when there is nothing to confirm yet. It is a BUTTON
      // (user request: pressing it opens the Gear Checklist modal), so the rule
      // also carries the control resets a native button needs to keep this
      // geometry: full width, inherited type, left-aligned text, no default
      // chrome. Hover/focus are the card's clickability cue; the focus ring is
      // :focus-visible so a mouse press never paints one.
      '.gp-summary-card--v2 .gp2-confirm { display:flex; align-items:center; gap:10px; padding:10px 12px; border-radius:12px; border:1px solid rgba(16,185,129,0.2); background:rgba(16,185,129,0.08); min-width:0; width:100%; box-sizing:border-box; font:inherit; color:inherit; text-align:left; cursor:pointer; -webkit-appearance:none; appearance:none; } ' +
      '.gp-summary-card--v2 .gp2-confirm:hover { border-color:rgba(16,185,129,0.45); } ' +
      '.gp-summary-card--v2 .gp2-confirm:focus-visible { outline:2px solid var(--accent,#22d3ee); outline-offset:2px; } ' +
      '.gp-summary-card--v2 .gp2-confirm--pending { border-color:rgba(245,158,11,0.25); background:rgba(245,158,11,0.08); } ' +
      '.gp-summary-card--v2 .gp2-confirm--pending:hover { border-color:rgba(245,158,11,0.5); } ' +
      '.gp-summary-card--v2 .gp2-confirm--empty { border-color:rgba(255,255,255,0.1); background:rgba(255,255,255,0.04); } ' +
      '.gp-summary-card--v2 .gp2-confirm-ico { display:inline-flex; align-items:center; justify-content:center; font-size:18px; line-height:1; flex:0 0 auto; color:var(--success, #10b981); } ' +
      '.gp-summary-card--v2 .gp2-confirm--pending .gp2-confirm-ico { color:var(--warning, #f59e0b); } ' +
      '.gp-summary-card--v2 .gp2-confirm--empty .gp2-confirm-ico { color:var(--text-tertiary, #94a3b8); } ' +
      '.gp-summary-card--v2 .gp2-confirm-ico .ul-ico-svg { width:18px; height:18px; display:block; } ' +
      '.gp-summary-card--v2 .gp2-confirm-txt { display:flex; flex-direction:column; gap:2px; min-width:0; } ' +
      '.gp-summary-card--v2 .gp2-confirm-state { font-size:12px; font-weight:800; color:var(--text-primary,#f8fafc); } ' +
      '.gp-summary-card--v2 .gp2-confirm-count { font-size:10.5px; line-height:1.35; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-summary-card--v2 .gp2-confirm-count b { color:var(--text-primary,#f8fafc); font-weight:700; } ' +
      // The six shortcuts. A fixed THREE columns lays them out as two rows of
      // three (user request), which is what keeps the row short in a narrow
      // slot without a horizontal scroll. `minmax(0,1fr)` lets the cells shrink
      // so the label wraps rather than the row overflowing; the 44px floor on
      // `.gp2-sc` keeps the tap target valid at that width.
      '.gp-summary-card--v2 .gp2-shortcuts { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; min-width:0; } ' +
      // A very faint accent wash, so the shortcut block belongs to the tinted
      // card instead of sitting under it as a grid of grey tiles.
      '.gp-summary-card--v2 .gp2-sc { display:flex; align-items:center; gap:8px; min-height:44px; padding:9px 10px; border:1px solid color-mix(in srgb, var(--accent,#06b6d4) 13%, rgba(255,255,255,0.05)); border-radius:8px; background:color-mix(in srgb, var(--accent,#06b6d4) 5%, rgba(255,255,255,0.03)); color:inherit; font-family:inherit; font-size:11px; font-weight:700; line-height:1.2; text-align:left; cursor:pointer; transition:background 0.15s, border-color 0.15s; } ' +
      '.gp-summary-card--v2 .gp2-sc:hover { background:color-mix(in srgb, var(--accent,#06b6d4) 9%, rgba(255,255,255,0.05)); border-color:color-mix(in srgb, var(--accent,#06b6d4) 22%, transparent); } ' +
      '.gp-summary-card--v2 .gp2-sc:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-summary-card--v2 .gp2-sc-ico { display:inline-flex; align-items:center; justify-content:center; font-size:14px; line-height:1; flex:0 0 auto; } ' +
      '.gp-summary-card--v2 .gp2-sc-ico .ul-ico-svg { width:14px; height:14px; display:block; } ' +
      '.gp-summary-card--v2 .gp2-sc-lbl { min-width:0; } ' +
      '@media (prefers-reduced-motion:reduce) { .gp-summary-card--v2 .gp2-sc { transition:none; } } ' +
      '.gp-summary-tile { background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:8px 12px; text-align:left; display:flex; align-items:center; justify-content:space-between; gap:10px; } ' +
      '.gp-st-label { font-size:9.5px; font-weight:700; color:#94a3b8; text-transform:uppercase; display:block; } ' +
      '.gp-st-value { font-size:13px; font-weight:800; margin-top:2px; } ' +
      '.gp-st-total { color:#06b6d4; } ' +
      '.gp-st-base { color:#10b981; } ' +
      '.gp-st-worn { color:#f59e0b; } ' +
      '.gp-st-cons { color:#a855f7; } ' +
      '.gp-summary-cats { display:flex; flex-wrap:wrap; gap:6px; } ' +
      '.gp-summary-cat-chip { display:inline-flex; align-items:center; gap:4px; font-size:11px; padding:4px 9px; border-radius:6px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#f8fafc; } ' +
      '.gp-summary-cat-count { color:#06b6d4; } ' +
      // Demo/API-key badge lives in the widget's top-right header using the
      // canonical .plugin-demo-badge styles (static <style> block in
      // GlobalCore.html — one source of truth with every other widget). The
      // gp-wx-demo-link class is still used by the no-weather amber banner.
      '.gp-wx-demo-link { margin-left:auto; white-space:nowrap; } ' +
      // ONE ROW when the surface is wide enough for it (user request 2026-11-12:
      // "if enough space is available can we condense this? maybe in 1 row? it
      // can have more lines if screen is short"): the glyph rides the sentence's
      // own row instead of a 22px block setting the strip's height, the padding
      // is symmetric, and the text still WRAPS — it is never truncated — when
      // the sheet is narrow.
      '.gp-wx-ctx--nw { display:flex; align-items:center; gap:6px; padding:6px 10px; background:rgba(241,196,15,0.10); border:1px solid rgba(241,196,15,0.35); border-left:3px solid #f1c40f; border-radius:8px; font-size:10px; font-weight:800; line-height:1.35; color:#f1c40f; } ' +
      '.gp-wx-ctx--nw .gp-wx-ico { font-size:14px; line-height:1; margin-top:0; } ' +
      '.gp-wx-ctx--nw .gp-wx-txt { min-width:0; font-size:10.5px; line-height:1.35; } ' +
      '.gp-wx-ico { font-size:22px; flex-shrink:0; margin-top:1px; display:inline-flex; align-items:center; justify-content:center; } ' +
      '.gp-wx-ico-svg, .gp-wx-ico .gp-wx-ico-svg { display:inline-flex; align-items:center; justify-content:center; line-height:1; vertical-align:middle; } ' +
      '.gp-wx-svg { display:block; width:1em; height:1em; } ' +
      '.gp-wx-ctx .gp-wx-ico .gp-wx-svg { width:22px; height:22px; } ' +
      '.gp-wx-ctx--nw .gp-wx-ico .gp-wx-svg { width:14px; height:14px; } ' +
      '.wx-rule-top .gp-wx-ico-svg, .wx-rule-action .gp-wx-ico-svg { margin-right:4px; } ' +
      '.wx-rule-top .gp-wx-svg, .wx-rule-action .gp-wx-svg { width:13px; height:13px; } ' +
      '.gp-wx-tint-shape { color:#a78bfa; } ' +
      '.gp-wx-tint-basis, .gp-wx-tint-cold { color:#67e8f9; } ' +
      '.gp-wx-tint-companion { color:#fbbf24; } ' +
      '.gp-wx-tint-activity { color:#34d399; } ' +
      '.gp-wx-tint-quick { color:#f59e0b; } ' +
      '.gp-wx-tint-sun { color:#fcd34d; } ' +
      '.gp-wx-tint-wind { color:#38bdf8; } ' +
      '.gp-wx-tint-rain { color:#93c5fd; } ' +
      '.gp-wx-tint-warn { color:#fbbf24; } ' +
      '.gp-wx-tint-partly { color:#94a3b8; } ' +
      '.gp-wx-txt { flex:1; font-size:11.5px; line-height:1.5; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-wx-txt strong { color:var(--text-primary,#f8fafc); } ' +
      '.gp-txt-auto { color:#67e8f9; font-weight:700; } ' +
      '.gp-hl-cold { color:#67e8f9; font-weight:700; } ' +
      '.gp-hl-warm { color:#fdba74; font-weight:700; } ' +
      '.gp-hl-rain { color:#93c5fd; font-weight:700; } ' +
      // The advisory's per-trigger clauses. Each colour is one this
      // stylesheet ALREADY ships on a highlight or a forecast pill (cold /
      // heat / rain / the overnight lavender), so a trigger clause cannot
      // introduce a hue the same card does not use elsewhere.
      '.gp-txt-trigger { font-weight:700; } ' +
      '.gp-txt-cold { color:#67e8f9; } ' +
      '.gp-txt-warm { color:#fdba74; } ' +
      '.gp-txt-rain { color:#93c5fd; } ' +
      '.gp-txt-wind { color:#c4b5fd; } ' +
      // The advisory's own “nothing else is going on” statement — the one
      // branch that replaces the trigger clauses, so the reader can tell a
      // quiet trip from a truncated one.
      '.gp-txt-nominal { color:var(--text-tertiary,#64748b); font-weight:600; } ' +
      // Forecast pills render directly (the collapsible 'Forecast Window'
      // header was removed — user request).
      // The pills are CONTENT-SIZED (`flex:0 1 auto` + a wrapping row): each
      // one states its own icon + label + value, so an equal-share row is
      // wrong in both directions — a trip with a single structure trigger
      // (⚡ Quick Trip / 🌙 Overnight, no weather) stretched one pill across
      // the whole strip, and a long trigger set had to shrink every pill to
      // fit one line. The row wraps instead (the mini strip already did).
      // Small top padding lifts the pill row off the banner head / advisory
      // text above it (user request).
      '.gp-fc-strip { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; padding-top:6px; } ' +
      // The basis note ("advice uses the effective temperature") takes its own
      // The mini strip lives INSIDE the pack-context row, where the base rule's
      // bottom margin sat inside the centred box and pushed the pills ~4px above
      // the chip they sit beside (measured 32.5 vs 36.5 centre). This rule is the
      // one that wins — same specificity, declared after the base — so the margin
      // is zeroed HERE rather than in the pack-context block above, where the base
      // rule would silently override it.
      '.gp-fc-strip--mini { padding-top:0; margin:0; } ' +
      // Collapse/expand the strip (user request: "let's have a way to collapse
      // and expand horizontally … collapsed should be by default … the min temp
      // is the most important"). Only the LEAD pill (the overnight low, which is
      // what the checklist is generated from) paints while collapsed; the rest
      // are in the DOM and hidden here, so the toggle is an attribute flip and
      // never a re-render. `order:99` keeps the toggle trailing the visible pills
      // in BOTH states — right after the lead when collapsed, last when open.
      // TOUCH TARGET: this sits in a 22px chip row and deliberately matches the
      // pill height rather than the 44px rule; it is a secondary disclosure, not
      // a primary action (documented exception, checked with keyboard focus).
      '.gp-fc-pill--lead { flex:0 0 auto; } ' +
      '.gp-fc-strip[data-gp-fc-collapsed="1"] > .gp-fc-pill { display:none; } ' +
      '.gp-fc-strip[data-gp-fc-collapsed="1"] > .gp-fc-pill--lead { display:flex; } ' +
      // The "advice uses the effective temperature" sentence is one of the held-back
      // readings: collapsed keeps the bare minimum (the overnight low), expanded
      // states how the advice was graded.
      '.gp-fc-toggle { order:99; flex:0 0 auto; display:inline-flex; align-items:center; gap:4px; padding:4px 8px; background:rgba(255,255,255,0.035); border:1px dashed rgba(255,255,255,0.18); border-radius:8px; color:var(--text-secondary,#94a3b8); font:750 9px/1.1 Inter,sans-serif; letter-spacing:0.4px; text-transform:uppercase; cursor:pointer; transition:border-color 0.2s ease,color 0.2s ease,background 0.2s ease,transform 0.2s ease; } ' +
      '.gp-fc-toggle:hover { border-color:rgba(6,182,212,0.45); color:var(--text-primary,#f8fafc); background:rgba(6,182,212,0.08); } ' +
      '.gp-fc-toggle:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-fc-toggle-n { font-variant-numeric:tabular-nums; } ' +
      '.gp-fc-chev { font-size:8px; line-height:1; transition:transform 0.2s ease; } ' +
      '.gp-fc-strip[data-gp-fc-collapsed="0"] .gp-fc-chev { transform:rotate(180deg); } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-fc-toggle, .gp-fc-chev { transition:none; } } ' +
      '.gp-fc-pill { flex:0 1 auto; display:flex; flex-direction:row; justify-content:center; align-items:center; gap:5px; padding:4px 8px; background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.07); border-radius:8px; transition:all 0.2s ease; } ' +
      '.gp-fc-pill:hover { border-color:rgba(6,182,212,0.35); background:rgba(6,182,212,0.06); transform:translateY(-1px); box-shadow:0 4px 12px rgba(0,0,0,0.3); } ' +
      '.gp-fc-ico { font-size:13px; line-height:1; } ' +
      '.gp-fc-l { font-size:9px; font-weight:750; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-fc-v { font-family:var(--font-display,Sora,monospace); font-weight:800; font-size:10px; color:var(--text-primary,#f8fafc); margin-left:2px; } ' +
      '.gp-progress-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:14px; } ' +
      // FLAT GROUP SHELL: the checklist is the content, so a group is a quiet
      // section with a hairline, not a second card floating over the pack card.
      // The shadows were removed; hover now only lifts the border.
      '.gp-group { margin-bottom:10px; border-radius:12px; border:1px solid rgba(255,255,255,0.06); background:rgba(15,23,42,0.28); transition:border-color 0.2s ease; } ' +
      '.gp-group:hover { border-color:rgba(255,255,255,0.11); } ' +
      '.gp-group:last-child { margin-bottom:0; } ' +
      // ── PR-GP-1: the mode CHIP + the card-local `⋯` popover ──────────────
      // Replaces `.gp-strategy-segment`, which needed 543.5px to hold one line.
      // width:auto + margin:0 + flex:0 0 auto neutralize the legacy unscoped
      // `button { width:100%; margin-top:25px }` in _forms.css (AGENTS §5.1);
      // without them the chip is pushed onto its own line.
      '.gp-pc-strat { position:relative; display:flex; align-items:center; gap:6px; min-width:0; } ' +
      '.gp-strat-chip { display:inline-flex; align-items:center; gap:5px; width:auto; margin:0; flex:0 0 auto; min-height:28px; padding:4px 9px; border-radius:8px; cursor:pointer; font-family:inherit; font-size:10.5px; font-weight:700; white-space:nowrap; background:rgba(6,182,212,0.16); border:1px solid rgba(6,182,212,0.38); color:#7dd3fc; } ' +
      '.gp-strat-chip:hover:not(:disabled):not([aria-disabled="true"]) { background:rgba(6,182,212,0.26); color:#fff; } ' +
      '.gp-strat-chip:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-strat-chip:disabled, .gp-strat-chip[aria-disabled="true"] { opacity:.55; cursor:not-allowed; } ' +
      '.gp-strat-chip-ico { font-size:11px; line-height:1; } ' +
      // The popover is CARD-LOCAL and `hidden` by default (the [hidden]
      // contract in _preamble.css is what makes it authoritative); it is never
      // a second .gp-detail-pop, whose absolute row-relative geometry does not
      // apply to a header trigger.
      // The menu paints above the panel's own rows. `z-index:40` matched the
      // `.gp-qa-results` popover and happened to work only because nothing in
      // this panel had a higher index — the value was never a contract, so it
      // is stated next to the `60` the lifted shells use.
      // The menu paints its OWN dark gradient, so it owns its OWN text colours.
      // They used to be `var(--text-tertiary, #94a3b8)` — a PAGE token measured
      // against the PAGE background, borrowed by a box with a different one. The
      // fallback hid it: with the token present the real value is #64748b, so the
      // 9.5px hint and the heading rendered at **3.39:1** (2.92:1 in the `terra`
      // tint, whose tertiary is a brown brand colour) against a #16203a/#101827
      // gradient — under the 4.5:1 AA floor for normal text, in every theme.
      // Measured over all 17 tints by `.freebuff/gp-strat-shot.cjs`.
      // These three are chosen against the LIGHTER gradient stop (the worst
      // case): fg 16.0:1, dim 7.5:1, accent 8.7:1 — and dim still measures
      // 4.5:1 through the `--off` row's 0.72 opacity.
      // WIDER AND LESS DULL (user request: "make this dialog wider. and currently it
      // is a bit dull can you improve it?"). At 320px every weight line broke into
      // short fragments beside its name, and one flat tone for three different
      // lists read as a system menu. It is 440px now (user request 2026-11-12:
      // "if its possible show this dialog wider" — the 364px version still wrapped
      // the long option sentences), each option is a CARD on the tinted surface,
      // and the selected one carries a gradient, an accent edge and a check badge.
      // The viewport term keeps it inside a phone: `calc(100vw - 48px)` wins
      // whenever 440px would not fit, and the ≤400px query below takes the last
      // 16px of that margin back. The gradient the copy is measured against is UNCHANGED \u2014
      // two stops, still the first `linear-gradient` in the rule \u2014 because the AA
      // arithmetic in the suite reads it out of this string; the sheen is a radial
      // layer painted over it.
      // SHORTER AND WIDER (user request 2026-11-30: "reduce height and perhaps make
      // the popover wider … and simplify"). 480px lets each option's hint sit on
      // ONE line instead of wrapping into three, and the tighter 8px/6px/3px
      // rhythm plus a single-line weight row removes most of the leftover height:
      // the whole menu is ~2/3 of what it was, with no copy dropped that a reader
      // acts on.
      // TIGHTENED AS ONE MENU (user request 2026-11-30: "tighten the whole
      // menu"). The 8px frame/gutters and the 8px icon gap were sized for the
      // old three-card layout; at 6px the frame, the dividers and the footnote
      // stop stacking a frame's worth of air around every section, while the
      // option rows keep their readable type scale and the 44px controls keep
      // their target. Nothing is scaled down in type or punctuation.
      '.gp-strat-pop { --gp-strat-ico:20px; --gp-strat-pad:6px; --gp-strat-gap:6px; position:absolute; top:calc(100% + 8px); left:0; z-index:61; width:min(480px, calc(100vw - 40px)); max-height:min(72vh, 560px); overflow:auto; padding:var(--gp-strat-pad); border-radius:12px; background:radial-gradient(120% 90% at 10% 0%,rgba(125,211,252,0.10),transparent 58%),linear-gradient(180deg,#16203a,#101827); border:1px solid rgba(255,255,255,0.16); box-shadow:0 24px 56px rgba(0,0,0,0.62),inset 0 1px 0 rgba(255,255,255,0.06); --gp-strat-fg:#f8fafc; --gp-strat-fg-dim:#a3b2c6; --gp-strat-accent:#7dd3fc; } ' +
      // THE APPLY SHEET: two full-width CTAs and a cancel. Same plate as the
      // settings menu it shares `.gp-strat-pop` with, narrower because it holds
      // two lines of copy per option instead of a whole form.
      '.gp-af-pop { display:grid; gap:6px; width:min(340px, calc(100vw - 40px)); } ' +
      '.gp-af-opt { display:grid; grid-template-columns:28px minmax(0,1fr); align-items:start; gap:9px; width:100%; min-height:44px; text-align:left; padding:9px 11px; border-radius:9px; border:1px solid rgba(125,211,252,0.28); background:rgba(125,211,252,0.10); color:#f8fafc; font:700 12px/1.25 Sora,Inter,sans-serif; cursor:pointer; } ' +
      // The two lists are ONE choice between two weights, so they wear two
      // tints instead of two copies of the same plate (user request 2026-12-04).
      // Cyan is the recommendation accent (the sparkle rows already wear it);
      // emerald is the lighter pack.
      '.gp-af-opt--ultralight { border-color:rgba(52,211,153,0.3); background:rgba(52,211,153,0.09); } ' +
      '.gp-af-opt:hover:not([disabled]) { border-color:rgba(125,211,252,0.6); background:rgba(125,211,252,0.18); } ' +
      '.gp-af-opt--ultralight:hover:not([disabled]) { border-color:rgba(52,211,153,0.62); background:rgba(52,211,153,0.16); } ' +
      '.gp-af-opt:focus-visible { outline:2px solid var(--accent,#7dd3fc); outline-offset:2px; } ' +
      '.gp-af-opt[disabled] { opacity:0.45; cursor:not-allowed; } ' +
      // The pressed apply row shows a spinner and a busy label while the pack
      // rebuilds; reduced motion keeps the label but stops the rotation.
      '.gp-af-opt.is-applying { cursor:progress; opacity:0.9; } ' +
      '.gp-af-opt.is-applying .gp-af-opt-ico { position:relative; } ' +
      '.gp-af-opt.is-applying .gp-af-opt-ico > * { visibility:hidden; } ' +
      '.gp-af-opt.is-applying .gp-af-opt-ico::after { content:""; width:14px; height:14px; border-radius:50%; border:2px solid currentColor; border-top-color:transparent; animation:gp-af-spin 0.8s linear infinite; } ' +
      '@keyframes gp-af-spin { to { transform:rotate(360deg); } } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-af-opt.is-applying .gp-af-opt-ico::after { animation:none; } } ' +
      '.gp-af-opt-ico { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; border-radius:8px; background:rgba(125,211,252,0.16); color:#bae6fd; box-shadow:inset 0 0 0 1px rgba(125,211,252,0.24); font-size:15px; } ' +
      '.gp-af-opt--ultralight .gp-af-opt-ico { background:rgba(52,211,153,0.16); color:#a7f3d0; box-shadow:inset 0 0 0 1px rgba(52,211,153,0.26); } ' +
      '.gp-af-opt-body { display:grid; gap:3px; min-width:0; } ' +
      '.gp-af-opt-t { display:block; } ' +
      '.gp-af-opt-w { display:block; color:#a3b2c6; font:600 11px/1.3 Inter,system-ui,sans-serif; } ' +
      // Carried and consumables on their OWN lines (user request 2026-12-01:
      // "add a breakline between carried and consumibles").
      '.gp-af-opt-w .gp-af-net, .gp-af-opt-w .gp-af-wt-rest { display:block; } ' +
      '.gp-af-note { margin:0; color:#a3b2c6; font:600 11px/1.3 Inter,system-ui,sans-serif; } ' +
      // The DEV preview: a quiet chip under each Apply row that names how many
      // rows the list holds, and the list itself once pressed. Deliberately
      // outside the Apply plate — it is a diagnostic, not one of the choices.
      '.gp-af-dev { display:flex; align-items:center; gap:6px; width:100%; min-height:30px; padding:4px 9px; border-radius:7px; border:1px dashed rgba(148,163,184,0.45); background:transparent; color:#a3b2c6; font:700 10px/1.2 Inter,system-ui,sans-serif; text-align:left; cursor:pointer; } ' +
      '.gp-af-dev:hover { color:#f8fafc; border-color:rgba(148,163,184,0.8); } ' +
      '.gp-af-dev:focus-visible { outline:2px solid var(--accent,#7dd3fc); outline-offset:2px; } ' +
      '.gp-af-dev-ico { display:inline-flex; align-items:center; flex:none; font-size:12px; color:#94a3b8; } ' +
      // The open state is the element's own aria-expanded, so the tint cannot
      // disagree with what a screen reader is told.
      '.gp-af-dev[aria-expanded="true"] { border-style:solid; border-color:rgba(125,211,252,0.45); background:rgba(125,211,252,0.08); color:#e2e8f0; } ' +
      '.gp-af-dev[aria-expanded="true"] .gp-af-dev-ico { color:#7dd3fc; } ' +
      '.gp-af-dev-tag { flex:none; padding:1px 5px; border-radius:999px; background:rgba(148,163,184,0.22); color:#e2e8f0; font-size:9px; letter-spacing:0.6px; } ' +
      '.gp-af-dev-lbl { flex:1 1 auto; } ' +
      '.gp-af-dev-list { display:grid; gap:2px; margin:0; padding:6px 9px; list-style:none; border-radius:8px; background:rgba(15,23,42,0.6); border:1px solid rgba(148,163,184,0.24); } ' +
      '.gp-af-dev-list[hidden] { display:none; } ' +
      '.gp-af-dev-row { display:grid; grid-template-columns:18px 1fr; gap:0 6px; font:600 10px/1.35 Inter,system-ui,sans-serif; color:#cbd5e1; } ' +
      '.gp-af-dev-n { color:#64748b; font-variant-numeric:tabular-nums; } ' +
      '.gp-af-dev-name { color:#f1f5f9; } ' +
      '.gp-af-dev-meta { grid-column:2; color:#94a3b8; } ' +
      // The option rows transition their surface, so reduced motion turns that
      // off as well. Stated HERE and not at the end of the block on purpose: the
      // + badge share one line, and a trailing rule keyed on this selector would
      // be the one it measured instead.
      // `margin:0` is load-bearing, not defensive: this rule styles a real
      // <h2>, and the UA sheet gives every h2 a block margin. The global reset
      // zeroes form controls only, so without this the heading pushes the first
      // radio down by ~0.83em.
      '.gp-strat-pop-h { margin:0; display:flex; align-items:center; gap:6px; font-size:10px; font-weight:800; letter-spacing:0.8px; text-transform:uppercase; color:var(--gp-strat-fg-dim); padding:0 2px 4px; } ' +
      // The accent tick beside the heading: the panel's one bit of chrome, and it
      // costs no copy (nothing to translate) while giving the three cards a
      // visible top edge to belong to.
      '.gp-strat-pop-h::before { content:""; flex:none; width:3px; height:11px; border-radius:2px; background:var(--gp-strat-accent); box-shadow:0 0 8px rgba(125,211,252,0.6); } ' +
      // The heading used to sit flush with the ROW EDGE while every row's text sat
      // 30px in (9px padding + a 21px glyph), so it looked like it belonged to the
      // container rather than to the column the eye actually scans. The indent is
      // now DERIVED from the same padding/gap/icon the row uses — two literal
      // numbers agreeing by hand is exactly the kind of thing that drifts.
      '.gp-strat-pop-h { padding-left:calc(var(--gp-strat-pad) + var(--gp-strat-gap) - 2px); padding-right:calc(var(--gp-strat-pad) + 16px); } ' +
      // NO SHARED ROW HEIGHT (user request 2026-11-30: "remove unnecessary
      // height", over the Manual option). `grid-auto-rows:1fr` stretched every
      // row to the TALLEST one, so the option whose body is one line (Manual
      // carries no weight line) reserved the space of rows it does not have \u2014
      // empty card under its hint. Each option is now only as tall as what it
      // says: `auto` still gives three aligned cards, and the popover loses the
      // surplus it was carrying.
      // The checked row carries THREE cues, because one tint is not enough to
      // tell "selected" from "tinted": the accent edge, the surface, and the mark
      // at its right. The edge is a left inset shadow rather than a border so the
      // row keeps its measured width and its 8px radius.
      // `display:block` is the fix, and it was MISSING: both of these are bare
      // <span>s with no display declaration, so they were INLINE — the hint ran on
      // from the label as one run of text and, because an inline box has no
      // block line box, the hint measured 13px ABOVE the label's bottom
      // (overlapping it). A vertical gap between two inline spans is not a
      // thing `gap` can express, because they are not two flex items.
      
      // Unavailable is a STATED reason, not a 0.4-opacity greyed button: the
      // old segments explained themselves only in a `title` hover. The dim is
      // 0.72 and not 0.55 because the row still has to be readable once dimmed —
      // the note beside the hint is the only thing saying WHY.
      // Row layout for the icon + selection mark. `flex-direction:row` is stated
      // HERE because the base rule above leaves `column`, and the icon + body +
      // mark were therefore stacking one per line instead of sharing one — the
      // row read as three stacked blocks (measured: 71.9 / 97.9 / 81.6px tall
      // instead of 50.6px).
      // …and its own vertical padding is the tighter 5px: the base rule's 6px
      // was set when the rows shared one height and their padding never showed.
      // The glyph sits in its own tile: three bare 18px glyphs on a flat panel is
      // most of why the dialog read as dull, and a tile gives each option a
      // leading edge to scan by without changing any text.
      // The selection slot: present on every row so nothing reflows when the
      // check moves, filled only on the checked one. `margin-left:auto` puts it
      // in the same right-hand column the switch pill occupied.
      // …and the slot becomes a BADGE on the row that is actually chosen, so the
      // state is a filled disc rather than a glyph floating in empty space.
      // Per-mode weight line (user request): a third, quieter row under the
      // hint. `display:block` for the same reason as the two above — a bare
      // <span> would run on from the hint text. Tabular figures so two rows'
      // numbers line up for a glance comparison.
      // ONE LINE, NOT THREE. The net badge and the consumables/delta line were
      // both block-level (each with its own top margin), which cost every engine
      // row ~20px of height for two short numbers. They are flex items now, so
      // they sit on a single row — the badge first, the rest beside it — and a
      // row that still cannot fit wraps as one line rather than as three.
      // The net delta is the row's headline number, so it is a tinted badge on
      // its own line: amber when the list is HEAVIER than the pack on screen,
      // green when it is lighter, neutral when there is nothing to compare.
      '.gp-strat-net { display:inline-flex; align-items:center; gap:4px; width:auto; padding:1px 7px; border-radius:99px; font-size:10px; font-weight:800; line-height:1.5; color:var(--gp-strat-fg); background:rgba(255,255,255,0.07); box-shadow:inset 0 0 0 1px rgba(255,255,255,0.10); font-variant-numeric:tabular-nums; } ' +
      '.gp-strat-wt-rest { display:inline; font-size:10px; font-weight:650; line-height:1.35; color:var(--gp-strat-fg-dim); font-variant-numeric:tabular-nums; } ' +
      // Separated by a hairline so the caveat reads as the panel's footer rather
      // than as a fourth, dimmer option.
      '@media (max-width:400px) { .gp-strat-pop { width:calc(100vw - 32px); } } ' +
      '@media (prefers-reduced-motion:reduce) { .gp-strat-pop { transition:none!important; } } ' +
      // width:auto + margin:0 + flex:0 0 auto + white-space:nowrap neutralize
      // the legacy unscoped `button { width:100%; margin-top:25px }` /
      // `input, select, button { width:100%; margin-top:10px; padding:20px;
      // font-size:20px }` from _forms.css — otherwise the strategy buttons
      // stretch full-width and get pushed down inside the segment (same
      // pattern as the .gp-action-btn reset above).
      '.strat-btn { background:transparent; border:none; color:var(--text-secondary,#94a3b8); font-size:10.5px; font-weight:700; font-family:inherit; padding:4px 9px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:5px; transition:all 0.15s ease; width:auto; margin:0; flex:0 0 auto; white-space:nowrap; } ' +
      '.strat-btn:hover { color:#fff; background:rgba(255,255,255,0.05); } ' +
      '.strat-btn.active { background:rgba(6,182,212,0.18); color:#38bdf8; border:1px solid rgba(6,182,212,0.35); box-shadow:0 0 10px rgba(6,182,212,0.15); } ' +
      '.strat-btn.disabled { opacity:0.4; cursor:not-allowed; pointer-events:none; } ' +
      // VERTICAL RHYTHM, on ONE unit: 12px.
      //   · the filter bar carries 12 above and below (it is a section edge);
      //   · every category card carries 12 above and nothing below, so the gap
      //     BETWEEN two cards is the next card's own 12 rather than two halves
      //     that have to be kept in step by hand;
      //   · the last item inside a card gets 6 at its bottom, so a card's lower
      //     edge is not a row's edge (the header already pads 10).
      // The space belongs on the GROUP, not on its header: `.gp-group-h` carries
      // `border-radius:14px 14px 0 0` and sits flush on the card's top edge, so a
      // margin on the header would push it down INSIDE the card and leave the
      // rounded join drawing in mid-air.
      '.gp-group { margin:12px 0 0; } ' +
      '.gp-group-h { display:flex; align-items:center; justify-content:space-between; padding:10px 14px; background:rgba(255,255,255,0.025); border-bottom:1px solid rgba(255,255,255,0.05); border-radius:14px 14px 0 0; cursor:pointer; user-select:none; } ' +
      '.gp-group[data-gp-cat*="Shelter"] .gp-group-h { background: linear-gradient(135deg, rgba(96,165,250,0.14), rgba(96,165,250,0.02)); border-left: 3.5px solid rgba(96,165,250,0.8); } ' +
      '.gp-group[data-gp-cat*="Sleep"] .gp-group-h { background: linear-gradient(135deg, rgba(167,139,250,0.14), rgba(167,139,250,0.02)); border-left: 3.5px solid rgba(167,139,250,0.8); } ' +
      '.gp-group[data-gp-cat*="Clothing"] .gp-group-h { background: linear-gradient(135deg, rgba(6,182,212,0.14), rgba(6,182,212,0.02)); border-left: 3.5px solid rgba(6,182,212,0.8); } ' +
      '.gp-group[data-gp-cat*="Cook"] .gp-group-h, .gp-group[data-gp-cat*="Nutrition"] .gp-group-h, .gp-group[data-gp-cat*="Kitchen"] .gp-group-h { background: linear-gradient(135deg, rgba(244,114,182,0.14), rgba(244,114,182,0.02)); border-left: 3.5px solid rgba(244,114,182,0.8); } ' +
      '.gp-group[data-gp-cat*="Companion"] .gp-group-h { background: linear-gradient(135deg, rgba(52,211,153,0.14), rgba(52,211,153,0.02)); border-left: 3.5px solid rgba(52,211,153,0.8); } ' +
      '.gp-group[data-gp-cat*="Essential"] .gp-group-h, .gp-group[data-gp-cat*="Safety"] .gp-group-h { background: linear-gradient(135deg, rgba(245,158,11,0.14), rgba(245,158,11,0.02)); border-left: 3.5px solid rgba(245,158,11,0.8); } ' +
      '.gp-group[data-gp-cat*="Other"] .gp-group-h { background: linear-gradient(135deg, rgba(148,163,184,0.14), rgba(148,163,184,0.02)); border-left: 3.5px solid rgba(148,163,184,0.8); } ' +
      '.gp-group[data-gp-cat*="Shelter"] .gp-item { background: rgba(96,165,250,0.02); } ' +
      '.gp-group[data-gp-cat*="Shelter"] .gp-item:hover { background: rgba(96,165,250,0.06); } ' +
      '.gp-group[data-gp-cat*="Sleep"] .gp-item { background: rgba(167,139,250,0.02); } ' +
      '.gp-group[data-gp-cat*="Sleep"] .gp-item:hover { background: rgba(167,139,250,0.06); } ' +
      '.gp-group[data-gp-cat*="Clothing"] .gp-item { background: rgba(6,182,212,0.02); } ' +
      '.gp-group[data-gp-cat*="Clothing"] .gp-item:hover { background: rgba(6,182,212,0.06); } ' +
      '.gp-group[data-gp-cat*="Cook"] .gp-item, .gp-group[data-gp-cat*="Kitchen"] .gp-item, .gp-group[data-gp-cat*="Nutrition"] .gp-item { background: rgba(244,114,182,0.02); } ' +
      '.gp-group[data-gp-cat*="Cook"] .gp-item:hover, .gp-group[data-gp-cat*="Kitchen"] .gp-item:hover, .gp-group[data-gp-cat*="Nutrition"] .gp-item:hover { background: rgba(244,114,182,0.06); } ' +
      '.gp-group[data-gp-cat*="Companion"] .gp-item { background: rgba(52,211,153,0.02); } ' +
      '.gp-group[data-gp-cat*="Companion"] .gp-item:hover { background: rgba(52,211,153,0.06); } ' +
      '.gp-group[data-gp-cat*="Essential"] .gp-item, .gp-group[data-gp-cat*="Safety"] .gp-item { background: rgba(245,158,11,0.02); } ' +
      '.gp-group[data-gp-cat*="Essential"] .gp-item:hover, .gp-group[data-gp-cat*="Safety"] .gp-item:hover { background: rgba(245,158,11,0.06); } ' +
      '.gp-group-h:hover { background:rgba(255,255,255,0.04); } ' +
      '.gp-group.gp-collapsed .gp-group-h { border-bottom:none; border-radius:14px; } ' +
      '.gp-glabel { font-family:var(--font-display,Sora,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; display:flex; align-items:center; gap:8px; } ' +
      '.gp-gi { font-size:16px; } ' +
      '.gp-gcount { font-size:10px; font-weight:800; letter-spacing:0.4px; padding:2px 8px; border-radius:99px; background:rgba(255,255,255,0.06); color:var(--text-secondary,#94a3b8); border:1px solid rgba(255,255,255,0.08); } ' +
      // gp-gcount state colors (user request): red until required elements
      // are all entered (or nothing packed), green once the category is
      // fully packed.
      '.gp-gcount.is-red { background:rgba(239,68,68,0.16); color:#fca5a5; border-color:rgba(239,68,68,0.45); } ' +
      '.gp-gcount.is-green { background:rgba(16,185,129,0.16); color:#6ee7b7; border-color:rgba(16,185,129,0.45); } ' +
      '.gp-gright { display:flex; align-items:center; gap:8px; } ' +
      '.gp-pack-btn { font-family:inherit; line-height:1.1; font-size:11px; font-weight:750; letter-spacing:0.3px; padding:5px 9px; min-height:28px; border-radius:6px; background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); cursor:pointer; border:1px solid rgba(255,255,255,0.08); transition:all 0.15s ease; } ' +
      '.gp-pack-btn:hover { background:rgba(16,185,129,0.14); color:var(--success,#10b981); border-color:rgba(16,185,129,0.35); } ' +
      '.gp-chevron { font-size:8px; color:var(--text-tertiary,#64748b); transition:transform 0.2s ease; display:inline-block; } ' +
      // The chevron is a real button now; it keeps the glyph's size and colour
      // and adds the hit area a disclosure control needs.
      '.gp-chevron-btn { background:none; border:0; padding:0; width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; flex:0 0 auto; } ' +
      '.gp-chevron-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; border-radius:6px; } ' +
      '.gp-chevron.gp-chev-open { transform:rotate(90deg); } ' +
      '.gp-group.gp-collapsed .gp-chevron { transform:rotate(0deg); } ' +
      '.gp-group-body { padding:2px 0; } ' +
      '.gp-sub-sec { padding:2px 6px 1px; } ' +
      '.gp-sub-sec + .gp-sub-sec { border-top:1px dashed rgba(255,255,255,0.05); margin-top:2px; } ' +
      '.gp-sub-empty-row { display:flex; flex-wrap:wrap; align-items:center; gap:5px; padding:4px 8px 5px; } ' +
      // Quiet "add" affordance (user request: grey it down): these chips are a
      // SUGGESTION for an empty sub-group, not an action competing with the
      // green gear rows above them, so they take neutral border/surface/text
      // instead of the success accent. The ✚ glyph inherits the same tone.
      '.gp-sub-chip { font-size:11px; font-weight:750; letter-spacing:0.2px; padding:4px 10px; border-radius:99px; border:1px dashed rgba(148,163,184,0.32); background:rgba(148,163,184,0.06); color:var(--text-tertiary,#64748b); cursor:pointer; font-family:inherit; width:auto; margin:0; white-space:nowrap; transition:all 0.15s ease; } ' +
      '.gp-sub-chip:hover { background:rgba(148,163,184,0.16); border-style:solid; border-color:rgba(148,163,184,0.50); color:var(--text-secondary,#94a3b8); transform:translateY(-1px); } ' +
      '.gp-group.gp-collapsed .gp-group-body { display:none; } ' +
      '.gp-item { display:flex; align-items:center; gap:8px; padding:5px 10px; min-height:44px; margin:1px 4px; border-radius:8px; border:1px solid transparent; cursor:pointer; transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease; position:relative; } ' +
      // The card's lower edge is not a row's edge: without this the last row sat
      // 2px off the rounded border while the header padded 10px at the top — the
      // card looked short at the bottom. 4px + the row's own 2px = 6px, between
      // the header's 10 and the 12 between cards, so the whole column reads as
      // one scale instead of three.
      '.gp-item:last-child { margin-bottom:4px; } ' +
      '.gp-item:hover { background:rgba(6,182,212,0.06); border-color:rgba(6,182,212,0.18); } ' +
      '.gp-item:active { background:rgba(6,182,212,0.08); } ' +
      // A RECOMMENDATION THIS TRIP REMOVED (user report 2026-12-10): the row is
      // a stated decision, not gear to pack — dashed, muted, no hover lift — and
      // its Undo is a real 44px control with a visible focus ring.
      '.gp-item-removed { cursor:default; border-style:dashed; border-color:rgba(148,163,184,0.30); background:rgba(148,163,184,0.04); } ' +
      '.gp-item-removed:hover { background:rgba(148,163,184,0.04); border-color:rgba(148,163,184,0.30); } ' +
      '.gp-item-removed:active { background:rgba(148,163,184,0.04); } ' +
      '.gp-item-removed-ico { width:28px; height:28px; flex-shrink:0; display:flex; align-items:center; justify-content:center; color:var(--text-tertiary,#64748b); background:rgba(148,163,184,0.10); border:1px solid rgba(148,163,184,0.22); border-radius:7px; } ' +
      '.gp-item-removed-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      '.gp-item-removed .gp-name { color:var(--text-secondary,#94a3b8); font-weight:600; } ' +
      '.gp-item-removed-note { font-size:11px; font-weight:650; color:var(--text-tertiary,#64748b); } ' +
      '.gp-removed-undo { display:inline-flex; align-items:center; gap:4px; min-height:44px; padding:0 10px; margin:0; border-radius:8px; border:1px solid rgba(6,182,212,0.35); background:rgba(6,182,212,0.10); color:var(--accent,#22d3ee); font-family:inherit; font-size:11.5px; font-weight:750; cursor:pointer; white-space:nowrap; flex-shrink:0; } ' +
      '.gp-removed-undo:hover { background:rgba(6,182,212,0.18); } ' +
      '.gp-removed-undo:focus-visible { outline:2px solid var(--accent,#22d3ee); outline-offset:2px; } ' +
      // The 3px vertical strip paints the SAME canonical subcategory tint as
      // the row caption (user request 2026-11-26: "tint the vertical lines
      // too"), so strip, caption and detail badge read one colour. Rows with
      // no stored subcategory set --gp-sub-color to their layer colour, so
      // they keep the role tint rather than going plain.
      '.gp-layer-strip { display:none !important; width:3px; height:22px; border-radius:99px; flex-shrink:0; opacity:0.75; align-self:center; background:var(--gp-sub-color, var(--gp-layer-color, currentColor)); } ' +
      '.gp-thumb { width:28px; height:28px; border-radius:7px; display:flex; align-items:center; justify-content:center; font-size:14px; flex-shrink:0; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); overflow:hidden; box-shadow:inset 0 1px 0 rgba(255,255,255,0.08); } ' +
      '.gp-thumb img { display:block; width:100%; height:100%; object-fit:cover; border-radius:7px; } ' +
      // The edge here is the control's ONLY affordance when it is unchecked
      // (no label, no fill) — so WCAG 1.4.11 applies to it directly. At
      // 0.16 it measured 1.61:1 against the row; 0.42 clears 3:1 while still
      // reading as a hairline rather than a box.
      '.gp-cb { order:-1; width:20px; height:20px; border-radius:6px; border:2px solid rgba(255,255,255,0.42); display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.2s cubic-bezier(0.34,1.56,0.64,1); background:transparent; cursor:pointer; } ' +
      '.gp-cb:hover { border-color:rgba(255,255,255,0.3); } ' +
      '.gp-item.gp-checked .gp-cb { background:linear-gradient(135deg,#10b981,#059669); border-color:#10b981; box-shadow:0 0 14px rgba(16,185,129,0.4); } ' +
      '.gp-cb-check { color:#fff; font-size:12px; font-weight:900; } ' +
      '.gp-info { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      '.gp-name { font-size:12.5px; font-weight:650; color:var(--text-primary); display:flex; align-items:center; gap:6px; flex-wrap:nowrap; min-width:0; } ' +
      '.gp-name-txt { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-badge-reuse { background:rgba(16,185,129,0.14); color:#6ee7b7; border:1px dashed rgba(16,185,129,0.5); } ' +
      '.gp-badge-risk { background:rgba(245,158,11,0.14); color:#fbbf24; border:1px solid rgba(245,158,11,0.45); } ' +
      // THE OPTIONAL TIER HAS ITS OWN WORD AND ITS OWN TINT (user request):
      // the ✨ means "the list chose this row", so an alternative the list
      // only OFFERED must not wear it. A muted slate chip and a soft row
      // surface say the same thing the simulator's optional column says.
      '.gp-badge-optional { background:rgba(148,163,184,0.20); color:#cbd5e1; border:1px solid rgba(148,163,184,0.5); } ' +
      '.gp-item.gp-item-optional { background:rgba(148,163,184,0.09); } ' +
      '.gp-item.gp-item-optional .gp-name-txt { color:var(--text-secondary); } ' +
      '.gp-item.gp-checked { color:var(--text-secondary); } ' +
      // Packed row treatment (user request 2026-12-10: "if pack, we need to
      // strike out all the elements"). EVERY piece of text in a packed row is
      // struck through — name, subcategory, weight, the Counts-As pill and its
      // badge — and the row is grayed out (background tint + dimmed text +
      // grayed thumb). It replaces the single ::after line across the row: one
      // hairline under a row of untouched words did not read as "packed", which
      // is what the request was pointing at. `text-decoration` draws per text
      // box, so a long name that wraps strikes every line, and the chips/badges
      // are text too — nothing in the row is left unstruck. No row-level opacity
      // / filter: the detail popover is a row descendant and would become
      // translucent/grayed too.
      '.gp-item.gp-checked { background:rgba(148,163,184,0.06); border-color:rgba(148,163,184,0.12); } ' +
      '.gp-item.gp-checked .gp-name-txt, .gp-item.gp-checked .gp-sub, .gp-item.gp-checked .gp-weight, .gp-item.gp-checked .gp-worn-toggle, .gp-item.gp-checked .gp-badge, .gp-item.gp-checked .gp-c-name { text-decoration:line-through; text-decoration-thickness:1.5px; text-decoration-color:rgba(148,163,184,0.75); } ' +
      '.gp-item.gp-checked .gp-name, .gp-item.gp-checked .gp-sub { color:var(--text-tertiary,#64748b); } ' +
      '.gp-item.gp-checked .gp-thumb { filter:grayscale(0.85); opacity:0.6; } ' +
      '.gp-sub { font-size:10px; font-weight:700; letter-spacing:0.3px; text-transform:uppercase; color:var(--text-tertiary); } ' +
      // ONE rule tints the row caption, and the caption is a SUBCATEGORY name,
      // so it takes the canonical subcategory shade (`GearTaxonomy.subColor` —
      // the same one the closet group band, the edit-dialog sub pills and this
      // row's own detail badge paint) via `--gp-sub-color` set inline on the
      // row — and so does the vertical STRIP beside it (see `.gp-layer-strip`).
      // The row also carries `--gp-layer-color`, which the derived / plan-added
      // row BORDERS still read: those follow the LAYER role, not the
      // subcategory.
      // A row with no stored subcategory captions itself with a LAYER label
      // instead, so its renderer sets `--gp-sub-color` to the layer colour and
      // it still reads tinted rather than plain.
      // Both properties ride the ROW, not the strip: strip and caption are
      // SIBLINGS and a custom property inherits DOWN a subtree only. This also
      // replaces thirteen hand-written `.gp-ls-<layer>` rules that had drifted
      // from GearPackCore's LAYERS (31 classes, counted): only 11 had a rule,
      // so twenty got a COLOURED strip beside an UNTINTED caption, a twelfth
      // carried shell's colour, and two named classes LAYERS no longer has.
      // Specificity matches the rules it replaces (0,3,0) and still sits after
      // `.gp-item.gp-checked .gp-sub`, so a packed row keeps today's caption
      // colour.
      '.gp-item .gp-info .gp-sub { color:var(--gp-sub-color, var(--gp-layer-color, var(--text-tertiary))); } ' +
      // User request: "🍵 Consumed" must stay on ONE row — the fixed 58px
      // width wrapped the longest label (Consumed) onto two lines. The pill
      // keeps a 58px MIN width (so Carry/Worn rows still align with the
      // weight column) but grows to its natural one-line width, and
      // white-space:nowrap forbids any wrap.
      // `min-width` keeps the WEIGHT column aligned across states: the default state
      // prints only the glyph now, so it would otherwise be narrower than Worn and
      // push every weight cell left on those rows.
      '.gp-worn-toggle { min-width:58px; width:auto; white-space:nowrap; font-family:inherit; line-height:1.1; font-size:10px; font-weight:850; letter-spacing:0.3px; padding:5px 8px; border-radius:6px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); color:var(--text-tertiary); cursor:pointer; transition:all 0.15s; flex-shrink:0; user-select:none; text-align:center; display:inline-flex; align-items:center; justify-content:center; min-height:28px; } ' +
      '.gp-worn-toggle:hover { background:rgba(6,182,212,0.12); border-color:rgba(6,182,212,0.25); color:var(--accent,#06b6d4); } ' +
      '.gp-worn-toggle.is-worn { background:rgba(148,163,184,0.15); border-color:rgba(148,163,184,0.3); color:#cbd5e1; } ' +
      '.gp-worn-toggle--carry { background:rgba(6,182,212,0.12); border-color:rgba(6,182,212,0.3); color:#67e8f9; } ' +
      '.gp-worn-toggle--carry:hover { background:rgba(6,182,212,0.2); border-color:rgba(6,182,212,0.5); color:#7dd3fc; } ' +
      '.gp-worn-toggle--cons { background:rgba(245,158,11,0.12); border-color:rgba(245,158,11,0.32); color:#fbbf24; } ' +
      '.gp-worn-toggle--cons:hover { background:rgba(245,158,11,0.2); border-color:rgba(245,158,11,0.5); color:#fcd34d; } ' +
      '.gp-worn-hint { cursor:default; pointer-events:none; } ' +
      '.gp-item.is-worn .gp-weight { text-decoration:underline dotted; color:#94a3b8; } ' +
      '.gp-weight { width:48px; padding:2px 0; background:none; font-family:var(--font-display,Sora,monospace); font-size:11px; font-weight:750; color:var(--text-tertiary); flex-shrink:0; text-align:right; cursor:pointer; } ' +
      '.gp-weight:hover { color:var(--text-primary,#f8fafc); } ' +
      // A plan-derived row's amount is the plan's (its name states it), so its
      // weight cell must not ADVERTISE an editor it does not open: no pointer, no
      // dashed underline, no hover accent.
      //
      // IT IS DECLARED HERE, AFTER the base `.gp-weight`/`:hover` rules above, and
      // that placement is the fix: it used to sit ~600 lines EARLIER, so at equal
      // specificity the base rule won and every plan row still showed the pointer
      // cursor and the ordinary weight colour — the exact affordance this rule
      // exists to remove (found by the stylesheet's cascade audit).
      '.gp-weight--plan, .gp-weight--plan:hover { cursor:default; border-bottom-color:transparent; color:var(--text-secondary,#94a3b8); } ' +
      '@media (max-width:520px) { .gp-item { gap:6px; padding:7px 8px; } .gp-worn-toggle { min-width:50px; width:auto; } .gp-weight { width:42px; } } ' +
      '.gp-item-rec { background:rgba(245,158,11,0.06); border:1px solid rgba(245,158,11,0.3); border-radius:10px; } ' +
      '.gp-item-rec:hover { background:rgba(245,158,11,0.12); border-color:rgba(245,158,11,0.55); } ' +
      // Derived (plan-calculated) rows carry a solid border in the row's OWN
      // layer color (--gp-layer-color, set inline on every row) — user request:
      // they were the only rows with no border beside them, next to bordered
      // siblings like a missing "Collapsible Bottle" row. Declared BEFORE
      // `.gp-item.gp-hyd-sync` so the side-card flash still wins while it
      // plays; after `.gp-item:hover` / `.gp-checked`, so the layer border
      // persists on hover and when the row is ticked. The cyan "Hydration /
      // Nutrition" badge stays the mark that the row is computed rather than
      // owned — no background tint, no ghost pulse (those mean NOT IN CLOSET).
      '.gp-item.gp-item-auto { border:1px solid var(--gp-layer-color, #f472b6); } ' +
      // The plan badge is an ICON now (see GearPackRender `PLAN_BADGE_SVG`), so
      // the chip centres its 1em glyph instead of hugging a word.
      '.gp-badge-auto { display:inline-flex; align-items:center; background:rgba(56,189,248,0.16); color:#7dd3fc; border:1px solid rgba(56,189,248,0.45); } ' +
      // The plan band (user: "visually separate plan-derived rows … perhaps
      // another and separated category?"). The rows stay ordinary Cook &
      // Hydration items — the category is unchanged — but the SURFACE states
      // where they came from: one dashed cyan frame around the band, a caption
      // naming the plan, and one sentence stating the only rule that differs
      // (amounts are edited in the planner; the tick is the user's). Cyan matches
      // the `Hydration / Nutrition` badge on every row inside, so frame, caption
      // and badge are one signal rather than three competing ones. No background
      // tint on the rows themselves: a tint already means NOT IN CLOSET here.
      // THE PLAN MIRROR (user request 2026-12-12): a quiet, read-only band that
      // states what the Hydration & Nutrition plan carries on this trip. It is
      // NOT a section of the checklist — no ticks, no pack actions, no counting
      // by Pack All / Unpack All — so it is drawn as an inset panel rather than
      // a dashed gear frame, and its rows are statements, not rows of the list.
      // Collapsible (UI-only): the header is a real button and the open/closed
      // state persists locally so the mirror can stay out of the way.
      '.gp-plan-mirror { margin:4px 0 10px; padding:9px 10px 8px; border:1px solid rgba(56,189,248,0.22); border-radius:12px; background:rgba(56,189,248,0.05); } ' +
      '.gp-plan-mirror-h { display:flex; align-items:center; gap:6px; } ' +
      '.gp-plan-mirror-toggle { width:100%; margin:0; padding:0; border:0; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; } ' +
      '.gp-plan-mirror-toggle:focus-visible { outline:2px solid rgba(56,189,248,0.7); outline-offset:3px; border-radius:6px; } ' +
      '.gp-plan-mirror-ico { display:inline-flex; align-items:center; color:#7dd3fc; } ' +
      '.gp-plan-mirror-label { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#7dd3fc; font:850 9.5px/1.2 Inter,system-ui,sans-serif; letter-spacing:.6px; text-transform:uppercase; } ' +
      '.gp-plan-mirror-count { flex:0 0 auto; padding:0 6px; border-radius:6px; background:rgba(56,189,248,0.14); color:#7dd3fc; font:800 9px/1.5 Sora,Inter,sans-serif; font-variant-numeric:tabular-nums; } ' +
      '.gp-plan-mirror-chev { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; color:#7dd3fc; opacity:.85; transition:transform 160ms ease; } ' +
      '.gp-plan-mirror[data-gp-collapsed="1"] .gp-plan-mirror-chev { transform:rotate(-90deg); } ' +
      '.gp-plan-mirror-body[hidden] { display:none !important; } ' +
      '.gp-plan-block { margin:7px 0 0; } ' +
      '.gp-plan-block-h { display:flex; align-items:center; gap:6px; margin:2px 0 4px; } ' +
      '.gp-plan-block-label { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-secondary,#94a3b8); font:800 9px/1.2 Inter,system-ui,sans-serif; letter-spacing:.5px; text-transform:uppercase; } ' +
      '.gp-plan-block-count { flex:0 0 auto; padding:0 5px; border-radius:6px; background:rgba(56,189,248,0.12); color:#7dd3fc; font:800 9px/1.5 Sora,Inter,sans-serif; font-variant-numeric:tabular-nums; } ' +
      '.gp-plan-mirror-group { border-left:2px solid rgba(56,189,248,0.28); padding-left:8px; margin:0 0 5px; } ' +
      // EVERY LINE IS CENTRED VERTICALLY (user request 2026-12-12): the icon
      // column, the name and the amount share one baseline, so an emoji as tall
      // as the line never sits at the top of its row.
      '.gp-plan-mirror-row, .gp-plan-mirror-share { display:flex; align-items:center; gap:7px; padding:5px 0; border-bottom:1px solid rgba(148,163,184,0.13); } ' +
      '.gp-plan-mirror-group .gp-plan-mirror-row, .gp-plan-mirror-group .gp-plan-mirror-share { border-bottom:0; padding:3px 0; } ' +
      '.gp-plan-mirror-row:last-child, .gp-plan-mirror-share:last-child { border-bottom:0; } ' +
      '.gp-plan-mirror-row-ico { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; min-width:14px; font-size:13px; line-height:1; color:#7dd3fc; opacity:.9; } ' +
      '.gp-plan-mirror-row-body { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      '.gp-plan-mirror-row-name { color:var(--text-primary,#e2e8f0); font:600 12px/1.35 Inter,system-ui,sans-serif; overflow:hidden; text-overflow:ellipsis; } ' +
      '.gp-plan-mirror-row-note { color:var(--text-tertiary,#8a94a6); font:500 10px/1.35 Inter,system-ui,sans-serif; } ' +
      // The gather note is amber: it states work still to do, not a fact (user
      // request 2026-12-12). Same amber the panel's own gather chip uses.
      '.gp-plan-mirror-row-note--gather { color:var(--text-warning,#fbbf24); } ' +
      '.gp-plan-mirror-row-wt { flex:0 0 auto; color:var(--text-secondary,#94a3b8); font:700 11px/1.4 Sora,Inter,sans-serif; font-variant-numeric:tabular-nums; } ' +
      '.gp-plan-mirror-share { opacity:.85; } ' +
      '.gp-plan-mirror-share .gp-plan-mirror-row-name { font-weight:500; font-size:11px; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-plan-mirror-note { margin-top:7px; color:var(--text-tertiary,#8a94a6); font:500 10px/1.4 Inter,system-ui,sans-serif; } ' +
      '.gp-plan-mirror-resupply { margin-top:6px; color:#fbbf24; font:600 10px/1.4 Inter,system-ui,sans-serif; } ' +
      // The SECOND fact about a plan row on an AUTO pack: the sync keeps it
      // packed (user request: "this row … should have a sync auto badge"). Green,
      // because it states a kept state rather than the plan's authorship (cyan).
      // The COUNT a plan row stands for (× 2, × 3): a quiet mono chip, because it
      // qualifies the name rather than being a status of its own. Tabular figures
      // so a changing count never shifts the name. '.gp-qty { display:inline-flex; align-items:center; margin-left:4px; padding:0 5px; border-radius:6px; background:rgba(148,163,184,0.16); color:var(--text-secondary,#94a3b8); font:800 10px/1.7 Sora,Inter,sans-serif; font-variant-numeric:tabular-nums; letter-spacing:.2px; vertical-align:middle; } ' +
      // THE GATHERED HALF of a capped plan row, in the resupply amber the planner
      // uses for the same fact: the bag holds what one leg can carry, and this is
      // what the next stop supplies.
      '.gp-gather { display:inline-flex; align-items:center; margin-left:4px; padding:0 5px; border-radius:6px; background:rgba(251,191,36,0.16); color:#fbbf24; font:800 10px/1.7 Sora,Inter,sans-serif; font-variant-numeric:tabular-nums; letter-spacing:.2px; vertical-align:middle; white-space:nowrap; } ' +
      // A WATER SHARE under Water Carry (the meals' water, the animals' bottles):
      // a line of the row above it, so no frame, no hover, and the indent says
      // which row it belongs to (user request 2026-12-09).
      '.gp-item--share { margin:1px 0 1px 20px; padding:1px 8px; border:0; background:transparent; box-shadow:none; min-height:0; } ' +
      '.gp-item--share:hover { background:transparent; } ' +
      '.gp-item--share .gp-share-mark { flex:0 0 auto; color:#64748b; font:700 11px/1 Inter,system-ui,sans-serif; } ' +
      '.gp-item--share .gp-name-txt { color:var(--text-secondary,#94a3b8); font-weight:700; } ' +
      '.gp-item--share .gp-sub { color:var(--text-tertiary,#64748b); } ' +
      '.gp-item--share .gp-weight { color:var(--text-tertiary,#64748b); font-weight:700; } ' +
      // STRUCK ONLY WHEN THE CARRY IT BELONGS TO IS PACKED (user instruction
      // 2026-12-11: "if we packed the group the pet water should be striked out
      // of course"). The line is a breakdown of the Water Carry row above it, so
      // it is done exactly when that row is done — and an un-packed trip must
      // not draw it struck, which read as "already removed" (same day's report:
      // a new trip showed the pet water "striked out").
      '.gp-item--share .gp-name-txt, .gp-item--share .gp-sub, .gp-item--share .gp-weight { text-decoration:none; } ' +
      '.gp-plan-water-group--packed .gp-item--share .gp-name-txt, .gp-plan-water-group--packed .gp-item--share .gp-sub, .gp-plan-water-group--packed .gp-item--share .gp-weight { text-decoration:line-through; text-decoration-thickness:1.5px; text-decoration-color:rgba(148,163,184,0.55); } ' +
      // Water Carry + its share lines render as one bordered block (user request:
      // extend the main row border to include pet/cook water share lines).
      // NO LAYER COLOUR (user request 2026-12-11: "remove the pink border"): the
      // water total and its cooking/pet shares are plan lines, not gear, so the
      // group is bounded by the same quiet rule the lines carry.
      '.gp-plan-water-group { margin:1px 4px; border:1px solid color-mix(in srgb, var(--text-tertiary, #94a3b8) 20%, transparent); border-radius:8px; overflow:visible; } ' +
      '.gp-plan-water-group > .gp-item { margin:0 !important; border:0 !important; border-radius:8px 8px 0 0 !important; box-shadow:none !important; } ' +
      '.gp-plan-water-group > .gp-item--share { margin:0 !important; padding:2px 10px 6px 28px; border:0; border-top:1px dashed rgba(148,163,184,0.18); border-radius:0; background:transparent; min-height:0; } ' +
      '.gp-plan-water-group > .gp-item--share:last-child { border-radius:0 0 8px 8px; } ' +
      // …and the tick it cannot take back: the same green, cursor and hover gone,
      // so the row reads as a state rather than as an unused checkbox.
      '.gp-item.gp-hyd-sync { background:rgba(56,189,248,0.16); border-color:rgba(56,189,248,0.85); box-shadow:0 0 0 2px rgba(56,189,248,0.35), 0 0 18px rgba(56,189,248,0.25); } ' +
      '.gp-act-pack { color:#4ade80 !important; background:rgba(34,197,94,0.12) !important; border-color:rgba(34,197,94,0.3) !important; } ' +
      '.gp-txt-incloset { color:#4ade80; font-weight:700; } ' +
      '.gp-item-missing { background:rgba(168,85,247,0.07); border:1px dashed rgba(168,85,247,0.4); border-radius:10px; } ' +
      '.gp-item-missing:hover { background:rgba(168,85,247,0.14); border-color:rgba(168,85,247,0.6); } ' +
      // A row a PLAN wrote is not "missing" in the reader's sense — the plan
      // supplied it, and the checklist is not waiting for the user to add it to
      // the closet by hand. It wears the DERIVED row's frame instead: a solid
      // border in the row's own layer colour, on a cyan wash, with the purple
      // NOT-IN-CLOSET tint and its ghost pulse gone (user: "should look like [the
      // Food Rations row] … we are missing the correct badge and row border´s
      // color and style"). Declared after `.gp-item-missing` (and its hover) so
      // the plan's frame wins the cascade without a specificity war.
      '.gp-item.gp-item-planadded { background:rgba(56,189,248,0.06); border:1px solid var(--gp-layer-color, #f472b6); animation:none; } ' +
      '.gp-item.gp-item-planadded:hover { background:rgba(56,189,248,0.12); border-color:var(--gp-layer-color, #f472b6); } ' +
      // A PLAN LINE, NOT A GEAR ROW (user request 2026-12-11: "don´t treat the
      // rows after the hydration and nutrition as normal gear checklist rows …
      // they don´t require that green or pinky red border"). No coloured edge, no
      // card: a quiet indented line under the section's heading, so the plan reads
      // as one block with one tick.
      // INERT (user request 2026-12-11: "make the subrows inert — baked oat
      // flapjack, pet food etc"). The rows under the Hydration & Nutrition
      // section mirror the plan; the section's one checkbox is the only control
      // and the plan card is the only place an amount is edited. `pointer-events`
      // is the enforcement, not a decoration: no hover, no press, no drag, and
      // the hidden detail panel can never be reached (it also stops the old
      // hover highlight promising a click that does nothing).
      '.gp-item.gp-item--plan { background:none; border:0; border-radius:0; box-shadow:none; animation:none; padding:5px 6px 5px 10px; margin:1px 0 1px 6px; border-left:2px solid color-mix(in srgb, var(--text-tertiary, #94a3b8) 28%, transparent); min-height:0; cursor:default; pointer-events:none; } ' +
      // NOTHING HAPPENS ON HOVER: the line is a statement, and a highlight is
      // how an inert row still promises a click (user request 2026-12-11).
      '.gp-item.gp-item--plan:hover { background:none; border-left-color:color-mix(in srgb, var(--text-tertiary, #94a3b8) 28%, transparent); } ' +
      '.gp-item--plan .gp-name-txt { font-weight:500; } ' +
      '.gp-item--plan .gp-weight { font-variant-numeric:tabular-nums; opacity:0.85; } ' +
      // NOTHING TO OPEN (user request 2026-12-11: "don´t allow to click on those
      // elements and do not show"). A plan line is a statement, not a gear row:
      // its detail card is never shown, so hovering and clicking it do nothing,
      // and the weight cell is plain text rather than a picker.
      '.gp-item.gp-item--plan .gp-detail-pop { display:none !important; } ' +
      '.gp-item.gp-item--plan .gp-weight--plan { cursor:default; } ' +
      // A RULE BETWEEN THE LINES (user request 2026-12-11: "add some horizontal
      // line separators between the rows"). Each plan line is a row of one list,
      // so the separator is drawn by the row BELOW its neighbour, inside the
      // block's own width — and after the water group, so the block's first line
      // after it is separated from the total too. The left rule stays, the top
      // one is the divider.
      '.gp-item.gp-item--plan + .gp-item.gp-item--plan { border-top:1px solid color-mix(in srgb, var(--text-tertiary, #94a3b8) 16%, transparent); } ' +
      '.gp-plan-water-group + .gp-item.gp-item--plan { border-top:1px solid color-mix(in srgb, var(--text-tertiary, #94a3b8) 16%, transparent); } ' +
      '.gp-item.gp-item--plan { padding-top:6px; padding-bottom:6px; } ' +
      '.gp-missing-act { font-size:9.5px; font-weight:850; color:var(--accent,#06b6d4); padding:3px 9px; margin:0; line-height:1; border-radius:6px; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.3); cursor:pointer; white-space:nowrap; flex-shrink:0; display:inline-flex; align-items:center; transition:all 0.15s ease; } ' +
      '.gp-missing-act:hover { background:rgba(6,182,212,0.22); border-color:rgba(6,182,212,0.5); } ' +
      '.gp-txt-missing { color:#fbbf24; font-weight:700; } ' +
      '.gp-empty { text-align:center; padding:20px; font-size:12px; color:var(--text-tertiary); } ' +
      // The manual-empty message is ALSO the action (user request): tapping it
      // runs the shared _focusQuickAdd seam (data-gp-qa-empty) — scroll the
      // gear search bar into view, focus it and flash it. It is a real
      // <button>, so the reset has to leave it looking like the message it
      // replaces, and it keeps the 44px touch floor.
      '.gp-empty--action { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:8px; width:100%; min-height:44px; margin:0; padding:14px 16px; box-sizing:border-box; font:inherit; font-size:12px; color:var(--text-secondary,#94a3b8); background:rgba(255,255,255,0.02); border:1px dashed rgba(6,182,212,0.35); border-radius:10px; cursor:pointer; transition:border-color .15s, background .15s, color .15s; } ' +
      '.gp-empty--action:hover { border-color:rgba(6,182,212,0.6); background:rgba(6,182,212,0.08); color:var(--text-primary,#f8fafc); } ' +
      '.gp-empty--action:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-empty-ico { flex:0 0 auto; font-size:15px; line-height:1; color:var(--accent,#06b6d4); } ' +
      '.gp-empty-txt { min-width:0; } ' +
      '.gp-empty-go { flex:0 0 auto; font-size:10px; font-weight:800; letter-spacing:0.4px; text-transform:uppercase; color:var(--accent,#06b6d4); } ' +
      // The destination flash (_focusQuickAdd): a pulse AROUND the quick-add
      // bar, so the bar the focus moved to cannot be missed after the scroll.
      '.gp-quick-add-bar.gp-qa-flash { border-radius:12px; animation:gpQaFlash 1.4s ease-out; } ' +
      '@keyframes gpQaFlash { 0% { box-shadow:0 0 0 0 rgba(6,182,212,0.55); background:rgba(6,182,212,0.12); } 100% { box-shadow:0 0 0 14px rgba(6,182,212,0); background:transparent; } } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-quick-add-bar.gp-qa-flash { animation:none; box-shadow:0 0 0 2px rgba(6,182,212,0.5); } } ' +
      '.gp-confirm-hint { font-size:9.5px; color:var(--text-tertiary,#64748b); text-align:center; } ' +
      '.gp-card { position:relative; } ' +
      // Item 29: the shell's .at-card clips descendants (overflow:hidden) and
      // its backdrop-filter creates a stacking context, so a row detail
      // popover can end up hidden behind the widgets/cards below this one.
      // While a popover is open we lift EVERY shell that got .gp-pop-open
      // from _gpPopShells (the card itself, the full-panel body — overflow
      // visible + z-index above the following cards) so the popover paints on
      // top; the class is removed as soon as every popover closes.
      //
      // A SCROLL container is lifted by z-index ALONE (user report: "this
      // makes the show modal view ... jump, the scrollview gets a bit crazy"):
      // `overflow:visible` takes the element's scrolling box away, which
      // throws its scroll position to 0 and puts every row past the viewport
      // out of reach for the whole time the popover is open (measured on the
      // served app in .freebuff/gp-em-pop-jump.cjs: .gp-em-body scrollTop
      // 160 → 0, and a later scrollTop = 300 silently did nothing). The
      // popover is instead kept inside that box by the open-time flip in
      // _openRowDetailPop, which measures the row against the box that
      // actually clips it.
      '.gp-card.gp-pop-open, .widget.gp-pop-open, .at-card.gp-pop-open, .gp-em-main.gp-pop-open, .gp-pack-context.gp-pop-open, .at-insp-gear-pack-body.gp-pop-open { overflow: visible !important; z-index: 60; } ' +
      // `z-index` is inert on a `static` element, so the lift above only
      // REORDERED anything that was already positioned — and `.gp-pack-context`
      // is `display:flex` with no `position`, so the strategy popover inside it
      // kept competing at the widget's level and could still be painted over by
      // the rows and cards below (the second half of the user report: "behind
      // other elements"). `position:relative` with no offsets moves nothing and
      // changes no containing block for `.gp-strat-pop`, which is already
      // anchored to `.gp-pc-strat`.
      '.gp-pack-context.gp-pop-open { position: relative; } ' +
      '.gp-em-body.gp-pop-open { z-index: 60; } ' +
      // User request: isolation:isolate on popover-open items prevents the
      // parent's backdrop-filter from creating a compositing context that
      // makes the popover look transparent.
      '.gp-item.popover-open { isolation: isolate; position: relative; z-index: 100; } ' +
      // Position + open trigger for the pack's row popover. The dialog BODY
      // (dh-* / gp-badge / dla rules) is shared with the Gear Optimizer via
      // window.GearItemDetail.css() — appended at the end of this string — so
      // both surfaces render the identical dialog (user request).
      // The item detail must be 100% OPAQUE (user request). Solid background
      // + full opacity + NO backdrop-filter on the popover itself.
      // 344px: the shared dialog carries a name, a photo + chip band and three
      // labelled actions, and 288 left the middle of the card empty while the
      // rows above and below it were full (user request 2026-12-13: "be free to
      // make it a bit wider"). It still gives way to the viewport on a narrow
      // screen, where the chip band and the action row wrap instead.
      '.gp-detail-pop, .detail-hover, .gid-pop { display:none; position:absolute; right:4px; top:calc(100% - 6px); width:344px; max-width:min(344px,calc(100vw - 24px)); background:#131d2f !important; opacity:1 !important; border:1px solid #2a3a5c; border-radius:var(--radius,12px); padding:12px; box-shadow:0 20px 48px rgba(0,0,0,0.9); z-index:1000; backdrop-filter:none !important; -webkit-backdrop-filter:none !important; } ' +
      '.gp-item.popover-open .gp-detail-pop, .gp-item.popover-open .detail-hover, .gp-item.popover-open .gid-pop { display:block !important; background:#131d2f !important; opacity:1 !important; backdrop-filter:none !important; -webkit-backdrop-filter:none !important; } ' +
      // `hidden` must win over the open state (user request: acting on a row
      // makes its details disappear). Every hide site also drops
      // .popover-open, but the attribute is the contract the JS actually
      // writes — so it is authoritative on its own: the open rule is
      // `!important` and out-specifies the global [hidden] baseline.
      '.gp-item.popover-open .gp-detail-pop[hidden], .gp-item.popover-open .detail-hover[hidden], .gp-item.popover-open .gid-pop[hidden] { display:none !important; } ' +
      '.gp-qa-actions-multi { display:flex; gap:4px; align-items:center; } ' +
      // THE RISK PILL IS TINTED, not plain text (user report 2026-12-13:
      // "it should be tinted yellow when it is risk"). The markup already
      // marked the row (`.gp-temp-warn` + a warning triangle), but only the
      // shared swap drawer styled it, so the pack card drew the same warning in
      // body colour and it read as a fact, not a caution. Amber, the same token
      // every other risk statement on the card uses.
      '.gp-temp-warn { display:inline-flex; align-items:center; gap:3px; font-size:9px; font-weight:800; color:var(--warning,#fbbf24); background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.35); padding:1px 5px; border-radius:5px; margin-left:4px; white-space:nowrap; vertical-align:-0.0625em; } ' +
      '.gp-temp-warn .ul-ico-svg { width:1em; height:1em; flex:none; } ' +
      '.gp-qa-btn-swap { background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.35); color:var(--warning,#fbbf24); } ' +
      '.gp-qa-btn-swap:hover { background:rgba(245,158,11,0.28); color:#fff; } ' +
      '.gp-qa-btn-second { background:rgba(16,185,129,0.14); border-color:rgba(16,185,129,0.35); color:#34d399; } ' +
      '.gp-qa-btn-second:hover { background:rgba(16,185,129,0.28); color:#fff; } ' +
      '.gp-add-icon { width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; border-radius:5px; font-size:15px; color:var(--text-tertiary,#64748b); background:none; border:0; cursor:pointer; transition:all 0.15s; } ' +
      // Keyboard-visible focus for the four row/group controls the audit found
      // unreachable or unhinted (they were spans; the global reset gives them no
      // ring). One rule, so no control can ship without it.
      '.gp-worn-toggle:focus-visible, .gp-pack-btn:focus-visible, .gp-add-icon:focus-visible, .gp-weight:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      // Touch targets: the row is 44px tall, so the inline controls reach 44px
      // only on a coarse pointer instead of inflating every desktop row.
      '@media (pointer:coarse) { .gp-worn-toggle, .gp-pack-btn, .gp-add-icon, .gp-weight { min-height:44px; } .gp-add-icon, .gp-chevron-btn { width:44px; height:44px; } } ' +
      '.gp-ui-ico{display:inline-flex;align-items:center;justify-content:center;vertical-align:-0.125em;} .gp-ui-ico .ul-ico-svg,.gp-add-icon .ul-ico-svg,.gp-pack-btn .ul-ico-svg,.gp-qa-rel .ul-ico-svg,.gp-qa-panel .ul-ico-svg,.gp-qa-icon .ul-ico-svg,.gp-qa-clear .ul-ico-svg,.gp-worn-toggle .ul-ico-svg,.gp-bp-chip .ic .ul-ico-svg{width:1em;height:1em;} .gp-pack-btn,.gp-qa-rel,.gp-qa-panel{display:inline-flex;align-items:center;gap:6px;} .gp-worn-toggle{display:inline-flex;align-items:center;gap:4px;} .gp-bp-chip .ic{display:inline-flex;align-items:center;} ' +
      '.gp-add-icon:hover { color:var(--accent,#06b6d4); background:rgba(6,182,212,0.08); } ' +
      // Shared gear swap drawer styles (GearSwapDialog.mjs) — the SAME
      // drawer the Gear Optimizer opens on its Swap action (user request).
      // Single source of truth: the pack appends the shared css() instead of
      // carrying a second copy (same as GearItemDetail.css() below).
      (window.GearSwapDialog && typeof window.GearSwapDialog.css === 'function' ? window.GearSwapDialog.css() : '') +
      // Inline weight picker (V3 parity): small centered popover over the
      // card, matching the mockup's slider + numeric + stepper controls.
      '.gp-weight-overlay { position:absolute; inset:0; z-index:90; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-weight-overlay[hidden] { display:none; } ' +
      // Open, the picker is a VIEWPORT dialog: it is teleported to <body> and
      // pinned to the viewport, because `inset:0` against the card's own
      // containing block put it wherever that ancestor sat — the reported
      // "popover shows way offscreen". Same treatment as the swap/summary/drift
      // overlays this card already opens.
      '.gp-weight-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; } ' +
      '.gp-weight-popover { width:min(300px, 100%); margin:auto; background:#131d2f; border:1px solid rgba(255,255,255,0.15); border-radius:14px; padding:16px; box-shadow:0 20px 50px rgba(0,0,0,0.7); } ' +
      '.gwp-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; gap:8px; flex-wrap:nowrap; } ' +
      '.gwp-title { font-family:Sora,sans-serif; font-size:13px; font-weight:850; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-primary,#f8fafc); white-space:nowrap; } ' +
      '.gwp-close { background:none; border:none; color:var(--text-tertiary,#64748b); font-size:15px; cursor:pointer; padding:2px 6px; border-radius:6px; flex-shrink:0; font-family:inherit; line-height:1; } ' +
      '.gwp-close:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.06); } ' +
      '.gwp-display { text-align:center; margin-bottom:10px; } ' +
      '.gwp-value { font-family:Sora,sans-serif; font-size:26px; font-weight:800; letter-spacing:-0.5px; color:var(--text-primary,#f8fafc); } ' +
      '.gwp-row { display:flex; align-items:center; gap:8px; margin-bottom:8px; } ' +
      '.gwp-step { width:36px; height:26px; border-radius:6px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); font-size:10px; font-weight:800; cursor:pointer; font-family:inherit; flex-shrink:0; margin:0; padding:0; } ' +
      '.gwp-step:hover { background:rgba(255,255,255,0.12); color:var(--text-primary,#f8fafc); } ' +
      '.gwp-slider { flex:1; min-width:0; -webkit-appearance:none; appearance:none; height:6px; border-radius:3px; background:rgba(255,255,255,0.08); outline:none; margin:0; } ' +
      '.gwp-slider::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:18px; height:18px; border-radius:50%; background:#f59e0b; cursor:pointer; box-shadow:0 0 10px rgba(245,158,11,0.3); border:2px solid #fff; } ' +
      '.gwp-slider::-moz-range-thumb { width:18px; height:18px; border-radius:50%; background:#f59e0b; cursor:pointer; box-shadow:0 0 10px rgba(245,158,11,0.3); border:2px solid #fff; } ' +
      '.gwp-num-wrap { display:flex; align-items:center; gap:6px; margin-bottom:10px; } ' +
      '.gwp-num { flex:1; min-width:0; padding:6px 10px; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:var(--text-primary,#f8fafc); font-family:ui-monospace,monospace; font-size:13px; font-weight:700; text-align:center; outline:none; margin:0; box-sizing:border-box; } ' +
      '.gwp-num:focus { border-color:rgba(6,182,212,0.45); } ' +
      '.gwp-num-unit { font-size:11px; font-weight:700; color:var(--text-tertiary,#64748b); flex-shrink:0; } ' +
      '.gwp-footer { display:flex; gap:8px; justify-content:flex-end; margin-top:4px; } ' +
      '.gwp-btn { padding:6px 14px; border-radius:6px; font-size:10px; font-weight:800; cursor:pointer; border:1px solid transparent; font-family:inherit; margin:0; } ' +
      '.gwp-cancel { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); } ' +
      '.gwp-cancel:hover { background:rgba(255,255,255,0.11); color:var(--text-primary,#f8fafc); } ' +
      '.gwp-confirm { background:rgba(6,182,212,0.15); border-color:rgba(6,182,212,0.35); color:var(--accent,#06b6d4); } ' +
      '.gwp-confirm:hover { background:rgba(6,182,212,0.28); } ' +
      // Swap glow (user request 2026-12-13: "highlight or glow the swapped row
      // for a few seconds"). A ring + halo, not only a background tint, so the
      // row reads in a long list and colour is not the only signal; the class is
      // removed after 2.4 s by `_flashPackRow`.
      '.gp-item.gp-swapped { background:rgba(6,182,212,0.16); border-radius:10px; animation:gpSwapGlow 2.4s ease-out; transition:background 0.4s ease; } ' +
      '@keyframes gpSwapGlow { 0% { box-shadow:0 0 0 0 rgba(6,182,212,0); } 10% { box-shadow:0 0 0 3px rgba(6,182,212,0.6), 0 0 18px rgba(6,182,212,0.5); } 100% { box-shadow:0 0 0 2px rgba(6,182,212,0.3), 0 0 8px rgba(6,182,212,0.2); } } ' +
      '@media (prefers-reduced-motion: reduce) { .gp-item.gp-swapped { animation:none; box-shadow:0 0 0 2px rgba(6,182,212,0.55); } } ' +
      // Just-added row flash (quick-add / group ✗): one second, same shape as the
      // swap flash, so "where did it go" is answered the same way everywhere.
      '.gp-item.gp-added { background:rgba(34,197,94,0.18); transition:background 0.4s ease; } ' +
      // Search result that is ALREADY on the gear checklist: stated, not
      // inferred, and with no add button that would duplicate the row.
      '.gp-qa-badge-inlist { background:rgba(34,197,94,0.12); border:1px solid rgba(34,197,94,0.35); color:#4ade80; font-weight:700; } ' +
      '.gp-qa-btn-done { background:rgba(34,197,94,0.10); border:1px solid rgba(34,197,94,0.30); color:#4ade80; cursor:default; font-weight:700; } ' +
      // ── NOT-IN-CLOSET warning + summary modal (moved from the Weight card) ──
      // Moved with the markup they style, so the advisory never renders unstyled
      // on a surface that does not mount the Weight card.
      '.gw-ghost-warn { margin-top:8px; padding:9px 12px; border-radius:10px; background:rgba(168,85,247,0.08); border:1px solid rgba(168,85,247,0.35); font-size:10.5px; line-height:1.5; display:flex; gap:9px; align-items:center; color:var(--text-secondary,#94a3b8); transition:background 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-ghost-warn:hover { background:rgba(168,85,247,0.14); border-color:rgba(168,85,247,0.6); } ' +
      '.gw-ghost-ico { font-size:13px; flex-shrink:0; line-height:1.3; } ' +
      '.gw-ghost-txt { flex:1; min-width:0; } ' +
      '.gw-ghost-txt strong { color:#c084fc; font-weight:800; } ' +
      // width:auto + margin:0 + flex-shrink:0 neutralize the legacy unscoped
      // button reset from _forms.css (same reset as .gp-qa-add-new).
      '.gw-ghost-view { flex-shrink:0; font-family:inherit; font-size:9.5px; font-weight:800; letter-spacing:0.4px; padding:5px 10px; border-radius:99px; border:1px solid rgba(168,85,247,0.45); background:rgba(168,85,247,0.14); color:#d8b4fe; cursor:pointer; width:auto; margin:0; white-space:nowrap; transition:all 0.15s ease; } ' +
      '.gw-ghost-view:hover { background:rgba(168,85,247,0.24); border-color:rgba(168,85,247,0.75); color:#e9d5ff; } ' +
      '.gw-ghost-view:focus-visible { outline:2px solid #c084fc; outline-offset:2px; } ' +
      '.gw-ghost-overlay { position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; padding:18px; background:rgba(7,10,19,0.6); backdrop-filter:blur(3px); -webkit-backdrop-filter:blur(3px); } ' +
      '.gw-ghost-modal { width:min(380px,100%); max-height:78vh; overflow-y:auto; background:#0f1629; border:1px solid rgba(168,85,247,0.4); border-radius:14px; padding:16px; box-shadow:0 20px 50px rgba(0,0,0,0.7); } ' +
      '.gw-ghost-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:8px; } ' +
      '.gw-ghost-head strong { font-family:Sora,sans-serif; font-size:13px; font-weight:850; letter-spacing:0.5px; color:#e9d5ff; text-transform:uppercase; } ' +
      '.gw-ghost-close { font-family:inherit; width:auto; margin:0; background:transparent; border:none; color:#94a3b8; font-size:14px; cursor:pointer; padding:4px; } ' +
      '.gw-ghost-sub { margin:0 0 10px; font-size:10.5px; line-height:1.5; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-ghost-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; } ' +
      '.gw-ghost-item { display:flex; align-items:center; gap:8px; font-size:11px; padding:7px 9px; border-radius:8px; background:rgba(255,255,255,0.04); } ' +
      // The row's category glyph (GearPackRender._gpGhostSummaryHtml draws it
      // from the same `_catIcon` the pack rows use). A fixed 14px cell keeps the
      // names aligned down the modal whatever emoji the category carries, and
      // flex-shrink:0 stops a long item name from squashing it.
      '.gw-ghost-item-ico { flex-shrink:0; width:14px; text-align:center; font-size:12px; line-height:1; } ' +
      '.gw-ghost-item-name { flex:1; min-width:0; color:var(--text-primary,#e2e8f0); } ' +
      '.gw-ghost-item-cat { color:#94a3b8; font-size:9.5px; } ' +
      '.gw-ghost-item-wt { color:#c084fc; font-weight:700; } ' +
      // The row's add action + its saved confirmation. The action used to ship
      // with NO rule at all (class-only), so it rendered as a bare unstyled
      // button; it now follows the modal's purple NOT-IN-CLOSET identity, with
      // a visible focus ring, and the green ✓ Saved status reads by text +
      // checkmark, never color alone. font-family:inherit keeps the
      // font-contract gate honest (a button that styles its own type must name
      // or inherit a family).
      '.gw-ghost-item-act { font-family:inherit; margin:0 0 0 auto; padding:6px 10px; border-radius:7px; border:1px solid rgba(168,85,247,0.45); background:rgba(168,85,247,0.14); color:#d8b4fe; font-size:10px; font-weight:700; line-height:1; white-space:nowrap; cursor:pointer; } ' +
      '.gw-ghost-item-act:hover { background:rgba(168,85,247,0.26); border-color:rgba(168,85,247,0.75); color:#f5eaff; } ' +
      '.gw-ghost-item-act:focus-visible { outline:2px solid #a855f7; outline-offset:1px; } ' +
      '.gw-ghost-item-saved { margin:0 0 0 auto; display:inline-flex; align-items:center; gap:4px; color:#4ade80; font-size:10px; font-weight:800; white-space:nowrap; } ' +
      '@media (prefers-reduced-motion:reduce){.gw-ghost-warn,.gw-ghost-view{transition:none!important}} ' +
      '.gp-wx-ctx--nw .gp-wx-ico { color:var(--warning,#f59e0b); } ' +
      '.gp-mobile-summary { display:none; position:fixed; left:0; right:0; bottom:0; z-index:1200; align-items:center; justify-content:space-between; gap:10px; padding:10px 16px; padding-bottom:calc(10px + env(safe-area-inset-bottom)); background:rgba(15,23,42,0.94); border-top:1px solid rgba(255,255,255,0.1); backdrop-filter:blur(16px); -webkit-backdrop-filter:blur(16px); } ' +
      '.gp-mss-left { display:flex; align-items:center; gap:10px; min-width:0; } ' +
      '.gp-mss-bpw { font-family:Sora,sans-serif; font-weight:850; font-size:14px; color:var(--accent,#06b6d4); white-space:nowrap; } ' +
      '.gp-mss-packed { font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); white-space:nowrap; } ' +
      '.gp-mss-btn { font-family:inherit; padding:5px 10px; border-radius:6px; font-size:9px; font-weight:800; background:rgba(6,182,212,0.14); border:1px solid rgba(6,182,212,0.28); color:var(--accent,#06b6d4); cursor:pointer; flex-shrink:0; } ' +
      '@media (max-width:768px) { .gp-mobile-summary { display:flex; } } ' +
      // Gear Pack mini preview (collapsed state) — the pack's state and
      // nothing else (user request: "the mini version should just say if the
      // user has packed and how many or it not and still need to confirm gear,
      // and or if x recommended items are still not packed"). It used to carry
      // a percentage, a carried weight and a progress bar; the percentage's
      // reserved 34px column (.gp-mini-pct) is what pushed the actual reading
      // ~65px right of the card's content edge (user report: "the content is
      // not offset the outer container"), and the bar was `display:none` in
      // mini state anyway — dead markup in every collapsed card. Both are gone
      // from the MARKUP (GearPackRender.gpMiniPreviewHtml), not merely hidden.
      //
      // The box is the mini contract's: `padding: 0 !important` keeps the widget
      // off the row's box (it owns its CONTENTS only). `align-items: stretch`
      // is the HORIZONTAL axis of this column flex — the row takes the card's
      // full content width, and `justify-content: center` is the VERTICAL one
      // (the reading sits centred in the row's 28px). Flipping the two is the
      // tempting wrong fix; the reading is left-aligned by the row's
      // `justify-content: flex-start`, not by this container.
      '.gearpack-mini { display:flex; flex-direction:column; justify-content:center; align-items:stretch; gap:2px; padding:0 !important; } ' +
      '.gp-mini-row { display:flex; align-items:center; justify-content:flex-start; gap:8px; width:100%; min-width:0; } ' +
      '.gp-mini-row .mp-ico { color: var(--text-secondary,#94a3b8); } ' +
      '.gp-mini-row .mp-ico svg { display:block; width:14px; height:14px; } ' +
      '.gp-mini-row .mp-ico.gp-mini-note--warn { color: var(--warning,#f59e0b); } ' +
      '.gp-mini-info { display:flex; flex-direction:column; gap:1px; min-width:0; flex:1; text-align:left; } ' +
      '.gp-mini-label { font-size:10px; font-weight:700; color:var(--text-primary,#f8fafc); line-height:1.2; } ' +
      // The note says what the count cannot: an unconfirmed checklist, and (in a
      // strategy-driven pack) how many recommended items are still unpacked. It
      // is quieter than the reading, and the unconfirmed state — the one that
      // blocks Start Trip — is the only one that earns the attention colour.
      // Legible at mini size without moving the row (user request: "make the
      // font a bit bigger but without making the mini row offset"): 9.5px of
      // copy inside a 1.05 line box is the same 10px band the 8px/1.2 line
      // occupied, so the icon, the label and the note keep their baseline
      // instead of the info column growing under them.
      '.gp-mini-note { font-size:9.5px; font-weight:700; color:var(--text-tertiary,#64748b); line-height:1.05; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-mini-note--warn { color:var(--warning,#f59e0b); } ' +
      // Collapse rules — when the widget is collapsed (data-widget-state="mini"),
      // hide the interactive checklist / summary body and show only the mini-preview.
      '.gp-summary-card[data-widget-state-hidden] > :not(.widget-mini-preview):not(.w-h) { display:none !important; } ' +
      '.gp-card[data-widget-state-hidden] > :not(.widget-mini-preview):not(.w-h) { display:none !important; } ' +
      '[data-widget-state="mini"] .gp2,[data-widget-state="mini"] .gp-summary-metrics,[data-widget-state="mini"] .gp-summary-cats,[data-widget-state="mini"] .gp-card-body,[data-widget-state="mini"] .gp-filter-bar,[data-widget-state="mini"] .gp-items { display:none !important; } ' +
      // Shared gear-item detail popover styles (GearItemDetail.mjs) — the
      // same dialog the Gear Optimizer renders on cell hover.
      (window.GearItemDetail && typeof window.GearItemDetail.css === 'function' ? window.GearItemDetail.css() : '');

    document.head.appendChild(style);
  }

  // Modal ownership is a separate surface boundary. The controller owns the
  // singleton host; this adapter supplies only the existing checklist/render
  // engine and its page-level data seams. The card and inspector therefore
  // share one implementation instead of each growing a modal renderer.
  var _gearPackEditModalController = createGearPackEditModalController({
    beforeMount: function () { injectGearPackEditModalStyles(document); },
    header: function () {
      // A NEW DIALOG IS A NEW PACK. The Edit caption is fed by the footer's own
      // LIST-SCOPED fraction (`_gpEditFooterCounts`), which is module state: left
      // alone, a freshly opened checklist painted the fraction of the pack the
      // PREVIOUS dialog was looking at — or, before any footer had ever painted,
      // the pack's whole universe — over a list with nothing ticked (user report
      // 2026-11-22: the stage read "27 of 35 packed" beside 0-of-everything
      // rows). The controller refreshes the caption after the footer paints, so
      // this open paints the pack's own progress line for one frame and the
      // list's fraction from then on.
      _gpEditFooterCounts = null;
      // …and the published copy goes with it, so no surface keeps quoting the
      // previous dialog's rows.
      try {
        if (typeof window !== 'undefined' && window.gearPackChecklistProgress) {
          window.gearPackChecklistProgress.listProgress = null;
        }
      } catch (_) {}
      var title = _tGp('widget.gearpack.modal.title', 'Gear Checklist');
      return {
        title: title,
        // The gear-pack mark is ONE thing in this app: 🎒, the same glyph the
        // widget catalogue, the inspector panel header and the Briefing gear
        // cell all show. This title used to draw a one-off `svgBackpack`
        // inline SVG instead, whose rounded body + two inner rules read as a
        // CLIPBOARD (user report: "use the gear pack icon") — and it was the
        // only consumer of that icon, so it is retired rather than kept as a
        // second gear-pack mark. `.gp-em-ico` was already styled for a glyph
        // (20px + the cyan glow), which the stroked SVG only diluted.
        titleHtml: '<span class="gp-em-ico" aria-hidden="true">\uD83C\uDF92</span>' + _esc(title),
        // What the checklist IS, beside its name (user request 2026-11-12): a
        // visitor opening "Gear Checklist" had no one-line statement of what
        // the surface is for, so the title now carries that note. It is a plain
        // label with no control behaviour, and it is translated (en + es).
        subtitleHtml: '<span class="gp-em-sub">' + _esc(_tGp('widget.gearpack.modal.subtitle', 'What you carry on this trip \u2014 packed, worn and weighed.')) + '</span>',
        noteHtml: _esc(_tGp('widget.gearpack.modal.note', 'Toggles save to your pack instantly.')),
        actionsHtml: _gpEditHeadActionsHtml({ summary: _gpEditModalSummary() }),
        closeLabel: _esc(_tGp('widget.gearpack.modal.close', 'Close edit pack')),
        breakdownLabel: _esc(_tGp('widget.gearpack.modal.breakdown', 'Pack breakdown')),
        segmentsHtml: _gpEditJourneyHtml(_gpEditSegState(_gpTripPhase()))
      };
    },
    modeState: function () { return _gpEditSegState(_gpTripPhase()); },
    // The strip's captions, read fresh on each refresh (the list-change channel
    // is what keeps "{packed} of {total} packed" honest while the pack is filled).
    journeyMeta: function () { return _gpJourneyMeta(); },
    normalizeMode: function (requested, current) {
      var state = _gpEditSegState(_gpTripPhase());
      if (state[requested] === true) return requested;
      return state[current] === true ? current : state.def;
    },
    // A STAGE IS LEFT, NOT PAINTED. `setMode` calls this hook BEFORE it repaints
    // the strip, so the tick a departure earns arrives in the same frame — and
    // because a fresh dialog is a fresh `session`, a trip the user just created
    // starts with no ticks at all.
    stageLeave: function (session, from, to) { _gpJourneyTrack(session, from, to); },
    // A TAP IS THE DONE DECLARATION (user request): the controller calls this
    // only for a user activation, never for the mount's own `setMode`.
    stageEnter: function (session, stage) { _gpJourneyEnter(session, stage); },
    lockedTitle: _gpEditSegLockedCopy,
    renderMode: function (session, nextMode, mainEl, view) {
      // Nothing is recorded here on purpose: this runs for every mode the
      // controller paints, and recording a paint is what ticked all three
      // reviews on an untouched trip (see `_gpJourneyTrack` / `stageLeave`).
      // The controller renders the canvas and then refreshes the companions +
      // footer itself, so the list-change fan-out is suppressed for the duration
      // (see `_gpRefreshEditModalCompanions`): one open = one companion pass.
      _gpInEditPackModalRender = true;
      try {
        if (nextMode === 'deadweight') {
          _renderEditModalDeadWeightForHost(mainEl, view);
          return;
        }
        if (nextMode === 'packmap') {
          _renderEditModalPackMap(mainEl);
          return;
        }
        _renderEditModalMode(session, nextMode, mainEl, view);
      } finally {
        _gpInEditPackModalRender = false;
      }
    },
    onContentChange: function (session, view) {
      var element = view && view.element ? view.element() : null;
      if (!element) return;
      // The mode travels WITH the footer AND with the side column, because both
      // have mode-dependent content: the deadweight tab renders its own single
      // control instead of captioning the checklist, and the advice card is
      // docked in the side column in Edit Pack only. `view.mode()` is the
      // controller's own state — the same value `renderMode` was handed — so no
      // surface can disagree with the open tab.
      var tabMode = view && typeof view.mode === 'function' ? view.mode() : null;
      // The mount that RENDERED this modal is the per-mount channel the footer
      // and the advice card both read: a mount entry is dropped on unmount, so a
      // torn-down surface resolves to no list rather than to another pack's.
      // THE FRESHEST RECORD OF THE TWO SURFACES THIS MODAL TALKS TO. The canvas
      // the modal just rendered and the widget slot it was opened for are BOTH
      // mounts of the same pack, and a change lands on whichever one ran: a
      // strategy switch taken from this very canvas re-mounts the CANVAS (it
      // never touches the slot behind the modal), while a checklist write
      // re-mounts the SLOT. Reading the slot first left the card empty in Manual
      // until an unrelated item was ticked (user report: the starters appeared
      // "only after I packed an item"); reading the canvas first left it on the
      // pre-write list after a tick. `_gpLiveMounts()` is newest-first, so the
      // first match is the record that describes the rows on screen now.
      var canvasEl = element.querySelector ? element.querySelector('[data-gp-em-main]') : null;
      var _samePackSlot = function (slot) {
        var wants = [canvasEl, session && session.slot];
        for (var wsi = 0; wsi < wants.length; wsi++) {
          var wantSlot = wants[wsi];
          if (!wantSlot) continue;
          if (slot === wantSlot) return true;
          // The canvas mounts into a child of its own root (the card wrapper), so
          // the record's slot is not necessarily `canvasEl` itself.
          try {
            if (typeof wantSlot.contains === 'function' && wantSlot.contains(slot)) return true;
          } catch (_) { /* a non-DOM slot keeps the next candidate */ }
        }
        return false;
      };
      var liveNow = _gpLiveMounts();
      var footEntry = null;
      var footWithStarters = null;
      for (var lmi = 0; lmi < liveNow.length && !(footEntry && footWithStarters); lmi++) {
        var lmEntry = liveNow[lmi];
        if (!lmEntry || !lmEntry.slot || !_samePackSlot(lmEntry.slot)) continue;
        if (!footEntry) footEntry = lmEntry;
        if (!footWithStarters && (lmEntry.starterItems || []).length) footWithStarters = lmEntry;
      }
      // An EMPTY starter list is a real answer (nothing left to add) AND the
      // fingerprint of a mount that rendered a reduced surface, so the sibling
      // record of this same pack that DID publish rows is the better witness —
      // newest-first, so it is the freshest one that has anything to say.
      if (footWithStarters) footEntry = footWithStarters;
      if (!footEntry) footEntry = _gpMountEntry(session && session.slot, false);
      // …and when THIS slot has no record — the modal can be opened for a
      // surface that mounted before the pack did, or that re-mounted since —
      // the ONE live pack mount is the same trip's list. Without this the card
      // read "no record" as "nothing to add" and told a manual pack holding
      // almost nothing that the trip was covered, until the next pack write
      // re-mounted the widget (user report: the trip's list appeared only after
      // an unrelated item was ticked).
      if (!footEntry) {
        var liveMounts = _gpLiveMounts();
        if (liveMounts.length === 1) footEntry = liveMounts[0];
      }
      var footStartersKnown = !!footEntry;
      var footMissing = footEntry && footEntry.missingItems ? footEntry.missingItems : [];
      var footStarters = footEntry && footEntry.starterItems ? footEntry.starterItems : [];
      // Whether the auto lists are shut out, read from the gate's ONE owner
      // rather than from the mount record: this modal renders for a slot that may
      // never have been mounted, which is exactly where a published flag would be
      // missing (see `_gpWeatherState`).
      var footNeedsForecast = !_gpWeatherState().available;
      // A write made from the side column changes the CHECKLIST, so its repaint
      // re-renders the LIST first and then asks the controller for the rest
      // (companions + footer) through the one refresh path. Without the list pass
      // a card's Apply would leave the rows it just changed showing the ticks
      // they had before — the staleness the footer's Pack All / Unpack All fix
      // was about.
      var repaintFromCard = function () {
        var mainEl = element.querySelector ? element.querySelector('[data-gp-em-main]') : null;
        if (mainEl) {
          if (String(tabMode) === 'deadweight') {
            // Dead weight is a review surface, not a checklist mount, so nothing
            // will notify: ask the controller for the rest.
            _renderEditModalDeadWeightForHost(mainEl, view);
            if (view && typeof view.refresh === 'function') { try { view.refresh(); } catch (_) {} }
          } else {
            // The ROWS need repainting here; the COMPANIONS do not, because the
            // write that prompted this card already announced itself on the
            // pack's list-change channel (`onPackListChanged`) and its
            // deferred delivery lands after this render. Asking for a second
            // refresh would rebuild the same footer twice per write.
            _renderEditModalMode(session, tabMode || 'edit', mainEl, view);
          }
        }
      };
      _refreshEditModalCompanion(element, tabMode, repaintFromCard, footStarters, footNeedsForecast, footStartersKnown);
      // …and NOT in summary mode: the footer is the pack's write surface, so a
      // read-only review renders nothing into it (the controller hides it too, and
      // this is the second half of the same decision — an empty footer with stale
      // writers would still be focusable).
      var foot = element.querySelector ? element.querySelector('.gp-em-foot') : null;
      /* SUMMARY INCLUDED (user request: the summary tab's footer should carry
         the Load Map export too). The guard existed because the footer WAS the
         checklist's write surface; the review branch this tab renders writes
         nothing (progress, Done, export), so a read-only summary can carry it.
         The checklist branch still never runs under a closed pack. */
      if (foot && (!_gpEditModalSummary() || String(tabMode) === 'summary')) {
        // EVERY tab gets a footer, and each tab's footer is its own (user
        // request): Edit Pack the checklist's writes, Dead Weight its review
        // controls, and How to Pack / Summary a progress line plus the one
        // action those reviews can take — back to the list. Those two draw no
        // rows, so the footer's drawn-row discovery finds none; its review
        // branch reads the pack's progress seam instead. The read-only
        // CLOSED-pack summary still renders nothing: a review opened to be read
        // has no writer to caption and nowhere to navigate.
        var footCtx = _editModalFooterContext(tabMode, footMissing);
        renderGearPackEditFooter(foot, footCtx);
        // The strip's Edit caption reads the footnote's own count (see
        // `_gpEditFooterCounts`): one dialog, one fraction.
        _gpEditFooterCounts = packListCounts(foot, footCtx);
        // ONE SOURCE OF TRUTH, published (user request 2026-11-27: "the gear
        // checklist is the source of truth, I do not want any more ghost
        // items"): the count the user can SEE and tick is the count other
        // surfaces must state. Riding on the existing progress bridge, so no
        // new window name.
        if (typeof window !== 'undefined' && window.gearPackChecklistProgress
            && _gpEditFooterCounts && typeof _gpEditFooterCounts.total === 'number') {
          try {
            window.gearPackChecklistProgress.listProgress = {
              packed: Number(_gpEditFooterCounts.packed) || 0,
              total: Number(_gpEditFooterCounts.total) || 0
            };
          } catch (_) {}
        }
      }
      var paintedMain = element.querySelector ? element.querySelector('[data-gp-em-main]') : null;
      if (paintedMain) {
        try { paintedMain.__gpCompanionsGen = gearPackListGeneration(); } catch (_) {}
      }
    },
    // The header action cluster's ONE dispatch (the host binds it once,
    // delegated, and re-renders the markup around it on every refresh).
    // The two REPORTS open in place: they are shared-modal dialogs mounted on
    // <body> at z 100040, above this dialog (z 9990). The two DESTINATIONS are
    // shell panels, and the shell stacks BELOW this dialog — so mounting one
    // while the dialog is open would put the panel somewhere the user cannot
    // see (the same dead-end class as the ghost modal's dead button). The
    // dialog therefore closes first, through its own controller, so the
    // destination is what the user actually gets.
    onAction: function (session, which) {
      if (which === 'summary') {
        try {
          if (typeof window._gwOpenPackSummary === 'function') window._gwOpenPackSummary(_getGearItems(), _getPackedState());
        } catch (_) {}
        return;
      }
      if (which === 'loadmap') {
        try { injectGearLoadMapStyles(); openGearLoadMap(); } catch (_) {}
        return;
      }
      if (which !== 'closet' && which !== 'optimizer') return;
      var slot = session && session.slot;
      var props = (session && session.props) || {};
      try { _gearPackEditModalController.close({ reason: 'headAction:' + which }); } catch (_) {}
      // Same dispatcher the v2 card's shortcuts use, so the destination (and
      // its fullscreen contract) is ONE seam rather than a second copy.
      try {
        _handleCardShortcut({
          getAttribute: function (name) { return name === 'data-gp2-open' ? which : null; }
        }, slot, props);
      } catch (_) {}
    },
    createFocusTrap: function (element) {
      var Ctor = typeof FocusTrap === 'function' ? FocusTrap : null;
      try {
        if (!Ctor && typeof window !== 'undefined' && typeof window.FocusTrap === 'function') Ctor = window.FocusTrap;
      } catch (_) {}
      if (!Ctor) return null;
      try { return new Ctor(element); } catch (_) { return null; }
    },
    beforeClose: function (session, view) {
      var mainEl = view && view.main ? view.main() : null;
      if (mainEl) { try { _removeMobileBar(mainEl); } catch (_) {} }
    },
    afterClose: function (session, options) {
      if (!session || !session.slot || (options && options.remount === false)) return;
      var remount = (typeof window !== 'undefined' && typeof window.mountGearPackWidget === 'function')
        ? window.mountGearPackWidget
        : mountGearPackWidget;
      try { remount(session.slot, session.props); } catch (_) {}
    }
  });

  if (typeof window !== 'undefined') {
    window.mountGearPackWidget = mountGearPackWidget;
    window.unmountGearPackWidget = unmountGearPackWidget;
    // Close the singleton gear-pack edit modal (if open) so another full-screen
    // surface (e.g. the meals planner) can take over instead of painting behind it.
    window.closeGearPackEditModal = function () {
      try { if (_gearPackEditModalController && typeof _gearPackEditModalController.close === 'function') _gearPackEditModalController.close({ reason: 'external' }); } catch (_) {}
    };
    // Closet-drift alert surface (Active Trip mount calls both).
    window.gearPackCheckClosetDrift = gearPackCheckClosetDrift;
    window.gearPackSurfaceDriftToasts = gearPackSurfaceDriftToasts;
    // Checklist-progress seam for consumers that CANNOT import it: the left
    // rail's pack status and ActiveTripView's hero/stepper counts are inlined
    // into the shell module block (no ESM imports allowed there — see
    // src/shell/README.md "Known Gotcha"), so the bridge is how they read the
    // ONE rule instead of mirroring it. GearPackCore owns the function; this
    // is the sanctioned exposure of it (AGENTS.md §8 window bridges).
    window.gearPackChecklistProgress = gearPackChecklistProgress;
    // The mandatory-gap answer rides on that same bridge object (see
    // gearPackMissingMandatory). No new window name.
    try { gearPackChecklistProgress.missingMandatory = gearPackMissingMandatory; } catch (_) {}
    // THE CLOSET DELETED AN ITEM (user report 2026-12-13: "if I remove this item
    // the gear checklist needs to be updated and remove it as well"). The delete
    // handler knows the one name it removed, so it states it here instead of
    // waiting for the next mount's drift check — and every live pack repaints,
    // because the row is gone from a list the user is looking at.
    try {
      gearPackChecklistProgress.closetItemRemoved = function (name) {
        var dropped = [];
        try { dropped = gearPackDropClosetItem(name); } catch (_) { dropped = []; }
        try { _gpOnDraftSaved(); } catch (_) { /* no live mount, nothing to repaint */ }
        return dropped;
      };
    } catch (_) {}
    // THE ROW'S COUNT-AS OVERRIDE, read and written by the closet's edit dialog
    // (user report 2026-12-13: "this item is a base weight carry type, but here
    // it is flagged as consumible, which is wrong"). The pack stores the
    // reader's own per-row choice in `td_gear_worn_state`, and `_countsAs`
    // honours it above the item's declared type — so an override left over from
    // an earlier press outlived the item being set to Base Weight, and the two
    // surfaces disagreed. `countsAsOverride` answers ONLY the stored entry
    // ('' when the row states nothing), so the dialog can open on the answer the
    // checklist is showing without inheriting the name/layer heuristic.
    try {
      gearPackChecklistProgress.countsAsOverride = function (name) {
        try {
          var map = _getWornState() || {};
          var key = name ? _checklistKeyFor(map, name) : '';
          if (!key || !Object.prototype.hasOwnProperty.call(map, key)) return '';
          var v = map[key];
          if (v === true || v === 'worn') return 'worn';
          if (v === 'consumable') return 'consumable';
          return 'carry';
        } catch (_) { return ''; }
      };
    } catch (_) {}
    // …and the write: the edit dialog is where an item's type is decided, so a
    // save states the same answer to the row and every live pack repaints.
    try {
      gearPackChecklistProgress.setCountsAs = function (name, type) {
        try { _setCountsAs(name, type); } catch (_) {}
        try { _gpOnDraftSaved(); } catch (_) { /* no live mount, nothing to repaint */ }
      };
    } catch (_) {}
    // The pack's own signature rides here too: ActiveTripView's
    // globalFinishPacking stamps it on the confirmation, so a restart can tell
    // the same pack from an edited one (user report 2026-11). No new window
    // name — a property on the existing progress bridge.
    try { gearPackChecklistProgress.signature = gearPackChecklistSignature; } catch (_) {}
    // THE PLAN'S SECTION, one grouping for every surface that paints one (user
    // request 2026-11-23: "one shared grouping"): the checklist, the Dead Weight
    // review and the Packed Items Summary each give the Hydration & Nutrition
    // plan its own section, last — so they ask the OWNER which rows those are and
    // how the section is named, instead of each growing its own predicate and its
    // own label. Core owns the rule; the Edit Pack modal is a classic include with
    // no imports, so it reads it here (no new window name: a property on the
    // progress bridge, beside `isPlanRow`).
    try {
      gearPackChecklistProgress.isPlanSectionRow = gearPackIsPlanSectionRow;
      // …and the ORDER the checklist's plan section lists them in, so the review
      // mirrors the list instead of re-sorting it by taxonomy (user request
      // 2026-11-23: "respect the order shown in the gear checklist").
      gearPackChecklistProgress.planSectionOrder = gearPackPlanSectionOrder;
      gearPackChecklistProgress.planSection = {
        id: GEAR_PACK_PLAN_SECTION,
        labelKey: GEAR_PACK_PLAN_SECTION_LABEL_KEY,
        label: GEAR_PACK_PLAN_SECTION_LABEL,
        icon: GEAR_PACK_PLAN_ICON_SVG
      };
    } catch (_) {}
    // WHAT THE HYDRATION ENGINE WOULD NAME, whether or not its plugin is on.
    // The pack itself stands its derived rows down when the plugin is OFF, but a
    // surface that reads the STORED checklist (the Trip Dialer's gear
    // suggestion) cannot re-derive them and so named Water Carry / Electrolyte
    // Tabs over a plugin the user had switched off (user report 2026-11). This
    // rides the same bridge object: no new window name, and the names are the
    // engine's own localized rows, so a reader filters the exact strings the
    // pack would have written.
    try {
      gearPackChecklistProgress.hydrationRowNames = function () {
        try {
          return (deriveHydrationRows(_gpHydResult(), _tGp) || [])
            .map(function (r) { return r && r.name ? String(r.name) : ''; })
            .filter(function (n) { return !!n; });
        } catch (_) { return []; }
      };
    } catch (_) {}
    // The PACKED-published-rows seam on the same bridge, for surfaces that
    // cannot import it (the dashboard Pack Weight card is a classic GAS
    // include — see src/shell/README.md "Known Gotcha"). It answers "which
    // rows did the list draw that are packed and not already in your list"
    // — above all the plan-derived Water Carry / Food Rations / Electrolyte
    // Tabs, which carry no ghost (a ghost rendered them twice), so a
    // plan ∪ closet ∪ ghosts reader silently lost their grams (user report:
    // the Weight Breakdown and the summary ignored the packed consumables).
    // GearPackCore owns the function; same sanctioned §8 exposure as above.
    window.gearPackPackedExtraRows = gearPackPackedExtraRows;
    // The WEIGHT seam on its own global, because it is a different question:
    // `gearPackChecklistProgress` answers "how many of the universe are
    // packed", which cannot tell a debrief what one row WEIGHS. ActiveTripView
    // is an inlined include (no ESM imports — see src/shell/README.md "Known
    // Gotcha") and was reading `Number(item.weight || item.weightG) || 0`
    // directly, so a weightless owned row reported 0 g there while every gear
    // surface printed the engine's estimate for the same row. GearPackCore owns
    // the function; this is the sanctioned exposure of it, same as the block
    // below (AGENTS.md §8 window bridges).
    window.gearPackResolvedWeight = gearResolvedWeight;
    // The pack's planned WEIGHT in kg, on the progress bridge that is already
    // allowlisted (a property, not a second global — AGENTS.md §8). The journal
    // asks plan vs actual in kg and the plan is the checklist's own total, not
    // `draft.packWeight`: the designer's Pack Weight control was removed from
    // Details, so that field is usually 0 while a real plan sits in the pack —
    // and the seeded "Planned" row then opened empty over a fully packed trip
    // (user report: "we should have the gear data in kg — that is the planned
    // one"). Summed through the ONE weight seam over the same rows the list
    // paints, so this cannot weigh a different pack than the one on screen.
    // The ROWS a finished-trip record is made of (user report: the archived
    // Trip Details pack listed ONE item after a fully packed trip). The finish
    // path builds its record from `lastApiResult.totalList` ∩ packed, and that
    // payload only names the items the generator produced — after an HNP sync
    // it can be the meal rows alone — so every closet item the user ticked was
    // dropped at capture time, and the checklist is cleared immediately after.
    // These are the checklist's own rows (`_gpDrawRows`, the same set the list
    // and the Dead Weight tab paint, derived hydration rows included), with the
    // user's spelling, the real category, the resolved weight and the three
    // states — which is what a closed-trip record is a record OF.
    window.gearPackChecklistProgress.snapshotRows = function () {
      try {
        var vm = _editModalDeadWeightViewModel() || {};
        var items = Array.isArray(vm.items) ? vm.items : [];
        var packed = vm.packedKeys || {};
        var usedFlags = vm.usedKeys || {};
        var out = [];
        var planGroup = [];
        for (var i = 0; i < items.length; i++) {
          var it = items[i] || {};
          var name = it.name || it.item || it._name || '';
          if (!name) continue;
          // THE ANIMALS' WATER IS NOT A ROW (see the writer's guard): a checklist
          // written by an earlier build still holds one, and every surface that
          // lists rows — the Active Trip's pack debug included — would keep
          // drawing an item the plan states as a line under Water Carry. Only the
          // PLAN'S shape is dropped ("Pet Water 0.1L"); a closet item the reader
          // owns that starts with the same words is theirs.
          var petShape = /^(?:pet water|agua para la mascota)\s+\d/i;
          if (petShape.test(String(name).trim())) continue;
          var key = _normGearName(name);
          if (!key || !_packedKeyHas(packed, name)) continue;
          var cat = '';
          try { cat = _catLabel(_catKey(_catOfItem(it))) || ''; } catch (_) { cat = ''; }
          // THE PACK'S THREE ROLES, not two (user report: an archived pack
          // marked every row "Carried"). `_rowCountsAs` takes the NAME and the
          // item — called with one argument its name slot held the object and it
          // answered 'carry' for every row, which is exactly what the finished
          // trip printed. Its answer is recorded as-is, so worn and consumable
          // rows survive the trip.
          var role = 'carry';
          try {
            var r = _rowCountsAs(name, it);
            if (r === 'worn' || r === 'consumable') role = r;
          } catch (_r) { role = 'carry'; }
          var syncId = (it._derivedPlanMeal || it._mealId)
            ? ('meal:' + String(it._mealId || it.name || ''))
            : ((it._derivedHydration || it._hydKey) ? ('hyd:' + String(it._hydKey || '')) : '');
          // THE PLAN'S ROWS ARE ONE ROW IN EVERY LIST (user request 2026-12-11:
          // "why it is showing me independent rows for the electrolytes, water
          // carry, pet food and pet water? … should be just 1 row … that 1 row
          // is the hydration and nutrition group"). Water Carry, Electrolyte
          // Tabs, Pet Food and the plan's meals are the plan's own lines, not
          // items of the pack: the card draws them under ONE band with ONE
          // checkbox. Every list that asks the pack for its rows (the Active
          // Trip's pack debug, the companion card, the archived pack) gets the
          // same answer here, so their totals still add up — the group weighs
          // the sum — while the list reads as the one row the reader packs.
          var groupFam = '';
          try { groupFam = gearPackHydrationKeyForName(name) || ''; } catch (_) { groupFam = ''; }
          var planLine = !!it._derivedPlanMeal || !!it._derivedHydration || !!it._hydKey;
          if (planLine || groupFam) {
            planGroup.push({
              it: it, key: key, role: role,
              g: Number(gearResolvedWeight(it)) || 0,
              unused: usedFlags[key] === false,
              ico: String(it.emoji || it.icon || it._icon || _thumb(it) || '')
            });
            continue;
          }
          out.push({
            name: name,
            cat: cat || String(it.category || 'Other'),
            g: Number(gearResolvedWeight(it)) || 0,
            // Only an EXPLICIT false is dead weight: "no entry" means the item
            // was never classified, which is the common case.
            unused: usedFlags[key] === false,
            role: role,
            worn: role === 'worn',
            // The item's OWN glyph, so the archived list shows 🥣 for oats and
            // not the 🍳 its category happens to use (user report: "make sure
            // the emojis are correct for the meals").
            // …and `_thumb` is the last resort, because most rows carry no
            // `icon` field at all: the pack derives the glyph from the NAME
            // (that is where the live list's 🥣 for oats comes from), so reading
            // the field alone recorded nothing and the archived list fell back to
            // the category's 🍳 for every meal.
            ico: String(it.emoji || it.icon || it._icon || _thumb(it) || ''),
            syncId: syncId
          });
        }
        // THE ONE ROW THE PLAN CONTRIBUTES (see the `planLine` test above).
        // Packed means every line in it is packed — the section's own answer —
        // and the weight is the sum, so a consumer's totals are unchanged.
        if (planGroup.length) {
          var gGrams = 0;
          var gUnused = false;
          var gIcon = '';
          for (var pgi = 0; pgi < planGroup.length; pgi++) {
            gGrams += Number(planGroup[pgi].g) || 0;
            if (planGroup[pgi].unused) gUnused = true;
            if (!gIcon && planGroup[pgi].ico) gIcon = planGroup[pgi].ico;
          }
          out.push({
            name: _tGp('widget.gearpack.planSectionTitle', 'Hydration & Nutrition Planner'),
            cat: 'Cook & Hydration',
            g: gGrams,
            unused: gUnused,
            role: 'consumable',
            worn: false,
            ico: gIcon || '🍱',
            syncId: 'hyd:group'
          });
        }
        return out;
      } catch (_) { return []; }
    };
    window.gearPackChecklistProgress.packWeightKg = function () {
      try {
        var vm = _editModalDeadWeightViewModel() || {};
        var items = Array.isArray(vm.items) ? vm.items : [];
        var grams = 0;
        for (var i = 0; i < items.length; i++) {
          grams += Number(gearResolvedWeight(items[i])) || 0;
        }
        return grams > 0 ? (grams / 1000) : 0;
      } catch (_) { return 0; }
    };
    // Packed-and-confirmed weight (kg): only items checked as packed count.
    // Journal Gear: Plan uses this so planned weight reflects packed/confirmed gear.
    window.gearPackChecklistProgress.packedWeightKg = function () {
      try {
        var vm = _editModalDeadWeightViewModel() || {};
        var items = Array.isArray(vm.items) ? vm.items : [];
        var grams = 0;
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (!it) continue;
          var name = String(it.name || '');
          var packed = false;
          try { packed = !!(window.gearPackChecklistProgress && window.gearPackChecklistProgress.isPacked && window.gearPackChecklistProgress.isPacked(name)); } catch (_) {}
          if (!packed) continue;
          grams += Number(gearResolvedWeight(it)) || 0;
        }
        return grams > 0 ? (grams / 1000) : 0;
      } catch (_) { return 0; }
    };
    // A LIGHT PACK IS NOT A LIGHTER PACK. The strategy menu compares each
    // plan's carried grams against the pack on screen; against a pack that does
    // not COVER the trip, that delta is an artifact of the gear it is missing
    // (user report: "if My pack won't have items to cover the trip . it makes
    // no sense to compare the weight . that 710g lighter than your pack is
    // meaninless"). Published on the existing bridge so the menu reads the
    // pack's own coverage answer instead of inventing one; a failed scan reports
    // a gap, because an unknown pack is not a complete one.
    window.gearPackChecklistProgress.mandatoryGaps = function () {
      try {
        var vm = _editModalDeadWeightViewModel() || {};
        var items = Array.isArray(vm.items) ? vm.items : [];
        var gaps = _detectMissingMandatory(items, _getWeather() || {}, _readDraft() || {});
        return Array.isArray(gaps) ? gaps.length : 1;
      } catch (_) { return 1; }
    };
    // The per-NAME half of the same seam, on the SAME global rather than a
    // second one. `gearPackChecklistProgress` answers "how many of the universe
    // are packed", which no caller can use to decide whether ONE row is packed —
    // and four ActiveTripView readers (the hero BPW chip and its gear CTA,
    // `atGearToolStatus`, `atDeadWeightSnapshot`, `atGearPackedRatio`) answered
    // that by reading `td_gear_checklist` raw and testing `checklist[name] ===
    // true`. The checklist is keyed by the item's OWN name while the universe is
    // keyed by the NORMALIZED one, so a stored `Down Parka 🧥` (the catalogue
    // spelling) read as unpacked: the hero chip showed 0 g, the CTA read
    // "CONFIRM GEAR PACK (0.00 KG)", the trip score's pack-weight penalty
    // graded the trip as carrying nothing, and the wrap-up dead-weight audit
    // reported "0 g · No dead weight" for gear the user had flagged.
    //
    // A property on the existing bridge, not a new `window.*`: the name is
    // already allowlisted, so the namespace gate is unchanged, and there is
    // still exactly one owner of the rule.
    window.gearPackChecklistProgress.packedKeys = function () {
      try { return _packedKeySet(_getPackedState()); } catch (_) { return {}; }
    };
    window.gearPackChecklistProgress.wornKeys = function () {
      try { return _packedKeySet(_getWornState()); } catch (_) { return {}; }
    };
    window.gearPackChecklistProgress.isPacked = function (name) {
      try { return _packedKeyHas(_packedKeySet(_getPackedState()), name); } catch (_) { return false; }
    };
    window.gearPackChecklistProgress.isWorn = function (name) {
      try { return _packedKeyHas(_packedKeySet(_getWornState()), name); } catch (_) { return false; }
    };
    // The CONFIRMATION half of the pack's state, on the same bridge. The count
    // pair above answers "how much is in the pack"; this answers "did the user
    // CONFIRM it", which is a different act on a different key (the Active Trip
    // confirm state) and is what the Gear Pack card's confirm bar, the mini
    // preview and the Edit Pack CTA already read through GearPackCore's
    // `_readConfirmState`. The deployed rail needs both — the icon tile shows a
    // ✓ when confirmed and an amber border while a pre-deploy trip has not
    // confirmed — and it is an inlined include that cannot import, so this is
    // how it reads the ONE flag instead of opening `td_active_trip_confirm_state`
    // a second time in the shell. A property on the existing bridge, not a new
    // `window.*`: the name is already allowlisted, so the namespace gate is
    // unchanged.
    window.gearPackChecklistProgress.confirmState = function () {
      try { return _readConfirmState() || null; } catch (_) { return null; }
    };
    // The WRITE half of the same bridge, for a window-attached consumer that
    // cannot import GearPackCore (TripDialerWidget's Pack action — its own
    // contract forbids `import`, and its suite enforces it). `set` and not
    // `toggle`: a bulk "mark these packed" that toggled would UNPACK the rows it
    // was applied to twice. Returns the seam's own result so the caller can say
    // "nothing was packed" instead of claiming a pack that did not happen.
    window.gearPackChecklistProgress.setPacked = function (name) {
      try { return gearPackChecklistMutation('set', { name: name, packed: true }); } catch (_) { return null; }
    };
    // ── MEAL rows, from the meal planner ──────────────────────────────
    //
    // `data-hnp-pack` in the Hydration & Nutrition panel ("Add to pack") is a
    // CLASSIC include, so it cannot import this module — and it was reaching
    // for `window.GearPackCore`, which NOTHING publishes: the button, its
    // "In pack" label and the servings→weight sync were all silently dead
    // (user report: "Add to pack is not working").
    //
    // This is the pack's own quick-add seam for a name that is NOT in the
    // closet — literally the mutation its search field writes
    // (`_addGhostItemToPack`) — and it keeps the row's NOT-IN-CLOSET identity
    // and carries the meal's own servings × grams instead of a generic estimate.
    //
    // The TICK follows the caller, because the two callers mean different
    // things. An EXPLICIT "Add to pack" press is the user saying "this is in my
    // bag", so it passes `packed: true` and the row is ticked (user request).
    // The plan's own sync (AUTO, and a servings change) only puts the row on the
    // list: nobody has packed it yet, and a meal nobody has bought must not
    // count towards "n of m packed".
    //
    // Re-adding the SAME name is how the planner says "this row weighs this
    // now" after a servings change: `syncWeight` moves the plan row, and a row
    // the user has already ticked also has a ghost entry (`_ghostWeight` is
    // what it weighs from), so that number moves with it. A re-add never
    // UNTICKS anything — `packed` only ever means "make sure it is ticked".
    //
    // A property on the existing bridge, not a new `window.*`: the name is
    // already allowlisted, so the namespace gate is unchanged, and
    // `gearPackChecklistMutation` is still the only writer of the checklist.
    window.gearPackChecklistProgress.addMealRow = function (opts) {
      try {
        var o = opts || {};
        var name = String(o.name || '').trim();
        if (!name) return null;
        var grams = Math.round(Number(o.grams) || 0);
        // Was the row already on the list? Asked BEFORE the write, so the
        // Counts-As decision below is made once per NEW row rather than on every
        // servings change (a re-add says "this weighs this now", not "reset what
        // I decided about it").
        // THE ROW MOVED — it did not arrive alongside itself. An amount is
        // baked into the NAME, so a writer that states the new spelling alone
        // leaves the old spelling as a second row for one garment, and the row
        // that keeps reporting the previous grams is the old one (user report:
        // Water Carry stepped from 0.4 L to 0.7 L and the pack still said 400 g).
        // `oldName` makes the move explicit: the `rename` action rekeys every
        // name-keyed map with the row (tick, Counts-As, used state, ghost, plan
        // authorship) through the ONE checklist writer, so the new spelling IS
        // the old row and no duplicate is ever created.
        // A PLAN ROW'S NAME IS THE PLANNER'S DISPLAY NAME ("Water Carry 0.6L"),
        // never the pack's normalized spelling ("watercarry06l"). The first cut
        // of the mount reconcile renamed rows from the plan mirror, which can
        // hold the normalized form, and a packed trip then drew a second Water
        // Carry called `watercarry27l` as a NOT-IN-CLOSET placeholder beside the
        // real one (user report 2026-12-11: "weird data is shown when trying to
        // pack the hydration and nutrition group"). A hydration-family row whose
        // name has no space in it is that mistake arriving again, so it is
        // refused HERE, at the one writer, instead of being swept afterwards.
        var famGuard = '';
        try { famGuard = gearPackHydrationKeyForName(name) || ''; } catch (_) { famGuard = ''; }
        if (famGuard && famGuard !== 'petWater' && !/\s/.test(name)) return null;
        var oldName = String(o.oldName || '').trim();
        if (oldName && _normGearName(oldName) !== _normGearName(name)) {
          try { gearPackChecklistMutation('rename', { name: oldName, newName: name }); } catch (_) {}
        }
        var existed = false;
        try { existed = _packedKeyHas(_checklistPresentSet(_getPackedState()), name); } catch (_) { existed = false; }
        // Remember the row's AUTHOR for the life of this mount: the row lands
        // unpacked, so the ghost that a later pack writes is where the marker
        // can live, and it needs the fact at that moment.
        _planMealNames[_normGearName(name)] = true;
        // Category/sub follow the row the caller is naming when it states them
        // (a plan's Water Carry and Electrolyte Tabs are not "Food"), and fall
        // back to the meal row's own filing when it does not.
        //
        // The fallback is CATEGORY-AWARE on purpose: a sub that belongs to
        // another category re-files the row (the taxonomy resolves a
        // cross-category sub in the sub's favour), so 'Food' alongside a
        // Companion row is not a harmless default — it is the reason a Pet Food
        // placeholder was listed under Cook & Hydration (user report).
        var wantCat = String(o.category || 'Cook & Hydration');
        var wantSub = String(o.sub || (wantCat === 'Cook & Hydration' ? 'Food' : ''));
        // …and the FACTS ride along with the name, so the bulk write can store
        // the same row this one would: a pack that only knows "Oat porridge"
        // wrote a 0 g placeholder filed under Essentials (see _planMealFacts).
        // Written in `ghostMeta`'s own vocabulary (`weight`, not `grams`) so the
        // bulk write merges them without a second translation that could drift.
        _planMealFacts[_normGearName(name)] = {
          name: name,
          weight: grams,
          category: wantCat,
          sub: wantSub,
          // The servings the row stands for (see the count below): a bulk write
          // that only knows the name still states the same amount the row's own
          // press did.
          qty: Math.max(1, Math.round(Number(o.servings) || 1)),
          icon: String(o.icon || '').trim() || undefined,
          // A meal is eaten on the trip, so its row Counts-As Consumable — the
          // same answer `_setCountsAs` below writes for a new row. Stated here
          // so a bulk-packed placeholder is not guessed at from its name.
          countsAs: 'consumable'
        };
        var res = gearPackChecklistMutation('add', {
          name: name,
          category: wantCat,
          sub: wantSub,
          weight: grams,
          unpacked: true,
          ghost: true,
          syncWeight: true,
          src: 'plan',
          // …and the servings it stands for, which the authorship record keeps.
          servings: Math.max(1, Math.round(Number(o.servings) || 1)),
          // The meal's own glyph, carried with its authorship so the checklist
          // draws the meal the planner drew instead of the category fallback
          // (user: "we are missing the meal´s emoji").
          icon: String(o.icon || '').trim() || undefined,
          // …and the part of a capped row that is GATHERED, so the checklist
          // states both halves of the resupply split beside the row.
          gather: o.gather,
          gatherUnit: o.gatherUnit
        });
        // A MEAL IS A CONSUMABLE: it is eaten on the trip, so it must not count
        // towards base weight or "carried home" — a planner row that defaulted
        // to Carry charged the pack for food the trip eats (user request:
        // "elements added to the pack should be marked as consumable"). Written
        // through the ONE owner of that decision (`_setCountsAs`, the same seam
        // the row's 🍵 pill writes), and only for a row this call ADDED: the
        // user's own answer for an existing row is theirs.
        if (!existed && res && res.changed) {
          try { _setCountsAs(name, 'consumable'); } catch (_) {}
        }
        // …and the caller's tick, through the pack's ONE packed-state writer
        // (the `set` action: `true` without inverting what the row already
        // held). It carries the not-in-closet facts so the packed row gets the
        // same ghost a row ticked by hand would: without it the checklist could
        // not draw the meal it just packed, or weigh it.
        if (o.packed === true) {
          try {
            gearPackChecklistMutation('set', {
              name: name,
              packed: true,
              missing: true,
              inCloset: false,
              weight: grams,
              category: wantCat,
              sub: wantSub,
              icon: String(o.icon || '').trim() || undefined,
              src: 'plan'
            });
          } catch (_) { /* the row is on the list either way */ }
        }
        var ghosts = _getGhostPacked() || {};
        var gk = _checklistKeyFor(ghosts, name);
        if (grams > 0 && gk && Object.prototype.hasOwnProperty.call(ghosts, gk)
          && Number(ghosts[gk] && ghosts[gk].wt) !== grams) {
          ghosts[gk].wt = grams;
          _setGhostPacked(ghosts);
          if (res) res.changed = true;
        }
        // READ REPAIR for the rows packed before the marker existed (and for a
        // ghost written by a path that did not know): a placeholder this plan
        // owns is stamped where it already lives, so the badge is right without
        // the user unpacking and repacking it. `addMealRow` runs on every plan
        // sync, so this reaches the rows that are actually on the trip.
        if (gk && Object.prototype.hasOwnProperty.call(ghosts, gk)
          && ghosts[gk] && ghosts[gk].src !== 'plan') {
          ghosts[gk].src = 'plan';
          _setGhostPacked(ghosts);
          if (res) res.changed = true;
        }
        return res;
      } catch (_) { return null; }
    };
    // The OTHER direction of the same row: the planner's 🎒 toggle takes a meal
    // back out. Through the ONE mutation (`remove`), which also clears the
    // row's worn/used/ghost entries — a removed meal must not keep charging
    // grams from a ghost the checklist no longer lists.
    window.gearPackChecklistProgress.removeMealRow = function (name) {
      try {
        var n = String(name || '').trim();
        if (!n) return null;
        return gearPackChecklistMutation('remove', { name: n });
      } catch (_) { return null; }
    };
    // PRESENCE, never the tick: the planner's question is "is this meal already
    // on the list" (the row exists), because the tick is the user deciding it
    // goes in the bag. Same rule `_checklistPresentSet` states for the manual
    // list, so an unticked row still reads as added.
    window.gearPackChecklistProgress.hasRow = function (name) {
      try { return _packedKeyHas(_checklistPresentSet(_getPackedState()), name); } catch (_) { return false; }
    };
    // AUTHORSHIP, not presence: did a PLAN write this checklist row? The gear
    // checklist states a plan's rows as read-only (their amount lives in the
    // planner), and an UNPACKED plan row has no ghost entry to say so — the
    // list it reads is Core's (`td_gear_plan_rows`), which this module owns.
    window.gearPackChecklistProgress.isPlanRow = function (name) {
      try { return gearPackIsPlanRow(name) === true; } catch (_) { return false; }
    };
    // …and whether the SECTION those rows mirror is packed. A surface that draws
    // the plan's lines (the Edit Pack footer) collapses them into one row, and
    // that row's tick is this answer — not any single line's leftover tick.
    window.gearPackChecklistProgress.planSectionPacked = function () {
      try { return gearPackPlanSectionPacked() === true; } catch (_) { return false; }
    };
    // The glyph that authorship recorded (a planner meal's emoji) — the row
    // renderer asks the OWNER rather than reading the plan-row storage itself.
    window.gearPackChecklistProgress.planRowIcon = function (name) {
      try { return gearPackPlanRowIcon(name) || ''; } catch (_) { return ''; }
    };
    // The COUNT that same authorship records (a meal picked twice is one row of
    // two servings). The row renderer asks the owner for it, exactly as it asks
    // for the glyph — this module never reads the plan-row storage itself.
    window.gearPackChecklistProgress.planRowQty = function (name) {
      try { return gearPackPlanRowQty(name) || 0; } catch (_) { return 0; }
    };
    // …and the GATHERED part of a capped row (the planner states "pack 3 L ·
    // gather 2.2 L"; the checklist is where the bag is packed, so the second
    // half travels here). Asked from the owner, like the glyph and the count.
    window.gearPackChecklistProgress.planRowGather = function (name) {
      try { return gearPackPlanRowGather(name) || null; } catch (_) { return null; }
    };
    // The plan→pack VERDICT for a set of derived rows (mode, how many are on
    // the list, how many are ticked). The planner's own "Gear Pack sync" strip
    // reads it through this bridge now: as an inlined include it cannot import
    // GearPackCore, and its `window.GearPackCore` read resolved to `undefined`
    // forever — the strip never painted. The rule itself stays Core's
    // (`gearPackPlanSyncState`), so this surface and the planner's bar cannot
    // state different things about one checklist.
    window.gearPackChecklistProgress.planSyncState = function (rows) {
      try { return gearPackPlanSyncState(rows); } catch (_) { return null; }
    };
    // The MODE half of that verdict — the chip on the planner's strip. Reading is
    // GearPackCore's own key (`htfp_pack_mode`); writing flips it and, when the
    // choice is AUTO, adds the plan's derived rows PACKED: AUTO means the plan
    // owns this trip's checklist, so the rows it states are in the bag the moment
    // it states them (user report: "if pack sync is auto we should try to pack
    // all the elements … I still don't see them packed"). The write goes through
    // the ONE checklist mutation, so every gear surface re-reads the pack; a row
    // already on the list is left alone — its tick is the user's.
    window.gearPackChecklistProgress.planMode = function () {
      try { return _readHydrationPackMode(); } catch (_) { return 'AUTO'; }
    };
    // The sync MODE as a read, for the rows themselves: a plan-authored row on
    // an AUTO pack is packed by the sync and drawn READ-ONLY with the AUTO badge
    // (user request: "it must be packed and read only"), which the row builder
    // can only decide if it can ask. Reading only — `setPlanMode` below is the
    // one writer of the mode.
    window.gearPackChecklistProgress.packSyncMode = function () {
      try { return _readHydrationPackMode(); } catch (_) { return 'AUTO'; }
    };
    window.gearPackChecklistProgress.setPlanMode = function (mode, rows) {
      try {
        var next = mode === 'MANUAL' ? 'MANUAL' : 'AUTO';
        _writeHydrationPackMode(next);
        // A MODE, NOT AN IMPORT (user instruction 2026-12-12: the band is a
        // read-only mirror and "does not create gear checklist rows"). This used
        // to write a checklist row per plan line on AUTO, which is where the
        // leftover rows in every trip came from. `rows` stays in the signature
        // because callers still hand it over; nothing is written from it.
        void rows;
        return next;
      } catch (_) { return null; }
    };
    // REPAINT NOW, on request. The list-change channel is deferred and coalesced
    // by design (every writer repaints its OWN surface first), which left a
    // caller whose surface is NOT the pack — the planner's amount stepper —
    // showing its new figure beside a checklist still drawing the old one until
    // a later tick (user request: "make the meal planner's stepper repaint the
    // gear checklist immediately instead of one deferred tick later"). This is
    // the pack's own paint, asked for once per write rather than waited for.
    window.gearPackChecklistProgress.refresh = function () {
      try { return _gpRefreshLiveCards(); } catch (_) { return 0; }
    };
    // The PLAN's own reconcile, for the amounts the user tunes before they land
    // in the checklist ("Adjust before adding": Water Carry / Food Rations /
    // Electrolyte Tabs −/+). A derived row's AMOUNT is baked into its NAME
    // ("Water Carry 2.8L"), so an adjusted amount is a renamed row — and the
    // planner cannot do that itself: it is a classic include with no access to
    // the checklist's maps, and `setPlanMode` only ADDS missing names, which
    // would leave the old amount beside the new one.
    //
    // So this seam states the plan's rows and lets the pack reconcile them by
    // BASE (`Water Carry`, whatever the amount): an unticked row at another
    // amount is RENAMED to the plan's spelling (keeping its ghost weight in step
    // through the quick-add path), a base the plan no longer asks for is dropped
    // while it is unticked, and a row the user has TICKED is never touched — that
    // tick is their decision, and the planner's strip already reports the
    // conflict it creates rather than rewriting it here.
    //
    // A property on the existing bridge, not a new `window.*`, and the writes go
    // through the ONE checklist mutation, so every gear surface re-reads the pack.
    // THE PLAN'S MEALS, WRITTEN BY THE PLANNER (user instruction 2026-12-05: the
    // band must "always autosync" with the trip's Hydration & Nutrition picks —
    // meals included). Deriving them inside this widget meant asking the meal
    // store for a bucket the panel may not have written to; the panel now states
    // its own rows, exactly as it states its water and tabs.
    //
    // `universe` is the library's names: a plan-authored row in it that the plan
    // no longer picks is this sync's to remove, while the reader's own gear that
    // merely shares a meal's name is never touched.
    window.gearPackChecklistProgress.syncPlanMeals = function (opts) {
      try {
        var o = opts || {};
        var rows = Array.isArray(o.rows) ? o.rows : [];
        // THE MEALS GO TO THE MIRROR, NOT THE CHECKLIST (user request
        // 2026-12-12: "the hydratation and nutrition section doesn't have
        // anything to do with the gear checklist rows"). They used to be written
        // as real checklist rows (`addMealRow`), which is where the four meal
        // rows of "34 of 38" came from; now they are records the band draws.
        //
        // AND ONLY THE MEALS' HALF OF THE MIRROR IS STATED: the water and tabs
        // come from `syncPlanRows`, so a scoped write here cannot delete them.
        var entries = [];
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i] || {};
          var name = String(r.name || '').trim();
          if (!name) continue;
          entries.push({
            name: name,
            grams: Math.round(Number(r.grams) || 0),
            category: String(r.category || 'Cook & Hydration'),
            sub: String(r.sub || 'Food'),
            servings: Math.max(1, Math.round(Number(r.servings) || 1)),
            icon: String(r.icon || '')
          });
        }
        if (!entries.length) return { changed: false, mirrorOnly: true };
        var wrote = 0;
        try { wrote = gearPackSetPlanMirror(entries, 'meals') || 0; } catch (_) { wrote = 0; }
        // A confirmed pack is frozen for PACKING, not for what the plan states:
        // the band must mirror the live plan either way.
        try { if (gearPackRecommendationLock().locked) return { changed: false, locked: true, mirrorOnly: true }; } catch (_) { /* live plan stands */ }
        return { added: 0, removed: 0, changed: wrote > 0, mirrorOnly: true };
      } catch (_) { return { changed: false }; }
    };
    window.gearPackChecklistProgress.syncPlanRows = function (rows) {
      try {
        // A CONFIRMED PACK IS FROZEN: the plan's rows are already on the
        // checklist and the user has confirmed that list, so a later forecast
        // (or a re-rendered plan) does not rewrite them behind their back.
        var list = Array.isArray(rows) ? rows : [];
        // THE MIRROR IS WRITTEN FIRST (user request 2026-12-11): the plan's own
        // rows and amounts are recorded in ONE list the pack can draw without
        // owning a checklist row for each. It is additive here — the per-item
        // reconcile below still runs while the one-row model is rolled out — so
        // nothing on screen changes yet, but every reader can now be re-pointed
        // at `gearPackPlanMirrorRows()` instead of at checklist names.
        //
        // IT IS WRITTEN BEFORE THE LOCK'S EARLY RETURN. The lock says the
        // LIST is confirmed — not that the plan has stopped stating figures —
        // and returning first froze the mirror at whatever the last unlocked
        // sync wrote. The card beside it then drew a plan it could not see the
        // current amounts of, so a resumed, confirmed trip showed one planning
        // pass's rows ("Water Carry 2.7L") next to a planner card stating the
        // live ones ("Carrying 0.6 L", user report 2026-12-11).
        try { gearPackSetPlanMirror(list.map(function (p) { return {
          name: p && (p.name || p.item),
          grams: p && p.weight,
          category: p && p.category,
          sub: p && p.sub,
          qty: p && (p.qty || p.servings),
          gather: p && p.gather,
          gatherUnit: p && p.gatherUnit
        }; }), 'hydration'); } catch (_) { /* the checklist reconcile below still runs */ }
        // THE PLAN NEVER BECOMES A CHECKLIST ROW (user request 2026-12-12:
        // "here we just show a mirror of the hydration and nutrition on this
        // trip's rows. but DO NOT create gear checklist rows … this section
        // doesn't count as part of the gear checklist total … it doesn't count
        // when we pack all or unpack").
        //
        // So the reconcile below is not reached at all: the plan's rows and
        // amounts are recorded in the mirror (`td_gear_plan_rows`) that the
        // pack DRAWS, and `td_gear_checklist` is left alone. Nothing here is
        // packed, renamed, ticked or removed by this writer, so Pack All /
        // Unpack All and every total are about gear only.
        //
        // A row an earlier build already stored stays where it is stored; this
        // writer does not delete the reader's checklist to clean up after it.
        // It is simply no longer drawn as part of the plan band.
        return { added: 0, renamed: 0, removed: 0, changed: false, mirrorOnly: true };
        // (the per-row reconcile that used to follow is gone with the rows
        // themselves: nothing here writes `td_gear_checklist`.)
      } catch (_) { return null; }
    };
    // THE AMOUNT A DERIVED ROW IS CARRYING AT, for a caller that keeps the
    // PLAN's figure (the hydration panel's stepper). A step is persisted as the
    // checklist row's NAME — the plan's number is re-derived from the scenario
    // and a step never writes it — so a surface that only re-derives shows the
    // plan's amount again on the next paint while the pack shows the user's.
    // Same reader as the mount, so the two cannot parse the stored name
    // differently (user report: "I added a unit from 1 to 2. in the gear
    // checklist I still see x1 only. we need to sync pls").
    // "New ideas" (the Trip Designer's ideas row) releases this trip's frozen
    // recommendation basis, so the next render plans for today's conditions. The
    // pack owns the key; the designer only asks through this seam (user request
    // 2026-11-22: the first suggestion is the last trip's conditions, and the
    // New ideas press is the one thing that ignores it).
    window.gearPackChecklistProgress.requestNewRecommendations = function () {
      try { return gearPackRequestNewRecommendations(); } catch (_) { return false; }
    };
    // WHAT THE PACK CARRIES, in litres — the water row the checklist holds,
    // through the SAME reader the planner's bridge uses. The on-trail hydration
    // card answered "0,00 L of 0,00 L in pack" on a surface where the planner
    // could not derive its rows, while the pack held a 1,0 L Water Carry (user
    // report 2026-12-04). The pack owns that row, so the figure comes from
    // here, never from a second sum.
    window.gearPackChecklistProgress.carriedWaterL = function () {
      try {
        var found = _derivedCarriedRow({ item: 'Water Carry', _hydKey: 'water' }, _getPackedState() || {});
        var grams = found ? Number(found.grams) : 0;
        if (!(grams > 0)) return 0;
        return Math.round((grams / 1000) * 100) / 100;
      } catch (_) { return 0; }
    };
    // …AND THE WATER THE DOG DRINKS, in the same bag (user report 2026-12-05:
    // "we need to count the dog water too here" — the on-trail card read "4,3 L
    // of 4,3 L in pack" while the pack also carried a Pet Water bottle). Two
    // questions, two answers: `carriedWaterL` stays the PERSON's row (the
    // planner compares its own human figure against it), and this one is what
    // the pack holds in total. A trip with no pet has no row, so it adds 0
    // rather than inventing a bottle.
    window.gearPackChecklistProgress.carriedWaterWithPetL = function () {
      try {
        var stateDoc = _getPackedState() || {};
        var sumGrams = function (item, hydKey) {
          var found = _derivedCarriedRow({ item: item, _hydKey: hydKey }, stateDoc);
          var g = found ? Number(found.grams) : 0;
          return g > 0 ? g : 0;
        };
        // THE ANIMALS' WATER IS A LINE IN THE CARRY, NOT A ROW, so it has no
        // checklist entry to find — the plan mirror is where the planner states
        // it (`gearPackPlanMirrorRows`, written by `syncPlanRows`). Falling back
        // to the mirror keeps the on-trail card's "whole bag" figure whole
        // without giving the share a row of its own again.
        var petG = sumGrams('Pet Water', 'petWater');
        if (!(petG > 0)) {
          try {
            var petMirror = gearPackPlanMirrorRows() || [];
            for (var pmi = 0; pmi < petMirror.length; pmi++) {
              var pr = petMirror[pmi] || {};
              var pfam = '';
              try { pfam = gearPackHydrationKeyForName(pr.name) || ''; } catch (_) { pfam = ''; }
              if (pfam !== 'petWater') continue;
              petG = Number(pr.grams) || 0;
              if (petG > 0) break;
            }
          } catch (_) { petG = 0; }
        }
        var grams = sumGrams('Water Carry', 'water') + petG;
        if (!(grams > 0)) return 0;
        return Math.round((grams / 1000) * 100) / 100;
      } catch (_) { return 0; }
    };
    window.gearPackChecklistProgress.carriedRowFor = function (item, hydKey) {
      try {
        return _derivedCarriedRow({ item: String(item || ''), _hydKey: String(hydKey || '') }, _getPackedState() || {});
      } catch (_) { return null; }
    };
    // The BULK half of the same bridge. `setPacked` is per-NAME, so the only
    // list a caller outside this module can mark is the CHECKLIST — and the
    // plan-derived consumables (Water Carry / Food Rations / Electrolyte Tabs)
    // are not IN it until they are packed: the planner owns them and the list
    // RENDERS them. So a checklist-scoped bulk write packed 3 of the 6 rows on
    // screen and left the three the hydration engine added unpacked (user
    // report: "pack all, it doesn't include the consumables added automatically
    // due to the hydration widget").
    //
    // This is the pack's own bulk action instead — the same `packAll` mutation
    // the Edit Pack footer and the advice card call — over the SAME rows the
    // list draws: the checklist the user has, plus the plan-derived rows while
    // the PLAN owns the list (AUTO). In MANUAL the user owns the list, so a
    // derived row that is not in the checklist is not on screen either and
    // stays out (the render rule in `mountGearPackWidget`).
    //
    // A property on the existing bridge, not a new `window.*`: the name is
    // already allowlisted, so the namespace gate is unchanged, and there is
    // still exactly one writer of `td_gear_checklist`.
    window.gearPackChecklistProgress.packAll = function () {
      try {
        // ONE owner of the subject — the same `_gpRunPackAll` the Edit Pack
        // footer and the advice card's "Pack them all" write through, so the
        // three cannot pack different collections (user report: the advice
        // card's button packed the whole gear closet).
        //
        // An EMPTY target list must not fall through to the mutation's no-names
        // branch: that branch packs the whole gear universe and reports
        // `changed` even when nothing was there to pack. `null` is the honest
        // answer the caller reads as "nothing packed".
        var target = _gpPackAllTargetNames();
        if (!target.names.length) return null;
        // The plan's own rows travel with the bulk write, so a placeholder it
        // creates records who added it (see `_planMealNames`).
        return _gpRunPackAll(target.names, { derivedNames: target.derived, planNames: _planMealNames });
      } catch (_) { return null; }
    };
    // The OTHER direction of the same bulk write, for the same reason as
    // `packAll`: a caller outside this module can only reach the CHECKLIST,
    // while the list a user sees is the checklist ∪ the plan's derived rows —
    // so a checklist-scoped unpack left the Water Carry / Food Rations /
    // Electrolyte Tabs the planner added sitting in the pack. This is the
    // pack's own `unpackAll` mutation (the one the Edit Pack footer and the
    // gear weight card call), so both directions describe one list and empty
    // one pack.
    //
    // A property on the existing bridge, not a new `window.*`: the name is
    // already allowlisted, so the namespace gate is unchanged, and
    // `gearPackChecklistMutation` is still the only writer of the checklist.
    window.gearPackChecklistProgress.unpackAll = function () {
      try { return gearPackChecklistMutation('unpackAll'); } catch (_) { return null; }
    };
    // The COUNT half of that write, for the card that promises it. The advice
    // card stated the pack's UNIVERSE total ("22 items are on your checklist")
    // while the press packs the checklist ∪ the plan-derived rows ("21
    // remaining" in the footer): two numbers describing one list, so the button
    // read as failing to pack what the sentence promised (user report: "it says
    // we got 22 items but in the other badges show 1 less"). This answers with
    // the SUBJECT's own numbers, so the sentence and the press cannot disagree —
    // and `remaining` is what a bulk action would actually change.
    window.gearPackChecklistProgress.packableCount = function () {
      try {
        var target = _gpPackAllTargetNames({ ignoreModal: true });
        var names = target.names || [];
        var packedKeys = _packedKeySet(_getPackedState());
        var remaining = 0;
        for (var i = 0; i < names.length; i++) {
          if (!_packedKeyHas(packedKeys, names[i])) remaining++;
        }
        return { total: names.length, remaining: remaining };
      } catch (_) { return null; }
    };
    // A FRESH trip's pack reset, in ONE call, for the two fresh-trip resets that
    // used to name each gear key themselves (the designer's and the Active
    // Trip's). Owner-side, so "what a new trip must not inherit" has one author.
    // The WORN SPLIT is the key that made the split between those two authors
    // visible: between them they named the checklist, the used-state and the
    // ghost map, and neither named worn state at all.
    window.gearPackChecklistProgress.resetTripPack = function () {
      try { _resetTripPack(); return true; } catch (_) { return false; }
    };
    // The trip-scoped pack keys a FRESH trip must not inherit. Published (not
    // raw `removeItem` at the call sites) so the "what is per-trip pack state"
    // statement has one owner: the ghost map in particular means "PACKED and not
    // in the closet", so it survived a checklist reset and re-appeared as
    // already-packed rows on the next trip.
    window.gearPackChecklistProgress.clearTripScoped = function () {
      try { _clearTripScopedPackState(); } catch (_) {}
      // …AND THE AUTO-APPLY PREFERENCE IS HONOURED HERE, because this IS the
      // fresh-trip path (the two creation call sites, never the user's checklist
      // Reset, which goes through `_resetTripPack`). BOTH states are decisions:
      //
      //   ON  — the new trip comes up on the chosen list, automatically.
      //   OFF — the new trip comes up EMPTY (Manual) and the chosen list is
      //         STAGED, so `Rellenar` still names it and one press fills it.
      //
      // The OFF branch is the bug this fixes (user report 2026-11-30: "I created
      // a trip and it did autofilled automatically even with that option
      // disabled"): applying a list IS the remembered strategy here, so without
      // this the pack inherited the last trip's mode and the switch changed
      // nothing at all. Arming the one-shot rather than writing the list means
      // the rows are drawn by the next pack MOUNT — its render is what paints
      // them.
      try {
        var _autoPrefs = _gpAutofillPrefs();
        var _autoChosen = _autoPrefs.mode || 'recommended';
        if (_autoPrefs.auto) {
          _gpAutofillOnCreate = _autoChosen;
          _gpAutofillOnCreateTrip = _gpAutofillTripIds();
        } else {
          // OFF means this trip comes up empty — including the one-shot a
          // previous, differently-configured creation left armed.
          _gpAutofillOnCreate = '';
          _gpAutofillOnCreateTrip = null;
          try { _setGearMode('manual'); } catch (_) {}
          // The list the switch names is RECORDED, not staged: the menu applies
          // on its own press now, and `prefs.mode` is what the switch reads.
          try { _gpSetAutofillPref('mode', _autoChosen); } catch (_) {}
        }
      } catch (_) { /* a build without the preference simply does not arm */ }
    };
    // Locked-step surface (Active Trip): open the same full-screen Edit
    // Pack modal the summary card's ✏️ Edit Pack button opens. `slotEl`
    // defaults to the AT gearpack slot; `props` default to the AT mount
    // props so the close re-mount restores the slot exactly. Same
    // body-level overlay (paints above the AT canvas — no cross-realm
    // parent-mount needed).
    window.gearPackOpenEditModal = function (slotEl, props, opener) {
      var slot = slotEl || (typeof document !== 'undefined' ? document.getElementById('slot-gearpack-at') : null);
      if (!slot) return false;
      var modalProps = props || { showConfirm: true, compact: true };
      return _gearPackEditModalController.open({
        slot: slot,
        props: modalProps,
        opener: opener || modalProps.opener
      });
    };
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearPack', {
        mount: mountGearPackWidget,
        unmount: unmountGearPackWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { _adviceSlotKeyOf, _adviceSlotAnswered, mountGearPackWidget, unmountGearPackWidget };

