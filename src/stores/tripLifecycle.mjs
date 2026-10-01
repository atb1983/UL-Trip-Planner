/**
 * tripLifecycle.mjs — ONE owner of the trip's lifecycle state.
 * ============================================================================
 *
 * THE CLASS THIS EXISTS TO REMOVE
 *
 * `window.isMissionLocked` and `window.isMissionCompleted` were two booleans
 * written by SIX files, in thirteen places, and not one of those places was a
 * field assignment — every one was a TRANSITION, re-spelled by hand:
 *
 *     window.isMissionLocked = true;
 *     localStorage.setItem('is_mission_locked', 'true');   // repeated 3× verbatim
 *
 *     window.isMissionLocked = false;
 *     localStorage.removeItem('is_mission_locked');        // repeated 5× verbatim
 *
 * The flag and its persisted copy are the same fact, and nothing kept them
 * together: a reader could see `isMissionLocked === true` while the key was
 * gone, or the reverse, depending on which half of a half-written pair a page
 * died in the middle of. Six writers is the symptom; the cause is that there
 * was no vocabulary for the transitions, so each call site did the ritual.
 *
 * WHY TWO GLOBALS AND NOT ONE FIELD
 *
 * Because they are not separable, and pretending otherwise would be a new
 * defect. Three of the write sites set the pair on adjacent lines, and other
 * code ALREADY derives a composite from them:
 *
 *     const isLocked = window.isMissionLocked && !window.isMissionCompleted;
 *     globalChangeStep(window.isMissionLocked || window.isMissionCompleted ? 0 : 1);
 *
 * So the domain has three states — none, locked, completed — and the two
 * booleans are its projections. This module owns the state and keeps both
 * projections, plus their two storage keys, in step. A single flag with six
 * writers would have left `isMissionCompleted` owned by nobody.
 *
 * THE FOUR TRANSITIONS (the whole vocabulary)
 *
 *     lock()      a trip is deployed / started
 *     unlock()    a deployed trip is released, keeping the journal
 *     complete()  the trip is finished
 *     clear()     there is no trip any more (delete, fresh trip, new plan)
 *
 * Each owns the flag AND the matching key, so the pair cannot be half-written.
 * Anything ELSE a flow does around a transition — removing
 * `mission_deployed_at`, `journal_draft`, `mission_completed_at`, clearing the
 * current result — stays at the call site, because that is that flow's business
 * and not the transition's. The store does not become a garbage collector.
 *
 * `forget()` is the one deliberate exception to "the store owns persistence": it
 * resets the in-memory projections WITHOUT touching storage, for the legacy
 * teardown that exists precisely because storage cleanup was not always
 * reached. It is named so that a reader can tell it apart from `clear()`.
 *
 * THE MIRROR IS THE STATE
 *
 * The two booleans and the two storage keys are read back, never cached in a
 * private field. That is the same lesson `lastApiResult.mjs` learned the
 * expensive way: a private copy diverges from what ~30 readers and every test
 * fixture actually use, and the divergence is invisible until a suite fails.
 * Silently shadowing a write that a reader can see is strictly worse than
 * accepting one.
 *
 * THE BRIDGE
 *
 * `window.TripLifecycle` is how the CLASSIC include-pipeline consumers reach
 * this module — `src/stores/tripLifecycle.mjs` is inlined into the shell by the
 * include pipeline rather than imported as an ESM module, so the singleton must
 * be reachable as a global. Same pattern as `window.PendingDeletes`,
 * `window.ApiResults`, `window.GearKit`. Recorded in
 * `scripts/window-namespace-repo-baseline.json`. Consumers call it at CALL
 * time, never at include-evaluation time, so this include is not an
 * order dependency (`npm run audit:include-order`).
 */

const LOCKED_KEY = 'is_mission_locked';
const COMPLETED_KEY = 'is_mission_completed';

