/**
 * lastApiResult.mjs — ONE owner of "the last API result this trip is showing".
 * ============================================================================
 *
 * THE CLASS THIS EXISTS TO REMOVE
 *
 * `window.lastApiResult` is the app's central in-memory cache of the current
 * trip's API payload. It was read by 32 files and WRITTEN BY SIX, each with its
 * own idea of when it was true:
 *
 *   - DashboardController cached-resume, fresh RPC, post-delete, fresh-trip;
 *   - HydrationService, re-publishing whatever hydration decided to trust;
 *   - DashboardView / ActiveTripView, nulling it on teardown;
 *   - GearPackCore, `if (!window.lastApiResult) window.lastApiResult = {}` —
 *     which is not "publish a result" at all, it is "I need an object".
 *
 * Six writers means no writer can state the invariant, and the readers cannot
 * either: `window.lastApiResult` is typed as "the current result", "null when
 * there is none", and "an empty object I made so I could read a field off it"
 * — often in the same file, ten lines apart. `lastApiResult` was the most-read
 * split global in the tree (32 readers) and among the six with the most writers,
 * which is exactly the shape that let a widget in D106 read a shape it had no
 * contract with.
 *
 * THIS MODULE IS THE OWNER. Three intents, and only three:
 *
 *   set(value)        a result is now current          (was: 6 ad hoc writes)
 *   clear()           there is no result any more      (was: 6 `= null` writes)
 *   ensureObject()    I need an object to read fields  (was: GearPackCore's
 *                     `if (!x) x = {}`, which published a FAKE EMPTY TRIP to
 *                     every other reader as a side effect of a local guard)
 *
 * `ensureObject()` is the one that was quietly harmful: a widget asking "is
 * there a result?" published `{}` for every OTHER reader, so a guard against
 * null could poison the shared record into a truthy-but-empty trip.
 *
 * WHAT IS AND IS NOT SHARED
 *
 * The RECORD is shared. Its SHAPE is not owned here: readers still read
 * `r.totalList`, `r.deployedAt`, `r.dogComing`, `r.missionWindow`, … and this
 * module deliberately does not freeze or type that payload — 32 readers across
 * views, panels, widgets, PDF/print/export and print CSS are the de facto
 * schema, and narrowing it here would be a breaking change disguised as a
 * refactor. What this module owns is the answer to "which result is current",
 * which is the question that actually had six answers.
 *
 * THE LEGACY MIRROR
 *
 * `window.lastApiResult` stays a plain data property, mirrored on every change,
 * because the 32 readers are unchanged by this and must stay that way: most are
 * classic include-pipeline `.html` panels, PDF/print exporters, and test
 * fixtures that assign `sandbox.window.lastApiResult = …` as a setup step. A
 * getter/setter accessor was considered and rejected: it would enforce
 * routing at runtime, but it would also mean a sandbox that assigns the raw
 * property no longer feeds the store, so a test could pass against a mirror
 * the store never published. The mirror is the contract; this module is the
 * only thing that writes it, and `audit:global-ownership` fails if a sixth
 * writer reappears.
 *
 * In-place mutation after publishing is legitimate and supported: the cached
 * resume path publishes `r` and then sets `r.deployedAt`, and the mirror holds
 * the SAME OBJECT REFERENCE, so that still works. Callers that need the write
 * to route through the store use `update(fn)` instead.
 *
 * THE BRIDGE
 *
 * `window.ApiResults` is how the CLASSIC include-pipeline consumers reach this
 * module, exactly as `window.PendingDeletes` / `window.appDataStore` /
 * `window.GearKit` do — `src/stores/lastApiResult.mjs` is inlined into the
 * shell by the include pipeline rather than imported as an ESM module, so the
 * singleton must be reachable as a global. It is recorded in
 * `scripts/window-namespace-repo-baseline.json`. Consumers call it at CALL
 * time, never at include-evaluation time, so the store can be included anywhere
 * before first use without becoming an include-order dependency.
 */

