/**
 * src/stores/tripGate.mjs — THE CREATE-TRIP GATE.
 * ============================================================================
 *
 * ONE answer to the two questions every plugin has to ask before it reads or
 * writes anything a trip owns:
 *
 *   1. IS THERE A TRIP? (`isCreatedDraft`) — a draft is a trip only once the
 *      CREATE TRIP writer stamped it (`created: true`, plus the legacy
 *      `savedAt` blob the deployed writer was the only writer of). A form the
 *      user merely typed into, a prefill hand-off or a suggestion applied to
 *      the designer is NOT a trip, so no plugin may plan, price or store
 *      against it.
 *
 *   2. WHICH TRIP? (`tripStampOf` / `isForeignStamp`) — the stamp that proves
 *      which created trip a stored document was written for. `createdAt` is the
 *      identity: creating a trip makes a new draft document, so two different
 *      creation times prove two different trips, while `savedAt` (a last-write
 *      time) and `startDate` (which moves when a trip is rescheduled) do not.
 *
 * WHY IT EXISTS: every plugin grew its own copy of question 1 (the hydration &
 * nutrition panel, the meal library, the dashboard, the briefing, the shell)
 * and its own copy of question 2 (the gear pack's checklist stamp). Copies
 * drift: the panel read a previous trip's consumption log because the log named
 * no trip at all, and only the create path's key-clearing stood between two
 * trips. A plugin now asks this module instead of re-deriving the rule, and a
 * store that persists trip-owned data writes `tripStampOf()` beside it and
 * refuses bytes stamped for another trip (`isForeignStamp`) — so data from a
 * previous trip is unreadable by construction, not merely deleted on the happy
 * path.
 *
 * UNANSWERABLE IS NOT FOREIGN. A missing stamp (a document written before this
 * existed), a draft with no `createdAt` (a legacy created blob) or no draft at
 * all (a harness, a pre-boot mount) means "cannot say", and the data is used
 * exactly as it always was. The gate only ever refuses an answer it can PROVE
 * belongs to another trip — losing a user's log to a guess is worse than
 * showing a stale one.
 *
 * The created-marker contract itself lives in
 * `js/views/trip-designer/draft.mjs` (`tdDraftIsCreated` / `tdReadCreatedDraft`,
 * written by the CREATE TRIP path in `js/views/trip-designer/wiring.mjs`). This
 * module CONSUMES that seam when it is published and repeats its one legacy
 * fallback when it is not (a partial boot, a Node suite), so the two can never
 * answer differently.
 *
 * Exposed as `window.TripGate` for classic-script consumers (the hydration &
 * nutrition panel is inlined by the include pipeline and cannot import).
 */

'use strict';

/** The designer's draft key — the same one `tdDraftKey()` resolves to. */
var DRAFT_KEY = 'td_shell_designer_draft';

/**
 * A full ISO timestamp (with seconds). It is what tells a creation time apart
 * from `startDate` (`YYYY-MM-DDTHH:MM`, which moves when a trip is rescheduled).
 */
var _CREATION_TIME_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function _storage(store) {
  try {
    if (store && typeof store.getItem === 'function') return store;
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) { /* storage unavailable */ }
  return null;
}

/**
 * Is the created-marker seam (`tdDraftIsCreated`, draft.mjs) published?
 *
 * Callers that must keep their documented degradation — "without the seam the
 * date test alone decides" — ask this instead of testing the global twice, so
 * there is still ONE place that knows which rule is in force.
 */
export function markerSeamAvailable() {
  try {
    return typeof window !== 'undefined' && typeof window.tdDraftIsCreated === 'function';
  } catch (_) { return false; }
}

/**
 * The marker's rule, for a boot with no marker seam to ask: an explicit
 * `created` wins, and only the blob with `savedAt` came from the deployed
 * writer. Identical to `tdDraftIsCreated`'s own fallback.
 */
function _legacyCreatedVerdict(draft) {
  if (draft.created === true) return true;
  if (draft.created === false) return false;
  return draft.created === undefined && typeof draft.savedAt === 'string';
}

/**
 * The created marker's verdict: `true` created, `false` not, `null` cannot say
 * (no seam published, or the seam threw).
 *
 * Callers that must keep a documented degradation ask THIS, because "cannot
 * say" and "not a trip" are different answers — a boot that has not loaded the
 * designer yet must not declare every trip destroyed.
 */
export function createdVerdict(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return false;
  try {
    if (typeof window !== 'undefined' && typeof window.tdDraftIsCreated === 'function') {
      return !!window.tdDraftIsCreated(draft);
    }
  } catch (_) { return null; }
  return null;
}

/** Is this draft a trip the user CREATED? Never guesses. */
export function isCreatedDraft(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return false;
  var verdict = createdVerdict(draft);
  return verdict === null ? _legacyCreatedVerdict(draft) : verdict;
}

