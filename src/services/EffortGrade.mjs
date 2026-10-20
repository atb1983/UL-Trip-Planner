/**
 * EffortGrade.mjs — the ONE effort grade for a trip.
 * ==================================================
 *
 * "How hard is this trip?" had six private answers before this module. The
 * audit (2026-09-20) found the same question asked, and answered differently,
 * in every surface that grades a trip:
 *
 *   | reader                      | before                                            |
 *   |-----------------------------|---------------------------------------------------|
 *   | trip designer (`tdIntensityFor` + `ACTIVITY_INTENSITY`) | activity → grade, custom → customIntensity |
 *   | Active Trip hero badge      | `draft.intensity` FIRST, else activity (private copy) |
 *   | Active Trip hydration       | `effortGradeOf(draft)` + the high/veryHigh predicates |
 *   | `active-trip/calculations`  | the same expression again (duplicate module)       |
 *   | `HydrationScenario`         | `draft.intensity` → its own easy/moderate/hard     |
 *   | `HydrationTrackerWidget`    | `draft.intensity \|\| 'mod'` → water/calorie bands |
 *   | `TripTimeAdvisor`           | `state.intensity \|\| 'mod'` + its own custom rule |
 *   | `JournalService`            | `draft.intensity \|\| 'mod'`                       |
 *   | `TripOpportunityEngine`     | `customIntensity \|\| normalizeActivity().intensity` (a substring re-derivation) |
 *   | Conditions card             | `tdIntensityFor(state)` → `WeatherHazards` thresholds (now keyed off high vs veryHigh) |
 *
 * Two consequences followed from that, both user-visible:
 *
 *   1. **The redundant mirror could outvote the activity.** Every writer stores
 *      the grade twice — `activity` (or `customIntensity`) AND a flat
 *      `intensity` mirror. Readers that preferred the mirror kept grading a
 *      trip from a value the user never chose for it. Delete a custom 'high'
 *      activity and the fallback activity (walk) STILL graded High in the hero
 *      badge and watered the trip as high-output, while the Conditions card
 *      graded it Low: one trip, two answers.
 *   2. **Custom activities were graded as their fallback.** A custom activity
 *      is the ONE case where the user picks the grade, and it lives in
 *      `customIntensity`. Readers that consulted only `activity` (or only the
 *      mirror) read a custom 'high' trip as moderate — under-watered, under-
 *      graded, and offered the long-daylight start buffer that a hard effort
 *      should not get.
 *
 * **The rule, in one place:** the ACTIVITY decides when it is known
 * (`walk→low`, `hike→mod`, `cycle→high`, `run→veryHigh`); `custom` is whatever the
 * user chose (`customIntensity`, defaulting to `mod`); and only when there is no
 * activity to ask at all does the stored mirror speak (`intensity`), because
 * then it is the only signal a legacy/bare draft carries. Otherwise the mirror
 * is ignored — deliberately. It stays a written-through copy for consumers that
 * read the field directly; it is never an input.
 *
 * `effortGrade()` never returns '' — every surface gets a level, so two readers
 * can never disagree about the same trip.
 *
 * Consumed two ways, mirroring the GearKit / GearTaxonomy / WeatherHazards
 * precedent: named exports for ESM (`import { effortGrade } from
 * '/js/services/EffortGrade.mjs'`) and `window.EffortGrade` for the include-
 * pipeline surfaces that cannot import (ActiveTripView, active-trip/
 * calculations, TripTimeAdvisor, ActivitiesConfigPanel, DashboardView). The
 * designer's `tdIntensityFor` is a thin delegate onto the same bridge.
 */

// ─── The scale ───────────────────────────────────────────────────────────────

export var EFFORT_LEVELS = ['low', 'mod', 'high', 'veryHigh'];

/* * The level every unknown/absent answer degrades to. */
export var DEFAULT_EFFORT = 'mod';

/**
 * The fourth canonical level: the top tier. In the current release it is the
 * promoted tier — it carries the math the old `high` row used to own (hydration
 * multiplier, weather heat/cold severe adjustment, departure buffer, and the
 * top-effort predicates), while `cycle` moves down onto the vacated `high` row
 * with its own middle-tier math. `run` resolves to `veryHigh`; `cycle` resolves
 * to `high`.
 */
export var VERY_HIGH_EFFORT = 'veryHigh';