// NOTE ON SCOPE. These two helpers used to be top-level bindings — `hasWindow`
// (a `const`, colliding with the identical `const` in lastApiResult.mjs) and
// `defaultStorage` (a `function`, colliding with pendingDeletes.mjs). That is
// not a style note, it was a shipped defect, and the mechanism is the include
// pipeline: each `.mjs` include is inlined into its OWN classic `<script>`, but
// separate classic scripts share ONE global lexical environment. So two top-level
// `const hasWindow` is a SyntaxError in the second script — the whole block
// fails, the store never evaluates, and every consumer resolves
// `window.TripLifecycle` to `undefined` with no error anywhere near the cause.
// (`function` is quieter still: redeclaration is legal, so the second include
// silently clobbers the first.) Both are only ever called INSIDE the factory, so
// they are declared there, where a collision is impossible by construction.
// `npm run check:include-names` now measures every inlined include for this.

export function createTripLifecycle(options) {
  const opts = options || {};

  const hasWindow = () => (typeof window !== 'undefined' ? window : null);

  function defaultStorage() {
    try {
      const w = hasWindow();
      return w ? w.localStorage : null;
    } catch (_) {
      return null; // privacy mode / blocked storage
    }
  }

  const resolveTarget = () => (opts.target ? opts.target : hasWindow());
  const resolveStorage = () => (opts.storage !== undefined ? opts.storage : defaultStorage());
  const subscribers = [];

  /** The two booleans, read from the mirror. */
  function readFlags() {
    const target = resolveTarget();
    return {
      locked: !!(target && target.isMissionLocked),
      completed: !!(target && target.isMissionCompleted),
    };
  }

  function writeFlags(locked, completed) {
    const target = resolveTarget();
    if (!target) return;
    // Two assignments, but they are the only two in the app: see the header.
    target.isMissionLocked = !!locked;
    target.isMissionCompleted = !!completed;
  }

  function readKey(key) {
    const storage = resolveStorage();
    if (!storage) return null;
    try { return storage.getItem(key); } catch (_) { return null; }
  }

  function writeKey(key, value) {
    const storage = resolveStorage();
    if (!storage) return;
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, String(value));
    } catch (_) { /* blocked storage — the in-memory flag is still the state */ }
  }

  function notify(previous) {
    const next = state();
    for (const fn of subscribers.slice()) {
      try { fn(next, previous); } catch (e) { console.warn('[tripLifecycle] subscriber threw', e); }
    }
  }

  /** 'none' | 'locked' | 'completed' — the one question the pair was answering. */
  function state() {
    const f = readFlags();
    if (f.completed) return 'completed';
    if (f.locked) return 'locked';
    return 'none';
  }

  /**
   * Is a trip locked — IN MEMORY **OR ON DISK**?
   *
   * Deliberately the belt-and-braces answer, because the one call site that
   * needs it was doing it by hand: `if (window.isMissionLocked === true ||
   * persistedLocked) return;`. The two halves can disagree after a partial
   * write, and a caller asking "is this deployed?" wants the honest OR. Readers
   * that only want the live projection still read `window.isMissionLocked`.
   */
  function isLocked() {
    const f = readFlags();
    if (f.locked) return true;
    return readKey(LOCKED_KEY) === 'true';
  }

  function isCompleted() {
    return readFlags().completed;
  }

  /**
   * A trip is deployed. Idempotent, and a NO-OP on a completed trip: a
   * finished trip is finished, and re-locking it would resurrect a lifecycle
   * the user already ended. That contradiction (`locked && completed`) was
   * representable before this module existed and nothing prevented it.
   */
  function lock() {
    const f = readFlags();
    if (f.completed) return state();
    writeKeysAndFlags(true, f.completed);
    return state();
  }

  /**
   * A deployed trip is released, keeping the journal. Clears only the LOCKED
   * half: `locked=false, completed=true` is the valid "finished" state, so
   * `unlock()` must not touch completion.
   */
  function unlock() {
    writeKeysAndFlags(false, readFlags().completed);
    return state();
  }

  /**
   * The trip is finished. A finished trip is NOT a locked one.
   *
   * The locked half is dropped, not preserved, and that is not a detail — it is
   * what `complete()` is FOR. The call site is the finish flow, which tears the
   * in-flight keys down first (removing `is_mission_locked` along with the rest)
   * and only then records the completion. A `complete()` that kept the locked
   * projection would re-persist the lock the teardown had just removed, leaving
   * `is_mission_locked='true'` sitting beside `is_mission_completed='true'` —
   * the `locked && completed` state this module exists to make unreachable, and
   * one no reader can interpret. So the transition ends the deployment: the trip
   * is over, and "over" is not "deployed".
   */
  function complete() {
    writeKeysAndFlags(false, true);
    return state();
  }

  /** There is no trip any more. */
  function clear() {
    writeKeysAndFlags(false, false);
    return state();
  }

  /**
   * Reset the in-memory projections WITHOUT touching storage.
   *
   * For the legacy teardown that exists because storage cleanup was not always
   * reached (`DashboardView`'s comment: "storage cleanup alone is insufficient
   * if legacy in-memory mirrors were populated before ActiveTripView became
   * available"). Named so a reader can tell it from `clear()`.
   */
  function forget() {
    const previous = state();
    writeFlags(false, false);
    notify(previous);
    return state();
  }

  /**
   * Adopt the persisted keys into the projections at boot.
   *
   * The keys are the durable record; the flags start `false` from GlobalCore's
   * declarations. Without this, a reload reads `isMissionLocked === false`
   * while `is_mission_locked` is still 'true' — which is the half-written pair
   * this module exists to prevent.
   */
  function restoreFromStorage() {
    const locked = readKey(LOCKED_KEY) === 'true';
    const completed = readKey(COMPLETED_KEY) === 'true';
    const previous = state();
    writeFlags(locked, completed);
    notify(previous);
    return state();
  }

  /** One write path for all four transitions, so none can skip a half. */
  function writeKeysAndFlags(locked, completed) {
    const previous = state();
    writeFlags(locked, completed);
    writeKey(LOCKED_KEY, locked ? 'true' : null);
    writeKey(COMPLETED_KEY, completed ? 'true' : null);
    notify(previous);
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    subscribers.push(fn);
    return () => {
      const i = subscribers.indexOf(fn);
      if (i >= 0) subscribers.splice(i, 1);
    };
  }

  return {
    state, isLocked, isCompleted,
    lock, unlock, complete, clear, forget, restoreFromStorage,
    subscribe,
    _keys: { LOCKED_KEY, COMPLETED_KEY },
  };
}

