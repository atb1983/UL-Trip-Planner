// js/custom-activity.mjs
// =====================================================================
// The user's ONE custom activity: one store, one writer, one answer.
//
// Before this, one fact lived in THREE stores and was written from THREE
// places, so a save from one surface was invisible to a reader that consulted
// another. Two panels inside the same plugin both announced "saved as a custom
// activity" with no coordination (audit D20):
//
//   writer  src/panels/ActivitiesConfigPanel.mjs   flat customActivityName + customIntensity
//   writer  src/panels/CustomActivityPackPanel.mjs flat customActivityName + customIntensity
//   writer  js/views/trip-designer/activity.mjs     td_custom_activity (JSON)
//
// and seven surfaces read one store or the other. Three of them read BOTH — and two
// of those three read them in OPPOSITE orders (GearOptimizerPanel and GearEditDialog
// preferred the flat key, HistoryPanel preferred the JSON). So a two-store reader was
// self-consistent, which is what hid the drift: every one of them could answer
// plausibly, and which answer they gave depended on the line ordering of a `try`
// block. The panels agreed with each other by accident, because they happened to
// share a store, and disagreed with the designer always.
//
// ── The shape, and why ────────────────────────────────────────────────────────
//
// **One canonical store: the JSON document.** It is the only shape that carries the
// activity's identity AND its intensity together, and it is what the designer
// already read first, so making it canonical inverts nothing.
//
// **The flat pair is a READ SHIM, written only by a one-way migration.** A device
// that predates this module has only the flat pair; the first read migrates it into
// the document and stops carrying two. After the migration the flat keys are never
// written again, so a stale value cannot outlive the answer it used to hold — which is
// the failure that produced the split in the first place (a reader consulting only the
// flat key would keep reporting a name the panels had already replaced).
//
// **The migration is one-way and idempotent.** It runs when the document is ABSENT,
// so a second call is a no-op, and it never overwrites a document that exists. That
// matters because a half-migrated store is a supported state: a device that failed
// between the two writes keeps the flat pair, and the next read completes it.
//
// ── Clearing ──────────────────────────────────────────────────────────────────
//
// `clear()` removes BOTH the document and the flat pair. A clear that only removed
// the document would leave a legacy reader reporting the activity the user had just
// deleted, which is exactly the "the store and the UI disagree" class this module
// exists to end. The flat keys are removed here and nowhere else: no caller writes or
// removes them directly after this lands.
//
// ── The bridge ────────────────────────────────────────────────────────────────
//
// ActivitiesConfigPanel and CustomActivityPackPanel are INLINED includes, and the
// build strips an inlined include's import lines (PR-SEP-91). So this module is
// loaded as a module script by index-shell.html and reached from those two panels
// through a frozen `window.CustomActivity` bridge — the same pattern card-toggle.mjs
// and the other shared modules use. Consumers resolve it AT CALL TIME, because a
// module script and an inlined include have no defined order.
//
// Without the bridge a consumer gets `null` and is expected to say so rather than
// fall back to writing its own key: a missing capability must be visible, because
// the bug this replaces was a capability silently reimplemented.

const DOC_KEY = 'td_custom_activity';
const LEGACY_NAME_KEY = 'customActivityName';
const LEGACY_INTENSITY_KEY = 'customIntensity';

const INTENSITIES = ['low', 'mod', 'high', 'veryHigh'];
const DEFAULT_INTENSITY = 'mod';

// Intensity aliasing belongs to `EffortGrade`, which already owns the table
// (GRADE_ALIASES) and is where AGENTS.md §8 points every reader. CustomActivityPackPanel
// kept a PRIVATE copy — the drift this module exists to end — so this module asks the
// owner rather than growing a third table. A partial boot with no EffortGrade falls
// back to the canonical values only, which is the identity case: a stored 'high' is
// read verbatim rather than re-derived as 'mod'.

function storage() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage;
}

function coerceIntensity(value) {
  var v = String(value == null ? '' : value).trim().toLowerCase();
  if (INTENSITIES.indexOf(v) !== -1) return v;
  var grade = (typeof window !== 'undefined') ? window.EffortGrade : null;
  if (grade && typeof grade.normalizeGrade === 'function') {
    var mapped = grade.normalizeGrade(v);
    if (INTENSITIES.indexOf(mapped) !== -1) return mapped;
  }
  return DEFAULT_INTENSITY;
}

function coerceName(value) {
  return String(value == null ? '' : value).trim();
}