/**
 * The ONE activity → grade table. The four built-in activities are the whole
 * vocabulary (`UNIFIED_ACTIVITIES` in src/utils/Config.mjs, whose tooltips
 * already spell these grades out in prose: LOW / MEDIUM / HIGH INTENSITY).
 * `custom` is deliberately absent: its grade is the user's own choice, and it
 * is read from `customIntensity` — never from a lookup.
 *
 * Current contract (user decision): the scale stays
 * `low / mod / high / veryHigh`; `cycle` sits on the vacated middle tier `high`,
 * and `run` is the top tier `veryHigh`. The OLD `high` math was promoted up to
 * `veryHigh`; `high` (cycle) gets its own middle-tier row instead of sharing
 * the top tier with `run`.
 */
export var ACTIVITY_GRADE = {
  walk: 'low',
  hike: 'mod',
  cycle: 'high',
  run: 'veryHigh'
};

/**
 * Canonical grade labels used by the UI layer when it renders a built-in
 * activity's default intensity line. This is NOT the source of math; it is the
 * display contract for the designer's built-in activity rows only.
 *
 * Current contract: the middle tier is `high` (cycle) and the top tier is
 * `veryHigh` (run). The labels stay human-facing and may differ from the math
 * band names in HydrationScenario (hard / veryHard).
 */
var ACTIVITY_GRADE_LABELS = {
  low: 'Low',
  mod: 'Mod',
  high: 'High',
  veryHigh: 'Very high'
};

/**
 * Legacy spellings that predate the low|mod|high scale. Two vocabularies are
 * still in the wild — the older rest/easy/moderate/hard/extreme segmented
 * control, and the HydrationTracker's easy/moderate/hard labels — and they are
 * the same three levels. Absorbed here so the migration is ONE table instead of
 * one per reader (the ActivitiesConfigPanel `<select>` migration and the
 * hydration scenario both used to carry their own copy).
 */
export var GRADE_ALIASES = {
  rest: 'low',
  easy: 'low',
  moderate: 'mod',
  medium: 'mod',
  hard: 'high',
  extreme: 'high',
  // The hydration scenario's own two spellings for the TOP tier: a drafts's
  // `veryHard` is `veryHigh`, and `severe` is that module's legacy alias for the
  // same band (see SCENARIO_ALIASES there). Without these two, a run planned in
  // that vocabulary normalized to '' and fell back to mod.
  veryHard: 'veryHigh',
  severe: 'veryHigh',
  // Already canonical — listed so a lookup can answer for every level.
  low: 'low',
  mod: 'mod',
  high: 'high',
  veryHigh: 'veryHigh'
};

// ─── The resolver ────────────────────────────────────────────────────────────

// The resolver lowercases what it is given, and the table spells the promoted
// tiers in camelCase (`veryHigh`, `veryHard`), so a literal lookup could never
// match them: `normalizeGrade('veryHard')` answered '' and every caller fell
// back to mod. One lowercased index over the same table fixes every key at once
// instead of relying on each new alias being written in one casing.
var _ALIAS_LOOKUP = {};
Object.keys(GRADE_ALIASES).forEach(function (k) { _ALIAS_LOOKUP[k.toLowerCase()] = GRADE_ALIASES[k]; });

/**
 * Normalize ANY stored spelling to a canonical level, or '' when the value
 * carries no grade at all (so a caller can tell "unset" from "low").
 */
export function normalizeGrade(raw) {
  var key = String(raw == null ? '' : raw).toLowerCase().trim();
  if (!key) return '';
  return Object.prototype.hasOwnProperty.call(_ALIAS_LOOKUP, key) ? _ALIAS_LOOKUP[key] : '';
}

/**
 * The grade of a BUILT-IN activity id, or '' when the id is not one of the four
 * (including `custom`, which has no built-in grade by design).
 */
export function activityGrade(activityId) {
  var key = String(activityId == null ? '' : activityId).toLowerCase().trim();
  if (!key) return '';
  return Object.prototype.hasOwnProperty.call(ACTIVITY_GRADE, key) ? ACTIVITY_GRADE[key] : '';
}

/** Field access that tolerates a bare activity id, a string, or nothing. */
function gradeInput(source) {
  if (source == null) return { activity: '', customIntensity: '', intensity: '' };
  if (typeof source === 'string') return { activity: source, customIntensity: '', intensity: '' };
  if (typeof source !== 'object') return { activity: String(source), customIntensity: '', intensity: '' };
  return {
    // A draft may name the activity through any of these; `customActivityName`
    // only ever accompanies `activity: 'custom'`, so it is not consulted here.
    activity: source.activity != null ? source.activity : '',
    customIntensity: source.customIntensity != null ? source.customIntensity : '',
    intensity: source.intensity != null ? source.intensity : ''
  };
}