/**
 * Build the store.
 *
 * @param {object}  [options]
 * @param {object}  [options.target] the object that carries the legacy mirror
 *                                  (`window` in the browser; injected in tests).
 *                                  Default: resolved at CALL time, never at
 *                                  module load, because this module is created
 *                                  during include evaluation — before a test or
 *                                  a privacy mode has decided what exists.
 * @param {*}       [options.initial] starting value (default `null`)
 */
export function createLastApiResult(options) {
  const opts = options || {};

  // Declared INSIDE the factory, not at module scope, and that is load-bearing.
  // Each `.mjs` include is inlined into its own classic `<script>`, but separate
  // classic scripts share one global lexical environment — so a top-level
  // `const hasWindow` here is a SyntaxError the moment any other inlined include
  // declares the same name, and the WHOLE block dies with it. It is only ever
  // called from inside the factory, so it never needed the outer scope.
  // See `npm run check:include-names`.
  const hasWindow = () => (typeof window !== 'undefined' ? window : null);

  const resolveTarget = () => {
    if (opts.target) return opts.target;
    const w = hasWindow();
    if (w) return w;
    return null;
  };

  // Used ONLY when there is no target at all (a bare unit test of the factory).
  // In the browser the mirror IS the state — see read().
  let detached = ('initial' in opts) ? opts.initial : null;
  const subscribers = [];

  /**
   * The record lives in the MIRROR, not in a private field.
   *
   * The first version of this module kept a private current-value field and
   * mirrored it onto the property, which is the obvious design and the wrong
   * one here: ~32 readers, plus every test fixture, assign
   * `sandbox.window.lastApiResult` directly, so a private copy DIVERGES from
   * the property the readers actually use. That showed up immediately as 28
   * failures in GearPackWidget.tests.js — the store was authoring a second
   * record the widget never saw.
   *
   * So the mirror is the single source of truth. The store owns every write
   * THROUGH the seam; anything that assigns the raw property is honoured rather
   * than shadowed, because silently ignoring a write that 32 readers can see is
   * strictly worse than accepting one.
   */
  function read() {
    const target = resolveTarget();
    if (!target) return detached;
    try { return target.lastApiResult; } catch (_) { return undefined; }
  }

  /** Publish to the legacy mirror. The ONLY assignment to it in the whole app. */
  function mirror(value) {
    const target = resolveTarget();
    if (!target) { detached = value; return value; }
    try { target.lastApiResult = value; } catch (_) { /* frozen/sealed target */ }
    return value;
  }

  function notify(previous, value) {
    if (!subscribers.length) return;
    for (const fn of subscribers.slice()) {
      try { fn(value, previous); } catch (e) { console.warn('[lastApiResult] subscriber threw', e); }
    }
  }

  /** The current result, or null when there is none. */
  function get() {
    return read();
  }

  /**
   * A result is now current. `undefined` is normalised to `null` so "cleared"
   * has exactly one representation.
   */
  function set(value) {
    const previous = read();
    const next = (value === undefined) ? null : value;
    mirror(next);
    notify(previous, next);
    return next;
  }

  /** There is no result any more. Always `null` — never `undefined`. */
  function clear() {
    return set(null);
  }

  /**
   * "I need an object to read fields off."
   *
   * This REPLACES the local guards that used to publish an empty object into a
   * shared record. It still hands back an object, but it now says what it did:
   * a genuinely empty slot becomes an empty object ONCE, and subscribers can
   * see it. A result that is already current is returned untouched.
   */
  function ensureObject() {
    const current = read();
    if (current && typeof current === 'object') return current;
    return set({});
  }

  /**
   * Mutate the current result through the owner, so the mirror can never drift
   * from what a caller believes it holds. Use when a read-modify-write would
   * otherwise be split across two places.
   */
  function update(mutator) {
    const base = ensureObject();
    const returned = mutator(base);
    // A mutator that RETURNS a replacement (rather than mutating) is honoured:
    // both shapes are in this codebase's habits and neither is a mistake.
    if (returned && typeof returned === 'object' && returned !== base) return set(returned);
    notify(base, base);
    return base;
  }

  /** @returns {function} unsubscribe */
  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    subscribers.push(fn);
    return () => {
      const i = subscribers.indexOf(fn);
      if (i >= 0) subscribers.splice(i, 1);
    };
  }

  return { get, set, clear, ensureObject, update, subscribe, _mirror: mirror };
}