// Parse the canonical document, or null when it is absent or unusable. A document
// that parses to the wrong shape is treated as absent rather than as an empty
// activity, so a corrupt value cannot silently blank the user's activity.
function readDoc(store) {
  var raw;
  try { raw = store.getItem(DOC_KEY); } catch (_) { return null; }
  if (!raw) return null;
  var parsed;
  try { parsed = JSON.parse(raw); } catch (_) { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return { name: coerceName(parsed.name), intensity: coerceIntensity(parsed.intensity) };
}

function readLegacy(store) {
  var name, intensity;
  try {
    name = coerceName(store.getItem(LEGACY_NAME_KEY));
    intensity = store.getItem(LEGACY_INTENSITY_KEY);
  } catch (_) { return null; }
  if (!name) return null;
  return { name: name, intensity: coerceIntensity(intensity) };
}

// Returns whether the document actually landed. The migration needs the answer: it
// may only retire the legacy pair once the replacement is stored, or a full/quota
// refusal would turn a migration into a DATA LOSS.
function writeDoc(store, value) {
  try {
    store.setItem(DOC_KEY, JSON.stringify({ name: value.name, intensity: value.intensity }));
    return true;
  } catch (_) {
    // Storage unavailable — the answer still applies in memory, and the legacy pair
    // is deliberately left in place so the next read can try again.
    return false;
  }
}

function retireLegacy(store) {
  try {
    store.removeItem(LEGACY_NAME_KEY);
    store.removeItem(LEGACY_INTENSITY_KEY);
  } catch (_) { /* storage unavailable */ }
}

/**
 * The user's custom activity, or null when they have none.
 *
 * The document is authoritative. The flat pair is consulted only when the document
 * is absent, and that first read MIGRATES it — see the header for why the
 * migration is one-way.
 *
 * @returns {{name: string, intensity: string}|null}
 */
export function readCustomActivity() {
  var store = storage();
  if (!store) return null;
  var doc = readDoc(store);
  if (doc) return doc.name ? doc : null;
  // A document that EXISTS but carries no name is the CLEARED state, and it
  // deliberately does not fall through to the legacy pair: falling through there
  // would resurrect a name the user deleted from a device whose flat keys were
  // never retired.
  var legacy = readLegacy(store);
  if (!legacy) return null;
  // One-way migration: a device that predates this module keeps its answer and
  // stops carrying two copies of it. The legacy pair is retired only after the
  // replacement is stored, so a refused write leaves the value recoverable.
  if (writeDoc(store, legacy)) retireLegacy(store);
  return legacy;
}

/**
 * Write the activity. THE only writer of this fact in the app.
 *
 * Clearing is `save(null)` rather than a separate `clear()`, so a caller cannot
 * remove the document while leaving the legacy pair behind — the state in which a
 * legacy reader still reports a deleted activity.
 *
 * @param {string|null} name  empty/null clears
 * @param {string} [intensity] low | mod | high | veryHigh; unknown values normalise to mod
 * @returns {{name: string, intensity: string}|null} what is now stored
 */
export function saveCustomActivity(name, intensity) {
  var clean = coerceName(name);
  var store = storage();
  if (!clean) {
    if (store) {
      try {
        store.removeItem(DOC_KEY);
        store.removeItem(LEGACY_NAME_KEY);
        store.removeItem(LEGACY_INTENSITY_KEY);
      } catch (_) { /* storage unavailable */ }
    }
    return null;
  }
  var value = { name: clean, intensity: coerceIntensity(intensity) };
  if (store) {
    // Retire the legacy pair only when the document landed, for the reason in the
    // migration above: a stale legacy value outliving the document is how a reader
    // consulting only the flat key kept reporting a replaced activity — but so is
    // losing the value to a full quota.
    if (writeDoc(store, value)) retireLegacy(store);
  }
  return value;
}

/**
 * True when a custom activity is defined.
 *
 * Delegates to `read()`, so it migrates a legacy-only device on first call exactly
 * as a read does — the migration is idempotent, and a second caller paying for it
 * is not a cost worth a separate code path that could disagree with this one.
 */
export function hasCustomActivity() {
  return !!readCustomActivity();
}

if (typeof window !== 'undefined') {
  window.CustomActivity = Object.freeze({
    DOC_KEY: DOC_KEY,
    LEGACY_NAME_KEY: LEGACY_NAME_KEY,
    LEGACY_INTENSITY_KEY: LEGACY_INTENSITY_KEY,
    INTENSITIES: Object.freeze(INTENSITIES.slice()),
    DEFAULT_INTENSITY: DEFAULT_INTENSITY,
    read: readCustomActivity,
    save: saveCustomActivity,
    has: hasCustomActivity,
  });
}
