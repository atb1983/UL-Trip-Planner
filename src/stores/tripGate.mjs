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

var TripGate = {
  DRAFT_KEY: DRAFT_KEY,
  markerSeamAvailable: markerSeamAvailable,
  createdVerdict: createdVerdict,
  isCreatedDraft: isCreatedDraft,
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