/**
 * The app-wide instance. Its mirror target is resolved lazily at call time.
 *
 * THE LOCAL NAME MUST NOT BE `lastApiResult`, and the reason is the crash it
 * caused rather than a style rule. This module is inlined into a CLASSIC
 * <script> block, and `GlobalCore.html` (included EARLIER, index-shell.html:514)
 * declares the property at column 0:
 *
 *     var lastApiResult = null;   // DECLARATION ONLY, per AGENTS.md §8
 *
 * Two classic scripts share ONE global lexical environment, so a column-0
 * `const lastApiResult` here is a redeclaration of a name that already exists as
 * a global property — and the whole block fails to evaluate. The report was
 * `SyntaxError: redeclaration of non-configurable global property lastApiResult`
 * at line 33186 of the built document: the seam never published, and every
 * consumer resolved `window.ApiResults` to `undefined`.
 *
 * `npm run check:include-names` did not see it, and the reason is written into
 * that gate: it compares classic `.mjs` includes against each other, and the
 * colliding declaration is a `var` in a legacy `.html` include — a documented
 * blind spot that this pair lived in. The export keeps the PUBLIC name every
 * importer already uses; only the local binding is renamed, because only a
 * column-0 binding can collide.
 */
const apiResultsStore = createLastApiResult();

// NO export clause, and that is a measured decision rather than tidiness. The
// build's own `stripEsmKeywords` drops a bare `export { … }`, so the clause
// costs a classic <script> nothing — but at least one SUITE re-implements the
// strip locally, and this one only removes the `export ` PREFIX. So
// `export { apiResultsStore as lastApiResult }` arrived in its sandbox as
// `{ apiResultsStore as lastApiResult };`, which is not valid JavaScript: the
// whole block failed to parse and ActiveTripView.tests.js reported 190 failures
// of `group threw: Unexpected identifier 'as'` — a failure whose only symptom
// names neither the file nor the line, in a suite that had nothing to do with
// this module.
//
// That is the same family as the `export default` hazard below, one keyword
// over, and the lesson is the one AGENTS.md §8 records for this exact module: a
// module inlined into a classic block must survive BOTH strips, and the cheapest
// way to guarantee that is to carry no export clause at all. Nothing imports the
// named export — the sanctioned seams are `window.ApiResults` (the store) and
// `window.lastApiResult` (the mirror), and both are published just below.

// NOTE: deliberately NO `export default`. This module is inlined into a
// CLASSIC <script> block by the include pipeline, and `export default x;` → `default
// x;` is not a statement in any context — the WHOLE enclosing block then fails
// to parse and every symbol it publishes silently disappears (no throw at build
// time; the only symptom is a missing global at runtime). The build's
// stripEsmKeywords handles the form, but AGENTS.md §1.3 says prefer no
// `export default` at all, and one suite's local stripEsm did not — which this
// module hit for real.

// Publish the seam AND seed the mirror, so `window.lastApiResult` exists from
// this point on. The preinit that used to do this by hand lived in
// JournalView.html as `if (typeof window.lastApiResult === 'undefined') …` —
// an evaluation-time READ of a global this module owns, which is precisely the
// include-order coupling `audit:include-order` exists to prevent.
try {
  if (typeof window !== 'undefined') {
    window.ApiResults = apiResultsStore;
    window.lastApiResult = apiResultsStore.get();
  }
} catch (_) { /* non-browser (tests) — importers use the named seam */ }