/**
 * THE resolver. Accepts an activity id ('hike'), a state/draft object
 * ({ activity, customIntensity, intensity }) or nothing. Always returns one of
 * EFFORT_LEVELS — never '' and never undefined.
 */
export function effortGrade(source) {
  var input = gradeInput(source);
  var activity = String(input.activity).toLowerCase().trim();

  // The ONE case the user grades themselves: their choice, defaulting to mod.
  if (activity === 'custom') return normalizeGrade(input.customIntensity) || DEFAULT_EFFORT;

  var builtIn = activityGrade(activity);
  if (builtIn) return builtIn;

  // No activity to ask (a blank/bare/legacy draft): the stored mirror is the
  // only signal there is. With an activity present it is deliberately NOT read.
  return normalizeGrade(input.intensity) || DEFAULT_EFFORT;
}

/**
 * Mid-high output — the predicate for the vacated `high` tier (cycle). This is
 * the middle step above `mod` and below `veryHigh`; it is NOT the top tier.
 */
export function isHighEffort(source) {
  return effortGrade(source) === 'high';
}

/** Top output — the predicate for `veryHigh` (run), the promoted top tier. */
export function isVeryHighEffort(source) {
  return effortGrade(source) === 'veryHigh';
}

/** Low output — the mirror of the high/veryHigh side, for the gentle-side rules. */
export function isLowEffort(source) {
  return effortGrade(source) === 'low';
}

/**
 * The departure buffer after sunrise, in minutes, for a trip of this grade
 * (the designer's When chip and TripTimeAdvisor's advice both state it): a
 * high-effort trip starts AT first light because the effort makes its own heat
 * and the safest window is the cool one, while a walk/hike keeps a full
 * daylight buffer — 15 minutes when the day is hot, so it never starts in the
 * dark. Was two copies (js/views/trip-designer/activity.mjs and
 * src/utils/TripTimeAdvisor.mjs) with the same numbers written twice.
 *
 * Current contract: `veryHigh` (run) is the promoted top tier and starts at
 * first light; `high` (cycle) is the new middle tier and keeps a small hot-day
 * buffer so a hot cycling trip is not forced into a pre-dawn departure.
 */
export function sunriseBufferMinutes(source, options) {
  // Top tier only: a run starts at first light. Everyone else keeps a daylight
  // buffer, and a HOT day shortens it to 15 minutes — the rule this function
  // documents. The previous version asked `isHighEffort && hot`, so a hot hike
  // (mod) and a hot cycle (high, not veryHigh) both kept the full hour.
  if (isVeryHighEffort(source)) return 0;
  return (options && options.hot) ? 15 : 60;
}

// ── Legacy bridge (sanctioned window global) ─────────────────────────────
// No-import surfaces (the ActiveTripView include pipeline, active-trip/
// calculations, TripTimeAdvisor, ActivitiesConfigPanel, DashboardView) cannot
// import ESM; they read the same resolver from this bridge, mirroring the
// GearKit / GearTaxonomy / WeatherHazards precedent. Recorded in
// scripts/window-namespace-repo-baseline.json. Guarded so the module stays
// pure in Node/SSR contexts without a window.
if (typeof window !== 'undefined') {
  window.EffortGrade = {
    EFFORT_LEVELS: EFFORT_LEVELS,
    DEFAULT_EFFORT: DEFAULT_EFFORT,
    ACTIVITY_GRADE: ACTIVITY_GRADE,
    ACTIVITY_GRADE_LABELS: ACTIVITY_GRADE_LABELS,
    GRADE_ALIASES: GRADE_ALIASES,
    normalizeGrade: normalizeGrade,
    activityGrade: activityGrade,
    effortGrade: effortGrade,
    isHighEffort: isHighEffort,
    isVeryHighEffort: isVeryHighEffort,
    isLowEffort: isLowEffort,
    sunriseBufferMinutes: sunriseBufferMinutes,
    ACTIVITY_GRADE_LABELS: ACTIVITY_GRADE_LABELS,
  ACTIVITY_GRADE_LABELS: ACTIVITY_GRADE_LABELS
};
}