/** The app-wide instance. Targets are resolved lazily, at call time. */
export const tripLifecycle = createTripLifecycle();

export const TRIP_LIFECYCLE_KEYS = { LOCKED_KEY, COMPLETED_KEY };

// NOTE: deliberately NO `export default` — this module is inlined into a
// CLASSIC <script>, where `export default x;` → `default x;` is not a statement
// and the whole block silently fails to parse. See AGENTS.md §1.3.

try {
  if (typeof window !== 'undefined') {
    window.TripLifecycle = tripLifecycle;

    // Adopt the durable keys HERE, at include time, rather than leaving both
    // projections sitting at GlobalCore's `false` seed until some boot flow
    // remembers to read them. This is the same reason `lastApiResult.mjs`
    // publishes its mirror in this block instead of waiting for a caller, and
    // it is what makes the include self-sufficient: from this line on, the two
    // properties and their two keys agree, whoever reads them first.
    //
    // It is a genuine transition, so it notifies (no subscribers exist yet, but
    // the shape stays honest), and it cannot throw — `readKey` catches blocked
    // storage. `restoreFromStorage` resolves its target lazily, so this still
    // runs after GlobalCore has created the properties.
    tripLifecycle.restoreFromStorage();

    // THE MEASURED ASSIGNMENTS. `writeFlags` writes through a `target` seam so
    // the factory is unit-testable, which means a `window.X =` scanner cannot
    // see it — and an owner a gate cannot measure is an owner nobody is holding
    // to. These two lines are the literal `window.isMissionLocked` /
    // `window.isMissionCompleted` writes the tree now has, so
    // `npm run audit:global-ownership` attributes them HERE rather than to
    // whichever file happens to touch the flag next. Same move as
    // `window.lastApiResult = lastApiResult.get()` in lastApiResult.mjs.
    window.isMissionLocked = !!window.isMissionLocked;
    window.isMissionCompleted = !!window.isMissionCompleted;
  }
} catch (_) { /* non-browser (tests) — importers use the named seam */ }