/**
 * Is there a trip to PLAN for?
 *
 * The created marker AND a date: the designer's required field is the date, and
 * a plan priced for a trip with no window is a plan priced for nothing.
 *
 * Without a marker to ask (no seam, or a seam that threw) the DATE alone
 * decides — the degradation every caller had before this gate existed, kept
 * here so the copies that lean on it keep working.
 */
export function hasTrip(draft) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  if (createdVerdict(d) === false) return false;
  return !!(d.startDate || d.endDate);
}

/**
 * The identity of the trip a draft describes: `createdAt|startDate|origin|
 * destination`, empty strings dropped.
 *
 * The FORMAT is load-bearing — the gear pack has stored stamps in this shape
 * since the per-trip checklist landed, and its rows must keep reading as their
 * own trip. Only `createdAt` is compared (see `isForeignStamp`).
 */
export function tripStampOf(draft) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  var bits = [d.createdAt, d.startDate, d.origin, d.destination];
  var out = [];
  for (var i = 0; i < bits.length; i++) {
    if (typeof bits[i] === 'string' && bits[i]) out.push(bits[i]);
  }
  return out.join('|');
}

/** The creation time inside a stamp, or '' when the stamp does not carry one. */
export function creationTimeOf(stamp) {
  var s = String(stamp == null ? '' : stamp);
  if (!s) return '';
  var first = s.split('|')[0] || '';
  return _CREATION_TIME_RE.test(first) ? first : '';
}

/**
 * Were these stored bytes written for a DIFFERENT trip?
 *
 * True only when both stamps carry a creation time and those times differ. A
 * missing stamp on either side is "cannot say" and answers false.
 */
export function isForeignStamp(stored, mine) {
  var a = creationTimeOf(stored);
  var b = creationTimeOf(mine);
  if (!a || !b) return false;
  return a !== b;
}

/** The created trip draft from storage, or null. */
export function readCreatedDraft(store) {
  try {
    if (typeof window !== 'undefined' && typeof window.tdReadCreatedDraft === 'function') {
      var viaSeam = window.tdReadCreatedDraft();
      if (viaSeam && typeof viaSeam === 'object') return viaSeam;
      if (viaSeam === null) return null;
    }
  } catch (_) { /* the seam threw → read the key ourselves */ }
  try {
    var st = _storage(store);
    if (!st) return null;
    var raw = st.getItem(DRAFT_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return isCreatedDraft(parsed) ? parsed : null;
  } catch (_) { return null; }
}

/** The current trip's stamp, or '' when no created trip is loaded. */
export function currentTripStamp(store) {
  return tripStampOf(readCreatedDraft(store));
}

/** Is `stamp` provably another trip's than the one loaded now? */
export function foreignToCurrent(stamp, store) {
  return isForeignStamp(stamp, currentTripStamp(store));
}

// ── The fresh-trip reset registry ────────────────────────────────────────
//
// CREATE TRIP used to walk a hand-written list of keys inside the designer's
// submit handler: it knew the gear pack's checklist, the camp routine's ticks,
// the consumption document, the stepped plan amounts and the Active Trip's own
// key set. A plugin added later had to remember that block, and the block had
// to remember a key it did not own. Now the LIST is here, next to the identity
// rule that makes the reset meaningful, and each entry asks the plugin's OWN
// bridge at run time — so no key literal leaves its owner and no load order can
// leave a plugin out (a bridge resolves when the press happens, not when the
// module evaluated).
//
// An owner that has not published (a partial boot, a widget suite with no
// widget) answers `null` for that id: the caller sees it in `missing` and may
// run its own documented fallback. That is not a failure — it is the same
// degradation every bridge in this file already has.
var CREATE_RESET_IDS = ['gear.pack', 'hnp.tripPlan', 'hnp.planAdjust', 'hnp.consumption', 'camp.checklist', 'at.keys'];
var _createResets = Object.create(null);

/**
 * A plugin's own fresh-trip reset.
 *
 * Optional: the built-ins below already resolve every owner this app has. This
 * exists for a plugin whose reset is not reachable through a window bridge
 * (an ESM store that imports this module directly).
 *
 * @param {string} id one of `createResetIds()`
 * @param {Function} fn
 * @returns {Function} unregister
 */
export function registerCreateReset(id, fn) {
  var key = String(id || '');
  if (!key || typeof fn !== 'function') return function () {};
  _createResets[key] = fn;
  return function () { if (_createResets[key] === fn) delete _createResets[key]; };
}

/** The ids a fresh trip resets, in the order they run. */
export function createResetIds() { return CREATE_RESET_IDS.slice(); }

function _ls() {
  try { return (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null; }
  catch (_) { return null; }
}

/**
 * The built-in reset for an id, resolved NOW: the plugin's published bridge, or
 * null when it is not published. The harness-pinned raw removals stay in the
 * caller (the designer's submit handler) precisely because those suites load no
 * plugin at all.
 */
function _builtinCreateReset(id) {
  var w = (typeof window !== 'undefined') ? window : null;
  if (id === 'gear.pack') {
    var B = w && w.gearPackChecklistProgress;
    if (!B) return null;
    return function () {
      // Both halves of the pack: the checklist/used/ghost rows AND the trip-scoped
      // decisions beside them (frozen recommendation, excluded rows, picks,
      // worn split, undo snapshot).
      if (typeof B.resetTripPack === 'function') B.resetTripPack();
      if (typeof B.clearTripScoped === 'function') B.clearTripScoped();
    };
  }
  if (id === 'hnp.tripPlan') {
    // THE PLAN A PREVIOUS TRIP STARTED WITH IS NOT THE NEXT TRIP'S. Its own
    // owner removes it (`resetTripPlan`), so a fresh create cannot be answered
    // with the last trip's snapshot — the drift the user reports as "still the
    // same issue" after creating a new trip (2026-12-05).
    var F = w && w.HydrationScenarioCalculator;
    if (!F || typeof F.resetTripPlan !== 'function') return null;
    return function () { F.resetTripPlan(); };
  }
  if (id === 'hnp.planAdjust') {
    var H = w && w.HydrationScenarioCalculator;
    if (!H || typeof H.resetPlanAdjust !== 'function') return null;
    return function () { H.resetPlanAdjust(); };
  }
  if (id === 'hnp.consumption') {
    var S = w && w.hnpConsumptionStore;
    if (!S || typeof S.resetConsumption !== 'function') return null;
    return function () { S.resetConsumption(); };
  }
  if (id === 'camp.checklist') {
    // No bridge owns this one yet: the camp routine's ticks are a single key,
    // and a new trip starts with the routine unticked (js/camp-checklist.mjs).
    return function () {
      var ls = _ls();
      if (ls) ls.removeItem('td_camp_checklist');
    };
  }
  if (id === 'at.keys') {
    // The Active Trip publishes the canonical list; this removes it, never a
    // copy of the literals (a key added to the teardown is cleared here too).
    var list = (w && Array.isArray(w.AT_ACTIVE_TRIP_KEYS)) ? w.AT_ACTIVE_TRIP_KEYS : null;
    if (!list) return null;
    return function () {
      var ls = _ls();
      if (!ls) return;
      // …EXCEPT THE TRIP BEING CREATED. The list's FIRST entry is the deployed
      // draft (`AT_DRAFT_KEY`, commented as such at its own declaration), so a
      // fresh-trip reset that walked it would delete the blob the caller is
      // about to write — and any reordering that put the reset after the write
      // would leave a created trip with no draft, which is what the Trip Dialer
      // reads ("No draft — open Trip Designer" beside a trip that exists).
      var draftKey = (typeof w.tdDraftKey === 'function') ? w.tdDraftKey() : null;
      if (!draftKey) draftKey = w.AT_DRAFT_KEY || 'td_shell_designer_draft';
      for (var i = 0; i < list.length; i++) {
        if (list[i] === draftKey) continue;
        try { ls.removeItem(list[i]); } catch (_) { /* one key, not the reset */ }
      }
    };
  }
  return null;
}

/**
 * Run every fresh-trip reset.
 *
 * @returns {{ran:string[], missing:string[], failed:string[]}} `missing` = the
 *          plugin published no bridge (the caller's fallback owns it),
 *          `failed` = it threw. Never throws: a create must not fail because a
 *          reset did.
 */
export function runCreateResets() {
  var ran = [];
  var missing = [];
  var failed = [];
  for (var i = 0; i < CREATE_RESET_IDS.length; i++) {
    var id = CREATE_RESET_IDS[i];
    var fn = _createResets[id];
    if (typeof fn !== 'function') fn = _builtinCreateReset(id);
    if (typeof fn !== 'function') { missing.push(id); continue; }
    try {
      fn();
      ran.push(id);
    } catch (_) {
      failed.push(id);
    }
  }
  return { ran: ran, missing: missing, failed: failed };
}

var TripGate = {
  DRAFT_KEY: DRAFT_KEY,
  markerSeamAvailable: markerSeamAvailable,
  createdVerdict: createdVerdict,
  isCreatedDraft: isCreatedDraft,
  createResetIds: createResetIds,
  registerCreateReset: registerCreateReset,
  runCreateResets: runCreateResets,
  hasTrip: hasTrip,
  tripStampOf: tripStampOf,
  creationTimeOf: creationTimeOf,
  isForeignStamp: isForeignStamp,
  readCreatedDraft: readCreatedDraft,
  currentTripStamp: currentTripStamp,
  foreignToCurrent: foreignToCurrent
};

if (typeof window !== 'undefined') {
  window.TripGate = TripGate;
}

export default TripGate;
