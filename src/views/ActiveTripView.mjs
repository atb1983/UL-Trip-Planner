/**
 * ActiveTripView.mjs — P4.1 PR-N + P4.2 PR-N — Active Trip Workspace orchestrator.
 * =================================================================================
 *
 * The "deployed" shell-mode view. Mounts when `globalShellMode` flips
 * to `'deployed'` (TripDesignerView's CREATE TRIP handler fires this
 * transition). The view:
 *
 *   P4.1: Writes the trip-card header chrome + persistent journal sidebar
 *     into the canvas + InspectorSlot respectively.
 *   P4.2: Adds 6 expandable briefing cards (Weather · Lunar · Advisory ·
 *     Sky · Trends · Pitches) into the briefing-grid. Cards have a single
 *     delegated click + keydown handler at the grid root, with aria-expanded
 *     toggling + a localStorage-persisted expanded-state set so reloads
 *     keep the user's last toggle choices. Real-data wiring (Weather via
 *     WeatherService, Lunar via AstroEvaluator, Sky via AstroEventsService)
 *     is the P4.3 follow-up — cards ship with mock-deterministic values
 *     so tests are stable.
 *
 * Single-slot contract — DOES NOT touch `globalShellRegistry` (mirrors
 * the P4.1 decision: we ALWAYS overwrite the canvas because TripDesigner
 * just lost its role when the user clicked CREATE TRIP).
 *
 * Conventions:
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - All TEMPLATE constants prefixed `AT_` (Active Trip) per the
 *     P3.4 minifier-collision lesson.
 *
 * Tests: src/views/ActiveTripView.tests.js (SimpleTester pattern).
 */

// ─── Template constants ─────────────────────────────────────────────────────

var AT_DRAFT_KEY = 'td_shell_designer_draft';
var AT_JOURNAL_KEY = 'td_active_trip_journal';
// Quick-add notes live in their OWN key. They used to share AT_JOURNAL_KEY
// with the structured JournalService object ({version, days, ...}) — two
// incompatible shapes on one key meant writing quick notes destroyed the
// user's journal days and vice versa (data loss). The shared key now
// belongs exclusively to the structured journal; atReadJournalNotes
// migrates any legacy array found there to this key on first read.
var AT_JOURNAL_NOTES_KEY = 'td_active_trip_journal_notes';
var AT_CONFIRM_STATE_KEY = 'td_active_trip_confirm_state';
// Persisted "LOG MY TRIP" flag: a live trip whose Trail & Depart step has
// been marked done (user tapped LOG MY TRIP) resumes on the JOURNAL step
// after a reload instead of reverting to the Trail step. Mirrors the
// session var tdTrailLaunched; cleared by the same flows that clear it.
var AT_TRAIL_LAUNCHED_KEY = 'td_trail_launched';
// Canonical set of persisted keys that constitute an in-flight (or
// completed-but-unarchived) trip. Every flow that ends a trip — finish,
// discard, or a fresh-trip reset from the dashboard — removes EXACTLY this
// set (plus the journal archive below), so no stale trip state can leak
// into the next trip (ghost-resume / previous-trip-data bug).
// NOTE: the archived-history keys (`mission_history_logs` /
// `trip_dialed_pastLogs_cache`) are deliberately NOT in this list — they
// hold completed-trip history and must survive a trip teardown.
var AT_ACTIVE_TRIP_KEYS = [
  AT_DRAFT_KEY,              // shell designer draft (TripDesignerView / ActiveTripView)
  AT_CONFIRM_STATE_KEY,      // confirmation state machine (weather/gear/tripState)
  AT_JOURNAL_KEY,            // active-trip journal notes
  'is_mission_locked',       // legacy mission lock flags (GlobalCore/JournalView)
  'is_mission_completed',
  'mission_deployed_at',
  'mission_completed_at',
  'lastApiResult',           // legacy trip cache (HydrationService boot source)
  'journal_draft',
  'journal_mode',
  'last_active_tab',
  'td_rail_active',
  'gear_checklist_state',
  'td_gear_checklist',        // packed-item checklist — cleared at teardown so
                              // a new trip must be packed again (user request)
  'td_gear_used_state',       // packed-item used/unused audit state
  'td_gear_worn_state',       // worn-vs-carried split — PER-TRIP (user decision
                              // 2026-09-29): the split feeds the BPW/worn-weight
                              // maths, so a new trip must not inherit the last
                              // one's marked-worn rows. Also cleared for the
                              // designer's fresh-trip path by clearTripScoped().
  'td_camp_checklist',        // end-of-day camp setup ticks (js/camp-checklist.mjs)
                              // — cleared for the same reason as the pack
                              // checklist: a new trip starts with an unticked
                              // camp routine, not the finished trip's ticks
  AT_JOURNAL_NOTES_KEY,       // quick-add notes (split from the structured
                              // journal key — see AT_JOURNAL_NOTES_KEY docs)
  'td_active_trip_dead_weight_audit',
  'td_trip_review_snapshot',  // the finished trip's review record (gear rows +
                              // HNP plan/consumption) — see
                              // atBuildTripReviewSnapshot. Written AFTER this
                              // teardown at finish (same ordering as the
                              // dead-weight audit), and listed here so a
                              // DISCARD cannot leave a stale record behind.
  'active_mission_photo_url',
  'dest_location_coords',
  'dest_location_name',
  AT_TRAIL_LAUNCHED_KEY,       // LOG MY TRIP flag (persisted trail-launched)
  'td_hnp_consumption_state', // what was eaten/drunk — PER-TRIP (user request:
                              // "today's consumption should be reset if we create
                              // a new trip. it is trip related"). The document is
                              // day-keyed, but every day in it belongs to the
                              // trip that was being lived, so a new trip starts
                              // with nothing logged.
];
// Canonical overview-section collapse persistence (mirrors the dashboard's
// td_dw_section_collapse). {focus, secondary} booleans; applied + wired by
// atWireOverviewToggles on every deployed-mode mount.
var AT_OV_COLLAPSE_KEY = 'td_at_ov_section_collapse';
// Gear Pack Companion side-card collapse persistence (user request):
// {category, hydration} booleans for the Category Distribution + Hydration
// & Nutrition Planner cards; applied + wired by atWireSideCardCollapse.
var AT_SIDE_GEAR_COLLAPSE_KEY = 'td_at_side_gear_collapse';
// Pre-departure checks cluster persistence (user request): {expanded} boolean
// for the footer's optional-review list (#at-predep-checks-panel). An ABSENT
// record means "first visit", which mounts the list EXPANDED — the checks are
// for reading before departure, and a chip nobody has opened yet should not be
// hiding them. Every later visit restores the user's own choice. Applied and
// written by atPredepChecksSetOpen; owner of this key is this module alone.
var AT_PREDEP_CHECKS_KEY = 'td_at_predep_checks';
// Whether the cluster was on screen at the previous hydration pass, so the
// persisted expansion is applied on the hidden→shown transition instead of on
// every repaint (a repaint must never reopen a list the user just closed).
var atPredepChecksShown = false;

// ── AT-31/32: Confirmation state machine ─────────────────────────────
// Persisted in localStorage under AT_CONFIRM_STATE_KEY.
// { weatherConfirmed: bool, packedComplete: bool, mealsConfirmedCount: number,
//   tripState: 'pre-deploy'|'active'|'complete' }
var tdTripConfirmState = null;

// Widget profile applied to the AT canvas (at-pre-deploy / at-active /
// at-complete). mountProfile clears any slot whose widget is missing from
// the profile, so when the trip state changes MID-SESSION (START TRIP:
// pre-deploy → active) the new profile's widgets (Today, Timer, …) were
// never mounted — their slots were cleared at mount time. Track the last
// applied profile here so globalUpdateTripUI can re-run mountProfile on a
// state change without a canvas re-mount (user report: Today's plan +
// timer widgets only appeared after restarting the app).
var _atAppliedWidgetProfile = null;

// Shared weather-advisory thresholds so the score + hero chips never drift.
// atDeriveAdvisories is intentionally separate (season/crew/intensity narrative).
var WX_THRESH = {
  WIND: 30,
  RAIN: 30,
  COLD: 2,
  UV: 8
};

// Precipitation AMOUNT thresholds — deliberately a separate table from the
// probability one above. "60% chance of rain" and "12 mm of rain" are
// different hazards: a 20% chance of 15 mm soaks a trip that a 90% chance of
// 0.3 mm never will. `rain` keeps driving the probability penalty; these drive
// the amount penalty, the heavy-rain/snow advisories and the hero chips.
// MM per 3h block (the WeatherSlot contract's unit); SNOW_MM is lower because
// the same millimetres of snow mean more on the ground and underfoot.
var PRECIP_THRESH = { MM: 5, SNOW_MM: 2 };
// The amount penalty is `mm / 2`, capped, and the probability + amount pair is
// bounded as ONE rain-related deduction so a soaking day can never be charged
// twice for the same cloud (probability >= 30% AND 12 mm).
var PRECIP_PENALTY_CAP = 12;
var PRECIP_RAIN_CAP = 20;
// Visibility below this many metres is fog: the horizon is gone, navigation
// slows down, and the route needs a fallback plan. OWM states metres.
var FOG_THRESH = { M: 1000 };
// Gusts are the hazard, not the mean wind: an exposed ridge with 35 km/h mean
// and 70 km/h gusts is a 70 km/h problem. The score prefers the gust whenever
// it exceeds the sustained speed, and the hero chip names it.

// ── Route pacing feasibility (distance ÷ trip-days vs activity capacity) ──
// The Trip Score's Route category is derived from the draft's planned
// distance + duration against a per-activity daily capacity (MODERATE
// intensity). Intensity scales capacity (low = gentler days, high = bigger
// days). Missing distance OR duration ⇒ the route cannot be paced — no
// deduction is emitted and the UI shows the Route row as n/a instead of a
// fabricated 100/100.
var ROUTE_CAPACITY_KM_DAY = { walk: 15, hike: 18, run: 30, cycle: 60, custom: 15 };
// Activity → ORS transport profile. Mirrors RouteUiHelpers.ACTIVITY_TRANSPORT
// (the canonical mapping) and covers BOTH vocabularies: saved routes carry the
// route ids (hiking/walking/running/cycling) while the designer draft carries
// the designer ids (walk/hike/cycle / run). See atTransportForActivity.
var AT_ACTIVITY_TRANSPORT = {
  hiking: 'walk', walking: 'walk', running: 'walk', cycling: 'cycle',
  hike: 'walk', walk: 'walk', run: 'walk', cycle: 'cycle'
};
var ROUTE_INTENSITY_MULT  = { low: 0.7, mod: 1, high: 1.3 };
var ROUTE_PENALTY_FACTOR  = 15;   // score points per +100% over capacity
var ROUTE_PENALTY_CAP     = 30;   // max route-pacing deduction

// ── Safety: dark-hours + overnight scoring ─────────────────────────────
// The Safety category is real darkness math (user request): a trip that
// starts in deep night / pre-dawn, or at dusk/dawn, carries a visibility
// penalty; multi-day trips add overnight exposure. Without a start time
// the darkness cannot be scored — callers display the Safety row as n/a
// (canScore:false) instead of a fabricated 100/100.
var SAFETY_DEEP_NIGHT_PENALTY = 15; // 22:00–06:00 start
var SAFETY_DUSK_DAWN_PENALTY  = 8;  // 20:00–22:00 / 06:00–07:00 start
var SAFETY_OVERNIGHT_PENALTY  = 5;  // multi-day exposure
var SAFETY_NO_HEADLAMP_PENALTY = 10; // darkness + no packed lighting (gearManager-owned)
var SAFETY_PENALTY_CAP        = 30;

// True when the packed gear list contains a lighting source (headlamp /
// flashlight / lantern / torch) — mirrors GearPackCore's LAYERS.light
// keywords. Gear-manager gate: with the plugin disabled the pack cannot be
// inspected, so this returns null ("unknown") and callers skip the penalty
// rather than fabricate one.
function atHeadlampStatus() {
  try {
    if (typeof window === 'undefined' || !atIsPluginEnabled('gearManager')) return null;
    if (!window.appDataStore || typeof window.appDataStore.getGearList !== 'function') return null;
    var g = window.appDataStore.getGearList();
    if (!Array.isArray(g)) return null;
    for (var gi = 0; gi < g.length; gi++) {
      if (/headlamp|flashlight|lamp|lantern|torch/i.test(String((g[gi] && g[gi].name) || ''))) return true;
    }
    return false;
  } catch (_) { return null; }
}

// Single source of truth for the Safety (night) deduction — shared by
// atComputeTripScore, atHydrateScoreCard and the full panel.
function atComputeSafetyPenalty(draft) {
  try {
    draft = draft || {};
    var startHour = null;
    if (draft.startDate) {
      // Date-only start ("2026-08-23", no time part) carries NO start
      // TIME — midnight must not be assumed, or every date-only trip
      // would be fabricated as a deep-night start (bug 2026-08). Same
      // honest rule as a missing startDate: darkness unscorable.
      var _sdRaw = String(draft.startDate);
      if (!/\d{4}-\d{2}-\d{2}[T ]/.test(_sdRaw)) return { canScore: false, val: 0, why: '' };
      var d = new Date(draft.startDate);
      if (!isNaN(d.getTime())) startHour = d.getHours();
    }
    if (startHour == null) return { canScore: false, val: 0, why: '' };
    var val = 0;
    var why = '';
    var hh = startHour;
    if (hh >= 22 || hh < 6) {
      val += SAFETY_DEEP_NIGHT_PENALTY;
      why = 'Start at ' + hh + ':00 — deep-night/pre-dawn visibility −' + SAFETY_DEEP_NIGHT_PENALTY;
    } else if (hh >= 20 || hh < 7) {
      val += SAFETY_DUSK_DAWN_PENALTY;
      why = 'Start at ' + hh + ':00 — dusk/dawn visibility −' + SAFETY_DUSK_DAWN_PENALTY;
    }
    var days = Number(draft.durationDays);
    if (isFinite(days) && days >= 2) {
      val += SAFETY_OVERNIGHT_PENALTY;
      why += (why ? ' · ' : '') + 'Overnight trip — hours of darkness −' + SAFETY_OVERNIGHT_PENALTY;
    }
    return { canScore: true, val: Math.min(SAFETY_PENALTY_CAP, val), why: why };
  } catch (_) { return { canScore: false, val: 0, why: '' }; }
}

// ── Hydration: heat × effort demand scoring ────────────────────────────
// The Hydration category is real water-demand math: hot conditions raise
// fluid loss, high-output activities (cycle / high intensity); very-high-output activities (run / veryHigh intensity)/high intensity) escalate; very-high-output (run/veryHigh) escalates further via its own path
// it, and overnight trips add water-logistics load. Without weather temp
// the demand cannot be scored — callers display the Hydration row as n/a
// instead of a fabricated 100/100.
// Penalty tiers map to the nutrition engine's envMult escalation (28°C →
// 1.3, 35°C → 1.5). 25°C is deliberately excluded: that tier is only a
// 1.1 mild bump — not a hydration-risk boundary.
var HYDRATION_HEAT_TIERS       = [ [35, 8], [28, 5] ]; // bases → heat penalty
var HYDRATION_HIGH_OUTPUT_MULT = 1.25;                          // cycle / run / high intensity
var HYDRATION_OVERNIGHT_EXTRA  = 2;                             // multi-day logistics
var HYDRATION_PENALTY_CAP      = 15;

// Water-carry vs demand: when the draft carries a hydrationTarget (L/day)
// we estimate the day's required litres (activity base × heat × effort) and
// penalize a target that falls >10% short — "planned 2 L/day < 4.6 L/day".
var HYDRATION_BASE_L_PER_DAY = { walk: 3, hike: 3.5, run: 5, cycle: 5, custom: 3 };
var HYDRATION_TEMP_L_MULT    = [ [35, 1.5], [28, 1.3], [25, 1.1] ]; // mirrors nutrition envMult
var HYDRATION_INT_L_MULT     = { low: 0.8, mod: 1, high: 1.2 };     // mirrors nutrition intensity
var HYDRATION_CARRY_PEN_CAP  = 10;                                 // max shortfall add-on

function _hydrationRequiredLPerDay(draft, temp) {
  var act = String(draft.activity || 'hike').toLowerCase();
  var base = HYDRATION_BASE_L_PER_DAY[act] || HYDRATION_BASE_L_PER_DAY.hike;
  var mult = 1;
  for (var tmi = 0; tmi < HYDRATION_TEMP_L_MULT.length; tmi++) {
    if (temp >= HYDRATION_TEMP_L_MULT[tmi][0]) { mult = HYDRATION_TEMP_L_MULT[tmi][1]; break; }
  }
  // The effort multiplier follows the trip's GRADE, not the stored mirror: a
  // custom 'high' activity that never wrote the mirror used to land on `mod`
  // here (under-watering the trip) while the badge beside it said High.
  mult *= (HYDRATION_INT_L_MULT[effortGradeOf(draft)] || HYDRATION_INT_L_MULT.mod);
  return Math.round(base * mult * 10) / 10;
}

// Single source of truth for the Hydration (heat/effort) deduction —
// shared by atComputeTripScore, atHydrateScoreCard and the full panel.
function atComputeHydrationPenalty(draft, wData) {
  try {
    draft = draft || {};
    // Whole-trip: use the WARMEST day's temp WITHIN the trip range so a
    // hot day later in the window drives the demand, not just today's
    // conditions (heat, not the worst-weather day, raises fluid loss).
    var temp = atWarmestWeatherTemp(wData, draft);
    if (temp == null) return { canScore: false, val: 0, why: '' };
    var base = 0;
    for (var hzi = 0; hzi < HYDRATION_HEAT_TIERS.length; hzi++) {
      if (temp >= HYDRATION_HEAT_TIERS[hzi][0]) { base = HYDRATION_HEAT_TIERS[hzi][1]; break; }
    }
    // High-output is the shared predicate — the same one the score's heat/cold
    // ladders use — so the demand line and the badge cannot contradict.
    var highOutput = isHighEffortTrip(draft);
    var val = Math.round(base * (highOutput ? HYDRATION_HIGH_OUTPUT_MULT : 1));
    var why = '';
    if (val > 0) {
      why = 'Heat ' + Math.round(temp) + '\u00B0C raises fluid demand \u2212' + val + (highOutput ? ' (high-output activity \u00D71.25)' : '');
    }
    // Carry-vs-required: a planned target that falls >10% short of the
    // day's requirement adds to the demand penalty (user request 2026-08).
    var target = Number(draft.hydrationTarget);
    if (isFinite(target) && target > 0) {
      var required = _hydrationRequiredLPerDay(draft, temp);
      var shortRatio = Math.max(0, 1 - (target / required));
      if (shortRatio > 0.1) {
        var carryPen = Math.min(HYDRATION_CARRY_PEN_CAP, Math.round(shortRatio * 10));
        val += carryPen;
        why += (why ? ' \u00B7 ' : '') + 'Planned ' + target + ' L/day < required ' + required + ' L/day \u2212' + carryPen;
      }
    }
    var days = Number(draft.durationDays);
    if (isFinite(days) && days >= 2) {
      val += HYDRATION_OVERNIGHT_EXTRA;
      why += (why ? ' \u00B7 ' : '') + 'Overnight water logistics \u2212' + HYDRATION_OVERNIGHT_EXTRA;
    }
    return { canScore: true, val: Math.min(HYDRATION_PENALTY_CAP, val), why: why };
  } catch (_) { return { canScore: false, val: 0, why: '' }; }
}

// Single source of truth for the Route pacing deduction — shared by
// atComputeTripScore (canonical), atHydrateScoreCard (hero mirror) and any
// surface that must display the Route readiness. Returns 0 when the route
// cannot be scored (missing distance/duration) or when it fits.
//
// THE DIVISOR IS TRIP-DAYS, NOT THE RAW `durationDays`. `durationDays` is
// stored as a FRACTION of a day (the designer's own default is 0.1, and a
// 2–3 h walk is 0.1–0.125), so dividing a day's distance by it produced a
// per-hour rate wearing a per-day label. User report: a 10 km / 2–3 h walk
// scored "10 km over 0.1 day = 100.0 km/day — walk capacity ~11 km/day −30",
// i.e. a comfortable day trip took the maximum route penalty for being short.
// Capacity here is km PER DAY, so the divisor is the number of walking days
// the trip occupies, and a sub-day trip occupies exactly one of them.
function atRoutePacingDays(draft) {
  var days = Number(draft && draft.durationDays);
  if (!isFinite(days) || days <= 0) return 0;
  return Math.max(1, days);
}

function atComputeRoutePenalty(draft) {
  try {
    draft = draft || {};
    var dist = Number(draft.distance);
    var days = atRoutePacingDays(draft);
    if (!isFinite(dist) || dist <= 0 || !days) return 0;
    var act = String(draft.activity || 'hike').toLowerCase();
    var cap = ROUTE_CAPACITY_KM_DAY[act] || ROUTE_CAPACITY_KM_DAY.hike;
    // Pacing capacity scales with the trip's GRADE (see effortGradeOf) — the
    // stored mirror used to decide how far a day could go.
    var mult = ROUTE_INTENSITY_MULT[effortGradeOf(draft)] || ROUTE_INTENSITY_MULT.mod;
    var capacity = cap * mult;
    var needed = dist / days;
    if (needed <= capacity) return 0;
    var over = (needed - capacity) / capacity;
    return Math.min(ROUTE_PENALTY_CAP, Math.round(over * ROUTE_PENALTY_FACTOR));
  } catch (_) { return 0; }
}

// ── Seasonal hazards: tick / hunting season scoring ─────────────────────
// Mirrors the Insights panel's date-based MED advisories (the 🕷️ Tick
// season / 🏹 Hunting season rows): tick season runs Mar–Oct when the live
// temp is unknown or above 4°C; hunting season runs Oct–Feb for Spain
// trips. These are med-level environmental risks, so each active hazard
// deducts like the other score rows (user request: “med warnings should
// apply a penalty”). The score is anchored to the TRIP's own startDate (a
// December trip is not tick season even if today is June) — without a
// valid start date the hazard cannot be attributed to the trip, so no
// row is emitted (same honest “unscorable” pattern as Safety). `now` is
// an optional explicit date for tests/direct callers.
var SEASON_TICK_PENALTY  = 5; // Mar–Oct, temp unknown or > 4°C
var SEASON_HUNT_PENALTY  = 5; // Spain, Oct–Feb
var SEASON_PENALTY_CAP   = 10;

function atComputeSeasonPenalty(draft, wData, now) {
  try {
    draft = draft || {};
    // Trip startDate is authoritative; `now` is an injectable fallback.
    // Neither present ⇒ the trip window is unknown ⇒ no hazard rows.
    var ref = null;
    if (draft.startDate) {
      var sd = new Date(draft.startDate);
      if (!isNaN(sd.getTime())) ref = sd;
    }
    if (ref == null && now != null) {
      var n = now instanceof Date ? now : new Date(now);
      if (!isNaN(n.getTime())) ref = n;
    }
    if (ref == null) return { canScore: true, val: 0, hazards: [] };
    var month = ref.getMonth(); // 0–11
    // Whole-trip: the tick gate uses the WARMEST day's temp within the
    // trip's own range — a hot day in the window keeps tick season active
    // even if today is cold.
    var temp = atWarmestWeatherTemp(wData, draft);
    var hazards = [];
    // Tick season (Mar–Oct, temp unknown or > 4°C) — mirrors the Insights
    // advisory so the med warning and the penalty can never disagree.
    if (month >= 2 && month <= 9 && (temp == null || temp > 4)) {
      hazards.push({
        icon: '🕷️',
        label: 'Tick season',
        val: SEASON_TICK_PENALTY,
        why: 'Tick season active (Mar–Oct' + (temp == null ? ')' : ', ' + Math.round(temp) + '°C)') + ' — body checks & Permethrin treatment advised −' + SEASON_TICK_PENALTY
      });
    }
    // Hunting season Spain (Oct–Feb) — mirrors the Insights advisory.
    var isSpain = (draft.origin || '').toLowerCase().indexOf('spain') !== -1 ||
                  (draft.country || '').toUpperCase() === 'ES';
    if (isSpain && (month >= 9 || month <= 1)) {
      hazards.push({
        icon: '🏹',
        label: 'Hunting season',
        val: SEASON_HUNT_PENALTY,
        why: 'Hunting season active (Spain, Oct–Feb) — stay on marked paths and wear bright colors −' + SEASON_HUNT_PENALTY
      });
    }
    return { canScore: true, val: Math.min(SEASON_PENALTY_CAP, hazards.reduce(function (a, h) { return a + h.val; }, 0)), hazards: hazards };
  } catch (_) { return { canScore: true, val: 0, hazards: [] }; }
}

// ── Whole-trip weather aggregation (REAL worst day, trip-window scoped) ─
// The Trip Score covers the WHOLE trip (user request: multi-day trips must
// score the overall window, not just today) — but ONLY the trip's own
// range: the days BETWEEN draft.startDate and startDate + durationDays.
// Forecast days before the start or after the end are ignored (user
// request: same range as Trip Insights & Warnings). The payload's `days`
// array (peak/cold/start slots per day) is reduced to the trip window and
// then to the SINGLE worst day — the day whose own slots produce the
// highest total penalty using the same thresholds as the canonical score —
// returned as `current`. This is deliberately NOT a "worst-per-hazard"
// fold: combining day 1's wind, day 2's rain and day 3's cold would
// fabricate a day that never existed and over-penalize (user report:
// Wind -73 · Rain -20 · Temp -20 all on one 0/100 row). Payloads that
// cannot be windowed (missing `dt`, missing trip start) fall back to the
// full range so nothing silently disappears.
function atIsOvernightPlan(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (draft.durationSource === 'overnight'
      || draft.tripType === 'overnight'
      || draft.duration === 'overnight'
      || draft.isOvernight || draft.stayOvernight) {
    return true;
  }
  var days = draft.durationDays;
  if (typeof days !== 'number' || !isFinite(days) || days <= 0 || days >= 1) return false;
  if (!draft.startDate) return false;
  var start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return false;
  var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
  var sameDay = end.getFullYear() === start.getFullYear()
    && end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
  return !sameDay && end.getHours() >= 4 && end.getHours() < 12;
}

function atTripWindowDays(days, draft) {
  try {
    if (!Array.isArray(days) || !days.length) return days;
    draft = draft || {};
    var start = new Date(draft.startDate);
    if (isNaN(start.getTime())) return days; // no trip start → full range
    var duration = Math.max(1, Math.round(Number(draft.durationDays)) || 1);
    if (atIsOvernightPlan(draft)) duration = 2;
    // Trip days are CALENDAR days: align to local midnight of the start
    // date so a 10:00 start still includes its own calendar day, and the
    // window is exactly [startDay, startDay + duration).
    var dayStart = new Date(start.getTime());
    dayStart.setHours(0, 0, 0, 0);
    var startMs = dayStart.getTime();
    var endMs = startMs + duration * 86400000;
    var out = [];
    for (var i = 0; i < days.length; i++) {
      var d = days[i];
      if (!d || typeof d.dt !== 'number') return days; // unwindowable payload → full range
      var ms = d.dt * 1000;
      if (ms >= startMs && ms < endMs) out.push(d);
    }
    // Honest out-of-range behavior (user request: score ONLY the trip's
    // range): when the draft HAS a start date but NO forecast day falls
    // inside the window (trip beyond the forecast horizon, or fully in
    // the past), return an EMPTY window — the callers must NOT fall back
    // to pre-/post-trip days, or today's weather would masquerade as the
    // trip's weather.
    return out;
  } catch (_) { return days; }
}

// Human trip-window label for the score/insights badges — e.g. a 3-day trip
// starting Aug 23 reads "Aug 23 06:00 – Aug 25 18:00". Single-day trips read "Aug 23 06:00 – 18:00".
// Returns null when the draft has no usable start date (badge stays hidden).
function atTripRangeLabel(draft) {
  try {
    draft = draft || {};
    var start = new Date(draft.startDate);
    if (isNaN(start.getTime())) return null;
    var durDays = Number(draft.durationDays);
    var wholeDays = Math.max(1, Math.round(durDays) || 1);
    // Sub-day trips (Quick Trip · 2h, durationDays < 1): the end is
    // start + duration, NOT a hardcoded "end of day" — otherwise a
    // 20:23 start would read "Aug 24 20:23 – 18:00" with the end BEFORE
    // the start (user report). The fractional end is computed on the
    // clock; the date part uses the same DST-safe calendar math below.
    var fracDays = (isFinite(durDays) && durDays > 0 && durDays < 1) ? durDays : 0;
    var end;
    if (fracDays) {
      end = new Date(start.getTime() + fracDays * 86400000);
    } else {
      // Local-calendar end date: add whole days via setDate (DST-safe — a
      // 23:00 start crossing a spring-forward must still land on the right
      // calendar day, not drift an hour off 86400000 arithmetic).
      end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (wholeDays - 1));
      // End time defaults to 18:00 (end of day) rather than copying start
      // time — avoids "Aug 24 08:00 – 08:00" and matches the documented
      // example (whole-day trips end at end-of-day).
      end.setHours(18, 0, 0, 0);
    }
    var fmt = function (d) {
      return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()] + ' ' + d.getDate();
    };
    var fmtTime = function (d) {
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };
    var nowYear = new Date().getFullYear();
    var withYear = start.getFullYear() !== nowYear;
    var startTimeStr = fmtTime(start);
    var endTimeStr = fmtTime(end);
    var label = fmt(start) + (withYear ? ' ' + start.getFullYear() : '');
    var sameDay = end.getFullYear() === start.getFullYear() &&
      end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
    if (sameDay) {
      // Same calendar day: "Aug 24 20:23 – 22:23" (sub-day trips land
      // here too — the end time now reflects the real duration, not 18:00).
      label += ' ' + startTimeStr + ' – ' + endTimeStr;
    } else {
      // Multi-day: "Aug 23 06:00 – Aug 25 18:00"
      label += ' ' + startTimeStr + ' – ' + fmt(end);
      if (end.getFullYear() !== start.getFullYear()) label += ' ' + end.getFullYear();
      label += ' ' + endTimeStr;
    }
    return label;
  } catch (_) { return null; }
}

/**
 * The trip weather ENVELOPE's route-wide band, in the shape the hazard
 * surfaces need: { lo, hi, wind, rain, precipMm }, all null when nothing is
 * stated. `rain` is a probability; `precipMm` is the amount (mm per 3h block),
 * which is why they travel as two fields rather than one.
 *
 * `actionable` is the only half that may choose gear AND the only half that may
 * charge a score: the envelope's top-level wind/rain deliberately include the
 * 'watch' far days, which stay visible as advisories precisely because they are
 * too far out to pack for. Reading those here would put back the far-day storm
 * the lead-time cap exists to exclude.
 *
 * `uvi` is deliberately absent: the aggregate folds wind, rain and humidity out
 * of each day row, so the envelope states no UV index. Absent rather than
 * inferred from cloud cover or temperature — "null means stated nothing" is the
 * same rule the gear pack applies to its own UV.
 */
function atEnvelopeRouteBand() {
  var out = { lo: null, hi: null, wind: null, rain: null, precipMm: null };
  try {
    if (typeof window === 'undefined') return out;
    var env = window.__tdTripEnvelope;
    if (!env || typeof env !== 'object') return out;
    var a = env.actionable;
    if (!a || typeof a !== 'object') return out;
    if (typeof a.lo === 'number' && isFinite(a.lo)) out.lo = a.lo;
    if (typeof a.hi === 'number' && isFinite(a.hi)) out.hi = a.hi;
    if (typeof a.wind === 'number' && isFinite(a.wind)) out.wind = a.wind;
    if (typeof a.rain === 'number' && isFinite(a.rain)) out.rain = a.rain;
    // The route's worst precipitation AMOUNT (`actionable.precipMm`, added to
    // the envelope alongside the probability band) — the third hazard the
    // gear checklist and the score widen on. Absent on envelopes published
    // before this field existed, which simply leaves the band as it was.
    if (typeof a.precipMm === 'number' && isFinite(a.precipMm)) out.precipMm = a.precipMm;
    return out;
  } catch (_) { return out; }
}

function atAggregateWeather(wData, draft) {
  try {
    if (!wData || !wData.current) return wData;
    if (!Array.isArray(wData.days) || wData.days.length === 0) return wData;
    var days = atTripWindowDays(wData.days, draft);
    // Out-of-range trip (user request: score ONLY the trip's range): the
    // draft HAS a start date but no forecast day falls inside the window.
    // Returning the raw payload would let TODAY's weather stand in for the
    // trip's — instead surface an explicit no-weather payload so callers
    // fall back honestly (heuristic score / n/a rows / no weather advisories).
    if (days.length === 0 && draft && draft.startDate) {
      return { current: null, days: [], dayCount: 0, outOfRange: true };
    }
    var _whB = (typeof window !== 'undefined') ? window.WeatherHazards : null;
    var _tripWin = (_whB && typeof _whB.tripWindowFromDraft === 'function') ? _whB.tripWindowFromDraft(draft) : null;
    var best = null;
    var bestTotal = -1;
    for (var di = 0; di < days.length; di++) {
      var d = days[di];
      if (!d || typeof d !== 'object') continue;
      // Collapse THIS day's slots (start/peak/cold) — within-day maxes are
      // fine: they describe the same 24h window.
      var maxTemp = -Infinity, minFeel = Infinity, maxWind = -Infinity, maxRain = -Infinity, maxUvi = -Infinity;
      // Amount + visibility, tracked alongside the probability: this is the
      // aggregate the score, the hero chips and the advisories read, so the
      // "how heavy" half has to survive the collapse to ONE current slot.
      // null (not 0) means no slot stated a value — the same rule as `uvi`.
      var maxPrecipMm = null, maxSnowMm = null, minVisibility = null;
      function consider(slot) {
        if (!slot || typeof slot !== 'object') return;
        var t = Number(slot.temp); if (isFinite(t) && t > maxTemp) maxTemp = t;
        var f = Number(window.parseFeel(slot.feel, slot.temp));
        if (isFinite(f) && f < minFeel) minFeel = f;
        var w = Number(slot.wind); if (isFinite(w) && w > maxWind) maxWind = w;
        var r = Number(slot.rain); if (isFinite(r) && r > maxRain) maxRain = r;
        var u = Number(slot.uvi); if (isFinite(u) && u > maxUvi) maxUvi = u;
        // Wind: the hazard is the GUST, not the mean. Prefer it when the
        // payload states a higher gust, so an exposed 35 km/h mean with
        // 70 km/h gusts is aggregated as the 70 it actually feels like.
        var g = Number(slot.gust);
        if (isFinite(g) && g > maxWind) maxWind = g;
        if (slot.precipMm != null && isFinite(Number(slot.precipMm))) {
          var pm = Number(slot.precipMm);
          if (maxPrecipMm == null || pm > maxPrecipMm) maxPrecipMm = pm;
        }
        if (slot.snowMm != null && isFinite(Number(slot.snowMm))) {
          var sm = Number(slot.snowMm);
          if (maxSnowMm == null || sm > maxSnowMm) maxSnowMm = sm;
        }
        if (slot.visibility != null && isFinite(Number(slot.visibility))) {
          var vv = Number(slot.visibility);
          if (minVisibility == null || vv < minVisibility) minVisibility = vv;
        }
      }
      var dKey = (_whB && typeof _whB.dateKeyOfDate === 'function' && typeof d.dt === 'number')
        ? _whB.dateKeyOfDate(new Date(d.dt * 1000))
        : (_tripWin ? _tripWin.startKey : null);
      var hourlyIn = (_whB && _tripWin && typeof _whB.filterHourlySlotsInWindow === 'function' && Array.isArray(d.hourly) && d.hourly.length)
        ? _whB.filterHourlySlotsInWindow(d.hourly, _tripWin, dKey)
        : null;
      if (hourlyIn && hourlyIn.length) {
        for (var hsi = 0; hsi < hourlyIn.length; hsi++) {
          var hItem = hourlyIn[hsi];
          consider(hItem && hItem.slot && typeof hItem.slot === 'object' ? hItem.slot : hItem);
        }
      } else if (_tripWin && _tripWin.subDay && Array.isArray(d.hourly) && d.hourly.length) {
        // Sub-day trip has hourly forecast data for this day, but zero slots inside the window — skip out-of-window day
        continue;
      } else {
        // Day-key-level fallback (no in-window hourly slots): only slots
        // whose OWN timestamp falls inside the trip window count — a 38°C
        // afternoon peak must never penalize a morning trip (user report:
        // "that temperature is much later in the day"). Slots without a
        // resolvable dt are considered conservatively (day-key overlap).
        function inTripWin(slot) {
          if (!_tripWin || !slot || !isFinite(Number(slot.dt))) return true;
          var ms = Number(slot.dt) * 1000;
          return ms >= _tripWin.startMs && ms < _tripWin.endMs;
        }
        if (inTripWin(d.start)) consider(d.start);
        if (inTripWin(d.peak)) consider(d.peak);
        if (inTripWin(d.cold)) consider(d.cold);
        var al = Number(d.actualLow); if (isFinite(al) && al < minFeel) minFeel = al;
      }
      if (!isFinite(maxTemp)) continue;
      if (!isFinite(minFeel)) minFeel = maxTemp;
      if (!isFinite(maxWind)) maxWind = 0;
      if (!isFinite(maxRain)) maxRain = 0;
      if (!isFinite(maxUvi)) maxUvi = 0;
      // Same penalty math as atComputeTripScore's weather block (keep in
      // sync with WX_THRESH): wind (wind−25)×1.2, rain rain/5, cold/heat
      // ladder (activity-aware — user decision 2026-09), flat UV 5.
      var _agInten = effortGradeOf(draft);
      var _agHeatGate = Math.min(30, 36 - _atHeatDrop(_agInten) - 1);
      var _agColdGate = 2 + Math.round(_atColdRise(_agInten) / 2);
      var pen = 0;
      if (maxWind >= WX_THRESH.WIND) pen += Math.round((maxWind - 25) * 1.2);
      if (maxRain >= WX_THRESH.RAIN) pen += Math.round(maxRain / 5);
      if (minFeel <= _agColdGate || maxTemp >= _agHeatGate) {
        pen += (maxTemp >= _agHeatGate ? atHeatPenalty(maxTemp, _agInten) : atColdPenalty(minFeel, _agInten));
      }
      if (maxUvi >= WX_THRESH.UV) pen += 5;
      if (maxPrecipMm != null && maxPrecipMm >= PRECIP_THRESH.MM) pen += Math.min(PRECIP_PENALTY_CAP, Math.round(maxPrecipMm / 2));
      if (maxSnowMm != null && maxSnowMm >= PRECIP_THRESH.SNOW_MM) pen += Math.min(8, Math.round(maxSnowMm));
      if (pen > bestTotal) {
        bestTotal = pen;
        best = {
          index: di,
          current: {
            temp: maxTemp, feel: minFeel, wind: maxWind, rain: maxRain, uvi: maxUvi,
            precipMm: maxPrecipMm, snowMm: maxSnowMm, visibility: minVisibility,
          },
        };
      }
    }
    if (!best) return wData;
    // The trip's ROUTE-WIDE band, not just its origin's days.
    //
    // Everything above collapses the ORIGIN's forecast over the trip's window,
    // which is the right question for one place and the wrong one for a route:
    // a four-day walk whose third stop is forecast at 60 km/h and 100% rain
    // scores as a calm trip here, so the advisories stay quiet and the score
    // never charges for the storm — while the Gear Pack, which widens its
    // weather band by this same envelope, packs a shell and names a Rainy
    // trigger. Two surfaces describing the same walk differently.
    //
    // Widened by MAX, never replaced, and AFTER the day loop for the same
    // ordering reason the gear pack applies it after its live slot: the
    // origin's own reading must take part in the max rather than overwrite the
    // route's worst hour. Only ever wider — a calmer route can never soften
    // what the origin already stated.
    //
    // Read from the SAME `actionable` tier the gear checklist reads, which is
    // the only half allowed to choose gear: the envelope's top-level wind/rain
    // deliberately include the 'watch' far days, and letting those back in
    // here would undo the lead-time cap that keeps them out of the band.
    //
    // Three fields, each with an unambiguous meaning, and deliberately not
    // three more:
    //   - wind and rain are the hazards the gear checklist widens on, so this
    //     is what "agreeing" means;
    //   - `hi` is a real air temperature in the same units as `temp`, so it
    //     widens the heat side the same way the pack widens its band;
    //   - `minFeel` is NOT widened. The envelope states no feels-like, and
    //     substituting a real temperature for one would invent a wind chill
    //     the payload never carried. Same rule as the gear pack's null UV: null
    //     means stated nothing, and nothing is not zero.
    var _envW = atEnvelopeRouteBand();
    if (_envW) {
      if (_envW.wind != null && _envW.wind > best.current.wind) best.current.wind = _envW.wind;
      if (_envW.rain != null && _envW.rain > best.current.rain) best.current.rain = _envW.rain;
      if (_envW.hi != null && _envW.hi > best.current.temp) best.current.temp = _envW.hi;
      // The amount half of the same band: a route whose third stop is forecast
      // at 12 mm/3h must reach the score + chips even when the origin's own
      // window is dry (max, never replace — a calm route cannot soften it).
      // `visibility` is deliberately NOT widened here: the envelope states no
      // visibility, and inventing a fog band from a precipitation figure would
      // be a claim the payload never made.
      if (_envW.precipMm != null && (best.current.precipMm == null || _envW.precipMm > best.current.precipMm)) {
        best.current.precipMm = _envW.precipMm;
      }
    }
    return {
      current: best.current,
      days: days,
      dayCount: days.length,
      worstDay: best.index
    };
  } catch (_) { return wData; }
}

// Warmest day of the TRIP WINDOW — for the current-based consumers
// (Hydration demand, tick-season gate). These intentionally stay on the
// WARMEST day (max temp across all slots in range) because heat, not the
// worst-weather day, drives fluid demand. Returns null when no numeric
// temp exists anywhere in the window.
function atWarmestWeatherTemp(wData, draft) {
  try {
    var _whB = (typeof window !== 'undefined') ? window.WeatherHazards : null;
    var _tripWin = (_whB && typeof _whB.tripWindowFromDraft === 'function') ? _whB.tripWindowFromDraft(draft) : null;
    var days = atTripWindowDays((wData && Array.isArray(wData.days)) ? wData.days : [], draft);
    var warm = null;
    if (!days.length && wData && wData.current && typeof wData.current.temp === 'number') {
      warm = wData.current.temp;
    }
    for (var di = 0; di < days.length; di++) {
      var d = days[di];
      if (!d || typeof d !== 'object') continue;
      var dKey = (_whB && typeof _whB.dateKeyOfDate === 'function' && typeof d.dt === 'number')
        ? _whB.dateKeyOfDate(new Date(d.dt * 1000))
        : (_tripWin ? _tripWin.startKey : null);
      var hourlyIn = (_whB && _tripWin && typeof _whB.filterHourlySlotsInWindow === 'function' && Array.isArray(d.hourly) && d.hourly.length)
        ? _whB.filterHourlySlotsInWindow(d.hourly, _tripWin, dKey)
        : null;
      if (hourlyIn && hourlyIn.length) {
        for (var hi = 0; hi < hourlyIn.length; hi++) {
          var hItem = hourlyIn[hi];
          var hs = (hItem && hItem.slot && typeof hItem.slot === 'object') ? hItem.slot : hItem;
          var ht = Number(hs && hs.temp);
          if (isFinite(ht) && (warm == null || ht > warm)) warm = ht;
        }
      } else if (_tripWin && _tripWin.subDay && Array.isArray(d.hourly) && d.hourly.length) {
        // Sub-day trip has hourly forecast data for this day, but zero slots inside the window — skip out-of-window day
        continue;
      } else {
        // Day-key-level fallback (no in-window hourly slots): same dt-based
        // in-window rule as atAggregateWeather — an afternoon peak on a
        // morning trip must not inflate the warmest temp.
        var slots = [d.start, d.peak, d.cold];
        for (var si = 0; si < slots.length; si++) {
          var s = slots[si];
          if (!_tripWin || !s || !isFinite(Number(s.dt)) || (Number(s.dt) * 1000 >= _tripWin.startMs && Number(s.dt) * 1000 < _tripWin.endMs)) {
            var t = Number(s && s.temp);
            if (isFinite(t) && (warm == null || t > warm)) warm = t;
          }
        }
      }
    }
    if (warm == null && wData && wData.current && typeof wData.current.temp === 'number') {
      warm = wData.current.temp;
    }
    // The route's own heat, over the ORIGIN's days. Every caller of this seam
    // is a heat question — hydration demand, the tick-season gate, the heat
    // advisory and the hero heat chip — and all four already reach forward
    // across the trip's window ("a hot day later in the window drives the
    // demand, not just today's conditions"). They could not reach past the
    // trailhead, though: a route climbing into a 36 °C valley read as the cool
    // origin it started from, so the heat chip stayed quiet and the hydration
    // penalty charged nothing while the Gear Pack packed for 36 °C and the
    // Water Carry row was sized from it.
    //
    // Widened by MAX and never lowered, for the same reasons as the hazard
    // band: a calmer route must not soften what the origin already stated, and
    // the origin must take part in the max rather than overwrite the route.
    // `actionable` is the same lead-time-bounded tier the gear checklist reads.
    var _envWarm = atEnvelopeRouteBand();
    if (_envWarm && _envWarm.hi != null && (warm == null || _envWarm.hi > warm)) warm = _envWarm.hi;
    return warm;
  } catch (_) { return null; }
}

// ── Plugin gating boundaries for weather safety surfaces ────────────────
// The following are factual weather safety and are NOT gated by plugin_insights:
//   - atHydrateHeroWeather hazard chips (🚩 Wind, ❄️ Cold, ☀️ UV, 🌧️ Rain)
//   - "Confirm Weather Briefing" button + flow
//   - WX_THRESH threshold checks
// These are core trip-safety surfaces, not narrative advisories.
//
// The following ARE gated by plugin_insights (and disappear when off):
//   - atComputeTripScore / atHydrateScoreCard (score ring + breakdown)
//   - atDeriveAdvisories / atHydrateInsightsCard (narrative HIGH/MED list)
//   - slot-score-at widget
//
// Travel Tips (tips plugin) is independent and not mentioned here.
// See docs/weather-demo-widget-audit.md for the full consumer map.

function atLoadConfirmState() {
  try {
    var raw = window.localStorage && window.localStorage.getItem(AT_CONFIRM_STATE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return { weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' };
}

function atSaveConfirmState() {
  if (!tdTripConfirmState) return;
  try {
    window.localStorage.setItem(AT_CONFIRM_STATE_KEY, JSON.stringify(tdTripConfirmState));
  } catch (_) {}
  // Same-tab sync: the confirm state drives the Trip Dialer's "What's next"
  // feed (weather briefing / hazards / gear / deploy). The storage event
  // above only fires in OTHER tabs, so without this event the dialer on the
  // confirming tab keeps showing stale steps after the user confirms or
  // acknowledges (user report). TripDialerWidget listens for this event in
  // its live-sync wiring.
  try {
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('at:confirm-state-changed'));
    }
  } catch (_) {}
}

function atLoadTrailLaunched() {
  try {
    return !!(window.localStorage && window.localStorage.getItem(AT_TRAIL_LAUNCHED_KEY));
  } catch (_) { return false; }
}

// Set + persist (or clear + unpersist) the trail-launched flag. Keeps the
// in-memory var and the localStorage key in lockstep so a reload resumes on
// the same step (Journal) the user left off on.
function atSetTrailLaunched(v) {
  tdTrailLaunched = !!v;
  try {
    if (window.localStorage) {
      if (tdTrailLaunched) window.localStorage.setItem(AT_TRAIL_LAUNCHED_KEY, '1');
      else window.localStorage.removeItem(AT_TRAIL_LAUNCHED_KEY);
    }
  } catch (_) {}
}

function atIsPluginEnabled(id) {
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(id);
      }
      if (window.localStorage) {
        var val = window.localStorage.getItem('plugin_' + id);
        if (val === 'false') return false;
        if (val === 'true') return true;
      }
    }
  } catch (_) {}
  return true;
}

// Overnight detection (mirrors GearPackCore + TripOpportunityEngine).
function _atIsOvernightTrip(draft) {
  if (!draft) return false;
  if (draft.isOvernight || draft.stayOvernight || draft.overnight) return true;
  if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
  // The designer's own spelling of the shape (it stores the overnight plan as
  // a FRACTIONAL durationDays — the distance to tomorrow's sunrise — so the
  // length can never answer this).
  if (draft.durationSource === 'overnight') return true;
  if (typeof draft.nights === 'number' && draft.nights > 0) return true;
  if (typeof draft.durationDays === 'number' && draft.durationDays > 1) return true;
  if (typeof draft.durationHours === 'number' && draft.durationHours >= 18) return true;
  return false;
}

// ── AT-2: Hero banner (Option A — compact, ~132px) ──────────────────
// Three compact rows: identity+weather+score (Row 1), info pills (Row 2),
// flat roadmap chips icon+label+badge (Row 3). No card body, no CTA buttons.
//
// Row 2 is the CANONICAL trip-summary chip row (user request): the five
// shared chips (location · activity · crew · start · duration) come from
// TripSummaryChips.mjs (loaded before this module in index-shell.html), in
// the SAME order as the Trip Designer's Where → What → Who → When sections.
// The static mirror below keeps the sandbox/tests working when the
// component isn't wired — syncChips hydrates by data-chip either way.
// The journey band (Plan → Brief → On Trail → Wrap) is NOT rendered on this
// surface. It is the Trip Designer's, beside the designer's own title
// (PrepSteps.mjs → `td-prep-steps`), and the user asked for it off the Active
// Trip. This surface stated the same stage twice: the band under "Current Trip"
// at the top, and the three-phase roadmap below (atHydrateStepper), which names
// those stages from the SAME owner (TripPrepSteps.stepFor) where they are
// actionable. Removing the band removes the duplicate readout, not the stage:
// the roadmap is what a user acts on.

var AT_TRIP_CHIPS_MARKUP = (typeof window !== 'undefined' && window.TripSummaryChips && window.TripSummaryChips.CHIP_TEMPLATE)
  ? window.TripSummaryChips.CHIP_TEMPLATE
  : '<span class="trip-chip" data-chip="location" hidden><span class="trip-chip-ico" aria-hidden="true">\uD83D\uDCCD</span><span class="trip-chip-txt"></span></span>'
  + '<span class="trip-chip" data-chip="activity" hidden><span class="trip-chip-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span class="trip-chip-txt"></span></span>'
  + '<span class="trip-chip" data-chip="crew" hidden><span class="trip-chip-ico" aria-hidden="true">\uD83D\uDC64</span><span class="trip-chip-txt"></span></span>'
  + '<span class="trip-chip" data-chip="start" hidden><span class="trip-chip-ico" aria-hidden="true">\uD83D\uDCC5</span><span class="trip-chip-txt"></span></span>'
  + '<span class="trip-chip" data-chip="duration" hidden><span class="trip-chip-ico" aria-hidden="true">\u23F1</span><span class="trip-chip-txt"></span></span>';

// Canonical mission-score ring: the shared HeroRing component (same SVG +
// dashoffset as the Trip Designer hero ring — one source of truth, user
// request). HeroRing.mjs must load BEFORE this view (index-shell include
// contract); the static fallback below keeps the sandbox/tests working when
// the component isn't wired (identical .hr-* structure, same ids + bind
// hook, so atSetBind / atHydrateOverview still drive it).
var AT_OV_SCORE_MARKUP =
  (typeof window !== 'undefined' && window.HeroRing && window.HeroRing.html)      ? window.HeroRing.html({
        // Simple canonical ring (user request): ring + score number only —
        // no caption pill AND no '/100' total suffix, so the 62px hero ring
        // reads as a clean score (e.g. "83"). No total → html() omits the
        // .hr-total span and sync() keeps the fraction math (num/100).
        idPrefix: 'at-ov-score', value: 0, label: '',
        ariaLabel: 'Mission score 0 of 100', title: 'Mission score 0 of 100',
        valueBind: 'at-ov-score-value'
      })
    : '<div class="hr-ring" id="at-ov-score" role="img" aria-label="Mission score 0 of 100" title="Mission score 0 of 100" data-hr-ring="1">' +
        '<svg viewBox="0 0 100 100" class="hr-svg" aria-hidden="true">' +
          '<circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="7" />' +
          '<circle cx="50" cy="50" r="40" fill="none" stroke="var(--hr-color, var(--accent, #06b6d4))" stroke-width="7" stroke-linecap="round" stroke-dasharray="251.32741228718345" stroke-dashoffset="251.32741228718345" class="hr-fill" id="at-ov-score-fill" transform="rotate(-90 50 50)" />' +
        '</svg>' +
        '<div class="hr-num" id="at-ov-score-num" data-bind="at-ov-score-value">0</div>' +
      '</div>';

var atHeroTimerInterval = null;

// AT-8: completed-trip CTA morph — a few seconds after a trip completes the
// celebratory "EXPEDITION COMPLETED ✓" flips to "RETURN TO DASHBOARD" (the
// final action of a finished trip). The timer is only armed on a real DOM
// canvas (ownerDocument), so the vm test harness drives the morph through
// atMorphCompleteCta() instead of waiting on a real 4s timer.
var atCompleteCtaTimer = null;
var atCompleteCtaMorphed = false;

function atClearHeroTimerInterval() {
  if (atHeroTimerInterval) {
    clearInterval(atHeroTimerInterval);
    atHeroTimerInterval = null;
  }
}

// ── The hero's "Now" has to keep being NOW (user request) ───────────────
// The telemetry capsule (`.ha-telemetry-capsule` on the deployed hero, plus
// its dashboard mirror) and the Active Trip panel's conditions card
// (`.atf-card` / `.atf-cond-detail`) are hydrated once per mount and then on
// draft/weather events. So a page left open aged in place: after sunset the
// capsule still hid the moon indicator, the "Now" temperature kept the value
// fetched at boot, and a trip resumed the next morning showed yesterday's
// evening numbers.
//
// ONE timer keeps both honest, at the two cadences the two jobs need:
//   • every AT_NOW_TICK_MS it RE-PAINTS from the payload we already hold. No
//     network, nothing outside the capsules touched — the moonlight window,
//     the hi/lo grading, the chips and the demo badge all move because a
//     clock moved, not because a provider answered.
//   • every AT_NOW_FETCH_MS it asks for a REAL reading through the canonical
//     forced-forecast seam (`window.tdFetchRealForecast` — the exact call the
//     Conditions card's ↻ button makes). That fetch emits `weather:updated`,
//     which is what repaints the AT panel's conditions card in place, so the
//     two surfaces the user named are ONE refresh, not two.
// The refresh is NOT per-tick: the server caches weather for an hour, so a
// 30-minute ask cannot become a per-second API call, and a hidden tab is not
// a reader — the tick is skipped while `document.hidden` so a backgrounded
// app neither paints nor spends quota.
var AT_NOW_TICK_MS = 60 * 1000;
var AT_NOW_FETCH_MS = 30 * 60 * 1000;
var atNowRefreshInterval = null;
var atNowLastFetchMs = 0;

// The surfaces this timer exists for: the hero capsule (AT canvas or its
// dashboard mirror) and the AT panel's conditions card. Their presence is
// what makes a refresh worth a provider call.
function atNowLiveSurfaces() {
  try {
    if (typeof document === 'undefined' || !document.getElementById) return 0;
    var canvas = document.getElementById('shell-canvas');
    if (!canvas || typeof canvas.querySelectorAll !== 'function') return 0;
    var n = 0;
    var caps = canvas.querySelectorAll('.ha-telemetry-capsule');
    for (var i = 0; i < caps.length; i++) n++;
    var conds = canvas.querySelectorAll('.atf-card[data-atf-card="conditions"]');
    for (var c = 0; c < conds.length; c++) n++;
    return n;
  } catch (_) { return 0; }
}

// Re-paint the capsules from the payload already held (see the block above).
function atRefreshNowCapsules() {
  try {
    if (typeof document === 'undefined' || !document.getElementById) return;
    var canvas = document.getElementById('shell-canvas');
    if (!canvas) return;
    var draft = null;
    try { draft = atReadRawTripDraft(); } catch (_) { draft = null; }
    if (!draft) return;
    // `atHydrateHeroWeather` scopes every lookup through its first argument,
    // so the capsule node itself is the right scope — the same call the
    // dashboard mirror already makes (see atRehydrateWeatherHeroes).
    var caps = canvas.querySelectorAll('.ha-telemetry-capsule');
    for (var i = 0; i < caps.length; i++) {
      var cap = caps[i];
      if (!cap || typeof cap.querySelector !== 'function') continue;
      if (!cap.querySelector('#at-hero-weather')) continue;
      try { atHydrateHeroWeather(cap, draft); } catch (_) { /* one capsule must not cost the other */ }
    }
  } catch (_) { /* best-effort — a clock tick never breaks a view */ }
}

// Ask for a REAL current reading, through the designer's own forced fetch.
// Guarded three ways so a fresh dashboard with no trip, a weather plugin that
// is off, or a host without the seam all end in silence rather than an error.
function atForceNowFetch() {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof atIsPluginEnabled === 'function' && !atIsPluginEnabled('weather')) return false;
    if (typeof window.tdFetchRealForecast !== 'function') return false;
    var st = null;
    try { if (typeof window.tdGetState === 'function') st = window.tdGetState(); } catch (_) { st = null; }
    if (!st) {
      try {
        var key = (typeof window.tdDraftKey === 'function')
          ? window.tdDraftKey()
          : ((window.AT_DRAFT_KEY) || 'td_shell_designer_draft');
        var raw = window.localStorage ? window.localStorage.getItem(key) : null;
        st = raw ? JSON.parse(raw) : null;
      } catch (_) { st = null; }
    }
    if (!st || !st.origin) return false;
    window.tdFetchRealForecast(null, st, true);
    return true;
  } catch (_) { return false; }
}

function atClearNowRefreshInterval() {
  if (atNowRefreshInterval) {
    try { clearInterval(atNowRefreshInterval); } catch (_) {}
    atNowRefreshInterval = null;
  }
}

function atStartNowRefreshInterval() {
  // Idempotent: the sync that calls this runs on mount AND on every confirm
  // state change, and a second timer would double the paint cadence.
  if (atNowRefreshInterval) return;
  if (typeof setInterval !== 'function') return;
  atNowLastFetchMs = Date.now();
  atNowRefreshInterval = setInterval(function () {
    try {
      // A hidden tab is not a reader: no paint, no quota.
      if (typeof document !== 'undefined' && document.hidden) return;
      var live = atNowLiveSurfaces();
      if (!live) { atClearNowRefreshInterval(); return; }
      var now = Date.now();
      if (now - atNowLastFetchMs >= AT_NOW_FETCH_MS) {
        atNowLastFetchMs = now;
        atForceNowFetch();
      }
      atRefreshNowCapsules();
    } catch (_) { /* best-effort — never throw out of a timer */ }
  }, AT_NOW_TICK_MS);
}

// Ask the shell's i18n bridge to re-walk the document. The bridge's boot walk
// (index-shell: DOMContentLoaded → globalReapplyI18n) runs BEFORE this view
// injects its template, so without a re-walk the canvas's own [data-i18n] text
// — Wrap-hub card names, briefing labels, the hero's aria labels — stays in
// the language of the last full load until the user flips the switcher.
// Best-effort: the bridge is absent in test sandboxes and pre-boot.
function atReapplyI18n() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
      window.globalReapplyI18n();
    }
  } catch (_) { /* i18n bridge optional */ }
}

var AT_HERO_TEMPLATE = `
<section class="at-hero" id="at-hero" aria-label="Trip overview" data-i18n-aria-label="at.hero.overview">
  <!-- Cover photo banner: shown only when draft.photoUrl is a valid http(s)
       URL. Sits behind the hero content with a bottom scrim so text stays
       readable on any photo. -->
  <div class="ha-hero-banner" id="at-hero-banner" hidden>
    <img class="ha-hero-banner-img" id="at-hero-banner-img" alt="" draggable="false" />
    <div class="ha-hero-banner-scrim"></div>
  </div>
  <!-- Top block: the trip icon gets its own left column. The title row and
       chip row stack on the right, while telemetry and score remain centered
       against the combined block to save vertical space. -->
  <div class="ha-top-grid">
  <!-- Persistent trip icon: left of the title + chip stack. Tile visual
       comes from the canonical .hero-icon primitive; .ha-icon carries
       only the grid placement. -->
  <!-- User request: the hero icon is the briefing SVG (static image —
       the per-activity emoji derivation was retired with the 🏔️ glyph). -->
  <div class="hero-icon ha-icon" aria-hidden="true"><img class="ha-icon-img" src="assets/svg/plugins/briefing.svg" alt="" draggable="false"></div>
  <!-- Row 1: title stack + state badge, to the right of the icon. -->
  <div class="ha-row1">
    <div class="ha-title-stack">
      <!-- Day + Time badge beside the trip name (Trip Designer hero reuse —
           same TripSummaryChips.formatStartBadge formatter + draft.startDate).
           Hidden until a start is set. -->
      <div class="ha-title-row">
        <h2 class="ha-title" id="at-trip-title" data-bind="at-trip-title">Trip Active</h2>
        <div class="at-hero-start" id="at-hero-start" hidden>
          <span class="at-hero-start-ico" aria-hidden="true">🚀</span>
          <span class="at-hero-start-day" data-bind="at-hero-start-day">—</span>
          <span class="at-hero-start-sep" aria-hidden="true">·</span>
          <span class="at-hero-start-time" data-bind="at-hero-start-time">—</span>
        </div>
        <!-- Current date + time moved to the shell footer (#footer-datetime,
             user request) — the hero keeps only the planned start badge. -->
        <!-- Pending-upload pill (offline-app proposal §3.2): visible while
             the trip's save is queued in the offline outbox. Truth = the
             outbox queue, hydrated by atHydrateOutboxPill. -->
         <div class="at-outbox-pill" id="at-outbox-pill" data-bind="at-outbox-pill" hidden>
           <span class="at-outbox-pill-ico" aria-hidden="true">⏳</span>
           <span data-bind="at-outbox-pill-label" data-i18n="at.outbox.pending">Pending upload</span>
         </div>
       </div>
       <!-- One-line description: shown when draft.desc / draft.description is set. -->
       <div class="ha-desc" id="at-hero-desc" hidden>
         <span data-bind="at-hero-desc">Trip description</span>
       </div>
     </div>
    <div class="ha-spacer"></div>
  </div>
  <!-- Compact telemetry capsule (right of the title/chip stack — spans both
       rows so it stays centered against the combined block). Weather + timer
       stay on one row like the mockup; detailed warnings remain in briefing
       surfaces. -->
  <div class="ha-telemetry-capsule">
      <!-- Moon phase indicator: shown only during dark hours (sunset–sunrise).
           Displays a real moon-phase SVG glyph computed from LunarUtils. -->
      <div class="ha-tel-moon" id="at-hero-moon" style="display:none;" aria-label="Moon phase" data-i18n-aria-label="at.hero.moon.aria">
        <svg class="moon-svg" viewBox="0 0 100 100" width="28" height="28" aria-hidden="true">
          <defs>
            <clipPath id="moon-clip"><circle cx="50" cy="50" r="48"/></clipPath>
          </defs>
          <circle cx="50" cy="50" r="48" fill="#e2e8f0"/>
          <circle class="moon-shadow" cx="50" cy="50" r="48" fill="#0f172a" clip-path="url(#moon-clip)"/>
        </svg>
        <span class="moon-label" data-bind="at-hero-moon-label"></span>
      </div>
      <!-- Cell 1: Weather — ONE row: condition icon + the current temperature
           (+ the advisory bell beside it). The daily hi/lo line was removed
           (user request: "remove the min and max temperatures"): the hero is a
           glance reading and the range belongs to the Forecast briefing, so
           the cell no longer prints a second line of numbers that nothing on
           this surface can act on. -->
      <div class="ha-tel-cell ha-tel-wx">
        <div class="ha-wx-row">
          <div class="ha-wx" id="at-hero-weather" role="button" tabindex="0" aria-label="Open weather briefing" data-i18n-aria-label="at.hero.wx.aria">
            <div class="wx-ico" aria-hidden="true"><span data-bind="at-header-wx-icon">⛅</span></div>
            <div class="wx-main">
              <div class="wx-temp wx-temp-now" data-bind="at-header-wx-temp"><span class="fc-hero-now-dot" aria-hidden="true"></span><span class="fc-hero-now-tag" data-i18n="at.hero.wx.now">Now</span> <span class="wx-temp-val">--°C</span></div>
            </div>
          </div>
          <!-- The advisory bell is a SIBLING of the weather cell, never a child
               of it. It used to be a role=button / tabindex=0 span INSIDE the
               weather cell's own role=button — a control inside a control: a
               second tab stop announcing an action the parent already offers, in
               a 22px box, and one the bell itself never handled (it only worked
               by bubbling). Worse, the two offered DIFFERENT destinations: the
               cell opens the Forecast briefing, the bell means "show me the
               advisories". One affordance, one destination — the cell is the
               forecast, the bell is the advisories review. -->
          <div class="wx-warn" id="at-hero-wx-warn"></div>
        </div><!-- /.ha-wx-row -->
      </div>
      <div class="ha-telemetry-sep" aria-hidden="true"></div>
      <!-- Cell 2: Timer — two lines.
           Line 1: context label ("Starts in" / "Elapsed since deploy").
           Line 2: countdown / countup value. -->
      <div class="ha-tel-cell ha-tel-timer ha-timer-stack">
        <span class="ha-timer-sub" id="at-hero-timer-sub" data-bind="at-hero-timer-sub">--</span>
        <span class="ha-timer" id="at-hero-timer" data-bind="at-hero-timer">--:--:--</span>
      </div>
      <!-- Demo / API-key badge: hydrated by atHydrateHeroWeather with the
           canonical plugin-demo-badge when the weather plugin has no
           OpenWeather key (same strategy as the Gear Pack / Forecast cards —
           click goes to the API-key configuration). Lives inside the
           telemetry capsule next to the weather + timer cluster (user
           request). -->
      <div class="wx-demo" id="at-hero-wx-demo"></div>
  </div>
  <!-- Mission score + ⋯ menu (far-right, centered against the combined
       title/chip block). -->
  <div class="ha-row1-end">
    <!-- No SOS chip here (user request 2026-10-17: the hero's red SOS pill is
         removed). It only appeared on a live trip with an emergency contact,
         and after the Active Trip panel's footer gained its own SOS button it
         was the SECOND SOS on the same screen — the panel is open on every live
         step, so the pill duplicated a control that is always visible. SOS
         stays reachable from the panel's #atf-sos-btn and from the Travel
         Helper sheet. The dashboard hero keeps its own SOS stat, which
         atHydrateHeroSos / atWireHeroSosChip still serve. -->
    <!-- Mission score: canonical circular HeroRing (same ring as the Trip
         Designer hero — shared SVG + dashoffset). Score-driven color is
         applied inline by atHydrateOverview. -->
    ${AT_OV_SCORE_MARKUP}
    <div class="at-trip-more">
      <button type="button" class="at-trip-more-btn" id="at-trip-more-btn" aria-haspopup="true" aria-expanded="false" aria-label="Trip options" data-i18n-aria-label="at.hero.more.label">⋯</button>
      <div class="at-trip-more-menu" id="at-trip-more-menu" role="menu">
        <!-- Labels ride a nested [data-i18n] span so the walker's textContent
             assignment never wipes the emoji (same pattern as the category
             pills and the Wrap-hub cards). -->
        <button type="button" class="at-trip-more-item" role="menuitem" data-at-action="social-share">📲 <span data-i18n="at.more.socialShare">Social Share Card</span></button>
        <button type="button" class="at-trip-more-item" role="menuitem" data-at-action="add-to-calendar">📅 <span data-i18n="at.more.addToCalendar">Add to calendar</span></button>
        <button type="button" class="at-trip-more-item" role="menuitem" data-at-action="export-pdf">📄 <span data-i18n="at.more.exportPdf">Export PDF</span></button>
        <span class="at-more-sep" aria-hidden="true"></span>
        <button type="button" class="at-trip-more-item danger" role="menuitem" data-at-action="discard">${(window.UL_ICONS || {}).svgTrash || ''} <span data-i18n="at.more.discard">Discard Trip</span></button>
      </div>
    </div>
  </div>
  <!-- Row 2: Canonical trip-summary chips (TripSummaryChips.mjs), stacked
       below the title row in the right-side content column —
       location · activity · crew · start · duration in the SAME order as
       the Trip Designer's Where → What → Who → When sections (user
       request: badges follow the form). The canonical five come from
       TripSummaryChips.CHIP_TEMPLATE and are hydrated by its syncChips;
       the AT-only extras (day · intensity · distance · elevation · bpw)
       keep the ha-stat contract so atHydrateHeroStat / atHydrateHeroBpw
       still drive them. Empty stats are hidden entirely (no "--" badges). -->
  <!-- ONE slot, two readings of the same line: the compact hint while the
       hero is at rest and the chip row across the hover. They live in the
       SAME box (.ha-chips-slot) on purpose — the hover used to swap them by
       taking the hint out of flow, and in the ≤1080px flex hero the hint owns
       a line of its own whenever it does not fit beside the title, so the
       banner shrank as the pointer arrived (measured: 400.31px → 363.31px at
       a 700px hero). Both stay in flow in both states now and only fade. -->
  <div class="ha-chips-slot" id="at-chips-slot">
  <div class="ha-chips-hint" id="at-chips-hint" aria-hidden="true">
    <span class="hint-dot"></span><span class="hint-dot"></span><span class="hint-dot"></span>
    <span id="at-chips-hint-text" data-i18n="at.hero.chips.loading">Loading…</span>
  </div>
  <div class="ha-row2" id="at-hero-chips">
    <!-- User request: the hero shows FEWER pills — date + duration merge
         into one pill (data-chip-pair="when") and activity · intensity ·
         distance into another (data-chip-pair="activity-dist"), the SAME
         pairing the dashboard hero renders (user request: one trip must not
         read as one pill on the dashboard and three flat pills here). The
         child chips keep the canonical data-chip/data-stat hooks so
         TripSummaryChips.syncChips and atHydrateHeroStat still hydrate them;
         atSyncChipPairs toggles each pair's visibility + the highlight tint.
         The dashboard's markup is the reference — keep the two in step. -->
    <span class="trip-chip" data-chip="location" hidden><span class="trip-chip-ico" aria-hidden="true">📍</span><span class="trip-chip-txt"></span></span>
    <span class="trip-chip-pair" data-chip-pair="activity-dist" hidden>
      <span class="trip-chip highlight" data-chip="activity" hidden><span class="trip-chip-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgMountain || ''}</span><span class="trip-chip-txt"></span></span>
      <span class="trip-chip ha-stat" data-stat="intensity" hidden><span class="trip-chip-ico" aria-hidden="true">⚡</span><span class="trip-chip-txt" data-bind="at-hero-intensity"></span></span>
      <span class="trip-chip ha-stat" data-stat="distance" hidden><span class="trip-chip-ico" aria-hidden="true">📏</span><span class="trip-chip-txt" data-bind="at-hero-distance"></span></span>
    </span>
    <span class="trip-chip" data-chip="crew" hidden><span class="trip-chip-ico" aria-hidden="true">👤</span><span class="trip-chip-txt"></span></span>
    <span class="trip-chip-pair" data-chip-pair="when" hidden>
      <span class="trip-chip" data-chip="start" hidden><span class="trip-chip-ico" aria-hidden="true">📅</span><span class="trip-chip-txt"></span></span>
      <span class="trip-chip" data-chip="duration" hidden><span class="trip-chip-ico" aria-hidden="true">⏱</span><span class="trip-chip-txt"></span></span>
    </span>
    <!-- Day chip: 🗓️ (NOT ⏱ — the duration chip owns the stopwatch glyph,
         user request: two badges must not share the same icon). -->
    <span class="trip-chip ha-stat" data-stat="day" hidden><span class="trip-chip-ico" aria-hidden="true">🗓️</span><span class="trip-chip-txt" data-bind="at-hero-day"></span></span>
    <span class="trip-chip ha-stat" data-stat="elevation" hidden><span class="trip-chip-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgMountain || ''}</span><span class="trip-chip-txt" data-bind="at-hero-elevation"></span></span>
    <!-- Trip weather envelope chip (docs/weather-providers.md): the WHOLE
         trip's weather from the deployed handoff — coldest→warmest, peak wind,
         hazards. Re-anchored to the remaining route as the user checks in.
         Hidden when the handoff carries no envelope. 🌤️ keeps the row
         icon-unique. Hydrated by atTripEnvelopeChipText. -->
    <span class="trip-chip ha-stat" data-stat="envelope" hidden><span class="trip-chip-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgCloudSun || ''}</span><span class="trip-chip-txt" data-bind="at-hero-envelope"></span></span>
    <span class="trip-chip ha-stat" data-stat="bpw" hidden><span class="trip-chip-ico" aria-hidden="true">🎒</span><span class="trip-chip-txt" data-bind="at-hero-bpw"></span></span>
    <!-- Gear packed chip: packed/total from the live checklist — the hero's ONE
         place for the count, and only once there IS a count: with nothing
         packed the status is the "Review gear first" nudge the footer pill
         carries, so this chip stays hidden rather than repeating it (user
         request). 🧰 keeps the row icon-unique (🎒 belongs to the BPW chip; the
         row never shares a glyph). Hidden when the gearManager plugin is off.
         Hydrated by atHydrateHeroGearPacked. -->
    <span class="trip-chip ha-stat" data-stat="gear" hidden><span class="trip-chip-ico" aria-hidden="true">🧰</span><span class="trip-chip-txt" data-bind="at-hero-gear-packed"></span></span>
    <!-- Hydration chip: meal count when the hydration plugin is enabled —
         hydrated by atHydrateHeroHydration. Hidden when the plugin is off or
         no meals are planned (the footer pill carries the nudge instead). -->
    <span class="trip-chip ha-stat" data-stat="hydration" hidden><span class="trip-chip-ico" aria-hidden="true">🍽️</span><span class="trip-chip-txt" data-bind="at-hero-hydration"></span></span>
  </div>
  </div><!-- /.ha-chips-slot -->
  </div><!-- /.ha-top-grid -->

  <!-- Journal and the dead-weight audit moved into the Wrap hub (post-
       finish checklist) — the hero no longer hosts them. Finish-without-
       notes completes directly. -->
  <!-- Compact three-phase roadmap. Gear and Journal remain available as
       tools through the existing rail/panel surfaces; they are deliberately
       not represented as mandatory nodes here. The explicit rails keep the
       connectors centered against the milestone buttons at every width. -->
  <div class="ha-roadmap" id="at-rm-stepper" role="group" aria-label="Trip roadmap" data-i18n-aria-label="at.roadmap.aria">
    <button type="button" class="ha-step" id="rm-step-weather" data-rm-step="weather">
      <span class="ha-node" aria-hidden="true">
        <!-- NO U+FE0F after the SVG. It shipped as a leftover from when this
             slot held a bare emoji, and because .ha-si is not aria-hidden it
             went straight into the Brief step's accessible name — the clarity
             audit read it as a leading empty selector on every announcement
             (" 01 Brief Review hazards"). Two things worth knowing about why
             it survived: an inline SVG needs no selector at all, and
             audit:emoji-presentation CANNOT see it — it scans pictograph
             occurrences, and an orphan selector with no base character in front
             of it is not one. That gap is recorded as a follow-up in the audit
             doc, not quietly left as the reason it was allowed to sit here.
             (NO BACKTICKS in any comment in this template literal: one closes
             the string and the rest of the sentence is parsed as code — that
             is how this very comment broke the boot once.) -->
        <span class="ha-si" data-bind="rm-step-icon-weather">${(window.UL_ICONS || {}).svgCloudSun || ''}</span>
        <span class="ha-index">01</span>
      </span>
      <span class="ha-step-col">
        <span class="ha-sl">Brief</span>
        <span class="ha-ss" data-bind="rm-step-state-weather">Pending</span>
      </span>
      <span class="rm-weather-badge" id="rm-weather-badge" hidden aria-label="Weather advisories" data-i18n-aria-label="at.bell.aria"></span>
    </button>
    <span class="ha-road-track" id="track-1" aria-hidden="true"><span class="ha-road-track-fill"></span></span>
    <button type="button" class="ha-step" id="rm-step-ontrail" data-rm-step="ontrail">
      <span class="ha-node" aria-hidden="true">
        <span class="ha-si" aria-hidden="true">🥾</span>
        <span class="ha-index">02</span>
      </span>
      <span class="ha-step-col">
        <span class="ha-sl">On Trail</span>
        <span class="ha-ss" data-bind="rm-step-state-ontrail">Locked</span>
      </span>
    </button>
    <span class="ha-road-track" id="track-2" aria-hidden="true"><span class="ha-road-track-fill"></span></span>
    <button type="button" class="ha-step" id="rm-step-summary" data-rm-step="summary">
      <span class="ha-node" aria-hidden="true">
        <span class="ha-si" aria-hidden="true">🏁</span>
        <span class="ha-index">03</span>
      </span>
      <span class="ha-step-col">
        <span class="ha-sl">Wrap</span>
        <span class="ha-ss" data-bind="rm-step-state-summary">Locked</span>
      </span>
    </button>
  </div>
  <!-- Wrap Hub: Horizontal 4-card action strip for finished expedition -->
  <!-- The ATTRIBUTE hook, never the text one. The i18n text walker sets
       textContent on every [data-i18n] node, on the stated assumption that
       "every data-i18n node wraps text-only content" — and this one is a
       CONTAINER holding the header, the progress cluster, the checklist rows and
       the footer. The walk therefore replaced the whole hub with the aria
       string, leaving a bare "Expedition wrap actions" where the wrap-up
       checklist should be (user: "the css here is broken" — it was not the CSS).
       data-i18n-aria-label is the hook that sets the attribute and leaves the
       subtree alone. -->
  <div class="at-wrap-hub" id="at-wrap-hub" hidden aria-label="Expedition wrap actions" data-i18n-aria-label="at.wrapHub.aria">
    <div class="at-wrap-hub-header">
      <div class="at-wrap-header-info">
        <span class="at-wrap-trophy-icon" aria-hidden="true">🏆</span>
        <div class="at-wrap-header-text">
          <strong data-bind="at-wrap-hub-title" data-i18n="wrapHub.title">Expedition Finished — Wrap Checklist</strong>
        </div>
      </div>
      <div class="at-wrap-progress-cluster">
        <span class="at-wrap-progress-label">Progress: <strong id="at-wrap-progress-text" data-bind="at-wrap-progress-text" aria-live="polite">0 / 4 tasks done</strong></span>
        <div class="at-wrap-progress-bar-bg" aria-hidden="false" role="progressbar" aria-valuenow="0" aria-valuemin="0" aria-valuemax="100">
          <div class="at-wrap-progress-bar-fill" id="at-wrap-progress-fill" style="width: 0%;"></div>
        </div>
      </div>
    </div>
    <div class="at-wrap-actions-grid">
      <!-- 1. Hydration & Nutrition (user request: the hydration wrap comes
           BEFORE Gear & Audit — water and food are the items a walker runs out
           of first, and the card is the one that says how much of the plan was
           actually consumed). -->
      <button type="button" class="at-wrap-card status-hnp" id="at-wrap-card-hnp" data-at-wrap-action="hnp" aria-label="Review Hydration and Nutrition">
        <div class="at-wrap-card-top">
          <div class="at-wrap-card-title-group">
            <span class="at-wrap-card-icon" aria-hidden="true">💧</span>
            <div class="at-wrap-card-titles">
              <span class="at-wrap-card-name" data-i18n="wrapHub.hnp.name">Hydration &amp; Nutrition</span>
              <span class="at-wrap-card-sub" data-i18n="wrapHub.hnp.sub">Consumption review</span>
            </div>
          </div>
          <span class="at-wrap-card-badge amber" id="at-wrap-badge-hnp" data-i18n="wrapHub.hnp.badge">⚠️ Review</span>
        </div>
        <div class="at-wrap-card-body">
          <div class="at-wrap-card-pill">
            <span data-i18n="wrapHub.hnp.pillLabel">Consumed:</span>
            <strong data-bind="at-wrap-hnp-count" data-i18n="wrapHub.hnp.count">Items logged</strong>
          </div>
        </div>
        <div class="at-wrap-card-footer">
          <span class="at-wrap-card-cta" data-i18n="wrapHub.hnp.cta">Review HNP →</span>
        </div>
      </button>

      <!-- 2. Gear & Dead Weight -->
      <button type="button" class="at-wrap-card status-attention" id="at-wrap-card-gear" data-at-wrap-action="gear" aria-label="Audit Gear and Dead Weight">
        <div class="at-wrap-card-top">
          <div class="at-wrap-card-title-group">
            <span class="at-wrap-card-icon" aria-hidden="true">🎒</span>
              <div class="at-wrap-card-titles">
                <span class="at-wrap-card-name" data-i18n="wrapHub.gear.name">Gear &amp; Audit</span>
                <span class="at-wrap-card-sub" data-i18n="wrapHub.gear.sub">Dead weight review</span>
              </div>
          </div>
          <span class="at-wrap-card-badge amber" id="at-wrap-badge-gear" data-i18n="wrapHub.gear.badge">⚠️ Review</span>
        </div>
        <div class="at-wrap-card-body">
          <div class="at-wrap-card-pill">
            <span data-i18n="wrapHub.gear.pillLabel">Audit:</span>
            <strong data-bind="at-wrap-gear-weight" data-i18n="wrapHub.gear.weight">Dead weight</strong>
          </div>
        </div>
        <div class="at-wrap-card-footer">
          <span class="at-wrap-card-cta" data-i18n="wrapHub.gear.cta">Audit Gear →</span>
        </div>
      </button>

      <!-- 2. Trail Journal -->
      <button type="button" class="at-wrap-card status-journal" id="at-wrap-card-journal" data-at-wrap-action="journal" aria-label="Audit Trail Journal">
        <div class="at-wrap-card-top">
          <div class="at-wrap-card-title-group">
            <span class="at-wrap-card-icon" aria-hidden="true">📓</span>
            <div class="at-wrap-card-titles">
              <span class="at-wrap-card-name" data-i18n="wrapHub.journal.name">Trail Journal</span>
              <span class="at-wrap-card-sub" data-i18n="wrapHub.journal.sub">Notes &amp; Memories</span>
            </div>
          </div>
          <span class="at-wrap-card-badge purple" id="at-wrap-badge-journal" data-i18n="wrapHub.journal.badge">✍️ Notes</span>
        </div>
        <div class="at-wrap-card-body">
          <div class="at-wrap-card-pill">
            <span data-i18n="wrapHub.journal.pillLabel">Entries:</span>
            <strong data-bind="at-wrap-journal-count" data-i18n="wrapHub.journal.count">Notes logged</strong>
          </div>
        </div>
        <div class="at-wrap-card-footer">
          <span class="at-wrap-card-cta" data-i18n="wrapHub.journal.cta">Audit Journal →</span>
        </div>
      </button>

      <!-- 2b. Gear care (user request): what the kit you USED needs when you get
           home — down loft, membrane re-proof, boots, the tent, a companion's
           ticks, a bike's drivetrain. Built from THIS trip's own facts
           (js/gear-care.mjs), never from a generic article, and it writes
           nothing: care happens after the record was closed. -->
      <button type="button" class="at-wrap-card status-care" id="at-wrap-card-care" data-at-wrap-action="care" aria-label="Open the gear care plan">
        <div class="at-wrap-card-top">
          <div class="at-wrap-card-title-group">
            <span class="at-wrap-card-icon" aria-hidden="true">\uD83E\uDDFC</span>
            <div class="at-wrap-card-titles">
              <span class="at-wrap-card-name" data-i18n="wrapHub.care.name">Gear care</span>
              <span class="at-wrap-card-sub" data-i18n="wrapHub.care.sub">Wash, dry &amp; maintain</span>
            </div>
          </div>
          <span class="at-wrap-card-badge blue" id="at-wrap-badge-care" data-i18n="wrapHub.care.badge">\uD83E\uDDFC Aftercare</span>
        </div>
        <div class="at-wrap-card-body">
          <div class="at-wrap-card-pill">
            <span data-i18n="wrapHub.care.pillLabel">Steps:</span>
            <strong data-bind="at-wrap-care-count" data-i18n="wrapHub.care.count">{n} care steps</strong>
          </div>
        </div>
        <div class="at-wrap-card-footer">
          <span class="at-wrap-card-cta" data-i18n="wrapHub.care.cta">Open care plan \u2192</span>
        </div>
      </button>

      <!-- 3. Milestones & Badges -->
      <button type="button" class="at-wrap-card status-milestones" id="at-wrap-card-badges" data-at-wrap-action="badges" aria-label="View Milestones and Badges">
        <div class="at-wrap-card-top">
          <div class="at-wrap-card-title-group">
            <span class="at-wrap-card-icon" aria-hidden="true">🎖️</span>
            <div class="at-wrap-card-titles">
              <span class="at-wrap-card-name" data-i18n="wrapHub.badges.name">Milestones</span>
              <span class="at-wrap-card-sub" data-i18n="wrapHub.badges.sub">Badges &amp; Records</span>
            </div>
          </div>
          <span class="at-wrap-card-badge blue" id="at-wrap-badge-badges" data-i18n="wrapHub.badges.badge">✨ Milestones</span>
        </div>
        <div class="at-wrap-card-body">
          <div class="at-wrap-card-pill">
            <span data-i18n="wrapHub.badges.pillLabel">Records:</span>
            <strong data-bind="at-wrap-badge-count" data-i18n="wrapHub.badges.count">Trail Badges</strong>
          </div>
        </div>
        <div class="at-wrap-card-footer">
          <span class="at-wrap-card-cta" data-i18n="wrapHub.badges.cta">View Badges →</span>
        </div>
      </button>

      <!-- 4. Share & Export (user request 2026-09: the card now opens a
           small export menu instead of going straight to PDF — PDF Report,
           GPX Track (only when the trip has a loaded route) and a shareable
           Social Card image. Previously PDF "didn't work" because the card
           was the only affordance and GPX/Card were listed but never wired. -->
      <button type="button" class="at-wrap-card status-export" id="at-wrap-card-export" data-at-wrap-action="export" aria-label="Share and Export Trip" aria-haspopup="dialog">
        <div class="at-wrap-card-top">
          <div class="at-wrap-card-title-group">
            <span class="at-wrap-card-icon" aria-hidden="true">📤</span>
            <div class="at-wrap-card-titles">
              <span class="at-wrap-card-name" data-i18n="wrapHub.export.name">Share &amp; Export</span>
              <span class="at-wrap-card-sub" data-i18n="wrapHub.export.sub">PDF, GPX &amp; Card</span>
            </div>
          </div>
          <span class="at-wrap-card-badge yellow" id="at-wrap-badge-export" data-i18n="wrapHub.export.badge">✓ Ready</span>
        </div>
        <div class="at-wrap-card-body">
          <div class="at-wrap-card-pill">
            <span data-i18n="wrapHub.export.pillLabel">Exports:</span>
            <strong data-i18n="wrapHub.export.formats">PDF · GPX · Card</strong>
          </div>
        </div>
        <div class="at-wrap-card-footer">
          <span class="at-wrap-card-cta" data-i18n="wrapHub.export.cta">Export Pack →</span>
        </div>
      </button>

      <!-- The export options are a DIALOG, not a popover anchored inside the
           card (user request: "Export Pack → should show the export pack in a
           dialog"). The popover had three problems a dialog does not: it was
           clipped by the hub's own stacking context on a narrow canvas, its
           capability rows (GPX / Recorded Track) were decided at HYDRATE time
           rather than when opened — so a route added later never appeared — and
           it put a menu inside a card whose whole surface is already a button.
           atOpenWrapExportDialog (ActiveTripView.mjs) builds the rows when the
           dialog opens and mounts them in the shared modal. -->
    </div>

    <!-- NO LOGGED-TRIP STRIP (user request: "remove" — the summary, journal,
         dead-weight audit and pack review are each their OWN editable surface
         now, so a banner offering "Add a note" / "Reopen pack audit" was a
         second, narrower door to the same two things). -->
    <!-- Bottom Wrap Hub Footer (user request: the duplicate "View Full
         Summary" secondary CTA is removed — every wrap card + the
         per-card actions already open their detail surface, and the
         journal/summary view is one card away). -->
    <div class="at-wrap-hub-footer">
      <div class="at-wrap-footer-left">
        <span class="at-wrap-footer-icon" aria-hidden="true">💡</span>
        <div class="at-wrap-footer-hint">
          <strong data-i18n="wrapHub.footer.tipLabel">Tip:</strong> <span data-i18n="wrapHub.footer.hint">Complete the optional wrap tasks above, then return to your dashboard.</span>
        </div>
      </div>
      <div class="at-wrap-footer-actions">
        <button type="button" class="at-wrap-btn-primary" id="at-wrap-btn-dashboard" data-at-wrap-action="dashboard" aria-label="Return to Dashboard">
          <span aria-hidden="true">🏠</span> <span data-i18n="wrapHub.footer.dashboardCta">Return to Dashboard →</span>
        </button>
      </div>
    </div>
  </div>
  <!-- Stale-trip hero banner (user request): shown for two shapes:
       1. Pre-deploy whose planned start time has ALREADY PASSED — the weather
          briefing, gear recommendations, and countdown were computed for a
          window that is gone.
       2. Active trip whose planned window (startDate + durationDays) has ended —
          forecast and insights data is from the original trip window.
       Hidden by default; shown/hidden by atUpdateDeprecatedBanner,
       click/keyboard wired by atWireDeprecatedBanner. -->
  <div class="ov-hero-warn ov-hero-warn--deprecated" id="at-ov-hero-deprecated" role="button" tabindex="0" hidden aria-hidden="true" style="display:none;">
    <span class="warn-ic" aria-hidden="true">⏰</span>
    <div class="warn-body">
      <div class="warn-title" data-bind="at-dep-warn-title">Trip start time passed</div>
      <div class="warn-count" data-bind="at-dep-warn-sub">Weather and gear logic need an updated start time.</div>
    </div>
    <span class="warn-arrow" data-bind="at-dep-warn-cta" aria-hidden="true">Update Trip →</span>
  </div>
  <!-- Row 4: Action Execution Footer (mockup v2 .hero-footer) — step hint
       LEFT + single morphing CTA RIGHT (space-between). Five buttons share
       the same .btn-step-action chrome; atHydrateDeployBtn shows exactly
       ONE per state, so the row reads as the mockup's single morphing
       CTA (CONFIRM WEATHER BRIEFING → CONFIRM GEAR PACK (X KG) → START
       TRIP (DEPART ON TRAIL) → LOG MY TRIP IN JOURNAL → FINISH TRIP &
       VIEW SUMMARY → EXPEDITION COMPLETED ✓). -->
  <div class="hero-footer" id="at-hero-footer">
    <div class="hf-hint" id="at-footer-hint">
      <!-- Current location band (user request 2026-09): where the trip is
           RIGHT NOW — the check-in pointer (first waypoint with no check-in),
           not the planned start. Lives in the footer's status row and SHARES
           the hint slot: atHydrateDeployBtn sets exactly one mode on the row —
           .has-current-loc (icon + guidance text step aside for the pill) or
           .has-safety-copy (the blocking hazard gate / acknowledged-advisories
           summary keeps the row and the pill stands down). Tappable into the
           check-in widget. Hidden when the trip has no route waypoints or
           every waypoint is checked in, and while a Review Warnings /
           Review gear pack action is still owed (atFooterReviewPending). -->
      <div class="ha-current-loc" id="at-hero-current-loc" role="button" tabindex="0" hidden
           aria-label="Current location — open waypoint check-in" data-i18n-aria-label="at.currentLoc.aria">
        <span class="ha-current-loc-pin" aria-hidden="true">📍</span>
        <span class="ha-current-loc-name" data-bind="at-hero-current-loc-name">—</span>
        <span class="ha-current-loc-meta" data-bind="at-hero-current-loc-meta"></span>
        <span class="ha-current-loc-next" data-bind="at-hero-current-loc-next" hidden></span>
      </div>
      <span class="hint-ico" data-bind="at-footer-hint-ico" aria-hidden="true">👉</span>
       <span class="hint-txt" data-bind="at-footer-hint">Review conditions, hazards, and the forecast before starting.</span>
    </div>
    <!-- Gear and Journal used to sit here as two compact tool chips, LEFT of
         the morphing CTA with a vertical separator. They were SHORTCUTS to
         surfaces the sidebar already offers one click away, and they cost the
         only elastic element in this row its width — at 375px the hint's text
         was clipped to nothing while the chips held 219px. REMOVED (user
         request: "we have them already in the sidebar"): the rail tab
         (gear-checklist / journal) is the one door to each, the gear count
         lives in the hero chip row (.ha-stat[data-stat="gear"]) and the
         journal's state in the trail step, and the side panels they used to
         reveal are still routed by atRoutePanelToSideInspector. -->
    <!-- The checks chip and the single morphing CTA are ONE cluster, in this
         order: the chip is the state of the start (what is still optional),
         the CTA is the action (go). It used to be a sibling of .hf-hint
         between the hint and the CTA, which under its space-between packing
         parked it in the middle of the row — its x position moved with the
         length of the hint text, and the hint (the only elastic child) had to
         be measured around a rigid middle item. Inside the cluster the chip is
         a fixed neighbour of the CTA: the hint keeps the whole left side, and
         the pair stays together when the row wraps.

         The chip is shown/hidden by atHydrateDeployBtn from the SAME three
         predicates its rows use (showWarn / atFooterMealPlanPillShown /
         atFooterGearPillShown) — it is derived, never a fourth rule, so it can
         never claim a check is owed that no row would list, and it stands down
         for an unacknowledged hazard for free: all three already do. It
         expands into an inline list under the footer, not a popover: the
         footer is the hero's last row, so a popover would have to open upward
         into the hero (clipping + positioning + focus trap) for three rows. -->
    <div class="hf-btn-group">
      <button type="button" class="predep-checks-chip" id="at-predep-checks-chip" hidden
              aria-expanded="false" aria-controls="at-predep-checks-panel"
              aria-label="Pre-departure checks" data-i18n-aria-label="at.footer.checksAria">
        <span class="predep-checks-ico" aria-hidden="true">📋</span>
        <span class="predep-checks-label" data-i18n="at.footer.checks">Pre-departure checks</span>
        <!-- WHICH reviews are owed, named on the chip itself (user report:
             "the gear pack review or the meals planner review warnings are now
             missing"). They were not missing — they moved into the list this
             chip opens — but a collapsed list made them unreachable at a
             glance: the chip said only how MANY were open, so "2 open" never
             told you the pack and the plan were the two, and below 900px (where
             the caption is dropped) it was an icon and a number. The names are
             the chip's own copy, written by atHydrateDeployBtn from the SAME
             three predicates that show the rows, in the rows' own order
             (warnings → meals → gear). Empty when nothing is owed, which is
             also when the chip is hidden. -->
        <span class="predep-checks-what" data-bind="at-predep-checks-what"></span>
        <span class="predep-checks-status" data-bind="at-predep-checks-status"></span>
        <span class="predep-checks-chev" aria-hidden="true">▾</span>
      </button>
      <button type="button" class="btn-step-action amber deploy-btn pre-deploy" id="at-deploy-btn" aria-label="Continue trip setup" data-i18n-aria-label="at.cta.continueSetup">
        <span class="deploy-icon" aria-hidden="true">🚀</span>
        <span class="deploy-label" data-i18n="at.cta.startTrip">START TRIP (DEPART ON TRAIL)</span>
      </button>
      <!-- User request: the CONFIRM WEATHER BRIEFING CTA matches the hero
           CTA color (amber, same .btn-step-action.amber as #at-deploy-btn)
           instead of the old cyan — the step reads as one continuous CTA.
           warn-red/warn-amber still override on advisories. -->
      <button type="button" class="btn-step-action amber confirm-cta confirm-weather" id="at-confirm-weather-cta" style="display:none;" aria-label="Confirm conditions briefing" data-i18n-aria-label="at.cta.confirmBriefingAria">
        <span class="cta-ico" aria-hidden="true">✅</span>
        <span class="cta-label" data-i18n="at.cta.confirmBriefing">CONFIRM &amp; CONTINUE</span>
      </button>
      <button type="button" class="btn-step-action emerald confirm-cta confirm-gear" id="at-confirm-gear-cta" style="display:none;" title="Confirm gear packing" aria-label="Confirm gear packing" data-i18n-aria-label="at.cta.reviewGearAria" data-i18n-title="at.cta.reviewGearTitle">
        <span class="cta-ico" aria-hidden="true">🎒</span>
        <span class="cta-label" data-i18n="at.cta.reviewGear">CONFIRM GEAR PACK</span>
      </button>
      <!-- User request: once the trip is LIVE the trail step's deploy row
           shows this CTA instead of the deploy button — LOG MY TRIP is what
           moves the user to the Journal (deploy itself keeps them on the
           trail step). Shown/hidden by atHydrateDeployBtn. -->
      <button type="button" class="btn-step-action purple confirm-cta confirm-log" id="at-log-trip-cta" style="display:none;" title="Log your trip in the Journal" aria-label="Log my trip" data-i18n-aria-label="at.cta.logTripAria" data-i18n-title="at.cta.logTripTitle">
        <span class="cta-ico" aria-hidden="true">📓</span>
        <span class="cta-label" data-i18n="at.cta.logTrip">LOG MY TRIP IN JOURNAL</span>
      </button>
      <!-- User request: once LOG MY TRIP marks the trail step done, this CTA
           replaces it (the final action of a live trip). Shown/hidden by
           atHydrateDeployBtn. -->
      <button type="button" class="btn-step-action emerald confirm-cta confirm-finish" id="at-finish-trip-cta" style="display:none;" title="Finish the trip and view your debrief" aria-label="Finish trip" data-i18n-aria-label="at.cta.finishTripAria" data-i18n-title="at.cta.finishTripTitle">
        <span class="cta-ico" aria-hidden="true">🏁</span>
        <span class="cta-label" data-i18n="at.cta.finishTrip">FINISH TRIP &amp; VIEW SUMMARY</span>
      </button>
    </div>
    <!-- The checks list itself: the SAME three buttons, ids and data-wired-*
         guards, moved out of the hint row into rows of their own. Keeping the
         elements (rather than rebuilding rows and re-pointing the wires) is
         what makes this a layout change: atWireFooterWarnBtn /
         atWireFooterHydrationBtn / atWireFooterGearBtn keep finding their
         button by id, and atHydrateDeployBtn keeps setting each one's
         display from its own predicate. A row is therefore only ever present
         when its check is actually OWED — there is no "done" row to render,
         which is why the list carries no per-row status dot: every row in it
         is open by definition. -->
    <div class="predep-checks-panel" id="at-predep-checks-panel" hidden>
      <!-- The list's own caption, and the ONE place the list says these checks
           are optional (the chip's accessible name says it a second time, for a
           reader who enters by the chip). It used to be stamped on every row's
           label, aria AND title as well — three more copies of the same
           disclaimer in ~120px (user request: "remove duplicated info … we
           mention optional many items"). Each row now spends its label on the
           SUBJECT and its second line on the STATE.

           The row icons stay emoji: this footer's whole vocabulary is emoji
           (the hint glyph, the hero chips), and one inline SVG among three
           would read as a different family. They are the icon positions the
           emoji-presentation audit already lists for an eventual SVG swap —
           the tile behind them is what makes them a deliberate icon slot rather
           than a glyph floating in a sentence. -->
      <div class="predep-checks-note" data-i18n="at.footer.checksNote">Optional reviews — they never block your start.</div>
      <!-- Warning action: shown only while unconfirmed weather advisories
           exist — the hint text carries the red/yellow (HIGH/MED) breakdown,
           and this button opens the hazards review (atReviewHazards). -->
      <button type="button" class="hint-warn-btn predep-checks-row" id="at-footer-warn-btn" hidden aria-label="Review Trip Insights &amp; Warnings" data-i18n-aria-label="at.footer.warnAria">
        <span class="predep-checks-row-ico" aria-hidden="true">🚩</span>
        <span class="predep-checks-row-txt">
          <span class="warn-btn-label predep-checks-row-label">Warnings</span>
          <span class="predep-checks-row-sub">See what the forecast flags on this route</span>
        </span>
        <span class="predep-checks-row-go" aria-hidden="true">›</span>
      </button>
      <!-- Hydration & nutrition: BETWEEN the weather and gear rows, because
           that is the order the subjects run in — conditions, then food +
           water, then the pack. Shown while the hydrationNutrition plugin is
           on, the trip is pre-deploy, and the plan is not CONFIRMED yet
           (picks alone do not clear it — see atMealPlanPending); tapping opens
           the hydration-and-nutrition panel, where the meals are picked and
           where its CTA confirms them. The second line is written by
           atHydrateDeployBtn from the plan's own count, so it never says
           "nothing planned" over a picked day. -->
      <button type="button" class="hint-warn-btn predep-checks-row hint-hydration-btn warn-amber" id="at-footer-hydration-btn" hidden aria-label="Review meals &amp; hydration" data-i18n-aria-label="at.footer.hydrationAria">
        <span class="predep-checks-row-ico" aria-hidden="true">🍽️</span>
        <span class="predep-checks-row-txt">
          <span class="hydration-btn-label predep-checks-row-label">Meals &amp; water</span>
          <span class="predep-checks-row-sub">Nothing planned yet</span>
        </span>
        <span class="predep-checks-row-go" aria-hidden="true">›</span>
      </button>
      <!-- Gear pack: shown while the trip is pre-deploy and the pack has not
           been confirmed (packedComplete unset); tapping opens the
           gear-checklist full panel (Confirm Gear Packed →
           globalFinishPacking). -->
      <button type="button" class="hint-warn-btn predep-checks-row hint-gear-btn warn-amber" id="at-footer-gear-btn" hidden aria-label="Review the gear pack" data-i18n-aria-label="at.footer.gearAria">
        <span class="predep-checks-row-ico" aria-hidden="true">🎒</span>
        <span class="predep-checks-row-txt">
          <span class="gear-btn-label predep-checks-row-label">Gear pack</span>
          <span class="predep-checks-row-sub">Nothing packed yet</span>
        </span>
        <span class="predep-checks-row-go" aria-hidden="true">›</span>
      </button>
    </div>
  </div>
</section>
`;

// P4.2: 4 briefing cards in deterministic order. Each card has the mockup's
// Removed: 4 static placeholder briefing card templates (AT_CARD_WEATHER, LUNAR,
  // ADVISORY, PITCHES) — these were placeholder cards, not real widgets.
  // Active trip workspace uses widget slots (slot-weather-at, etc.) instead.
  // User request: include My Notes slot in the briefing grid below the risks card.
  // User request: the Notes widget occupies a single column (one slot),
  // not the full briefing-grid width — drop the grid-column: 1 / -1 span
  // so it lays out as one grid cell like the other briefing cards.
// My Notes (slot-briefing-notes-at) no longer has its own briefing strip —
// the slot lives inside the Everything Else grid (AT_SECONDARY_GRID_TEMPLATE)
// so it is arranged/hidden/ordered like every other secondary card.

// ── AT-20: Inspector panels ──────────────────────────────────────
// Lightweight templates for hydration, gear checklist, and map
// panels. Combined with the journal sidebar into a single inspector
// template set via globalRightInspector.setContent().

// Inspector panel templates extracted to *FullWidget.mjs files.
// AT_INSPECTOR_TODAY, TIMER, CELESTIAL, INSIGHTS, SCORE, HYDRATION,
// GEAR, MAP, DEBRIEF, WEATHER, PITCH templates now live in their own
// widget files at src/views/widgets/*Full.mjs. The combined template
// below references window.*FullTemplate globals.

// Combined inspector content — panels only (rail moved to shell rail).
// The legacy DebriefFull (at-insp-debrief) is RETIRED (user request): its
// Distance/Ascent/Days/Packed tiles duplicated SummaryFullWidget's stats
// with different field reads, and the routed 'summary' panel (mountSummaryFull)
// is the single right-panel summary. DebriefFullWidget stays registered for
// non-AT consumers (TripDialer's wrap summary, legacy NavigationController
// tab mapping), but it no longer mounts inside the Active Trip inspector.
var AT_INSPECTOR_TEMPLATE = '<div class="at-inspector-panels" id="at-inspector-panels">' + '<div id="at-insp-journal"></div>' + (window.JournalFullTemplate || '') + (window.WeatherFullTemplate || '') + (window.ActiveTripFullTemplate || '') + (window.SummaryFullTemplate || '') + (window.InsightsFullTemplate || '') + (window.ScoreFullTemplate || '') + (window.CelestialFullTemplate || '') + (window.TimerFullTemplate || '') + (window.HydrationTrackerFullTemplate || '') + (window.GearFullTemplate || '') + (window.PackWeightSummaryFullTemplate || '') + (window.MapFullTemplate || '') + (window.PitchFullTemplate || '') + (window.ElevationProfileFullTemplate || '') + (window.NotesFullTemplate || '') + '</div>';

// AT_OVERVIEW_TEMPLATE REMOVED — merged into AT_HERO_TEMPLATE above.

// ── AT-9: Focus card grid + section head ───────────────────────────
// Mirrors mockup :1927–1933 — .ov-section-head "Focus" label with
// count badge + .ov-grid 2-col container. Cards populated by widget mounts.
var AT_FOCUS_GRID_TEMPLATE = `
  <div class="ov-section" id="ov-focus-section">
    <div class="ov-section-head" id="ov-focus-head" role="button" tabindex="0" aria-controls="ov-focus-section" aria-expanded="true">
      <span class="lbl"><span class="ic" aria-hidden="true">🎯</span> Focus</span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="ov-focus-count" data-bind="ov-focus-count">0</span>
      <span class="dw-sec-tools">
        <button type="button" class="dw-sec-tool" data-dw-sec-action="expand" aria-label="Expand all widgets" title="Expand all">⊞</button>
        <button type="button" class="dw-sec-tool" data-dw-sec-action="collapse" aria-label="Collapse all widgets" title="Collapse all">⊟</button>
      </span>
      <span class="ov-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="ov-grid" id="ov-focus-grid">
      <!-- Cards populated by WidgetRegistry → data-widget attributes.
           data-widget-cat drives the filter-bar pills (dashboard taxonomy:
           planning / weather / celestial / discovery / trips / gear /
           activity) — atUpdateCanvasTools counts + filters on it. -->
      <!-- User request: Trip Prep is the highest-priority Focus widget — it
           is the FIRST slot so it shows at the top of the Focus grid. -->
      <div id="slot-trip-dialer-at" data-widget="TripDialer" data-widget-cat="planning" data-widget-tint="slate-light"></div>
      <!-- Trip Route (user request): the trip's route / start → destination →
           waypoints card belongs in FOCUS on the Active Trip and Trail steps,
           where the route IS the thing being followed. It lives in this grid
           as its TEMPLATE home so the first paint (before any step layout has
           run) already shows it here; the step lists still demote it on the
           planning steps (weather / gear), which is why those keep it in
           AT_STEP_SECONDARY_SLOTS. -->
      <div id="slot-trip-route-at" data-widget="TripRoute" data-widget-cat="trips" data-widget-tint="emerald-light"></div>
      <!-- No Travel Helper card (user request 2026-10-17: "remove the
           travelhelperwidget it is not in used"). The slot, its step-table
           entries and the default-hidden rule that kept it off the canvas are
           gone with the module. On the Active Trip the two actions live in the
           panel footer — #atf-sos-btn and #atf-problem-btn — and the advice
           list is the rail sheet's. -->
      <div id="slot-insights-at" data-widget="Insights" data-widget-cat="planning" data-widget-tint="teal"></div>
      <div id="slot-score-at" data-widget="Score" data-widget-cat="planning" data-widget-tint="teal-light"></div>
      <div id="slot-timer-at" data-widget="Timer" data-widget-cat="activity" data-widget-tint="slate"></div>
      <div id="slot-pitch-at" data-widget="Pitch" data-widget-cat="planning" data-widget-tint="forest"></div>
      <div id="slot-hydration-at" data-widget="HydrationTracker" data-widget-cat="activity" data-widget-tint="sky-light"></div>
      <div id="slot-water-radar-at" data-widget="NearbyTrails" data-widget-cat="activity" data-widget-tint="emerald-light"></div>
      <div id="slot-map-at" data-widget="Map" data-widget-cat="trips" data-widget-tint="emerald" style="display:none"></div>
      <div id="slot-celestial-at" data-widget="Skyline" data-widget-cat="celestial" data-widget-tint="amber"></div>
      <div id="slot-celestial-outlook-at" data-widget="CelestialOutlook" data-widget-cat="celestial" data-widget-tint="violet"></div>
      <div id="slot-debrief-at" data-widget="Debrief" data-widget-cat="trips" data-widget-tint="slate-dark" style="display:none"></div>
      <div id="slot-elevation-at" data-widget="ElevationProfile" data-widget-cat="trips" data-widget-tint="emerald-dark" style="display:none"></div>
      <div id="slot-gearpack-at" data-widget="GearPack" data-widget-cat="gear" data-widget-tint="red" class="span-2"></div>
      <div id="slot-journal-at" data-widget="Journal" data-widget-cat="trips" data-widget-tint="brown" class="span-2"></div>
    </div>
    <div class="ov-empty-state" id="ov-focus-empty" hidden aria-hidden="true">
      <span class="ov-empty-ic" aria-hidden="true">🎯</span>
      <span class="ov-empty-txt">No focus items configured.</span>
    </div>
  </div>
`;
// ── AT-10: Everything-else section ────────────────────────────
// Mirrors the mockup's .ov-section-head "Everything Else" label with
// a secondary grid below the Focus section. Hosts remaining widgets
// that don't fit in the Focus grid.
var AT_SECONDARY_GRID_TEMPLATE = `
  <div class="ov-section" id="ov-secondary-section">
    <div class="ov-section-head" id="ov-secondary-head" role="button" tabindex="0" aria-controls="ov-secondary-section" aria-expanded="false">
      <span class="lbl"><span class="ic" aria-hidden="true">📋</span>Everything Else</span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="ov-secondary-count" data-bind="ov-secondary-count">0</span>
      <span class="dw-sec-tools">
        <button type="button" class="dw-sec-tool" data-dw-sec-action="expand" aria-label="Expand all widgets" title="Expand all">⊞</button>
        <button type="button" class="dw-sec-tool" data-dw-sec-action="collapse" aria-label="Collapse all widgets" title="Collapse all">⊟</button>
      </span>
      <span class="ov-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="ov-grid ov-secondary-grid" id="ov-secondary-grid">
      <!-- Secondary cards populated by WidgetRegistry -->
      <div id="slot-weather-at" data-widget="Forecast" data-widget-cat="weather" data-widget-tint="sky"></div>
      <!-- User request: the Timeline widget occupies a single grid column. -->
      <div id="slot-weather-timeline-at" data-widget="WeatherTimeline" data-widget-cat="weather" data-widget-tint="sky" class="span-1"></div>
      <div id="slot-lunar-at" data-widget="LunarPhase" data-widget-cat="celestial" data-widget-tint="indigo"></div>
      <!-- Trail Tips belongs to the travelHelper plugin (user decision
           2026-10-18), so the tint is that plugin's own amber-light —
           audit:widget-tints holds this attribute to
           fixtures/plugin-surfaces.json5, which is the owner. -->
      <div id="slot-mission-tips-at" data-widget="TrailTips" data-widget-cat="planning" data-widget-tint="amber-light"></div>
      <!-- User request: My Notes is a regular Everything Else card — it
           previously rendered in a separate #at-briefing-grid strip below
           the sections. The slot now lives in this grid so it follows the
           same arrange/visibility/empty-state rules as the other cards. -->
      <div id="slot-briefing-notes-at" data-widget="Notes" data-widget-cat="planning" data-widget-tint="slate-light"></div>
    </div>
    <div class="ov-empty-state" id="ov-secondary-empty" hidden aria-hidden="true">
      <span class="ov-empty-ic" aria-hidden="true">📋</span>
      <span class="ov-empty-txt">No additional items configured.</span>
    </div>
  </div>
`;
// ── AT filter pills bar (dashboard parity) ─────────────────────────
// Mirrors the Dashboard's CANVAS_FILTERS_BAR_TEMPLATE: the All pill +
// dynamic category pills (#at-cat-pills, filled by atUpdateCanvasTools
// from the ov-grid slots' data-widget-cat) with the ⚙️ Customize button
// in a dashboard-style .canvas-tools wrapper. The shared .canvas-filters-
// bar / .pill / .cat-count styles are global (DashboardView.html +
// _dashboard-widgets.css), so the bar inherits the dashboard look with
// no new CSS. Customize wiring stays in atWireCanvasHead (unchanged).
var AT_FILTERS_BAR_TEMPLATE = '<div class="canvas-filters-bar" id="at-filters-bar">'
  + '<span class="canvas-filters">'
  // Collapsed display, dashboard parity: the chip is the ONE always-visible
  // control and it owns the rail to its right (inside #at-canvas-tools, where
  // the delegated pill handler and the tests already look). The rail is hidden
  // by DEFAULT in the shared CSS, so a no-JS/private-mode load renders collapsed
  // instead of flashing the whole rail. The chip carries aria-expanded +
  // aria-controls, Escape and outside-clicks collapse it, and its .cat-count
  // (synced by atUpdateCanvasTools) keeps reading out how many widgets the
  // ACTIVE filter is showing — a collapsed bar never hides a live filter.
  + '<button type="button" class="canvas-filters-ctrl" id="at-filters-ctrl" aria-expanded="false" aria-controls="at-cat-pills-wrap">'
  + '<span class="ctrl-ico" aria-hidden="true">◂</span>'
  + '<span data-i18n="dashboard.canvas.filter.label">Filters</span>'
  + '<span class="cat-count" id="at-filters-count">0</span>'
  + '</button>'
  + '</span>'
  + '<div class="canvas-tools" id="at-canvas-tools">'
  + '<span class="canvas-filters-rail" id="at-cat-pills-wrap">'
  // The All pill shows a literal label + its count. data-i18n lives on the
  // inner label span (NOT the button) so the i18n walker's textContent write
  // never wipes the .cat-count sibling (user request: pill labeled All).
  + '<button type="button" class="pill on" data-filter="all" aria-pressed="true">'
  + '<span data-i18n="dashboard.canvas.filter.all">All</span> <span class="cat-count">0</span>'
  + '</button>'
  + '<span id="at-cat-pills"></span>'
  + '</span>'
  // Customize stays OUT of the rail (dashboard parity, user decision after
  // trying it inside): it is an ACTION, not a filter, and it was unreachable
  // the moment the chip collapsed the row. It never changes the active filter —
  // the delegated pill handler resolves `.pill[data-filter]`.
  + '<button type="button" class="canvas-tools-customize" id="at-btn-customize" aria-label="Customize trip widgets" data-i18n-aria-label="dashboard.canvas.customize" title="Customize trip widgets" data-i18n-title="dashboard.canvas.customize" aria-haspopup="true" aria-expanded="false">'
+ '<span class="canvas-tools-customize-dots" aria-hidden="true"><span></span><span></span><span></span></span>'
+ '</button>'
  + '</div>'
  + '</div>';

// ── Collapsed filter bar (dashboard parity) ─────────────────────────────────
// Layout: [ chip ] [ rail: All · category pills ] [ ⚙ Customize ] — the chip
// reveals the FILTER ROW only; Customize sits outside the rail and is
// therefore always visible, collapsed or not, exactly as on the dashboard.
// Same contract as DashboardView's chip, resolved by ID so the two views can
// never toggle each other's bar. The preference is the SHARED
// td_filtersBarExpanded flag on purpose: "I want the filter rail open" is one
// user preference, not two — and it is a flat key like its td_widget_*
// siblings so it survives resetOwned(). Collapsed is the fail-closed default
// (missing key, private mode, or a throwing read all mean collapsed).
var AT_FILTERS_BAR_ID = 'at-filters-bar';
var AT_FILTERS_EXPANDED_KEY = 'td_filtersBarExpanded';

function atFiltersBarEl() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  return document.getElementById(AT_FILTERS_BAR_ID);
}

function atFiltersCollapsed() {
  if (typeof window === 'undefined') return true;
  try {
    var v = window.localStorage && window.localStorage.getItem(AT_FILTERS_EXPANDED_KEY);
    return v !== 'true';
  } catch (_) {
    return true;
  }
}

function atSetFiltersBarExpanded(expanded) {
  var next = expanded === true;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Write only on a real change — the arrange pass re-asserts this on every
      // rebuild and a per-pass localStorage write is pure churn.
      var stored = next ? 'true' : 'false';
      if (window.localStorage.getItem(AT_FILTERS_EXPANDED_KEY) !== stored) {
        window.localStorage.setItem(AT_FILTERS_EXPANDED_KEY, stored);
      }
    }
  } catch (_) { /* private mode / read-only storage — state stays in-memory */ }
  var bar = atFiltersBarEl();
  if (bar && bar.classList) {
    bar.classList.toggle('canvas-filters-bar--collapsed', !next);
    bar.classList.toggle('canvas-filters-bar--expanded', next);
  }
  if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    var ctrl = document.getElementById('at-filters-ctrl');
    if (ctrl && typeof ctrl.setAttribute === 'function') ctrl.setAttribute('aria-expanded', next ? 'true' : 'false');
  }
}

// One Escape + one outside-click listener per document, not per mount: both
// re-resolve the bar and chip by id, so a canvas rebuild is handled without
// stacking a listener on every arrange pass.
var _atFiltersEscapeHandler = null;
var _atFiltersOutsideHandler = null;

function atInitFiltersBar() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  var bar = atFiltersBarEl();
  if (!bar) return;
  var ctrl = document.getElementById('at-filters-ctrl');
  if (!ctrl || typeof ctrl.addEventListener !== 'function') return;

  // Re-assert the stored preference BEFORE the once-per-element early return:
  // the arrange pass has just replaced the bar, so the classes must be
  // reapplied even though the listeners below are already bound.
  atSetFiltersBarExpanded(!atFiltersCollapsed());

  if (bar.dataset && bar.dataset.atFiltersWired === 'true') return;
  if (bar.dataset) bar.dataset.atFiltersWired = 'true';

  ctrl.addEventListener('click', function () {
    atSetFiltersBarExpanded(!(bar.classList && bar.classList.contains('canvas-filters-bar--expanded')));
  });

  if (typeof document.addEventListener !== 'function') return;
  if (!_atFiltersEscapeHandler) {
    // Escape collapses and hands focus back to the chip, so a keyboard user
    // never ends up focused on a pill that just went away.
    _atFiltersEscapeHandler = function (e) {
      if (!e || e.key !== 'Escape') return;
      var b = atFiltersBarEl();
      if (!b || !b.classList || !b.classList.contains('canvas-filters-bar--expanded')) return;
      atSetFiltersBarExpanded(false);
      var c = document.getElementById('at-filters-ctrl');
      if (c && typeof c.focus === 'function') c.focus();
    };
    document.addEventListener('keydown', _atFiltersEscapeHandler, true);
  }
  if (!_atFiltersOutsideHandler) {
    // Clicking outside the bar collapses it. Deliberately NOT a blur handler on
    // the chip: the rail's pills are focusable siblings, so blur fires the
    // moment a user clicks a pill to pick a filter.
    _atFiltersOutsideHandler = function (e) {
      var b = atFiltersBarEl();
      if (!b || !b.classList || !b.classList.contains('canvas-filters-bar--expanded')) return;
      var t = e && e.target;
      if (t && typeof b.contains === 'function' && b.contains(t)) return;
      atSetFiltersBarExpanded(false);
    };
    document.addEventListener('click', _atFiltersOutsideHandler, true);
  }
}

// 2-column grid: hero full-width above, card grid + side panel below.
// User request: the Trip Map Preview card is In-App Map plugin-owned. Uses
// the canonical globalIsPluginEnabled gate (tier + dependencies + the
// plugin_map storage marker) with the same localStorage fallback as the
// registry/designer gates. Also used by atRefreshTripMapPreview at
// hydration time so runtime plugin toggles hide the card too.
function atMapPluginEnabled() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled('map');
    }
    if (typeof window !== 'undefined' && window.localStorage &&
        typeof window.localStorage.getItem === 'function') {
      return window.localStorage.getItem('plugin_map') !== 'false';
    }
  } catch (_) {}
  return true;
}

var AT_CANVAS_TEMPLATE =
  // Canvas head carries the breadcrumb navigation badges: ← Dashboard
  // returns to the dashboard, ← Trip Designer reopens the designer in edit
  // mode with the deployed draft restored (both flip globalShellMode so the
  // owning view re-mounts).
  // TODO-item: the ⚙️ Customize canvas-tools bar is reused here — the SAME
  // .ul-cta button + globalOpenDashboardCustomize popover the dashboard
  // uses (generalized to resolve the ov-* grids when deployed). Wiring in
  // atWireCanvasHead; arrangement applied by globalArrangeActiveTripWidgets.
  // Canvas zone wrapper (parity with .dashboard-canvas-zone): one element
  // around the whole Active Trip canvas so the auto-hide left padding has a
  // SINGLE owner. Before this the four canvas blocks each carried their own
  // inset (head 4px, hero 14px margin, filter bar 20px, grid 14px) and all
  // four started inside the 22px auto-hide peek strip, so the revealed
  // sidebar covered them — the dashboard already solved this with its own
  // zone wrapper, and the AT had no equivalent. See
  // src/views/ActiveTripView.html (.at-canvas-zone) for the rules.
  '<div class="at-canvas-zone">' +
  '<div class="at-canvas-head">' +
    // THE TWO WAYS OUT, then the thing you are looking at. Placing them
    // together is what makes the row read as one navigation unit: they are both
    // back badges, and a back badge parked on its own halfway down a hero
    // footer reads as a stray control. They follow the identity block — the
    // surface name, rather than three loose items in a row.
    //
    // The two are NOT the same action and must not read as one. "← Dashboard"
    // leaves the surface; "← Trip Designer" opens the plan, and it is stateful
    // — it becomes a locked 🔒 "Trip started" while the trip is underway, and
    // "New trip" once it is finished (atSyncCanvasHeadLock). That behaviour is
    // why the pair can sit side by side but can never collapse into a single
    // back control. The designer button keeps its id and its click handler, so
    // every caller (openTripDesigner, TripDialerFullWidget) is unaffected by
    // where it sits.
    //
    // Two former stage readouts are gone from this row: the trip-state capsule
    // ("Planning & Prep" / "Live on Trail" / "Completed Expedition", hardcoded
    // English, no i18n keys) and, now, the journey band itself — that one is the
    // Trip Designer's (user request). The stage a trip is really at is stated
    // below by the roadmap's three phases, which name the same stages from the
    // same owner.
    '<button type="button" class="at-qa-btn at-qa-btn-back" id="at-btn-back-dashboard" aria-label="Back to Dashboard">← Dashboard</button>' +
    '<button type="button" class="at-qa-btn at-qa-btn-back" id="at-btn-back-designer" aria-label="Back to Trip Designer">← Trip Designer</button>' +
    '<div class="at-canvas-title-group">' +
      '<h2 class="at-canvas-title">Current Trip</h2>' +
    '</div>' +
  '</div>' +
  AT_HERO_TEMPLATE +
  // Filter bar (dashboard parity): the ⚙️ Customize button moved out of the
  // head into AT_FILTERS_BAR_TEMPLATE — the same row the dashboard renders
  // under its hero (user request: filter pills on the Active Trip).
  AT_FILTERS_BAR_TEMPLATE +
  '<div class="at-canvas-grid" id="at-canvas-grid">' +
    '<div class="at-canvas-main" id="at-canvas-main">' +

      '<div class="at-card-grid" id="at-card-grid">' +
        AT_FOCUS_GRID_TEMPLATE +
        AT_SECONDARY_GRID_TEMPLATE +
      '</div>' +
    '</div>' +
    '<aside class="at-canvas-side" id="at-canvas-side" aria-label="Side panel">' +
      '<button type="button" class="at-side-collapse-btn" id="at-side-collapse-btn" aria-label="Collapse sidebar" title="Collapse sidebar" data-i18n-aria-label="at.sidebar.collapse" data-i18n-title="at.sidebar.collapse" aria-expanded="true"><span class="at-side-collapse-arrow" aria-hidden="true">›</span></button>' +
      // Briefing side panel — TODO-item polish: hardcoded hex top border
      // + inline copy styles moved to token classes (.at-side-briefing*).
      '<div class="at-side-panel at-side-briefing">' +
        '<div class="at-side-head">' +
          '<div class="at-side-title"><span class="emoji">📋</span> Briefing</div>' +
        '</div>' +
        // User request: the overview cards (Route/Sun/Conditions/Lunar/
        // Quick Risks) render first — the My Notes section sits BELOW the
        // Quick Risks card, not above the whole briefing.
        '<div id="at-canvas-inspector"></div>' +
        '<div class="at-side-briefing-copy" id="at-side-briefing-content"></div>' +
      '</div>' +
      // Active Trip side panel — mounts the mockup-matched ActiveTripFullWidget
      '<div class="at-side-panel at-side-activetrip" id="at-side-activetrip-panel" style="display:none;">' +
        '<div id="at-canvas-inspector-activetrip"></div>' +
      '</div>' +
      // Journal side panel — mounts the mockup-matched JournalFullWidget
      '<div class="at-side-panel at-side-journal" id="at-side-journal-panel" style="display:none;">' +
        '<div id="at-canvas-inspector-journal"></div>' +
      '</div>' +
      // Shared Trip Map Preview card (window.TripMapPreviewCard — loaded
      // before this module in index-shell.html). Same surface as the Trip
      // Designer's canvas-side card; atRefreshTripMapPreview hydrates it
      // from the draft + the route referenced by draft.routeId. Its CSS
      // (.td-canvas-map-card & friends) lives in TripDesignerView.html,
      // which is always included in index-shell.html, so both hosts get
      // identical styling without a second copy. Renders BELOW the Briefing
      // panel (user request).
      // User request: gated on the In-App Map plugin — with the plugin off,
      // the card never enters the DOM (atRefreshTripMapPreview re-checks at
      // hydration time so a runtime toggle also hides it).
      (atMapPluginEnabled() && typeof window !== 'undefined' && window.TripMapPreviewCard && window.TripMapPreviewCard.TEMPLATE
        ? window.TripMapPreviewCard.TEMPLATE : '') +
      // Gear Pack right panel — the Gear checklist's side surface (user
      // request): wraps the weight breakdown and category breakdown into ONE
      // chrome panel with its own head. Hidden by default; shown when the
      // Gear Pack rail tab (gear-checklist) is selected via globalShowPanel
      // routing (atRoutePanelToSideInspector).
      '<div class="at-side-panel at-side-gear" id="at-side-gear-panel" style="display:none;">' +
        '<div class="at-side-head">' +
          '<div class="at-side-title"><span class="emoji">🎒</span> Gear Pack Companion</div>' +
        '</div>' +
        // User request: the dedicated progress-wrap host card was removed —
        // the GearPackWidget keeps its progress bar + Pack Summary / Clear
        // packed INSIDE the widget card (the default, no progressHost prop).
        // Weight card is collapsible too (user request, #59) — same chevron
        // pattern as category + hydration; collapsed keeps the .gw-head.
        '<div class="at-side-card at-side-collapsible" id="at-side-gear-weight" style="border-top:3px solid var(--accent,#06b6d4);">' +
          '<button type="button" class="at-side-collapse-btn" data-at-collapse="weight" aria-expanded="true" aria-controls="at-side-weight-content" aria-label="Collapse Weight Breakdown" title="Collapse">▾</button>' +
          '<div id="at-side-weight-content"></div>' +
        '</div>' +
        // Hydration & Nutrition card (user request): mirrors the planner
        // widget and is the single source of truth for the pack's derived
        // Water/Food/Electrolytes rows — hovering it highlights those rows
        // in the checklist (td:hydration-hover, handled by GearPackWidget).
        // Both cards are collapsible (user request) — the chevron toggles
        // .collapsed and the widget head stays as the collapsed header.
        '<div class="at-side-card at-side-collapsible" id="at-side-gear-hydration" style="border-top:3px solid #38bdf8;">' +
          '<button type="button" class="at-side-collapse-btn" data-at-collapse="hydration" aria-expanded="true" aria-controls="at-side-hydration-content" aria-label="Collapse Hydration &amp; Nutrition Planner" title="Collapse">▾</button>' +
          '<div id="at-side-hydration-content"></div>' +
        '</div>' +      '</div>' +
    '</aside>' +
    // The visible label names the panel the reader lands on, and it is REWRITTEN
    // per panel by atSetSideTabLabel (`data-at-side-tab-label` is the stable hook
    // — the i18n attribute is deleted on the first override, so it cannot be the
    // selector). The dict key here is the before-any-panel-switch value.
    '<button type="button" class="at-side-expand-tab" id="at-side-expand-tab" aria-controls="at-canvas-side" aria-label="Expand sidebar" title="Expand sidebar" data-i18n-aria-label="at.sidebar.expand" data-i18n-title="at.sidebar.expand" hidden><span class="at-side-expand-arrow" aria-hidden="true">‹</span> <span data-at-side-tab-label data-i18n="at.sidebar.previewTab">Briefing</span></button>' +
  '</div>' +
  '</div>';

function atSetBind(canvas, key, value) {
  if (!canvas || !key) return;
  if (value === undefined || value === null) return;
  try {
    const el = canvas.querySelector('[data-bind="' + key + '"]');
    if (el) {
      try { el.textContent = String(value); } catch (_) { /* non-writable property */ }
    }
  } catch (_) { /* canvas.querySelector may be absent in test stubs */ }
}

function atReadTripDraft() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage && window.localStorage.getItem(AT_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        // Require at least origin + activity + startDate for a usable draft.
        if (parsed.origin && parsed.activity && parsed.startDate) return parsed;
      }
    }
  } catch (_) { /* malformed JSON — fall through */ }
  return null;
}

// Lenient draft read for the countdown surfaces: returns the raw draft
// (or null) WITHOUT the origin+activity gate, so a trip whose startDate is
// set but whose origin/activity are missing (e.g. coordinates-only origin)
// still gets its "Starts in" countdown — the timer only needs startDate.
function atReadRawTripDraft() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage && window.localStorage.getItem(AT_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (_) { /* malformed JSON — fall through */ }
  return null;
}

// Resolve the draft backing the Trip Summary panel (user request: real
// data). The live draft when the trip is in flight; for a COMPLETED trip
// the draft key is cleared at finish (atClearActiveTripState), so fall
// back to the most recent ARCHIVED history entry. The entry repeats the
// key trip facts at the top level (title/origin/activity/durationDays and
// the distance/ascent/days atArchiveCompletedTrip now copies there) and
// carries the plan under missionParams — flatten both, top-level first,
// so the real finished-trip stats always win over the server result.
function atResolveTripSummaryDraft() {
  var draft = atReadTripDraft();
  if (draft) return draft;
  // Partial-draft trips (coords-only origin / empty activity) fail the
  // strict atReadTripDraft gate but ARE the live trip — the deployed view
  // renders them via atReadRawTripDraft. Use the lenient read before
  // falling back to history so the summary shows the real trip.
  var lenient = atReadRawTripDraft();
  if (lenient) return lenient;
  try {
    var raw = window.localStorage && (window.localStorage.getItem('mission_history_logs') ||
      window.localStorage.getItem('trip_dialed_pastLogs_cache'));
    if (raw) {
      var logs = JSON.parse(raw);
      if (Array.isArray(logs) && logs.length && logs[0] && typeof logs[0] === 'object') {
        var entry = logs[0];
        var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : {};
        var flat = {};
        for (var kE in entry) { if (Object.prototype.hasOwnProperty.call(entry, kE)) flat[kE] = entry[kE]; }
        for (var kM in mp) { if (Object.prototype.hasOwnProperty.call(mp, kM) && flat[kM] === undefined) flat[kM] = mp[kM]; }
        return flat;
      }
    }
  } catch (_) { /* malformed history — fall through */ }
  return null;
}

// Newest archived trip entry — the entry atArchiveCompletedTrip wrote at
// finish (newest first, same sources as HistoryPanel / TripHistoryWidget:
// TripLogsRepository → trip_dialed_pastLogs_cache). Backs the wrap-up
// "View Full Summary" CTA so a finished trip opens the SAME Trip Details
// view Trip History shows for the trip the user just completed.
function atReadLatestArchivedTrip() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    if (window.TripLogsRepository && typeof window.TripLogsRepository.getAll === 'function') {
      try {
        var all = window.TripLogsRepository.getAll();
        if (Array.isArray(all) && all.length && all[0] && typeof all[0] === 'object') return all[0];
      } catch (_) { /* repo read failed — fall through */ }
    }
    var raw = window.localStorage.getItem('trip_dialed_pastLogs_cache');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length && parsed[0] && typeof parsed[0] === 'object') return parsed[0];
    }
  } catch (_) { /* malformed history — fall through */ }
  return null;
}

// Canonical "Trip Details" opener (user request): the wrap-up "📊 View Full
// Summary" CTA (and the Active Trip panel's completed "Open Trip Summary"
// shortcut) must open the SAME Trip Details view Trip History shows for the trip
// the user just finished — not the pre-trip inspector summary panel.
//
// Resolution: the trip this view is ABOUT — `atResolveTripSummaryDraft()`, i.e.
// the LIVE draft while the trip is in flight, the newest archived entry (written
// by atArchiveCompletedTrip at finish, which also clears the draft key) once it
// has finished. Asking `atReadLatestArchivedTrip()` unconditionally made a live
// trip's details/export describe the LAST FINISHED trip (user report: "active
// trip → export PDF it is showing data and a trip from older trips! instead of
// the active trip"). The open ladder mirrors HistoryPanel / TripHistoryWidget
// exactly (journal summary subpanel → inspector mountPanel → shared
// trip-detail panel), so the trip always reads like history;
// globalShowPanel('summary') remains only as the last-resort fallback when no
// trip-details surface is available.
// ONE trip-PDF export for every entry point on this surface (user request):
// the wrap hub's Export dialog and the hero's ⋯ menu held two different
// ladders — the hub built the composed trip-pack document, the menu fell back
// to the legacy summary service, so one trip could produce two different
// reports from two buttons. The composed document is
// `PrintExport.openTripPackPdf` through the journal module (summary page plus
// one page per plugin the trip used); the legacy helpers stay ONLY as the
// fallback for a boot without that module, so the CTA never dead-ends.
//
// The CALLER owns which trip is being exported (the hub resolves the recorded
// trip, the hero hands in the active draft); this helper owns how it renders.
// It returns true when something actually ran.
function atExportTripPdf(ev, trip) {
  var subject = trip || null;
  if (!subject) { try { subject = atReadTripDraft() || null; } catch (_) { subject = null; } }
  // The wrap hub holds no journal state, so it asks the journal module for the
  // document rather than assembling a payload here (that bridge reads the same
  // state the editor writes).
  try {
    if (typeof window._jfExportTripPackPdfFor === 'function' && window._jfExportTripPackPdfFor(subject)) return true;
  } catch (_) { /* fall through to the payload-level bridge */ }
  try {
    if (typeof window._jfExportTripPackPdf === 'function' && window._jfExportTripPackPdf(null, subject)) return true;
  } catch (_) { /* fall through to the legacy builders */ }
  try {
    if (typeof window.globalDownloadTripSummary === 'function') {
      window.globalDownloadTripSummary(ev, subject || atReadTripDraft());
      return true;
    }
    if (typeof window.globalDownloadJournalOnlyPdf === 'function') {
      window.globalDownloadJournalOnlyPdf(ev, subject || atReadTripDraft());
      return true;
    }
    if (typeof window.Global_PDF_Service !== 'undefined' && typeof window.Global_PDF_Service.exportPdf === 'function') {
      window.Global_PDF_Service.exportPdf();
      return true;
    }
  } catch (_) { /* a throwing legacy helper must not break the CTA */ }
  return false;
}

function atOpenWrapSummaryDetails() {
  try {
    if (typeof window === 'undefined') return false;
    var trip = atResolveTripSummaryDraft();
    if (!trip) {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('summary');
      return false;
    }
    var insp = window.globalRightInspector;
    if (insp && typeof insp.openSubPanel === 'function') {
      try {
        var opened = insp.openSubPanel('journal', {
          title: 'Trip Details',
          icon: '📓',
          props: { mode: 'summary', readOnly: true, trip: trip }
        });
        if (opened) return true;
      } catch (_) { /* fall through */ }
    }
    if (insp && typeof insp.mountPanel === 'function') {
      try {
        insp.mountPanel('journal', { mode: 'summary', readOnly: true, trip: trip });
        return true;
      } catch (_) { /* fall through */ }
    }
    if (window._sharedPanel && typeof window._sharedPanel.openTripDetail === 'function') {
      try {
        window._sharedPanel.openTripDetail(trip);
        return true;
      } catch (_) { /* fall through */ }
    }
    if (typeof window.globalShowPanel === 'function') window.globalShowPanel('summary');
    return false;
  } catch (_) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') window.globalShowPanel('summary');
    } catch (_) { /* never break the CTA */ }
    return false;
  }
}

// ── Centralised location display helper ───────────────────────────────
// Used everywhere a location string is shown to the user (header route,
// overview title, briefing cards). Delegates to the canonical
// window.tdFormatLocation (defined in TripDesignerView.mjs) when
// available, falling back to the local implementation for standalone use.
// TripDesignerView loads before ActiveTripView in the shell, so
// window.tdFormatLocation is guaranteed to be present at runtime.
function atFormatLocation(value, fallback) {
  if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
    return window.tdFormatLocation(value, fallback);
  }
  // Standalone fallback (tests, edge cases).
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  // Detect raw lat,lon — shorten to 2 decimal places for display.
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) {
      // User request: coordinates that ARE the user's stored home location
      // display as its NAME (or the localized "Home base") — but ONLY when they actually match the
      // home coords (within the 2-decimal display precision). Never label a
      // foreign coordinate pair with the home name. tdResolveHomeLocation
      // is the designer's top-level resolver (same module-block scope in
      // the shell); guarded here for the standalone fallback path (tests,
      // designer absent).
      if (typeof tdResolveHomeLocation === 'function') {
        var home = tdResolveHomeLocation();
        if (home && typeof home.lat === 'number' && typeof home.lon === 'number'
            && Math.abs(home.lat - lat) < 0.005 && Math.abs(home.lon - lon) < 0.005) {
          return atHomeBaseName() || _atT('location.homeBase', 'Home base');
        }
      }
      return lat.toFixed(2) + ', ' + lon.toFixed(2);
    }
  }
  // Named location — return as-is.
  return s;
}

// Friendly place label for an ARCHIVED trip (used by atArchiveCompletedTrip
// so history surfaces never store raw 4-decimal coordinates as the trip
// name). Returns { label, isCoords }:
//   - named origin (originName / cityInput / origin) → { label: name }
//   - raw "lat, lon" string → { label: '38.98, -3.93', isCoords: true } — the
//     home location's display name ONLY when the coords ARE the stored home
//     coords (never a foreign place name), else the 2-decimal label.
//
// The NAME comes from the shared owner (RouteUiHelpers.tripPlaceLabel) and
// the coordinate test from the shared owner too, so an archived trip is named
// by the same rule the designer, the Trip Dialer and the hero use. Two things
// stay local on purpose, and both are stated here so they are not mistaken
// for a second rule: `cityInput` is a LEGACY mission-params field the shared
// draft vocabulary does not carry, and it outranked the raw `origin` LABEL
// before (a route's "Waypoint 1" is a label, not a place); and the home-base
// substitution + 2-decimal formatting belong to the ARCHIVE's own contract
// (its `isCoords` flag is read by the title builder).
function _atPlaceLabel(mp) {
  if (!mp || typeof mp !== 'object') return { label: '', isCoords: false };
  var RH = atPlaceSeams();
  if (!RH || typeof RH.tripPlaceLabel !== 'function') {
    return { label: String(mp.originName || mp.cityInput || mp.origin || '').trim(), isCoords: false };
  }
  var label = String(RH.tripPlaceLabel(mp, 'origin') || '').trim();
  // A name the shared owner can vouch for (originName / originObj.name) is
  // final. Otherwise `cityInput` gets its old turn BEFORE a non-coordinate
  // `origin` is believed, so a mission that stored its place only there is
  // not archived under "Waypoint 1".
  var hasOwnName = !!(String(mp.originName || '').trim() ||
    (mp.originObj && String(mp.originObj.name || '').trim()));
  if (!hasOwnName) {
    var ci = String(mp.cityInput == null ? '' : mp.cityInput).trim();
    if (ci && !RH.isCoordinateLabel(ci)) label = ci;
  }
  if (!label) return { label: '', isCoords: false };
  if (!RH.isCoordinateLabel(label)) return { label: label, isCoords: false };
  var pair = (typeof RH.coordinatePair === 'function') ? RH.coordinatePair(label) : null;
  if (!pair) return { label: label, isCoords: true };
  var homeName = _atHomeNameFor(pair.lat, pair.lon);
  if (homeName) return { label: homeName, isCoords: false };
  return { label: pair.lat.toFixed(2) + ', ' + pair.lon.toFixed(2), isCoords: true };
}

// The stored home location's display name, but ONLY when `lat`/`lon` match
// the saved home coordinates (within ~1km). Prevents a random trip origin
// from being labelled with the user's home town.
function _atHomeNameFor(lat, lon) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    var raw = window.localStorage.getItem('user_location_coords');
    var name = String(window.localStorage.getItem('user_location_name') || '').trim();
    if (!raw || !name) return '';
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number' &&
        Math.abs(c.lat - lat) < 0.01 && Math.abs(c.lon - lon) < 0.01) return name;
  } catch (_) {}
  return '';
}

// The HARD-EFFORT bucket: the guide's middle tier 'high' (cycle) and the
// promoted top tier 'veryHigh' (run) share every rule that asks "is this a
// hard trip?" — the heat/cold ladders, the intensity deduction, and the
// advisories' severity. Asking `intensity === 'high'` alone silently dropped a
// run to the mod constants (a run was getting a hike's wind and temperature),
// which is why every hard-effort gate below reads this one predicate.
function atIsHardEffort(intensity) {
  return intensity === 'high' || intensity === 'veryHigh';
}

function atDeriveTemp(intensity) {
  if (intensity === 'low') return 21;
  if (atIsHardEffort(intensity)) return 10;
  return 15; // mod or unset
}

// ─── The trip's effort grade — the ONE resolver, never a local copy ──────────
//
// `effortGradeOf(draft)` / `isHighEffortTrip(draft)` come from this view's state
// module (src/views/active-trip/state.mjs), which reads the shared resolver
// (js/services/EffortGrade.mjs) through its window bridge. Every grade consumer
// in this file asks those two — the hero badge, atDeriveTemp's heat/cold gates,
// the hydration demand, the route-pacing capacity and the advisories.
//
// This file used to derive the grade itself and PREFERRED the stored
// `draft.intensity` mirror, which is how one trip got two grades: delete a
// custom 'high' activity and the fallback walk still graded High here (and
// watered the trip as high-output) while the Conditions card graded it Low.

// Effort scale shared by the heat/cold ladders and their gates (mirrors
// WeatherHazards.EFFORT_HEAT_DROP / EFFORT_COLD_RISE — deterministic
// copies so the score never depends on bridge load order).
function _atHeatDrop(intensity) {
  return atIsHardEffort(intensity) ? 6 : (intensity === 'mod' ? 2 : 0);
}
function _atColdRise(intensity) {
  return atIsHardEffort(intensity) ? 4 : (intensity === 'mod' ? 2 : 0);
}

// Shared cold-penalty ladder — the temp deduction scales with the
// feels-like severity instead of a flat −10, so a −8°C hypothermia-risk
// day scores meaningfully worse than a barely-freezing one. Used by every
// copy of the score math (canonical, hero-card breakdown, widget fallback).
// Intensity-aware (user decision 2026-09): intense effort raises the
// severe line (sweat + wind chill — cycling/running — start hypothermia
// risk at warmer temps): base −3° low / −1° mod / +1° high. No intensity
// ⇒ low baseline (the historical ladder, unchanged).
function atColdPenalty(feel, intensity) {
  if (feel == null || isNaN(feel)) return 0;
  var base = -3 + _atColdRise(intensity);
  if (feel <= base - 7) return 20;
  if (feel <= base - 2) return 16;
  if (feel <= base + 3) return 12;
  if (feel <= base + 5) return 8;
  return 0;
}

// Shared HEAT-penalty ladder — the mirror of atColdPenalty (user request
// 2026-09: “the Trip Score barely factors a 39° day — the penalty is
// small”). The old math charged a FLAT −8 for any ≥35° day, so a serious
// heatwave scored “Well dialed” (83/100) while the review dialog asked the
// user to acknowledge a red hazard. The ladder aligns with the canonical
// forecast vocabulary (WT_HAZ heatHigh 30 / heatSevere 36 — ≥36°C is a red
// “Heatwave”): the deduction starts at 35° and scales to −32 on an extreme
// day, so a 39° heatwave lands a pure-weather score in the 60–70s (below
// the 80 “Well dialed” line) before the Hydration row stacks on top.
function atHeatPenalty(temp, intensity) {
  if (temp == null || isNaN(temp)) return 0;
  // Intensity-aware (user decision 2026-09): intense effort produces body
  // heat, so the SEVERE line drops — base 36° low / 34° mod / 30° high
  // (a hike at 34° is severe, a run at 30° is severe). No intensity ⇒ low
  // baseline (the historical ladder, unchanged). Ladder steps stay the
  // same distance from the base (base−1 → 10 … base+6 → 32).
  // MED band (user report 2026-09): the MED "Hot day" line is a FLAT 30°
  // for every effort (the env card grades 32° on a hike as hot while the
  // score read 100/100 "No significant weather risk" because the ladder
  // only started at base−1). The lowest rung now opens at the flat MED
  // line — 30–(base−2)° costs a small −6 — so a hot day is never a
  // perfect score; the effort-shifted severe rungs above stay unchanged.
  var base = 36 - _atHeatDrop(intensity);
  if (temp >= base + 6) return 32;
  if (temp >= base + 4) return 28;
  if (temp >= base + 2) return 22;
  if (temp >= base) return 16;
  if (temp >= base - 1) return 10;
  if (temp >= 30) return 6;
  return 0;
}

// ── Live weather bridge (user request 2026-09) ────────────────────────
// The AT hero temp, trip score, advisories/triggers, timeline and the
// mounted weather widgets all read weather through the legacy in-browser
// seam:
//   window.__tdWeatherService || window.WeatherInteractor || new WeatherService(new MockWeatherProvider())
// After the API-key migration the browser holds no key, so that chain
// silently fell back to the MockWeatherProvider (deterministic ~20°) while
// the Forecast widget fetched REAL data through cachedRpc (e.g. a 36°
// heatwave) — the AT said "No major concerns" because it scored mock data.
// This bridge installs itself as window.__tdWeatherService so every legacy
// consumer shares the REAL server forecast at the trip origin when a valid
// key exists, with the SAME rule as the widgets: a valid key ⇒ real data
// (or an explicit unavailable state) — never mock/demo. Demo/mock data is
// only served when there is NO key (or the caller explicitly asks for it).
var _atWxBridgeObj = null;
var _atWxBridgeInstalled = false;

// Legacy fallback used ONLY for demo mode / missing key: the pre-bridge
// default chain minus ourselves, so no-key demo behavior is unchanged.
function atLegacyWxData(origin, mode) {
  try {
    if (typeof window === 'undefined') return null;
    var ws = (window.WeatherInteractor || (typeof window.WeatherService === 'function'
      ? new window.WeatherService(new window.MockWeatherProvider()) : null));
    if (ws && typeof ws.getWeatherData === 'function') {
      // Never fall back to 'Mock City' — demo data only when explicitly
      // requested via mode='demo'/'mock' (user request: mock city is only
      // for the demo feature, never as a fallback).
      if (!origin && (mode === 'demo' || mode === 'mock')) {
        return ws.getWeatherData('Mock City', false, mode);
      }
      if (!origin) return null;
      return ws.getWeatherData(origin, false, mode || 'live');
    }
  } catch (_) { /* best-effort */ }
  return null;
}

// Demo-state seam (mirrors ForecastWidget's WeatherDemoState / key-status
// logic): true when the weather provider key is unavailable. An
// indeterminate environment (no seams — sandboxes/tests) is treated as
// demo so the legacy mock behavior is preserved there.
function atWxIsDemo() {
  try {
    if (typeof window === 'undefined') return true;
    if (window.WeatherDemoState && typeof window.WeatherDemoState.isWeatherDemo === 'function') {
      return !!window.WeatherDemoState.isWeatherDemo();
    }
    if (window.PluginKeyAvailability && typeof window.PluginKeyAvailability.computeStatus === 'function') {
      var st = window.PluginKeyAvailability.computeStatus('weather');
      if (st) return !!(st.available === false || st.demo === true);
    }
  } catch (_) { /* fall through to demo */ }
  return true;
}

// Resolve a named origin ("Madrid", "My Location", "40.4,-3.7") to real
// coordinates for the live forecast. Sources, in order: coords-shaped
// origin → home location name match → the trip draft's stored
// originLat/originLon (deployed trip origin). Returns null when the origin
// cannot be located — the bridge then reports unavailable rather than mock.
function atLocForOrigin(origin) {
  try {
    if (String(origin) === 'Mock City') return null;
    var name = String(origin == null ? '' : origin).trim();
    var m = name.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (m) {
      var lat = parseFloat(m[1]); var lon = parseFloat(m[2]);
      if (isFinite(lat) && isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        return { lat: lat, lon: lon, name: name };
      }
    }
    // The trip's OWN placed origin, resolved before the home-location branches
    // and against BOTH of the trip's names for it. The trip keeps a LABEL the
    // user sees (`origin` — possibly a route's "Waypoint 1") and the PLACE it
    // resolved to (`originName` — "Madrid"); this lookup is asked with one of
    // them. Comparing only `originName || origin` against the asked name meant a
    // trip whose label and place name differ failed to resolve at all, so the
    // bridge returned null and every Active Trip weather surface fell back to
    // placeholders while the trip's coordinates sat right there on the draft
    // (user report: the hero reads `--°` / `9°`). A name that is neither of the
    // trip's own still falls through — asking for somewhere else must never
    // answer with the trip's place.
    var d = atReadTripDraft();
    if (d) {
      var dLabel = String(d.origin || '').trim().toLowerCase();
      var dPlace = String(d.originName || '').trim().toLowerCase();
      var asked = name.toLowerCase();
      var isTripOrigin = !asked || asked === dLabel || asked === dPlace;
      var dLat = (typeof d.originLat === 'number' && isFinite(d.originLat)) ? d.originLat : null;
      var dLon = (typeof d.originLon === 'number' && isFinite(d.originLon)) ? d.originLon : null;
      if (isTripOrigin && dLat !== null && dLon !== null
          && dLat >= -90 && dLat <= 90 && dLon >= -180 && dLon <= 180) {
        return { lat: dLat, lon: dLon, name: d.originName || d.origin || name };
      }
    }
    // Nothing left to match by name (an old trip whose origin label was never
    // written, or a caller that passed '') — with no trip start either there is
    // no place to resolve.
    if (!name) return null;
    if (typeof window !== 'undefined' && window.globalLocationStore &&
        typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
      try {
        var home = window.globalLocationStore.getHomeLocationFlat();
        if (home && typeof home.lat === 'number' &&
            (home.name === name || (home.name || '').toLowerCase() === name.toLowerCase() ||
             atIsHomeLabel(name))) {
          return { lat: home.lat, lon: home.lon || home.lng, name: name };
        }
      } catch (_) { /* best-effort */ }
    }
    // Stored home-coords fallback (mirrors ConditionsPreview._deriveState and
    // the AT waypoint resolver): after a restart the home-location store may
    // not be loaded yet, but the persisted home coords survive — resolve the
    // "My Location" / home-base origin to them so the weather bridge can still
    // AppCache-hit / fill for the trip. Without this the bridge returns null,
    // the env-preview seam stays empty, and the conditions surfaces read
    // "No forecast for this location yet" until a manual refresh.
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var homeName = String(window.localStorage.getItem('user_location_name') || '').trim();
        if (atIsHomeLabel(name) || (homeName && homeName.toLowerCase() === name.toLowerCase())) {
          var rawHome = window.localStorage.getItem('user_location_coords');
          var cHome = rawHome ? JSON.parse(rawHome) : null;
          if (cHome && typeof cHome.lat === 'number' && typeof cHome.lon === 'number' &&
              isFinite(cHome.lat) && isFinite(cHome.lon)) {
            return { lat: cHome.lat, lon: cHome.lon, name: name };
          }
        }
      }
    } catch (_) { /* best-effort */ }
  } catch (_) { /* best-effort */ }
  return null;
}

// Does this weather payload describe the place the trip is for?
// The warm service answers from its own cache and can return the LAST place
// it fetched — a request for Sierra Nevada can come back as "Madrid".
// Containment either way counts ("Madrid, ES" matches "Madrid"), so this
// only REJECTS a demonstrable mismatch: a payload that names a clearly
// different place. An unnamed payload, or a request with no origin, counts
// as matching — we can only reject what we can prove is wrong.
//
// The trip keeps TWO names for its start: the LABEL the user sees (`origin`,
// possibly a route's "Waypoint 1") and the PLACE the trip resolved to
// (`originName`, e.g. "Madrid"). The provider answers with its own city name,
// so checking the label alone threw away the trip's own forecast whenever the
// two differed — the hero fell back to its intensity placeholder (`--°`) while
// the fetch had actually succeeded. Both names are checked; a lookup keyed by
// the trip's coordinates cannot come back as another place, so a name is a
// sanity check here, not the identity.
function _atWeatherCoversOrigin(data, origin) {
  if (!data || typeof data !== 'object') return false;
  var got = String(data.location || data.name || '').trim().toLowerCase();
  if (!got) return true;
  var names = [origin];
  try {
    var d = atReadTripDraft();
    if (d) { names.push(d.originName); names.push(d.origin); }
  } catch (_) { /* best-effort — the caller's name still counts */ }
  var checked = 0;
  for (var i = 0; i < names.length; i++) {
    var want = String(names[i] == null ? '' : names[i]).trim().toLowerCase();
    if (!want || !_atNameIdentifiesPlace(want)) continue;
    checked++;
    if (got.indexOf(want) !== -1 || want.indexOf(got) !== -1) return true;
  }
  // Nothing comparable to compare against: a coordinate-keyed lookup and the
  // home sentinels are their own identity, and this gate only REJECTS a
  // demonstrable mismatch. Counting them as comparable was the bug: a trip
  // whose start point is stored as coordinates or as the literal "My Location"
  // could never match the provider's city name, so its own live payload was
  // thrown away and the hero fell back to the intensity placeholder — the
  // reported `--° / --°` beside a made-up `Now 15°C` while a real forecast for
  // that very position sat in hand.
  return checked === 0;
}

/** Does this origin label name a PLACE, as opposed to a position or a role?
 *  Only a place can disagree with the provider's city name — a coordinate pair
 *  and the home sentinels carry no place to compare. */
function _atNameIdentifiesPlace(s) {
  if (!s) return false;
  if (/^-?\d{1,2}\.?\d*\s*,\s*-?\d{1,3}\.?\d*$/.test(s)) return false; // '38.98, -3.93'
  // The home sentinels (every label that has ever meant "your own home base",
  // in any shipped locale — tdIsHomeLabel is the one list) and the mock city
  // name a POSITION or a fixture, never a place that can disagree with the
  // provider's city name.
  if (atIsHomeLabel(s) || s === 'current location' || s === 'mock city') return false;
  return true;
}

/**
 * The reading the CONDITIONS CARD is painting, in the shape the AT reads.
 *
 * ONE source of truth for "Now". The hero capsule and the Trip Designer's
 * Conditions card both state the current temperature, and they used to ask two
 * different questions: the hero read its own per-origin slot off the weather
 * bridge, the card read `window.__tdLastWeatherData`. Two caches, two answers —
 * measured in the served app as `Now 18°C` in the hero beside `19°C` on the
 * card for the same trip and the same place (user report: "we need 1 source of
 * truth when displaying the Now temp").
 *
 * That seam is not a third cache: `publishEnvPreviewWeather` below already
 * writes this bridge's payload into it, and declines to overwrite a fresher
 * payload the designer just fetched for the same place. So it is where the two
 * surfaces meet. This adapter reads it back into `{ current, days }`, lifting
 * only what the designer's FLAT payload states; `null` means "the card has
 * nothing to say about this place", and the caller keeps its own payload.
 */
function _atSharedNowPayload(origin) {
  try {
    if (typeof window === 'undefined') return null;
    var flat = window.__tdLastWeatherData;
    if (!flat || typeof flat !== 'object') return null;
    // Demo/seasonal payloads are the card's own fallback, never a live reading
    // the hero may quote as real.
    if (flat.isDemo === true || flat.demo === true) return null;
    var num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
    if (num(flat.temp) === null) return null;
    if (!_atWeatherCoversOrigin(flat, origin)) return null;
    return {
      location: flat.location,
      days: (Array.isArray(flat.days) && flat.days.length) ? flat.days : null,
      current: {
        temp: num(flat.temp),
        feel: num(flat.feel),
        wind: num(flat.wind),
        windDeg: num(flat.windDeg),
        humidity: num(flat.humidity),
        uvi: num(flat.uvi),
        clouds: num(flat.clouds),
        condition: flat.condition || '',
        thermalIcon: flat.thermalIcon || ''
      }
    };
  } catch (_) { /* best-effort — the bridge payload is still a valid answer */ }
  return null;
}

/**
 * Fold the card's Now reading onto the bridge payload, so both surfaces print
 * the same number.
 *
 * Field-by-field, not wholesale: the designer's flat payload never carries
 * gust, snow, visibility or the precipitation amount, so replacing the payload
 * outright would silently drop hero chips — trading a disagreement for a
 * missing warning. Fields the card does not state keep the bridge's value, and
 * a field it states wins.
 *
 * `rain` is deliberately NOT merged: the flat contract writes `rain: 0` for a
 * payload that states no probability (`tdMapWeatherToPreviewShape`), so a
 * merged 0 would read as a measured dry hour and silence the rain chip.
 */
function _atWithSharedNow(data, origin) {
  var shared = _atSharedNowPayload(origin);
  if (!shared) return data;
  if (!data || !data.current || typeof data.current !== 'object') {
    return { current: shared.current, days: shared.days, location: shared.location };
  }
  var merged = {};
  var key;
  for (key in data.current) {
    if (Object.prototype.hasOwnProperty.call(data.current, key)) merged[key] = data.current[key];
  }
  for (key in shared.current) {
    if (!Object.prototype.hasOwnProperty.call(shared.current, key)) continue;
    var v = shared.current[key];
    if (v === null || v === '') continue;
    merged[key] = v;
  }
  // Everything else the payload states rides through UNTOUCHED — `wholeDays`
  // and `daily` in particular, which are what `atTodayHiLo` answers "today's
  // max/min" from. Rebuilding only `{ current, days }` here silently demoted a
  // payload that knew today's whole-day range to the 3-hour blocks around now
  // (measured: 26/11 printed as 21/21).
  var out = {};
  for (key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) out[key] = data[key];
  }
  out.current = merged;
  // The card's day rows are the same server payload's, so they only fill a
  // gap: a bridge answer that already states the window is the fuller one.
  if (!(Array.isArray(out.days) && out.days.length)) out.days = shared.days;
  out.location = out.location || shared.location;
  return out;
}

// The bridge object: a synchronous getWeatherData() (the legacy consumers'
// contract) backed by the cachedRpc live forecast for the resolved origin.
// Sync reads hit the primed payload or the AppCache; a cold origin kicks an
// async fill and emits the canonical 'weather' data:updated bus event when
// real data lands, which re-applies the AT/dashboard dep-refresh layout so
// every weather surface re-renders from the bridge (real data, one source).
// Resolve the trip's weather ENVELOPE on an Active Trip boot.
//
// The envelope is the trip's OVERALL weather rather than the origin's: it
// samples along the route and reads each point at its ETA day, so a windy day
// three and a freezing night two both reach the surfaces that pack for the
// trip. Two of them read it as a general fact — the Gear Pack widens its
// weather band by the route-wide worst hour, and the Weather Timeline slices
// it per route day — but it used to be fetched ONLY when the Trip Designer's
// environment inspector mounted. A user who never opened the designer was
// therefore packing against one place's weather with no route-wide hazards at
// all, and the two surfaces could not tell the user they were doing so.
//
// Deliberately the designer's existing owner, not a second resolver: the
// service here builds the state that owner expects and calls it, and the
// result lands in the one `window.__tdTripEnvelope` every reader already
// watches. Its per-trip signature guard makes this cheap on repeat boots (a
// dashboard → Active Trip navigation is a guard check, not a refetch), and it
// is a no-op for a trip with no route — there is no honest envelope to state
// for a trip with no geometry, and deriving one from the origin would be a
// second answer rather than this one.
//
// Fires and forgets: the envelope is an improvement to the answer, not a
// precondition for rendering the canvas.
function atPrimeTripEnvelope() {
  try {
    if (typeof window === 'undefined') return null;
    var resolve = window.TripEnvelope || null;
    if (typeof resolve !== 'function') return null;
    var draft = atReadTripDraft() || atReadRawTripDraft() || null;
    if (!draft) return null;
    return resolve(draft) || null;
  } catch (_) { return null; }
}

function atBuildWeatherBridge() {
  var byOrigin = {};
  function emitWeatherUpdated() {
    try {
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.emit === 'function') {
        window.PluginEventBus.emit('weather', 'data:updated', {
          method: 'getWeatherForecast', source: 'active-trip-bridge'
        });
      }
    } catch (_) { /* best-effort */ }
  }
  // Publish a REAL forecast payload into the designer env-preview seam
  // (window.__tdLastWeatherData + __tdForecastOrigin) so surfaces that
  // render through that pipeline — the briefing Conditions Preview card
  // (BriefingPanel) and the trip designer's environment card — show the
  // same live data the AT hero/score read, instead of the "No forecast
  // yet" empty state (user report: briefing card shows blank weather
  // while the hero shows the correct temp). The bridge fills for the trip
  // origin, so the payload is only published when it covers that location
  // (locKey comparison) and only real data is ever published (never
  // demo). Mounted BriefingPanel / TripDialer companion cards already
  // listen for the canonical weather:updated window events and re-render
  // in place; dispatching here keeps an already-open briefing in sync.
  function publishEnvPreviewWeather(loc, payload) {
    try {
      if (typeof window === 'undefined' || !loc || !payload) return;
      var demo = !!(payload.isDemo === true || payload.demo === true ||
        (payload.current && payload.current.isDemo === true));
      var cur = (payload.current && typeof payload.current === 'object') ? payload.current : null;
      if (demo || !cur || typeof cur.temp !== 'number') return; // real data only
      // The payload's OWN place must be this trip's place. Without this guard
      // the shaped payload below is stamped with `loc.name` whatever the
      // source actually named, so a cache entry found under the trip's
      // coordinates but describing ANOTHER city was published into the
      // conditions seam — real numbers, wrong place, wearing the trip's label
      // (which then beat the hero's own origin gate, because the label
      // agreed). The hero and the Conditions card share this seam, so a
      // mislabelled payload is how they end up disagreeing about "Now".
      if (!_atWeatherCoversOrigin(payload, loc.name || '')) return;
      var locKey = String(loc.lat) + ',' + String(loc.lon);
      // Do not clobber a fresher real payload already owned by the same
      // seam for the same location (designer may have just fetched).
      var existing = window.__tdLastWeatherData;
      if (existing && typeof existing === 'object' && !existing.isDemo && !existing.demo &&
          typeof existing.temp === 'number' && window.__tdForecastOrigin === locKey &&
          typeof existing._fetchedAt === 'number' && existing._fetchedAt > Date.now() - 5000) {
        return;
      }
      var firstDay = (Array.isArray(payload.days) && payload.days[0] && typeof payload.days[0] === 'object') ? payload.days[0] : {};
      var shaped = {
        location: loc.name || payload.location || 'Current Location',
        dt: cur.dt || payload.dt,
        temp: cur.temp,
        feel: cur.feel,
        wind: cur.wind,
        windDeg: cur.windDeg,
        humidity: cur.humidity,
        rain: cur.rain != null ? cur.rain : 0,
        uvi: cur.uvi,
        condition: cur.condition,
        clouds: cur.clouds,
        thermalIcon: cur.thermalIcon,
        sunrise: payload.sunrise || firstDay.sunrise,
        sunset: payload.sunset || firstDay.sunset,
        moonrise: payload.moonrise || firstDay.moonrise,
        moonset: payload.moonset || firstDay.moonset,
        isNight: !!payload.isNight,
        isDemo: false,
        lastUpdatedRaw: payload.lastUpdatedRaw || (cur.dt ? cur.dt * 1000 : Date.now()),
        lastUpdated: payload.lastUpdated || 'N/A',
        // Per-day window data for the multi-day Conditions tile ranges.
        days: (Array.isArray(payload.days) && payload.days.length) ? payload.days : null,
        _fetchedAt: Date.now()
      };
      window.__tdLastWeatherData = shaped;
      window.__tdForecastOrigin = locKey;
      window.__tdForecastFetchTime = Date.now();
      // Re-sync already-mounted briefing / Trip Dialer companion cards.
      try {
        if (typeof window.CustomEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('weather:updated'));
          window.dispatchEvent(new window.CustomEvent('td:weather-updated'));
        }
      } catch (_) { /* event seams unavailable — mount-time read still picks it up */ }
    } catch (_) { /* best-effort — never break the weather fetch */ }
  }
  // Shared cold-origin fill: one coalesced async fetch of the REAL server
  // forecast for a resolved origin. When the payload lands it is stored in
  // the per-origin slot; if it was the FIRST real payload for that origin
  // the canonical weather data:updated event fires so every surface
  // (hero capsule, score, briefing card, widgets) re-renders from real
  // data. Demo/empty server responses are never stored as real data.
  var kickFill = function (key, loc, refresh) {
      var slot = byOrigin[key];
      if (!slot) return;
      var now = Date.now();
      // Coalesced: never stack fills; retry only on an explicit refresh or
      // after the 30s failure backoff.
      if (slot.inflight || (refresh !== true && slot.failedAt && (now - slot.failedAt) <= 30000)) return;
      slot.inflight = true;
      try {
        if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
          window.cachedRpc('getWeatherForecast',
            { lat: loc.lat, lon: loc.lon, name: loc.name },
            'auto', false, { forceRefresh: false }
          ).then(function (data) {
            slot.inflight = false;
            var had = !!slot.data;
            if (data && data.days && data.days.length && data.isDemo !== true) {
              slot.data = data; slot.failedAt = 0;
            } else {
              // The server confirmed no key (demo payload) or returned an
              // empty/failed payload — never store demo as real data. When
              // a REAL payload is already known for this origin, KEEP
              // serving it (stale beats nothing): a failed refill — e.g.
              // during a server restart — must never wipe the last good
              // forecast (user report: after restarting the server the
              // active trip showed no forecast). Only the never-fetched
              // slot enters the retry backoff.
              if (!had) slot.failedAt = Date.now();
            }
            if (slot.data) { try { publishEnvPreviewWeather(loc, slot.data); } catch (_) {} }
            if (!had && slot.data) { try { emitWeatherUpdated(); } catch (_) {} }
          }).catch(function () {
            slot.inflight = false;
            // Same stale-read rule on transport failure: keep the last good
            // payload; the 30s backoff only applies when nothing was ever
            // fetched for this origin.
            if (!slot.data) slot.failedAt = Date.now();
          });
        } else {
          slot.inflight = false;
          slot.failedAt = Date.now();
        }
      } catch (_) {
        slot.inflight = false;
        slot.failedAt = Date.now();
      }
    };

  // ── Today's WHOLE-CALENDAR-DAY temperature range ──────────────────────
  //
  // `days[0]` can only state the extremes of the 3-hourly steps in the
  // payload, so it answers "the rest of today", not "today": late in a flat
  // day every remaining block is the reading, and a day with no steps left
  // carries none at all — the hero then printed a collapsed "21° / 21°"
  // beside a "Now 21°C" (user report: the capsule should show the day's max
  // and min).
  //
  // The whole-day max/min exists, in a different endpoint: OWM's daily list,
  // already allowlisted as `getDailyForecast16` (6h client TTL, 1h server
  // cache). It is attached to the payload as `wholeDays` — the SAME array the
  // hero resolver and the Conditions card's 4-day tiles read — so both gain
  // the real range from ONE fill.
  //
  // The key is NOT `daily`, deliberately. Three other surfaces read a payload
  // `daily` (WeatherFullWidget expects `.high/.low`, aggregateWeather expects
  // `temp_max/temp_min`, GearPackCore scans it for `days` fields), so writing
  // the AT's `{tempMax, tempMin, icon}` shape under that name would hand them
  // fields they cannot read. `atTodayHiLo` still accepts a `daily` entry as a
  // fallback — its shape is pinned by the resolver's own tests — but only the
  // AT's surfaces ever see `wholeDays`.
  //
  // It attaches NOTHING unless the list's own first entry is TODAY's local
  // date, because `atTodayHiLo` reads `daily[0]` as today: splicing in a list
  // that starts tomorrow would print another day's range, which is the same
  // class of defect this closes. No key / offline / a rejected call fails
  // closed and silent — the payload keeps the range it already had.
  function atLocalDayKey(unixSec, tzOffsetSec) {
    try {
      if (typeof unixSec !== 'number' || !isFinite(unixSec)) return null;
      var d = new Date((unixSec + (tzOffsetSec || 0)) * 1000);
      if (isNaN(d.getTime())) return null;
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0')
        + '-' + String(d.getUTCDate()).padStart(2, '0');
    } catch (_) { return null; }
  }
  function buildWholeDays(list, tzOffsetSec) {
    if (!Array.isArray(list) || !list.length) return null;
    // A daily `dt` is the day's own noon, and the endpoint's convention for
    // which midnight that noon sits on is not something the payload states.
    // Accept the list when its first entry is today under the location's
    // offset OR under UTC — either reading still rejects a list that starts
    // TOMORROW, which is the one mistake this must not make.
    var nowSec = Math.floor(Date.now() / 1000);
    var firstKey = atLocalDayKey((list[0] && list[0].dt), tzOffsetSec);
    var firstKeyUtc = atLocalDayKey((list[0] && list[0].dt), 0);
    var todayHere = atLocalDayKey(nowSec, tzOffsetSec);
    var todayUtc = atLocalDayKey(nowSec, 0);
    if (!firstKey || (firstKey !== todayHere && firstKeyUtc !== todayUtc)) return null;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (!d) continue;
      var hi = (typeof d.tempMax === 'number' && isFinite(d.tempMax)) ? d.tempMax : null;
      var lo = (typeof d.tempMin === 'number' && isFinite(d.tempMin)) ? d.tempMin : null;
      if (hi == null && lo == null) continue;
      out.push({
        dt: d.dt,
        tempMax: hi,
        tempMin: lo,
        icon: atConditionIcon(d.condition) || '⛅',
        condition: d.condition || ''
      });
    }
    return out.length ? out : null;
  }
  function kickWholeDaysFill(key, loc, payload) {
    var slot = byOrigin[key];
    if (!slot || !loc) return;
    // The day a dt belongs to is decided with the location's UTC offset, and
    // the first read of an origin happens before its payload has landed (so
    // `tzOffset` is still unknown). When the payload arrives with a different
    // offset, the entries were bucketed by the wrong day boundary — drop them
    // and re-resolve rather than attach a near-midnight wrong-day range.
    if (slot.wholeDays) {
      var tzNow = (slot.data && typeof slot.data.tzOffset === 'number') ? slot.data.tzOffset : slot.wholeDaysTz;
      if (tzNow === slot.wholeDaysTz) {
        if (slot.data && !slot.data.wholeDays) slot.data.wholeDays = slot.wholeDays;
        return;
      }
      slot.wholeDays = null;
    }
    // Coalesced, with a 10-minute backoff on failure — a rate-limited weather
    // endpoint must not be re-asked on every hero hydration.
    if (slot.wholeDaysInflight) return;
    if (slot.wholeDaysFailedAt && (Date.now() - slot.wholeDaysFailedAt) <= 600000) return;
    if (typeof window === 'undefined' || typeof window.cachedRpc !== 'function') return;
    if (!isFinite(loc.lat) || !isFinite(loc.lon)) return;
    var tz = (payload && typeof payload.tzOffset === 'number') ? payload.tzOffset : 0;
    slot.wholeDaysInflight = true;
    try {
      window.cachedRpc('getDailyForecast16', loc.lat, loc.lon).then(function (res) {
        slot.wholeDaysInflight = false;
        var whole = buildWholeDays(res && res.list, tz);
        if (!whole) { slot.wholeDaysFailedAt = Date.now(); return; }
        slot.wholeDays = whole;
        slot.wholeDaysTz = tz;
        if (slot.data) {
          slot.data.wholeDays = whole;
          // Real data landed after the hero had already rendered from the
          // 3-hourly range: the canonical weather event re-hydrates every
          // consumer (the same seam the forecast fill uses).
          emitWeatherUpdated();
        }
      }).catch(function () {
        slot.wholeDaysInflight = false;
        slot.wholeDaysFailedAt = Date.now();
      });
    } catch (_) {
      slot.wholeDaysInflight = false;
      slot.wholeDaysFailedAt = Date.now();
    }
  }

  return {
    __atLiveBridge: true,
    getWeatherData: function (origin, refresh, mode) {
      origin = origin || '';
      var wantDemo = mode === 'demo' || mode === 'mock';
      var demo = wantDemo;
      var unknownKey = false;
      if (!demo) { try { demo = atWxIsDemo(); } catch (_) { demo = true; } }
      // Demo chosen while the server key-status DTO is still unloaded (boot
      // race: __apiKeyStatus fills asynchronously after the hero capsule
      // hydrates) is an UNKNOWN state, not a confirmed missing key — per the
      // user rule the bridge must never silently serve mock on an unknown
      // state. Serve the demo fallback NOW so the capsule shows plausible
      // weather during the round-trip, but also kick the REAL fill; when it
      // lands the emit below re-hydrates every surface with real data.
      if (demo) {
        try { unknownKey = atWxKeyStatusUnknown(); } catch (_) { unknownKey = false; }
        // Boot-race only: when the key status was UNKNOWN (not a confirmed
        // missing key) and the real fill already landed a payload for this
        // origin, that REAL data wins over the demo fallback — never serve
        // mock once real data is known for these coords (user rule). A
        // confirmed-missing key or an explicit demo request keeps the pure
        // demo path (no slot check).
        var demoData = null;
        if (unknownKey && !wantDemo) {
          try {
            var locD = atLocForOrigin(origin);
            if (locD) {
              var keyD = String(origin) || (locD.lat + ',' + locD.lon);
              var slotD = byOrigin[keyD];
              if (slotD && slotD.data) return slotD.data;
            }
          } catch (_) { /* best-effort */ }
        }
        demoData = atLegacyWxData(origin, mode);
        if (unknownKey) {
          try {
            var locU = atLocForOrigin(origin);
            if (locU) {
              var keyU = String(origin) || (locU.lat + ',' + locU.lon);
              if (!byOrigin[keyU]) byOrigin[keyU] = { data: null, failedAt: 0, inflight: false };
              kickFill(keyU, locU, refresh);
            }
          } catch (_) { /* best-effort */ }
        }
        return demoData;
      }
      var loc = atLocForOrigin(origin);
      if (!loc) return null;
      var key = String(origin) || (loc.lat + ',' + loc.lon);
      var slot = byOrigin[key];
      if (!slot) { slot = { data: null, failedAt: 0, inflight: false }; byOrigin[key] = slot; }
      // Today's whole-day range: attach a fill already fetched for these coords
      // / start one. Coalesced and backoff-guarded inside, so calling it on
      // every synchronous read (the hero, the score, the focus card all read
      // here) issues at most one request per origin. No-op when the payload
      // already carries `wholeDays`.
      kickWholeDaysFill(key, loc, slot.data);
      if (slot.data) return slot.data;
      // Sync cache hit (real payload fetched earlier for these coords).
      // Memoize the peek per origin (5s): many surfaces call getWeatherData()
      // synchronously on mount (hero, score, advisories, conditions,
      // timeline, widgets), and without a memo each call re-reads + re-parses
      // the whole localStorage cache and logs a cache line for the same key
      // ("too many calls" report). An explicit refresh always re-peeks.
      var peekNow = Date.now();
      var canPeek = refresh === true || !slot.peekTs || (peekNow - slot.peekTs) >= 5000;
      if (canPeek) {
        slot.peekTs = peekNow;
        try {
          if (typeof window !== 'undefined' && window.AppCache &&
              typeof window.AppCache.peek === 'function') {
            var cached = window.AppCache.peek('getWeatherForecast', {
              lat: loc.lat, lon: loc.lon, name: loc.name
            });
            // AppCache.peek returns { data, ts, ttl }; a `.value` shape was
            // an earlier contract mismatch that kept this hit branch dead, so
            // every consumer re-peeked and re-kicked the same origin on every
            // mount. Serve the cached REAL payload and refresh in the
            // background (same stale-read rule as the cachedRpc fallback).
            if (cached && cached.data && cached.data.days && cached.data.isDemo !== true) {
              slot.data = cached.data;
              kickWholeDaysFill(key, loc, slot.data);
              publishEnvPreviewWeather(loc, slot.data);
              return slot.data;
            }
          }
        } catch (_) { /* best-effort */ }
      }
      // Cold origin: kick one async fill (coalesced; failed fills retry
      // after 30s or on an explicit refresh).
      kickFill(key, loc, refresh);
      return slot.data;
    }
  };
}

// True while the server key-status DTO (window.__apiKeyStatus) is unloaded
// or empty. PluginKeyAvailability.computeStatus() treats an empty map as
// demo — correct for cards that have nothing better to show, but at boot
// that is an UNKNOWN state, not a confirmed missing key. The bridge uses
// this to avoid silently serving mock on an unknown state: it serves the
// demo fallback synchronously but kicks the real fill, and the server's
// response is authoritative (demo payload ⇒ genuinely no key; real payload
// ⇒ swap in and re-hydrate). In tests the stubbed WeatherDemoState/PKA
// seams still drive the demo branch; the unknown flag only adds the fill
// kick, which is a no-op without cachedRpc, so the demo/no-key contract
// tests keep their semantics.
function atWxKeyStatusUnknown() {
  try {
    if (typeof window === 'undefined') return false;
    var ks = window.__apiKeyStatus;
    if (!ks || typeof ks !== 'object') return true;
    return Object.keys(ks).length === 0;
  } catch (_) { return true; }
}

// True when the current seam is one of the LEGACY browser defaults the live
// bridge must supersede: the WeatherInteractor singleton (assigned to
// window.__tdWeatherService by WeatherService.mjs at module load) or a
// WeatherService instance the trip designer's tdSetWeatherService('live')
// installed. Post-API-key-migration no key lives in the browser, so those
// services silently serve MOCK data (deterministic ~20°C) even when a valid
// server-side key exists — exactly the "AT shows 20° while the Forecast
// widget shows 36°" bug. Custom seams (test stubs, WidgetsPanel preview)
// are never replaced.
function atIsLegacyDefaultWxSeam(svc) {
  if (!svc) return true; // absent → install ours
  if (svc.__atLiveBridge === true) return false; // already ours
  try {
    if (typeof window === 'undefined') return false;
    if (svc === window.WeatherInteractor) return true;
    if (typeof window.WeatherService === 'function' && (svc instanceof window.WeatherService)) return true;
  } catch (_) { /* best-effort */ }
  return false;
}

// Single accessor every AT weather consumer reads through. Installs (or
// re-claims) the live bridge over the legacy browser defaults, but never
// stomps a custom stub (tests / WidgetsPanel preview). Re-claims reuse the
// SAME bridge object so a designer tdSetWeatherService() overwrite later
// doesn't lose already-fetched per-origin data.
function atWxService() {
  try {
    if (typeof window === 'undefined') return null;
    atEnsureWeatherBridge();
    var svc = window.__tdWeatherService || window.WeatherInteractor || null;
    if (!svc || !atIsLegacyDefaultWxSeam(svc)) return svc;
    // Legacy default present → reclaim with (or keep) the live bridge.
    if (!_atWxBridgeObj) _atWxBridgeObj = atBuildWeatherBridge();
    window.__tdWeatherService = _atWxBridgeObj;
    return _atWxBridgeObj;
  } catch (_) { /* best-effort */ }
  return null;
}

function atEnsureWeatherBridge() {
  if (_atWxBridgeInstalled) return;
  _atWxBridgeInstalled = true;
  try {
    if (typeof window === 'undefined') return;
    var existing = window.__tdWeatherService;
    if (!existing || atIsLegacyDefaultWxSeam(existing)) {
      _atWxBridgeObj = atBuildWeatherBridge();
      window.__tdWeatherService = _atWxBridgeObj;
    }
    // Existing custom seam (test stub / WidgetsPanel preview) is kept as-is.
  } catch (_) { /* best-effort */ }
}

// Re-hydrate the trip-hero weather surfaces once REAL data lands on the
// bridge (async fill) or after a Forecast refresh broadcast: the deployed
// AT header (hero weather block, hydrated by atHydrateHeaderFromDraft) +
// the score ring / briefing weather card (atHydrateBriefingCards →
// atHydrateOverview), and the dashboard's mirrored hero capsule. Idempotent
// + fully guarded — safe to call from any shell mode.
/* Re-derive the ACTIVE TRIP after the deployed draft changed on this tab.
 *
 * `atRehydrateWeatherHeroes` is the weather-arrival path: the weather payload
 * lands, the hero / briefing / deploy / stepper re-read it. A draft WRITE is
 * the same class of event with one difference — it can move the trip WINDOW,
 * which changes which forecast days are in scope and therefore which hazards
 * exist at all.
 *
 * User report: "I updated the trip's start date to tomorrow, but the trip
 * insight, the trip scorer etc. aren't updated, they are still showing me
 * hazards from the previous configuration." Nothing was wrong with the
 * derivations — `atTripWindowDays` slices a different day set the moment the
 * date moves. The problem was that the deploy path never announced the write
 * (`localStorage` fires `storage` only in OTHER tabs) and nothing on this tab
 * re-derived. `atHasRedHazards()` returning false therefore SHORT-CIRCUITED
 * the hero weather block below: with the old date's calm window still on
 * screen, there were no red hazards to re-hydrate for.
 *
 * So this deliberately does NOT delegate to atRehydrateWeatherHeroes — it
 * covers the score / insights cards too, which the weather path never did
 * (they are AT-owned cards, not the hero). */
function atRehydrateAfterDraftChange() {
  try {
    if (typeof document === 'undefined') return;
    var canvas = document.getElementById('shell-canvas');
    if (!canvas) return;
    // The trip-scoped derived state first: the score ring, the briefing cards
    // (Trip Insight + score) and the deploy footer / stepper, whose counts and
    // fingerprint-gated ack state all re-derive from the moved window.
    try { atHydrateOverview(canvas); } catch (_) { /* best-effort */ }
    try { atHydrateBriefingCards(canvas); } catch (_) { /* best-effort */ }
    try { atHydrateDeployBtn(canvas); } catch (_) { /* best-effort */ }
    try { atHydrateStepper(canvas); } catch (_) { /* best-effort */ }
    // The hero weather block, through the existing weather path. It is a
    // no-op when there is no `.at-hero` on the canvas, and after it moves the
    // window the same hazards are on screen, so this one is now meaningful.
    try { atRehydrateWeatherHeroes(); } catch (_) { /* best-effort */ }
    if (typeof window.globalUpdateTripUI === 'function') {
      try { window.globalUpdateTripUI(canvas); } catch (_) { /* best-effort */ }
    }
  } catch (_) { /* a refresh must never throw into the listener that caused it */ }
}

function atRehydrateWeatherHeroes() {
  try {
    if (typeof document === 'undefined') return;
    // Lenient raw read (no origin+activity+startDate gate): the dashboard
    // hero swap accepts drafts via the weaker globalGetDesignerDraft gate,
    // so a draft that fails the strict AT gate must still re-hydrate the
    // mirrored capsule when real data lands — otherwise the dashboard stays
    // on the boot-time fallback while the AT (mounted later) shows real.
    var draft = atReadRawTripDraft();
    if (!draft) return;
    var canvas = document.getElementById('shell-canvas');
    if (!canvas) return;
    // Deployed Active Trip canvas (.at-hero holds #at-hero-weather).
    if (canvas.querySelector('.at-hero #at-hero-weather')) {
      try { atHydrateHeaderFromDraft(canvas); } catch (_) { /* best-effort */ }
      try { atHydrateBriefingCards(canvas); } catch (_) { /* best-effort */ }
      // Fresh weather can introduce NEW advisories (e.g. a heatwave that
      // arrives after the forecast was confirmed). Re-hydrate the deploy
      // footer + stepper so the hint / CTA / milestone re-derive from the
      // updated warning counts — the fingerprint-aware ack gate flips them
      // back to "review required" when a serious advisory appears (user
      // report: the hero bell showed a heatwave while the footer still
      // read "No major concerns. Ready to start.").
      try { atHydrateDeployBtn(canvas); } catch (_) { /* best-effort */ }
      try { atHydrateStepper(canvas); } catch (_) { /* best-effort */ }
    }
    // Dashboard's active-trip hero capsule (mirrored AT markup).
    var dashCap = canvas.querySelector('.dashboard-hero .ha-telemetry-capsule');
    if (dashCap && dashCap.querySelector('#at-hero-weather')) {
      try { atHydrateHeroWeather(dashCap, draft); } catch (_) { /* best-effort */ }
    }
  } catch (_) { /* best-effort — never break a refresh */ }
}

// Eager prime for the AT: fetch the trip-origin forecast now (cache-first
// via the bridge), so by the time the deployed canvas renders its weather
// surfaces they read REAL data instead of a flash of placeholders.
function atPrimeTripWeather() {
  try {
    atEnsureWeatherBridge();
    var d = atReadTripDraft();
    if (!d) return;
    var origin = d.originName || d.origin || '';
    var bridge = _atWxBridgeObj || window.__tdWeatherService;
    if (bridge && typeof bridge.getWeatherData === 'function') {
      bridge.getWeatherData(origin, false, 'live');
    }
  } catch (_) { /* best-effort — never block the mount */ }
}


// ── Camp-hour weather pick (blend parity with the Pitch surfaces) ─────
// The Pitch Guide grades the NIGHT at camp — the hourly row nearest to 30
// minutes after the site's real sunset (19:00 fallback) — not the daytime
// peak. The trip score's 15% campsite-quality blend must grade the same
// window: feeding it the aggregated daytime current would double-count a
// hot afternoon (weather heat ladder + the pitch hot-night rung) and make
// the blend disagree with the Pitch card (user report 2026-09). These
// helpers parse the provider payload exactly like the Pitch Guide panel's
// _pgSunWindow/_pgNearestHourly (sunriseRaw/sunsetRaw epoch seconds or
// "HH:MM" strings), so both surfaces read the same camp hour.
function _atMinutesOfDay(date) {
  try { return date.getHours() * 60 + date.getMinutes(); } catch (_) { return -1; }
}

// Parse a sunrise/sunset value (epoch seconds, "HH:MM" string, or Date) to
// epoch ms for the given reference day. Returns null when unparseable.
function _parseTimeToMs(val, refMs) {
  if (!val) return null;
  try {
    if (typeof val === 'number') {
      // Epoch seconds (e.g. OpenWeather sunset: 1725000000)
      if (val > 1e9) return val * 1000;
      // Minutes-of-day (e.g. 1140 = 19:00)
      var ref = new Date(refMs);
      var h = Math.floor(val / 60);
      var m = val % 60;
      ref.setHours(h, m, 0, 0);
      return ref.getTime();
    }
    if (typeof val === 'string' && val.indexOf(':') !== -1) {
      var parts = val.split(':').map(Number);
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        var refDate = new Date(refMs);
        refDate.setHours(parts[0], parts[1], 0, 0);
        return refDate.getTime();
      }
    }
    if (val instanceof Date) return val.getTime();
  } catch (_) {}
  return null;
}

// Sunset minute-of-day for a forecast day row; null when no sun data.
function _atSunsetMin(wd) {
  try {
    if (!wd) return null;
    var set = null;
    if (typeof wd.sunsetRaw === 'number') set = _atMinutesOfDay(new Date(wd.sunsetRaw * 1000));
    else if (typeof wd.sunset === 'string') {
      var p = wd.sunset.split(':').map(Number);
      if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && p[0] >= 0 && p[0] < 24) set = p[0] * 60 + p[1];
    }
    return (set == null || !isFinite(set)) ? null : set;
  } catch (_) { return null; }
}

// Hourly row nearest to a target minute-of-day (round-the-clock distance).
function _atNearestHourly(hourly, targetMin) {
  if (!Array.isArray(hourly) || !hourly.length) return null;
  var best = null;
  var bestDist = Infinity;
  for (var i = 0; i < hourly.length; i++) {
    var hs = hourly[i];
    if (!hs || typeof hs.dt !== 'number') continue;
    var slotMin = _atMinutesOfDay(new Date(hs.dt * 1000));
    if (slotMin < 0) continue;
    var dist = Math.min(Math.abs(slotMin - targetMin), 1440 - Math.abs(slotMin - targetMin));
    if (dist < bestDist) { bestDist = dist; best = hs; }
  }
  return best;
}


// ── Trip score — ONE canonical algorithm for every surface ──────────────
// Shared by the hero score ring, the Trip Score widget (ScoreWidget), its
// full panel (ScoreFullWidget), the journal, and the summary — so every
// surface shows the SAME number (user request: "at-ov-score should match
// the trip score's widget's score").
// The algorithm is the Trip Score widget's original one:
//   Tier 1: live weather from __tdWeatherService (forced 'live' — never
//           the mock provider, matching the widget) → wind/rain/temp/UV
//           deductions + intensity adjustment → 100 − total deductions.
//   Tier 2: intensity-based heuristic fallback (no live data).
// The old WPS tier is gone: window.WeatherProcessingService was never
// assigned anywhere, and a second algorithm is exactly what let the hero
// ring and the widget drift apart.
// ── Pack weight = PACKED CARRY items, not the whole closet ──
// The deduction used to sum `appDataStore.getGearList()` — every item in the
// closet, packed or not, worn and consumable included — and then print the
// result as "Pack 12.3 kg". So a user who had packed 2 kg was still told their
// pack weighed their entire closet, and the row's own copy said otherwise
// (user report: "is this taking into account the gear checklist packed
// elements??? or the whole gear closet ??").
//
// It now reads the SAME number as the Gear Pack, the pack canvas, the hero BPW
// chip and the "CONFIRM GEAR PACK (x KG)" CTA: atComputeBpwG() — packed CARRY
// items only (td_gear_checklist ∩ totalList), worn and consumable excluded,
// which is what the canonical weight breakdown already calls pack weight.
//
// ONE helper, both call sites (atComputeTripScore + atHydrateScoreCard). They
// previously duplicated the whole tier ladder, so they could drift apart and
// report two different penalties for one trip.
//
// `row` is true whenever gearManager is on, even at 0 kg: the panel then shows
// the check it made ("nothing packed yet") instead of dropping the row, which
// read as "no gear" rather than "no pack weight".
function atPackWeightPenalty() {
  var out = { row: false, kg: 0, effKg: 0, crew: 1, penalty: 0, tier: '' };
  // Gear-manager gate (user request 2026-08): the pack is gearManager-owned —
  // with the plugin off there is no gear surface, so no pack row at all.
  if (!atIsPluginEnabled('gearManager')) return out;
  // With no pack data at all there is no check to report: emitting a row here
  // put a "nothing packed" line on every trip that simply has no gear list,
  // which is not what that line means.
  var totalList = (typeof window !== 'undefined' && window.lastApiResult &&
    Array.isArray(window.lastApiResult.totalList)) ? window.lastApiResult.totalList : [];
  if (!totalList.length) return out;
  out.row = true;
  var packedG = 0;
  try { packedG = atComputeBpwG() || 0; } catch (_) {}
  out.kg = packedG > 0 ? packedG / 1000 : 0;
  // Crew-aware: packed weight is shared across active human crew (pets
  // excluded — they cannot carry gear).
  var crewCount = 1;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var crewMembers = window.appDataStore.getCrewMembers();
      if (Array.isArray(crewMembers)) {
        var humans = 0;
        for (var ci = 0; ci < crewMembers.length; ci++) {
          var cm = crewMembers[ci];
          if (cm.type !== 'partner' && cm.isActive !== false) humans++;
        }
        if (humans > 0) crewCount = humans;
      }
    }
  } catch (_) {}
  var effKg = crewCount > 1 ? out.kg / crewCount : out.kg;
  out.crew = crewCount;
  out.effKg = effKg;
  if (out.kg <= 0) return out;
  // Flat per tier, so the penalty is independent of the weather/pitch blend.
  if (effKg > 15) { out.penalty = 20; out.tier = 'Expedition (>15 kg)'; }
  else if (effKg > 10) { out.penalty = 15; out.tier = 'Heavy (≤15 kg)'; }
  else if (effKg > 7) { out.penalty = 10; out.tier = 'Standard (≤10 kg)'; }
  else if (effKg > 4.5) { out.penalty = 5; out.tier = 'Lightweight (≤7 kg)'; }
  return out;
}

// ── Trip-score severity band — ONE mapping for every score surface ──────
// User request: the Active Trip hero ring and the Trip Dialer must never
// present the SAME score at two severities/verdicts. Both read these
// helpers instead of restating the green/amber/red thresholds:
//   great  >= 80   ok  >= 60   tough  < 60
function atTripScoreBand(score) {
  var n = Number(score);
  if (!isFinite(n)) return 'tough';
  return n >= 80 ? 'great' : (n >= 60 ? 'ok' : 'tough');
}
function atTripScoreColor(score) {
  var band = atTripScoreBand(score);
  return band === 'great' ? 'var(--accent,#14b8a6)'
    : (band === 'ok' ? 'var(--warning,#f59e0b)' : 'var(--critical,#ef4444)');
}
function atTripScoreVerdict(score) {
  var band = atTripScoreBand(score);
  return band === 'great' ? _atT('at.score.eval.great', 'Well dialed — Strong readiness. No major concerns.')
    : (band === 'ok' ? _atT('at.score.eval.ok', 'Some caution needed — Good conditions, but review weather advisories.')
    : _atT('at.score.eval.tough', 'Challenging conditions — Difficult conditions, consider postponing or adjusting route.'));
}

function atComputeTripScore(draft) {
  if (!draft) draft = {};
  var origin = draft.origin || '';
  // Effort-intensity drives the activity-aware heat/cold ladders (user
  // decision 2026-09): the same 34° is severe on a hike, manageable on a
  // walk. Derives from the draft's intensity or its activity.
  var intensity = effortGradeOf(draft);
  var fcSource = draft.forecastSource || 'live';

  // Fetch live weather ONCE — same payload + mode the widget uses.
  // Weather-plugin gate (user request): with the weather plugin disabled
  // the score must not use weather data at all — it falls back to the
  // intensity heuristic (+ gear penalty below), exactly like the advisory
  // derivation seam.
  // ASK FOR THE POSITION when the draft carries one (user report: a start and
  // a finish set by coordinates, both on screen with a live temperature, and
  // the score saying "No forecast available"). `origin` here is a LABEL, and a
  // coordinate-placed trip labels its ends "Start"/"Finish" — role words that
  // `atLocForOrigin` cannot geocode, so the bridge answered nothing while the
  // designer's own fetch (which sends lat/lon) had already answered fine. A
  // "lat,lon" query is the shape `atLocForOrigin` already supports, and it is
  // the same pair the Conditions card fetched with, so both surfaces describe
  // ONE place.
  var wxQuery = origin || '';
  var wxByPosition = false;
  try {
    if (typeof draft.originLat === 'number' && typeof draft.originLon === 'number'
        && isFinite(draft.originLat) && isFinite(draft.originLon)) {
      wxQuery = draft.originLat + ',' + draft.originLon;
      wxByPosition = true;
    }
  } catch (_) { wxByPosition = false; }
  var wData = null;
  try {
    if (atIsPluginEnabled('weather')) {
      var ws = atWxService();
      if (ws && typeof ws.getWeatherData === 'function') {
        wData = ws.getWeatherData(wxQuery, false, 'live');
      }
    }
  } catch (_) {}
  // Verify the payload is for the trip's origin (the warm service can
  // answer with another place's data from its own cache). A request made BY
  // POSITION needs no such check and cannot pass it: the answer legitimately
  // carries the provider's place name ("Ciudad Real, ES"), which no draft
  // label for a coordinate-placed trip can match — the key IS the place, the
  // same rule `_atPayloadIsForPlace` follows for a coordinate-keyed read.
  if (wData && !wxByPosition && !_atWeatherCoversOrigin(wData, origin)) wData = null;
  // The score covers ONLY the trip's own range (user request): days
  // between draft.startDate and startDate + durationDays, collapsed to
  // the worst real day per hazard threshold.
  wData = atAggregateWeather(wData, draft);
  var hasLive = !!(wData && wData.current);

  var deductions = [];
  var totalDed = 0;
  if (hasLive) {
    var c = wData.current;
    var wind = typeof c.wind === 'number' ? c.wind : 0;
    // Gusts are the hazard the wind penalty should charge for: atWxService's
    // aggregate already prefers a higher gust, and this keeps a payload that
    // states only `gust` from scoring as calm.
    var gust = typeof c.gust === 'number' ? c.gust : 0;
    if (gust > wind) wind = gust;
    var rain = typeof c.rain === 'number' ? c.rain : 0;
    var temp = typeof c.temp === 'number' ? c.temp : 0;
    // Precipitation AMOUNT (mm per 3h block). Absent → 0 for the PENALTY math
    // only: a payload that states no amount cannot be charged for one, and
    // null/undefined must not become a claim of "0 mm fell".
    var precipMm = typeof c.precipMm === 'number' && isFinite(c.precipMm) ? c.precipMm : 0;
    var snowMm = typeof c.snowMm === 'number' && isFinite(c.snowMm) ? c.snowMm : 0;
    // Providers format feels-like as a string ("-8°C") — parse the number
    // out so the feels-like temp feeds the cold/heat penalty in demo and
    // live data alike (falling back to raw temp when unparseable).
    var feel = window.parseFeel(c.feel, temp);
    var uvi = typeof c.uvi === 'number' ? c.uvi : 0;
    if (wind >= WX_THRESH.WIND) {
      var windPen = Math.round((wind - 25) * 1.2);
      deductions.push({ icon: '💨', label: 'Wind impact', val: windPen, pct: Math.min(100, windPen * 8), why: 'Sustained wind ' + wind + ' km/h exceeds the ' + WX_THRESH.WIND + ' km/h threshold — (wind−25)×1.2 = −' + windPen });
      totalDed += windPen;
    }
    // Rain: probability AND amount, charged as ONE bounded rain-related total
    // (PRECIP_RAIN_CAP). They are different questions — "will it rain" and
    // "how hard" — but the same cloud, so the amount penalty only fills what
    // the probability penalty left under the cap. A 15 mm block at 20% chance
    // still charges (the case the probability-only model scored as dry).
    var rainPen = (rain >= WX_THRESH.RAIN) ? Math.round(rain / 5) : 0;
    var precipPen = (precipMm >= PRECIP_THRESH.MM)
      ? Math.min(PRECIP_PENALTY_CAP, Math.round(precipMm / 2)) : 0;
    if (rainPen + precipPen > PRECIP_RAIN_CAP) precipPen = Math.max(0, PRECIP_RAIN_CAP - rainPen);
    if (rainPen > 0) {
      deductions.push({ icon: '🌧️', label: 'Rain impact', val: rainPen, pct: Math.min(100, rainPen * 5), why: 'Rain probability ' + rain + '% exceeds the ' + WX_THRESH.RAIN + '% threshold — rain/5 = −' + rainPen });
      totalDed += rainPen;
    }
    if (precipPen > 0) {
      deductions.push({ icon: '🌧️', label: 'Heavy rain', val: precipPen, pct: Math.min(100, precipPen * 5), why: 'Rain amount ' + precipMm + ' mm per 3h exceeds the ' + PRECIP_THRESH.MM + ' mm threshold — mm/2 = −' + precipPen });
      totalDed += precipPen;
    }
    // Snow amount, a hazard of its own (the same millimetres cost more
    // underfoot). Capped at 8 so a whiteout cannot zero a score by itself.
    if (snowMm >= PRECIP_THRESH.SNOW_MM) {
      var snowPen = Math.min(8, Math.round(snowMm));
      deductions.push({ icon: '🌨️', label: 'Snow impact', val: snowPen, pct: Math.min(100, snowPen * 10), why: 'Snowfall ' + snowMm + ' mm per 3h exceeds the ' + PRECIP_THRESH.SNOW_MM + ' mm threshold — −' + snowPen });
      totalDed += snowPen;
    }
    // Activity-aware heat/cold gates (user decision 2026-09): the ladders
    // start at the effort-adjusted severe line — heat gate base−1 but
    // NEVER below the flat MED line (min 30) so a MED "Hot day" (30°+)
    // enters the branch and the −6 MED rung applies (35 low / 33 mod / 29
    // high previously; now 30 low / 30 mod / 29 high — user report
    // 2026-09: 32° on a hike scored 100/100). Cold gate stays 2 + rise/2
    // (2/3/4).
    var _heatGate = Math.min(30, 36 - _atHeatDrop(intensity) - 1);
    var _coldGate = 2 + Math.round(_atColdRise(intensity) / 2);
    if (feel <= _coldGate || temp >= _heatGate) {
      // Severity-scaled BOTH ways: cold keeps the feels-like ladder, and
      // heat gets its own atHeatPenalty ladder (a 39° heatwave is a red
      // serious hazard — a flat −8 left it at “Well dialed”, user report).
      var tempPen = temp >= _heatGate ? atHeatPenalty(temp, intensity) : atColdPenalty(feel, intensity);
      if (tempPen > 0) {
        var _tempWhy = temp >= _heatGate
          ? 'High temperature ' + temp + '°C — heat severity ladder −' + tempPen
          : 'Feels like ' + feel + '°C (wind-chill adjusted) — severity ladder gives −' + tempPen;
        deductions.push({ icon: '🌡️', label: 'Temp impact', val: tempPen, pct: Math.min(100, tempPen * 10), why: _tempWhy });
        totalDed += tempPen;
      }
    }
    if (uvi >= WX_THRESH.UV) {
      deductions.push({ icon: '☀️', label: 'UV exposure', val: 5, pct: 50, why: 'UV index ' + uvi + ' ≥ ' + WX_THRESH.UV + ' — flat sun-exposure penalty −5' });
      totalDed += 5;
    }
  }
  // Intensity adjustment (part of the widget's original math): high +10, low −5.
  if (atIsHardEffort(intensity)) totalDed += 10;
  else if (intensity === 'low') totalDed -= 5;

  // ── Trip Weather Envelope (docs/weather-providers.md) ──────────
  // The weather branch above grades the SELECTED location's window. The
  // envelope grades the WHOLE route across the trip's days, so a severe
  // trip-wide hazard the origin never saw must still dent the score — one
  // bounded deduction per hazard type, and only when the base deductions did
  // NOT already penalize that hazard (no double-counting the same weather).
  if (draft && draft.tripEnvelope && Array.isArray(draft.tripEnvelope.hazards)) {
    var _envDedIcon = { wind: '💨', rain: '🌧️', freeze: '🌡️', heat: '🌡️' };
    var _envDedSeen = {};
    for (var _edI = 0; _edI < deductions.length; _edI++) {
      if (deductions[_edI] && deductions[_edI].icon) _envDedSeen[deductions[_edI].icon] = true;
    }
    for (var _ehI = 0; _ehI < draft.tripEnvelope.hazards.length; _ehI++) {
      var _ehz = draft.tripEnvelope.hazards[_ehI];
      if (!_ehz || (_ehz.level !== 'severe' && _ehz.level !== 'high')) continue;
      var _edIco = _envDedIcon[_ehz.key] || '⚠️';
      if (_envDedSeen[_edIco]) continue; // already penalized by the base branch
      var _edPen = _ehz.level === 'severe' ? 8 : 4;
      deductions.push({
        icon: _edIco,
        label: 'Trip-wide ' + _ehz.key,
        val: _edPen,
        pct: Math.min(100, _edPen * 10),
        why: 'Trip envelope flags ' + _ehz.key
          + (typeof _ehz.value === 'number' ? ' (' + _ehz.value + ')' : '')
          + ' somewhere on the route — flat −' + _edPen
      });
      totalDed += _edPen;
      _envDedSeen[_edIco] = true;
    }
  }

  // ── The trip's WORST moment (the WHOLE-TRIP half of the score) ────────
  //
  // The ring answers one question: how do the trip's worst conditions grade.
  // On trail the walker also needs the other one — WHERE that worst moment is,
  // because "82 overall" is useless if a 90-minute squall is sitting on the
  // route at 16:00. Computed from the same in-window hourly rows with the SAME
  // thresholds and ladders the aggregate charges, so this line can never name
  // an hour the ring did not already account for. No second score number: the
  // label names the biggest contributor of the worst hour, which is what the
  // walker acts on (rain %, mm, gusts, °C).
  var _worstMoment = null;
  try {
    var _wmDays = (wData && Array.isArray(wData.days)) ? wData.days : [];
    var _wmBest = 0;
    for (var _wmd = 0; _wmd < _wmDays.length; _wmd++) {
      var _wmHourly = _wmDays[_wmd] && _wmDays[_wmd].hourly;
      if (!Array.isArray(_wmHourly)) continue;
      for (var _wmh = 0; _wmh < _wmHourly.length; _wmh++) {
        var _wmE = _wmHourly[_wmh];
        var _wmS = (_wmE && _wmE.slot && typeof _wmE.slot === 'object') ? _wmE.slot : _wmE;
        if (!_wmS || typeof _wmS !== 'object') continue;
        var _wmRaw = Number((_wmE && _wmE.dt != null) ? _wmE.dt : _wmS.dt);
        if (!isFinite(_wmRaw) || _wmRaw <= 0) continue;
        var _wmMs = _wmRaw > 1e12 ? _wmRaw : _wmRaw * 1000;
        var _wmWind = Number(_wmS.gust != null ? _wmS.gust : (_wmS.wind != null ? _wmS.wind : _wmS.g));
        var _wmRain = Number(_wmS.rain != null ? _wmS.rain : _wmS.r);
        var _wmMm = Number(_wmS.precipMm);
        var _wmTemp = Number(_wmS.temp != null ? _wmS.temp : _wmS.t);
        var _wmFeel = _wmTemp;
        try {
          if (_wmS.feel != null && typeof window.parseFeel === 'function') {
            var _wmF = Number(window.parseFeel(_wmS.feel, _wmTemp));
            if (isFinite(_wmF)) _wmFeel = _wmF;
          }
        } catch (_eFeel) { _wmFeel = _wmTemp; }
        var _wmWindPen = (isFinite(_wmWind) && _wmWind >= WX_THRESH.WIND) ? Math.round((_wmWind - 25) * 1.2) : 0;
        var _wmRainPen = (isFinite(_wmRain) && _wmRain >= WX_THRESH.RAIN) ? Math.round(_wmRain / 5) : 0;
        var _wmPrecPen = (isFinite(_wmMm) && _wmMm >= PRECIP_THRESH.MM) ? Math.min(PRECIP_PENALTY_CAP, Math.round(_wmMm / 2)) : 0;
        if (_wmRainPen + _wmPrecPen > PRECIP_RAIN_CAP) _wmPrecPen = Math.max(0, PRECIP_RAIN_CAP - _wmRainPen);
        var _wmTempPen = 0;
        var _wmTempKind = '';
        var _wmTempLabel = '';
        if (isFinite(_wmTemp) && _wmTemp >= _heatGate) {
          _wmTempPen = atHeatPenalty(_wmTemp, intensity);
          _wmTempKind = 'heat';
          _wmTempLabel = '🥵 ' + Math.round(_wmTemp) + '\u00b0C';
        } else if (isFinite(_wmFeel) && _wmFeel <= _coldGate) {
          _wmTempPen = atColdPenalty(_wmFeel, intensity);
          _wmTempKind = 'cold';
          _wmTempLabel = '🥶 ' + Math.round(_wmFeel) + '\u00b0C';
        }
        var _wmTotal = _wmWindPen + _wmRainPen + _wmPrecPen + _wmTempPen;
        if (_wmTotal <= _wmBest) continue;
        var _wmParts = [
          { w: _wmWindPen, kind: 'wind', label: '💨 ' + Math.round(_wmWind) + ' km/h' },
          { w: _wmRainPen, kind: 'rain', label: '🌧️ ' + Math.round(_wmRain) + '%' },
          { w: _wmPrecPen, kind: 'rain', label: '🌧️ ' + (Math.round(_wmMm * 10) / 10) + ' mm' },
          { w: _wmTempPen, kind: _wmTempKind, label: _wmTempLabel }
        ];
        var _wmTop = null;
        for (var _wmp = 0; _wmp < _wmParts.length; _wmp++) {
          if (!(_wmParts[_wmp].w > 0)) continue;
          if (!_wmTop || _wmParts[_wmp].w > _wmTop.w) _wmTop = _wmParts[_wmp];
        }
        if (!_wmTop) continue;
        _wmBest = _wmTotal;
        _worstMoment = { atMs: _wmMs, kind: _wmTop.kind, label: _wmTop.label };
      }
    }
  } catch (_wmErr) { _worstMoment = null; }

  var weatherScore = Math.max(0, Math.min(100, 100 - totalDed));

  // ── Pitch score blend ──────────────────────────────────────────
  // When the Pitch widget is loaded, blend campsite quality (15%) into
  // the trip score so wind/rain/cold/moon penalties that specifically
  // affect tent pitch quality also influence the overall readiness score.
  // Only applies when both the pitch function and live weather exist;
  // the intensity-heuristic fallback path stays weather-only.
  var _pitchBlend = null;
  if (hasLive && atIsPluginEnabled('pitch') && typeof window !== 'undefined' && typeof window._computePitchScore === 'function') {
    try {
      // Camp-hour pitch input (user report 2026-09): the Pitch surfaces
      // grade the night at camp (sunset + 30', nearest hourly row), so the
      // blend must too — grading the aggregated daytime peak would
      // double-count heat and disagree with the Pitch Guide. Score every
      // windowed day's camp-hour slot with the SAME scorer and feed the
      // WORST night; fall back to the aggregate current only when no day
      // carries usable hourly data (payloads without hourly rows).
      var pitchInput = null;
      try {
        var _wDays = (wData && Array.isArray(wData.days)) ? wData.days : [];
        var _worstNight = null;
        var _worstNightScore = Infinity;
        for (var _pi = 0; _pi < _wDays.length; _pi++) {
          var _dayRow = _wDays[_pi];
          var _setMin = _atSunsetMin(_dayRow);
          var _targetMin = (_setMin != null) ? (_setMin + 30) % 1440 : 19 * 60;
          var _slot = _atNearestHourly(_dayRow && _dayRow.hourly, _targetMin);
          if (!_slot) continue;
          var _tN = Number(_slot.temp);
          var _wN = Number(_slot.wind);
          var _rN = Number(_slot.rain);
          if (!isFinite(_tN) || !isFinite(_wN) || !isFinite(_rN)) continue;
          var _cand = { windSpeed: Math.round(_wN), rain: Math.round(_rN), temp: Math.round(_tN), moonIllum: null };
          var _cSc = window._computePitchScore(_cand);
          if (typeof _cSc === 'number' && isFinite(_cSc) && _cSc < _worstNightScore) {
            _worstNightScore = _cSc;
            _worstNight = _cand;
          }
        }
        if (_worstNight) pitchInput = _worstNight;
      } catch (_e) { pitchInput = null; }
      if (!pitchInput) {
        pitchInput = {
          windSpeed: (wData && wData.current && typeof wData.current.wind === 'number') ? wData.current.wind : 18,
          rain: (wData && wData.current && typeof wData.current.rain === 'number') ? wData.current.rain : 20,
          temp: (wData && wData.current && typeof wData.current.temp === 'number') ? Math.round(wData.current.temp) : 15,
          moonIllum: null
        };
      }
      // Fetch moon illumination for the pitch score (sleep quality factor).
      // Celestial-plugin gate (user request): moon data is celestial-owned,
      // so it must not flow in when the celestial plugin is disabled.
      if (atIsPluginEnabled('celestial') && typeof window.atComputeLunarPhase === 'function') {
        try { var moon = window.atComputeLunarPhase(draft); if (moon) pitchInput.moonIllum = moon.illumination; } catch (_) {}
      }
      var pitchScore = window._computePitchScore(pitchInput);
      // Blend: 85% weather safety, 15% campsite quality.
      // Report the pre-blend weather + pitch inputs so breakdown surfaces
      // can reconcile the ring with the row list — the campsite component
      // is a weighted replacement, not a deduction row, so without it
      // "Base − Deductions" silently disagrees with the ring (user report:
      // the designer card showed 73/100 while rows summed to 71).
      var _preBlendScore = weatherScore;
      weatherScore = Math.round(weatherScore * 0.85 + pitchScore * 0.15);
      weatherScore = Math.max(0, Math.min(100, weatherScore));
      _pitchBlend = { weather: Math.round(_preBlendScore), pitch: pitchScore, weight: 0.15 };
    } catch (_) {}
  }

  // ── Gear weight penalty ────────────────────────────────────────
  // Heavier packs reduce readiness — the trip score penalises carrying
  // above the ultralight threshold (≤4.5 kg base). The penalty is flat
  // per tier so it's independent of weather and pitch blend.
  // Source: actual packed gear weight (appDataStore) → draft.packWeight
  // (trip designer goal) → 0 (no data = no penalty).
// Packed carry weight (td_gear_checklist ∩ totalList, worn + consumable
  // excluded) — the same figure the Gear Pack and the hero BPW chip report.
  // See atPackWeightPenalty for why the closet is no longer the source.
  var _pw = atPackWeightPenalty();
  if (_pw.row) {
    if (_pw.penalty > 0) {
      deductions.push({
        icon: '⚖️', label: 'Pack weight', val: _pw.penalty,
        pct: Math.min(100, _pw.penalty * 5),
        why: (_pw.crew > 1
          ? 'Pack ' + _pw.kg.toFixed(1) + ' kg shared across ' + _pw.crew + ' crew → ' + _pw.effKg.toFixed(1) + ' kg/person · '
          : 'Pack ' + _pw.kg.toFixed(1) + ' kg · ') + _pw.tier + ' tier −' + _pw.penalty
      });
      weatherScore = Math.max(0, weatherScore - _pw.penalty);
    } else {
      // Nothing packed yet: the row states the check it made and takes no
      // penalty off. No `why` here — the render layer owns this copy so it can
      // be localized (ScoreFullWidget reads a −0 Pack weight row).
      deductions.push({ icon: '⚖️', label: 'Pack weight', val: 0, pct: 0 });
    }
  }

  // ── Route pacing penalty ────────────────────────────────────────
  // Feasibility of distance ÷ duration for the activity (user request:
  // the Route category must be real math, not a hardcoded 100/100).
  // Missing distance OR duration ⇒ no deduction; the UI shows n/a.
  var routePenalty = atComputeRoutePenalty(draft);
  if (routePenalty > 0) {
    var _rDist = Number(draft.distance);
    // The SAME divisor the penalty used — the reason line must not re-derive
    // the rate from the raw fractional `durationDays`, or it prints the
    // "over 0.1 day = 100.0 km/day" arithmetic the fix just removed.
    var _rDays = atRoutePacingDays(draft);
    var _rAct = String(draft.activity || 'hike');
    var _rCap = (ROUTE_CAPACITY_KM_DAY[_rAct.toLowerCase()] || ROUTE_CAPACITY_KM_DAY.hike)
      * (ROUTE_INTENSITY_MULT[effortGradeOf(draft)] || ROUTE_INTENSITY_MULT.mod);
    deductions.push({
      icon: '🗺️',
      label: 'Route pacing',
      val: routePenalty,
      pct: Math.min(100, routePenalty * 5),
      why: _rDist + ' km over ' + _rDays + ' day' + (_rDays > 1 ? 's' : '') + ' = ' + (_rDist / _rDays).toFixed(1) + ' km/day — ' + _rAct + ' capacity ~' + Math.round(_rCap) + ' km/day −' + routePenalty
    });
    weatherScore = Math.max(0, weatherScore - routePenalty);
  }

  // ── Night / timing safety penalty ────────────────────────────────
  // The Safety category is real darkness math (user request 2026-08):
  // late-night / dusk starts and overnight exposure deduct from readiness.
  // A missing start time makes darkness unscorable — no deduction, and the
  // UI marks the Safety row n/a instead of pretending 100/100.
  var safetyInfo = atComputeSafetyPenalty(draft);
  var nightActive = !!(safetyInfo && safetyInfo.canScore && safetyInfo.val > 0);
  if (nightActive) {
    deductions.push({
      icon: '🌙',
      label: 'Night safety',
      val: safetyInfo.val,
      pct: Math.min(100, safetyInfo.val * 5),
      why: safetyInfo.why
    });
    weatherScore = Math.max(0, weatherScore - safetyInfo.val);
  }

  // ── Headlamp (stacked onto Safety) ─────────────────────────────
  // Darkness is only manageable with lighting: when the trip has night
  // exposure AND the packed gear list carries no headlamp/flashlight,
  // stack a 'No headlamp' deduction. Gear-manager gate — with the plugin
  // disabled the pack cannot be inspected, so no penalty is fabricated.
  if (nightActive) {
    var lampStatus = atHeadlampStatus();
    if (lampStatus === false) {
      deductions.push({
        icon: '🔦',
        label: 'No headlamp',
        val: SAFETY_NO_HEADLAMP_PENALTY,
        pct: 50,
        why: 'Night exposure (' + (safetyInfo.why || 'darkness') + ') and no headlamp packed −' + SAFETY_NO_HEADLAMP_PENALTY
      });
      weatherScore = Math.max(0, weatherScore - SAFETY_NO_HEADLAMP_PENALTY);
    }
  }

  // ── Hydration risk ───────────────────────────────────────
  // Water-demand risk is real math (user request 2026-08): heat raises
  // fluid loss, high-output activities escalate it, overnighters add
  // water logistics. Without weather temp the demand cannot be scored —
  // no deduction, and the UI marks the Hydration row n/a.
  // Water-demand risk is real math (user request 2026-08): heat raises
  // fluid loss, high-output activities escalate it, overnighters add
  // water logistics. Without weather temp the demand cannot be scored —
  // no deduction, and the UI marks the Hydration row n/a.
  var hydInfo = atComputeHydrationPenalty(draft, wData);
  if (hydInfo && hydInfo.canScore && hydInfo.val > 0) {
    deductions.push({
      icon: '💧',
      label: 'Hydration demand',
      val: hydInfo.val,
      pct: Math.min(100, hydInfo.val * 5),
      why: hydInfo.why
    });
    weatherScore = Math.max(0, weatherScore - hydInfo.val);
  }

  // ── Seasonal hazards (tick / hunting season) ────────────────────
  // Med-level environmental advisories from the Insights panel (tick
  // season Mar–Oct, hunting season Spain Oct–Feb) deduct from readiness
  // (user request: “if med warnings we need to apply some penalty”). Date
  // comes from the trip's own startDate — the advisory row and this row
  // share the same rule, so they never disagree.
  var seasonInfo = atComputeSeasonPenalty(draft, wData);
  if (seasonInfo && seasonInfo.hazards) {
    for (var shi = 0; shi < seasonInfo.hazards.length; shi++) {
      var sh = seasonInfo.hazards[shi];
      deductions.push({
        icon: sh.icon,
        label: sh.label,
        val: sh.val,
        pct: Math.min(100, sh.val * 5),
        why: sh.why
      });
      weatherScore = Math.max(0, weatherScore - sh.val);
    }
  }

  if (hasLive) {
    return {
      score: weatherScore,
      deductions: deductions,
      hasLiveWeather: true,
      pitchBlend: _pitchBlend,
      // The whole-trip worst hour (atMs + a label naming its biggest hazard),
      // or null when no hourly row crosses a threshold.
      worst: _worstMoment
    };
  }

  // No live/demo weather payload (weather plugin off or no data returned):
  // the aggregate score cannot be trusted — the old intensity-only heuristic
  // fabricated a number (92/78/65) that surfaced as “Well dialed” with no
  // forecast behind it (user request 2026-09). Return score:null so every
  // consumer renders a hidden/no-forecast state. Non-weather deductions
  // (route pacing, night safety, seasonal) are still returned — they are
  // real trip math and breakdown surfaces may list them without a number.
  return { score: null, deductions: deductions, hasLiveWeather: false, worst: null };
}

// Backward-compatible number seam: the full panel, journal, summary, and
// debrief card all read just the number — same value as the canonical.
function atComputeWeatherScore(draft) {
  return atComputeTripScore(draft).score;
}

// ── AT-3: Trip state derivation ────────────────────────────────────────
function atDeriveTripState() {
  // AT-32: Read from our persisted confirm state first.
  if (!tdTripConfirmState) {
    tdTripConfirmState = atLoadConfirmState();
  }
  var draft = atReadTripDraft();
  if (draft && tdTripConfirmState && tdTripConfirmState.tripState === 'complete') {
    // A fresh draft exists (new trip created after completing a prior one) —
    // reset the confirm state machine and clear stale completed flags.
    tdTripConfirmState.tripState = 'pre-deploy';
    tdTripConfirmState.weatherConfirmed = false;
    tdTripConfirmState.packedComplete = false;
    // A fresh trip confirms nothing about its plan either (the field holds the
    // plan SIZE that was confirmed). Deleted rather than zeroed: `0` would read
    // as "the empty plan was confirmed" and silence the meals review on a trip
    // nobody has planned yet.
    delete tdTripConfirmState.mealsConfirmedCount;
    tdTripConfirmState.hazardsAcknowledged = false;
    // Also drop the session stepper-click layout override from the previous
    // trip (e.g. 'summary' if the user was reviewing the Wrap step). The
    // override is checked FIRST by atResolveActiveStep, so leaving it stale
    // would make the fresh trip resolve past Brief — the mount then treats
    // weather as back-locked and pops the locked Briefing modal on a trip
    // that was never briefed (user report). The canonical pre-deploy step
    // (weather) must win.
    tdStepFocusOverride = null;
    atSaveConfirmState();
    try {
      (globalThis.TripLifecycle || window.TripLifecycle).clear();
      if (window.localStorage) {
        window.localStorage.removeItem('mission_completed_at');
        // The completed trip's cached result (gear list, weather, score)
        // was re-hydrated into window.lastApiResult + its localStorage key
        // at boot from the server's getLastMissionState cache. A fresh
        // draft superseding the completed trip must drop it — otherwise
        // every widget that reads lastApiResult (gear pack, score, weather
        // focus card) renders the PREVIOUS trip's data inside the new trip
        // (user report: "the active trip still shows the previous trip").
        window.localStorage.removeItem('lastApiResult');
      }
      (globalThis.ApiResults || window.ApiResults).clear();
      // The Storage.mission proxy cache mirrors the same completed-trip
      // result; clear it too so no consumer can resurrect the old trip.
      if (typeof window.Storage === 'object' && window.Storage.mission &&
          typeof window.Storage.mission.clearLastApiResult === 'function') {
        window.Storage.mission.clearLastApiResult();
      }
    } catch (_) {}
    return 'pre-deploy';
  }
  if (tdTripConfirmState && tdTripConfirmState.tripState) {
    return tdTripConfirmState.tripState;
  }
  // Fallback: read from legacy window flags for backward compat.
  try {
    var isComplete = window.isMissionCompleted === true;
    var completedAt = window.localStorage && window.localStorage.getItem('mission_completed_at');
    if ((isComplete || completedAt) && !draft) return 'complete';
    var isLocked = window.isMissionLocked === true;
    var deployedAt = window.localStorage && window.localStorage.getItem('mission_deployed_at');
    if (isLocked || deployedAt) return 'active';
  } catch (_) {}
  if (!tdTripConfirmState) tdTripConfirmState = { weatherConfirmed: false, packedComplete: false, hazardsAcknowledged: false, hazardFingerprint: '', tripState: 'pre-deploy' };
  tdTripConfirmState.tripState = 'pre-deploy';
  atSaveConfirmState();
  return 'pre-deploy';
}

// Compact "1h 20m" label for the overdue callout (minutes-based; omits
// the hours part under 60 min and the minutes part on exact hours).
function atFormatOverdueLabel(totalMins) {
  totalMins = Math.max(0, Math.floor(totalMins || 0));
  var h = Math.floor(totalMins / 60);
  var m = totalMins % 60;
  if (h <= 0) return m + 'm';
  if (m === 0) return h + 'h';
  return h + 'h ' + m + 'm';
}

// Planned-window end info for an ACTIVE trip (user request): one derived
// source of truth for the whole window-end surface — the hero timer, the
// duration-window widgets, the Trip Dialer, and the insight stale notes.
// Computed on read from the draft (startDate + durationDays) so it can
// never go stale. Returns null when the trip isn't active (or has no
// parseable start date), else:
//   { plannedEndMs, minsLeft, endingSoon, overdue: null | {...} }
// where minsLeft = minutes until the planned end (negative once past),
// endingSoon = within ENDING_SOON_MIN (30) of the planned end but not
// yet past it, and overdue carries { plannedEndMs, overdueAtMs, minsPast,
// label } once now > planned end + the fixed 60-minute grace. Informational
// ONLY: we never auto-complete, never extend, never block.
var AT_ENDING_SOON_MIN = 30;
function atTripWindowEndInfo() {
  try {
    if (atDeriveTripState() !== 'active') return null;
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    if (!draft || !draft.startDate) return null;
    var startMs = new Date(draft.startDate).getTime();
    if (isNaN(startMs)) return null;
    var durDays = (typeof draft.durationDays === 'number' && isFinite(draft.durationDays) && draft.durationDays > 0)
      ? draft.durationDays : 1;
    var plannedEndMs = startMs + durDays * 86400000;
    var now = Date.now();
    var minsLeft = Math.floor((plannedEndMs - now) / 60000);
    var graceMs = 60 * 60 * 1000;
    var overdue = null;
    if (now > plannedEndMs + graceMs) {
      overdue = {
        plannedEndMs: plannedEndMs,
        overdueAtMs: plannedEndMs + graceMs,
        minsPast: Math.floor((now - plannedEndMs) / 60000),
        label: atFormatOverdueLabel(Math.floor((now - plannedEndMs) / 60000))
      };
    }
    return {
      plannedEndMs: plannedEndMs,
      minsLeft: minsLeft,
      endingSoon: overdue === null && minsLeft >= 0 && minsLeft <= AT_ENDING_SOON_MIN,
      overdue: overdue
    };
  } catch (_) { return null; }
}

// A deployed trip is "overdue" once now > planned end (startDate +
// durationDays) + a fixed 60-minute grace. Informational ONLY (user
// request): we never auto-complete, never extend, never block — the
// count-up and every widget keep working, we just stop pretending the
// planned window is still live. Delegates to atTripWindowEndInfo() so the
// planned-end math and grace period live in ONE place. Returns null when
// not overdue, else { plannedEndMs, overdueAtMs, minsPast, label }.
function atDeriveTripOverdue() {
  try {
    var info = atTripWindowEndInfo();
    return (info && info.overdue) ? info.overdue : null;
  } catch (_) { return null; }
}

var AT_LUNAR_PHASE_NAMES = [
  'New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
  'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent',
];

/**
 * Compute lunar phase from a trip draft's startDate.
 *
 * P6.1 DI: routes through the canonical EnvironmentUtils.calculateMoonPhase()
 * when available on window (exposed via GlobalCore.html). Falls back to the
 * hand-rolled synodic-month approximation (29.53059-day cycle) when
 * EnvironmentUtils isn't wired (test sandbox, pre-load race).
 *
 * Returns { phaseName, illumination, fraction } or null when the startDate
 * is unparseable.
 */
function atComputeLunarPhase(draft) {
  if (!draft || !draft.startDate) return null;
  try {
    var parts = String(draft.startDate).split('T');
    var ymd = (parts[0] || '').split('-').map(function (s) { return parseInt(s, 10); });
    if (!ymd[0] || !ymd[1] || !ymd[2]) return null;
    var tripMs = Date.UTC(ymd[0], ymd[1] - 1, ymd[2]);
    // Delegate to SkyDataService (single source of truth via LunarUtils).
    if (typeof window !== 'undefined' && window.SkyDataService && typeof window.SkyDataService.computeMoonPhaseForDate === 'function') {
      return window.SkyDataService.computeMoonPhaseForDate(new Date(tripMs));
    }
    // Fallback: EnvironmentUtils path.
    if (typeof window !== 'undefined' && window.EnvironmentUtils &&
        typeof window.EnvironmentUtils.calculateMoonPhase === 'function') {
      try {
        var tripUnix = Math.floor(tripMs / 1000);
        var phase = window.EnvironmentUtils.calculateMoonPhase(tripUnix);
        if (typeof phase === 'number') {
          var idx = Math.round(phase * 8) % 8;
          var illumination = Math.round(((1 - Math.cos(2 * Math.PI * phase)) / 2) * 100);
          return { phaseName: AT_LUNAR_PHASE_NAMES[idx], illumination: illumination, fraction: phase };
        }
      } catch (_) {}
    }
    return null;
  } catch (_) { return null; }
}

/**
 * Extract the month (1-12) from a trip draft's startDate.
 * Used by atDeriveAdvisories for seasonal logic and by lunar
 * calculations. Returns null when the date is unparseable.
 */
function atGetDraftMonth(draft) {
  if (!draft || !draft.startDate) return null;
  try {
    var parts = String(draft.startDate).split('T');
    var ymd = (parts[0] || '').split('-').map(function (s) { return parseInt(s, 10); });
    if (ymd.length >= 2 && typeof ymd[1] === 'number' && !isNaN(ymd[1])) return ymd[1];
  } catch (_) {}
  return null;
}

/**
 * Parse HH:MM string to fractional hours (e.g. '06:20' → 6.333).
 * Returns 0 on malformed input.
 */
function atParseHM(str) {
  if (!str || typeof str !== 'string') return 0;
  var parts = str.split(':');
  var h = parseInt(parts[0], 10) || 0;
  var m = parseInt(parts[1], 10) || 0;
  return h + m / 60;
}

/**
 * Format fractional hours to HH:MM string (e.g. 12.5 → '12:30').
 */
function atFormatSunHM(h) {
  var hours = Math.floor(h);
  var mins = Math.round((h - hours) * 60);
  return (hours < 10 ? '0' : '') + hours + ':' + (mins < 10 ? '0' : '') + mins;
}

// ── PR-AT.1: Mission overview hydration ──────────────────────────────
// Populates the overview panel (route, weather snapshot, metrics) from
// the trip draft. Called once on mount.
function atHydrateOverview(canvas, draft) {
  if (!canvas) return;
  if (!draft) draft = atReadTripDraft();
  // User request: the hero score ring must show info even when there is
  // no ACTIVE trip — fall back to the trip designer draft (same seam the
  // dashboard ScoreWidget uses) so the ring stays populated.
  if (!draft && typeof window !== 'undefined' && window.localStorage) {
    try {
      var _ovRaw = window.localStorage.getItem('td_shell_designer_draft');
      if (_ovRaw) {
        var _ovD = JSON.parse(_ovRaw);
        if (_ovD && typeof _ovD === 'object') draft = _ovD;
      }
    } catch (_) {}
  }
  if (!draft) return;
  // Hydrate whatever fields are available; missing fields fall back to defaults.
  var originName = atFormatLocation(draft.origin, 'Adventure');
  var durationDays = (typeof draft.durationDays === 'number') ? draft.durationDays : 1;
  var titleStr = originName + ' · ' + durationDays + ' ' + (durationDays === 1 ? 'day' : 'days');
  // Score: canonical trip score — SAME algorithm as the Trip Score widget
  // (user request: the hero ring must match the widget). When no live/demo
  // forecast exists the canonical returns score:null (user request 2026-09: a
  // fabricated intensity number is misleading) — the ring renders a neutral
  // “No forecast” state instead of a made-up score.
  var score = atComputeTripScore(draft).score;
  var scoreAvailable = typeof score === 'number' && !isNaN(score);
  // Completed-trip fallback (user request: the finished page showed NO score
  // anywhere — the live draft is torn down at finish). The archive entry now
  // embeds the real final score (atComposeArchiveEntry snapshot); surface it
  // on the hero ring so the wrap page reads the trip it just finished.
  if (!scoreAvailable && atDeriveTripState() === 'complete') {
    try {
      var _arch = atReadLatestArchivedTrip();
      if (_arch && typeof _arch.score === 'number' && isFinite(_arch.score)) {
        score = Math.max(0, Math.min(100, Math.round(_arch.score)));
        scoreAvailable = true;
      }
    } catch (_) { /* best-effort */ }
  }
  atSetBind(canvas, 'at-ov-score-value', scoreAvailable ? score : '--');
  var wxPluginOn = atIsPluginEnabled('weather');
  var insightsOn = atIsPluginEnabled('insights');
  var scoreRing = canvas.querySelector('#at-ov-score');
  var scoreNum = canvas.querySelector('#at-ov-score-num');
  if (scoreRing) {
    // Trip Score is insights-owned (user request 2026-08): the hero ring
    // hides with the insights plugin off (same gate as the score widget).
    if (scoreRing.style) {
      scoreRing.style.display = insightsOn ? '' : 'none';
    }
    if (!scoreAvailable) {
      // No forecast → no number, no hazard color (user request 2026-09):
      // show a neutral ring that says the score is unavailable instead of
      // a red ring around a fabricated 0.
      var neutralColor = 'var(--text-tertiary,#64748b)';
      var _noFcAria = _atT('at.score.noForecastAria', 'No forecast available — score unavailable');
      var _noFcTitle = _atT('at.score.noForecastTitle', 'No forecast available — add a weather source to score this trip.');
      if (typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.sync === 'function') {
        window.HeroRing.sync(scoreRing, 0, {
          color: neutralColor,
          ariaLabel: _noFcAria,
          title: _noFcTitle,
          completeClass: false
        });
      } else {
        if (typeof scoreRing.style.setProperty === 'function') {
          scoreRing.style.setProperty('--pct', 0);
          scoreRing.style.setProperty('--color', neutralColor);
        }
        if (typeof scoreRing.setAttribute === 'function') {
          scoreRing.setAttribute('aria-label', _noFcAria);
          scoreRing.setAttribute('title', _noFcTitle);
        }
      }
    } else {
      // Trip Score is insights-owned (user request): a healthy score carries
      // the insights plugin's teal tint (not a generic green) so the ring
      // reads as an insights surface; caution stays warning amber and a low
      // score goes hazard red (task rule — hazards/important actions use
      // warn/red).
      var ringColor = score >= 80 ? '#14b8a6' : (score >= 60 ? '#f1c40f' : '#ff7675');
      var _missionAria = _atT('at.score.missionAria', 'Mission score {n} of 100', { n: score });
      if (typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.sync === 'function') {
        // Canonical ring: fill + number + stroke color from the score. No
        // total (user request: score-only, no '/100') — sync keeps the same
        // num/100 fraction math for the arc and won't re-add the total span.
        window.HeroRing.sync(scoreRing, score, {
          color: ringColor,
          ariaLabel: _missionAria,
          title: _missionAria,
          completeClass: false
        });
      } else {
        // Legacy fallback (sandbox / pre-wire): drive the old conic tile.
        scoreRing.style.setProperty('--pct', score);
        scoreRing.style.setProperty('--color', ringColor);
        scoreRing.setAttribute('aria-label', _missionAria);
      }
    }
  }
  // Color-grade the numeric value inside the ring and add tooltip with
  // evaluation result (mirrors ScoreFullWidget verdict/sub text).
  if (scoreNum) {
    if (!scoreAvailable) {
      if (scoreNum.style) scoreNum.style.color = 'var(--text-tertiary,#64748b)';
      if (scoreRing && typeof scoreRing.setAttribute === 'function') {
        scoreRing.setAttribute('title', _atT('at.score.noForecastTitle', 'No forecast available — add a weather source to score this trip.'));
        scoreRing.setAttribute('aria-label', _atT('at.score.noForecastAria', 'No forecast available — score unavailable'));
      }
    } else {
      var evalColor = atTripScoreColor(score);
      scoreNum.style.color = evalColor;
      var evalText = atTripScoreVerdict(score);
      scoreRing.setAttribute('title', evalText);
      scoreRing.setAttribute('aria-label', _atT('at.score.missionAria', 'Mission score {n} of 100', { n: score }) + ' — ' + evalText);
    }
  }
  var wxEl = canvas.querySelector('#at-hero-weather');
  if (wxEl && wxEl.style) {
    wxEl.style.display = wxPluginOn ? '' : 'none';
  }
  var sepEl = canvas.querySelector('.ha-telemetry-sep');
  if (sepEl && sepEl.style) {
    sepEl.style.display = wxPluginOn ? '' : 'none';
  }
  // Weather snapshot — read from the draft + its effort grade.
  var intensity = effortGradeOf(draft);
  var temp = atDeriveTemp(intensity);
  var wind = (draft.forecastSource === 'mock') ? 18 : 32;
  var rain = (draft.forecastSource === 'mock') ? 10 : 30;
  var wxIcons = { low: '☀️', mod: '⛅', high: '🌬️' };
  var wxIcon = wxIcons[intensity] || '⛅';
}

// ── Deprecated pre-deploy trip (user request) ─────────────────────────
// A trip still in pre-deploy whose PLANNED START TIME has already passed is
// stale ("deprecated"): the weather briefing, gear recommendations, and
// countdown were computed for a window that is gone. This returns true when
// the trip is pre-deploy AND the draft's startDate is in the past — the
// deploy flow stays possible (the user may still start late) but the hero
// surfaces a warning + Update Trip CTA so the stale data isn't mistaken for
// fresh.
function atPreDeployDeprecated() {
  try {
    var state = atDeriveTripState();
    if (state !== 'pre-deploy') return false;
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    if (!draft || !draft.startDate) return false;
    var startMs = new Date(draft.startDate).getTime();
    if (isNaN(startMs)) return false;
    return startMs < Date.now();
  } catch (_) { return false; }
}

// Active-trip overdue guard (user request): a trip whose state is 'active'
// but whose planned window (startDate + durationDays) has already passed +
// the fixed 60-minute grace is "overdue". The weather briefing, trip
// insights, and forecast were computed for a window that is gone — for
// offline users the cached data is also stale.
// This is the single boolean consumer surface for every overdue check
// (banner + all widgets): it delegates to atDeriveTripOverdue() so the
// grace period and planned-end math live in ONE place. Returns true only
// for active trips past their expected end (+ grace); pre-deploy and
// complete trips are handled elsewhere. The banner is reused (same
// #at-ov-hero-deprecated element) with different copy so the stale-data
// signal is consistent across both shapes.
function atActiveTripOverdue() {
  try {
    return atDeriveTripOverdue() !== null;
  } catch (_) { return false; }
}

// Show/hide the hero's deprecated-trip banner (#at-ov-hero-deprecated) and
// fill its bindings. Shown for two distinct stale states:
//  1. Pre-deploy whose planned start time has passed (atPreDeployDeprecated).
//  2. Active trip whose planned window (start + duration) has passed
//     (atActiveTripOverdue) — forecast/insights are from the original window.
// Hidden in every other state. Called from globalUpdateTripUI (and at mount);
// never throws.
function atUpdateDeprecatedBanner(canvas) {
  if (!canvas) return;
  var warnEl = canvas.querySelector('#at-ov-hero-deprecated');
  if (!warnEl) return;
  try {
    var isDeprecated = atPreDeployDeprecated();
    var isOverdue = atActiveTripOverdue();
    if (isDeprecated || isOverdue) {
      if (typeof warnEl.removeAttribute === 'function') warnEl.removeAttribute('hidden');
      if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('aria-hidden', 'false');
      if (warnEl.style) warnEl.style.display = 'flex';
      // The attention sound is ONE per overdue episode: this function runs on
      // every UI update, so an unguarded sound would repeat for as long as the
      // banner stands. Leaving the state (or the trip finishing) re-arms it.
      if (isOverdue && !_atOverdueSoundPlayed) {
        _atOverdueSoundPlayed = true;
        atPlaySound('warning');
      } else if (!isOverdue) {
        _atOverdueSoundPlayed = false;
      }
      if (isDeprecated) {
        atSetBind(canvas, 'at-dep-warn-title', 'Trip start time passed');
        atSetBind(canvas, 'at-dep-warn-sub', 'Weather and gear logic need an updated start time.');
        atSetBind(canvas, 'at-dep-warn-cta', 'Update Trip →');
      } else {
        atSetBind(canvas, 'at-dep-warn-title', 'Trip planned end passed');
        atSetBind(canvas, 'at-dep-warn-sub', 'Forecast and insights are from the original trip window.');
        atSetBind(canvas, 'at-dep-warn-cta', 'Finish Trip →');
      }
    } else {
      _atOverdueSoundPlayed = false;
      if (warnEl.style) warnEl.style.display = 'none';
      if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('hidden', '');
      if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('aria-hidden', 'true');
    }
  } catch (_) {
    if (warnEl.style) warnEl.style.display = 'none';
    if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('hidden', '');
    if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('aria-hidden', 'true');
  }
}

// Wire the deprecated-trip banner: click/keyboard reopens the Trip Designer
// (the Update Trip action) for pre-deploy stale trips, or finishes the trip
// for active overdue trips. The same edit path as the ← Trip Designer badge
// for pre-deploy; for active trips the designer is locked so the CTA offers
// trip completion instead (finish → archive → summary).
function atWireDeprecatedBanner(canvas) {
  if (!canvas) return;
  var warnEl = canvas.querySelector('#at-ov-hero-deprecated');
  if (!warnEl || typeof warnEl.getAttribute !== 'function' ||
      warnEl.getAttribute('data-wired-deprecated') !== null) return;
  warnEl.setAttribute('data-wired-deprecated', '');
  function goUpdateTrip() {
    try {
      // Pre-deploy-only path: the designer must open for EDIT (the badge's
      // live-trip lock guards active trips, but this banner's overdue branch
      // handles the active case separately below).
      if (typeof window !== 'undefined') { window.__tdEditActivePending = true; }
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    } catch (_) { /* defensive — never break nav on shellMode absence */ }
  }
  function goFinishTrip() {
    // The SAME flow the "FINISH TRIP & VIEW WRAP" CTA runs (`atCompleteTrip`):
    // the finish preview, then `globalFinishMission`, then the summary panel and
    // the debrief step.
    //
    // It used to call `globalFinishMission()` directly, which was a lesser
    // thing than the dialog promises in its own words — "archive it and VIEW
    // YOUR SUMMARY" — because nothing moved the user to the summary afterwards:
    // the trip was finished on the screen they were already looking at. One
    // finish path, so the banner cannot offer a finish the CTA would not.
    try {
      atCompleteTrip(canvas);
      return;
    } catch (_) { /* fall through to the direct call below */ }
    try {
      if (typeof window.globalFinishMission === 'function') {
        window.globalFinishMission();
      } else if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Finish Trip is not available right now.', 'warning');
      }
    } catch (_) { /* defensive */ }
  }
  function handleBannerClick() {
    try {
      if (atActiveTripOverdue()) {
        if (atShowConfirmDialog({
          title: 'Trip planned end has passed',
          message: 'Your trip is still active but its planned window has ended. Finish the trip now to archive it and view your summary?',
          confirmLabel: 'Finish Trip',
          cancelLabel: 'Continue on Trail',
          variant: 'warning',
          // `atShowConfirmDialog` returns TRUE the moment it SHOWS and the caller
          // returns on that promise — so the dialog has to be handed the action.
          // Without this callback it closed and did nothing: "Finish Trip" was
          // a button reporting a decision it never carried out, in front of a
          // trip whose window had already passed.
          onConfirm: goFinishTrip,
        })) {
          return;
        }
        goFinishTrip();
      } else {
        goUpdateTrip();
      }
    } catch (_) { goFinishTrip(); }
  }
  warnEl.addEventListener('click', handleBannerClick);
  warnEl.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      handleBannerClick();
    }
  });
}



/**
 * Switch the active rail tab. Shows the corresponding content section,
 * hides others, updates aria-selected + .active on tab buttons.
 * @param {Element} canvas
 * @param {string} tabId - overview | journal | gear | map | ready
 */


// ─── PR-AT.2: Journal mood buttons (canvas-side journal tab) ─────────


// ─── PR-AT.2: Journal mood buttons (inspector-side sidebar) ─────────


// ─── PR-AT.2: Journal entry form (canvas-side) ───────────────────────


// ─── PR-AT.2: Packing panel hydration ────────────────────────────────
// Reads from GearRepository.getAll() (same source as GearClosetPanel).


// ─── PR-AT.2: Map panel ──────────────────────────────────────────────


// ─── PR-AT.2: Ready checklist ────────────────────────────────────────



function atHydrateBriefingCards(canvas) {
  if (!canvas) return;
  const draft = atReadTripDraft();
  try { atHydrateOverview(canvas, draft); } catch (_) {}
  // User request: the Briefing side panel carries a My Notes section — the
  // same notes the My Notes widget manages (td_notes via the canonical
  // TripDialedStorage adapter with the legacy flat-key fallback).
  try { atHydrateBriefingNotes(); } catch (_) {}
}

// Read the user's notes (same storage contract as NotesWidget.mjs).
function _atReadBriefingNotes() {
  try {
    if (typeof window !== 'undefined' && window.TripDialedStorage &&
        typeof window.TripDialedStorage.get === 'function') {
      var v = window.TripDialedStorage.get('td_notes', []);
      if (Array.isArray(v)) return v;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_notes');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (_) { /* private mode / quota */ }
  return [];
}

function _atBriefingT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) {}
  return fallback;
}

// Hydrate the briefing grid's My Notes slot (#slot-briefing-notes-at).
  // Also hydrate the side panel's notes section (#at-side-briefing-content).
  function atHydrateBriefingNotes() {
    var notes = _atReadBriefingNotes();
    // Sort by newest first (same as NotesWidget)
    notes = notes.slice().sort(function (a, b) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    var title = _atBriefingT('widget.title.notes', 'My Notes');
    // Collapse/expand toggle: the CANONICAL `.br-card-toggle` control, not a
    // second collapse pattern. This section shipped a private
    // `.at-brief-notes-toggle` with its own CSS (an accent ROUND chip that
    // ROTATED -90° when collapsed) and its own wiring, so the notes switch did
    // not look or behave like the identical switch on every Briefing / Active
    // Trip / gear card — the one class the design system calls THE collapsible
    // switch (src/styles/styles/_panel-primitives.css, one owner).
    //
    // The markup below is the owner's exact output, inlined for the same reason
    // BriefingPanel.mjs inlines it: this file is an INLINED include, so it cannot
    // `import` cardToggle.mjs — the build strips an inlined include's import
    // lines (`npm run audit:inlined-imports`). The owner publishes
    // `window.CardToggle` for precisely this case, and `_wireBriefingNotesToggle`
    // below reaches the SAME implementation through that bridge. One control,
    // two ways to reach it — never a second copy of the behaviour.
    var toggleAria = _atBriefingT('widget.notes.toggle', 'Show or hide notes');
    var openNotesAria = _atBriefingT('widget.notes.openFull', 'Open notes');
    var html = '<div class="at-brief-notes">'
      + '<div class="at-brief-notes-head"><span class="at-brief-notes-ico" aria-hidden="true">\u{1F4DD}</span>'
      + '<span class="at-brief-notes-title">' + escapeHtml(title) + '</span>'
      + '<span class="at-brief-notes-count">' + notes.length + '</span>'
      // `⛶` in the shared `.wam-expand-ico` wrapper — the same mark the widget
      // header's expand button prints, for the same reason: this control leaves
      // the section for the full Notes panel, which is not what 📝 says (📝 is
      // the Notes IDENTITY and already stands 20px to the left as this section's
      // own icon). Two identical marks in one row read as decoration, not as two
      // different controls.
      + '<button type="button" class="at-brief-notes-open" aria-label="' + escapeHtml(openNotesAria) + '" title="' + escapeHtml(openNotesAria) + '">'
      + '<span aria-hidden="true" class="wam-expand-ico">⛶</span></button>'
      + '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + escapeHtml(toggleAria) + '" title="' + escapeHtml(toggleAria) + '">▾</button>'
      + '</div>'
      + '<div class="at-brief-notes-body">';
    if (!notes.length) {
      html += '<p class="at-brief-notes-empty">'
        + escapeHtml(_atBriefingT('widget.notes.emptyDesc', 'Add reminders or to-dos for this trip above.'))
        + '</p>';
    } else {
      html += '<ul class="at-brief-notes-list">';
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i] || {};
        var pri = n.priority === 'high' ? 'high' : (n.priority === 'low' ? 'low' : 'medium');
        var priLabel = pri === 'high' ? 'HIGH' : (pri === 'low' ? 'LOW' : 'MED');
        // Format date same as NotesWidget (_formatWhen)
        var when = '';
        try {
          var d = new Date(n.createdAt);
          if (!isNaN(d.getTime())) {
            var now = new Date();
            var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            var noteDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
            var diffDays = Math.round((today - noteDay) / (24 * 60 * 60 * 1000));
            var pad = function (n) { return String(n).padStart(2, '0'); };
            if (diffDays === 0) when = 'Today · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
            else if (diffDays === 1) when = 'Yesterday · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
            else {
              var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
              var base = months[d.getMonth()] + ' ' + d.getDate();
              if (d.getFullYear() !== new Date().getFullYear()) base += ' ' + d.getFullYear();
              when = base + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
            }
          }
        } catch (_) {}
        html += '<li class="at-brief-note' + (n.done ? ' done' : '') + '" role="button" tabindex="0" aria-expanded="false"'
          + ' title="' + escapeHtml(_atBriefingT('widget.notes.expandTip', 'Tap to expand')) + '">'
          + '<span class="at-brief-note-emoji" aria-hidden="true">' + escapeHtml(n.emoji || '\u{1F4CC}') + '</span>'
          + '<span class="at-brief-note-text">' + escapeHtml(n.text || '') + '</span>'
          + (when ? '<span class="at-brief-note-meta"><span class="at-brief-note-when">' + escapeHtml(when) + '</span>' +
            '<span class="at-brief-note-priority ' + pri + '">' + priLabel + '</span></span>' : '')
          + '<span class="at-brief-note-caret" aria-hidden="true">▾</span>'
          + '</li>';
      }
      html += '</ul>';
    }
    html += '</div></div>';
    // Side panel (briefing panel) — the ONLY legacy hydration target. The
    // canvas slot (slot-briefing-notes-at) is owned by the canonical
    // NotesWidget mount inside the Everything Else grid, so we never write
    // legacy markup there (would clobber the widget card).
    // Briefing audit (user request): the Notes widget card and this side
    // section render the SAME td_notes — with both on screen the data is
    // duplicated. When the canonical Notes widget is actually visible in the
    // AT grids, the side panel YIELDS to it (nothing renders here); the
    // side copy only appears when the widget is hidden or disabled.
    var sideHost = document.getElementById('at-side-briefing-content');
    var notesWidgetVisible = false;
    try {
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        var notesSlot = document.getElementById('slot-briefing-notes-at');
        if (notesSlot && (!notesSlot.style || notesSlot.style.display !== 'none')) {
          // The canonical Notes widget card carries the .nt-widget chrome
          // root — only a REAL mounted card counts as covering the notes
          // (an empty/never-mounted slot must not suppress the side copy).
          var slotHtml = (typeof notesSlot.innerHTML === 'string') ? notesSlot.innerHTML : '';
          notesWidgetVisible = slotHtml.indexOf('nt-widget') !== -1;
        }
      }
    } catch (_) { /* best-effort */ }
    if (sideHost && !notesWidgetVisible) {
      sideHost.innerHTML = html;
      _wireBriefingNotesToggle(sideHost);
      _wireBriefingNotesOpen(sideHost);
      _wireBriefingNoteExpand(sideHost);
    }
    return html;
  }

  // Render the SAME canonical notes card into an arbitrary host (user
  // request 2026-09): the Active Trip full widget's pre-deploy briefing
  // pane mirrors the Briefing side panel's My Notes section, so trip
  // to-dos ride with the mission panel. Shares the builder + wiring so
  // every copy uses identical markup, storage (td_notes) and the same
  // persisted td_at_brief_notes_visible toggle.
  function atRenderBriefingNotesInto(host) {
    if (!host) return false;
    try {
      var notesHtml = atHydrateBriefingNotes();
      host.innerHTML = notesHtml;
      _wireBriefingNotesToggle(host);
      _wireBriefingNotesOpen(host);
      _wireBriefingNoteExpand(host);
      return true;
    } catch (_) { return false; }
  }

  // Tap-to-expand wiring for the briefing My Notes list (user request):
  // each .at-brief-note row is collapsed to 2 lines by default; tapping
  // (click or Enter/Space) flips .expanded to reveal the full note text.
  // Wired per host after hydration because innerHTML replaces the rows on
  // every notes:changed refresh.
  function _wireBriefingNoteExpand(host) {
    try {
      if (!host || typeof host.querySelectorAll !== 'function') return;
      var rows = host.querySelectorAll('.at-brief-note');
      if (!rows || typeof rows.length !== 'number') return;
      for (var ri = 0; ri < rows.length; ri++) {
        (function (row) {
          if (!row || typeof row.addEventListener !== 'function') return;
          var toggle = function (ev) {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
            var expanded = row.classList && typeof row.classList.toggle === 'function'
              ? row.classList.toggle('expanded')
              : !(row.getAttribute && row.getAttribute('aria-expanded') === 'true');
            if (row.setAttribute) row.setAttribute('aria-expanded', expanded ? 'true' : 'false');
          };
          row.addEventListener('click', toggle);
          row.addEventListener('keydown', function (ev) {
            if (ev && (ev.key === 'Enter' || ev.key === ' ')) toggle(ev);
          });
        })(rows[ri]);
      }
    } catch (_) { /* best-effort — notes list may be empty or stubbed */ }
  }

  // Collapse/expand wiring for the briefing My Notes section.
  //
  // ONE owner — js/card-toggle.mjs, through its `window.CardToggle` bridge,
  // the same path BriefingPanel.mjs takes. This section used to carry a
  // private implementation (read the key, flip aria-expanded, set
  // `body.hidden`, stopPropagation). Adopting the canonical control therefore
  // changes two visible behaviours on purpose, and neither is a regression:
  //   • the body is now hidden by `style.display`, not the `hidden` attribute,
  //     so the `.at-brief-notes-body[hidden]` rule no longer drives it;
  //   • the glyph now SWAPS ▾/▸ like every other card, instead of the old
  //     private CSS rotating an accent chip -90°. Same state, same persistence,
  //     one control that looks like the rest of the app.
  //
  // The storage KEY is unchanged (`td_at_brief_notes_visible`, missing = visible):
  // the owner's contract is identical here, so a user's existing collapse
  // choice carries over and no data key is silently renamed (AGENTS.md §4.3).
  //
  // `keep` is stated rather than defaulted: the head (icon, title, count, both
  // buttons) must stay visible while collapsed. Get it wrong and the body hides
  // with no way back to it — the section would look empty forever.
  var AT_BRIEF_NOTES_KEY = 'td_at_brief_notes_visible';
  function _wireBriefingNotesToggle(host) {
    try {
      if (!host || typeof host.querySelector !== 'function') return;
      // Resolved AT CALL TIME, not once at include-evaluation time: a module
      // script and an inlined include have no defined order, so a mount that
      // precedes the owner's evaluation must still find it.
      var bridge = typeof window !== 'undefined' ? window.CardToggle : null;
      if (!bridge || typeof bridge.wireCardToggle !== 'function') return false;
      return bridge.wireCardToggle(host, {
        card: '.at-brief-notes',
        btn: '.br-card-toggle',
        key: AT_BRIEF_NOTES_KEY,
        keep: '.at-brief-notes-head'
      });
    } catch (_) { return false; }
  }
  function _wireBriefingNotesOpen(host) {
    try {
      if (!host || typeof host.querySelector !== 'function') return;
      var sec = host.querySelector('.at-brief-notes');
      var openBtn = sec && typeof sec.querySelector === 'function' ? sec.querySelector('.at-brief-notes-open') : null;
      if (openBtn && !openBtn._tdWired && typeof openBtn.addEventListener === 'function') {
        openBtn._tdWired = true;
        openBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            window.globalOpenWidgetFullPanel('Notes');
          }
        });
      }
    } catch (_) { /* best-effort */ }
  }

  // Listen for real-time notes changes from NotesWidget/NotesFullWidget.
  // REGISTERED ONCE (module-level guard): atHydrateBriefingNotes runs on
  // every mount + on each notes:changed, so an unguarded inline listener
  // would stack a new one per call (listener leak). Named handler so any
  // future teardown can removeEventListener it.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !_atNotesListenerWired) {
    _atNotesListenerWired = true;
    window.addEventListener('notes:changed', function () {
      try { atHydrateBriefingNotes(); } catch (_) {}
    });
  }

// ─── P4.4 advisory helpers ────────────────────────────
//
// Advisory card bind hooks:
//   data-bind="at-card-advisory-summary"     — preview text (e.g. "2 HIGH · 1 MED")
//   data-bind="at-card-advisory-1-icon"      — top-3 advisory #1 icon
//   data-bind="at-card-advisory-1-title"     — top-3 advisory #1 title
//   data-bind="at-card-advisory-1-sub"       — top-3 advisory #1 sub
//   (same scheme for #2, #3)
//
// We synthesise a deterministic 3-bullet advisory list from the draft:
//   - draft.intensity (high / mod / low) drives weather-risk bullets
//   - draft.startDate month drives seasonal advisories (winter → black ice, etc.)
//   - draft.crew (team) drives bear-canister / party-size advisories
//
// P4.4 PR-N: Real service seam — tries LogisticsEvaluator first when
// exposed on window (post-P6.1 DI). Falls back to the deterministic
// heuristics below when the service isn't wired (test sandbox, pre-load).
// The 2026-08 fabricated "🚩 Severe weather watch (demo)" red advisory
// was removed: demo mode shows only advisories derived from the actual
// (scenario) weather, so a benign scenario no longer pretends to be
// severe. Real severe conditions (freezing, high wind, heavy rain, heat)
// surface as high-severity items on their own.

// Weather-only advisory derivation — used when the Trip Insights plugin is
// disabled (user request 2026-08): the factual weather-safety hazards
// (wind/cold/rain/UV) must STILL trigger the stepper warning + review
// flow independently, because they are core trip safety, not narrative
// advisories. Mirrors the hero-chip thresholds (WX_THRESH) so the stepper,
// review dialog, and deploy gate can never disagree with the hero. The
// insights plugin only adds the narrative extras (lunar/seasonal/crew) on
// top. Weather plugin off / no data → [] (nothing to acknowledge, the
// Brief step auto-satisfies — same as the pre-existing insights-off state).
function atDeriveWeatherOnlyAdvisories(draft) {
  if (!draft) draft = atReadTripDraft() || atReadRawTripDraft() || {};
  var out = [];
  // Weather-plugin gate (same as the hero chips): without the weather
  // plugin there is no forecast data to derive hazards from.
  if (!atIsPluginEnabled('weather')) return out;
  try {
    var ws = atWxService();
    if (!ws || typeof ws.getWeatherData !== 'function') return out;
    var origin = draft.origin || draft.originName || '';
    if (!origin) {
      try {
        var rawD = atReadRawTripDraft();
        if (rawD) origin = rawD.origin || rawD.originName || '';
      } catch (_) {}
    }
    var wData = ws.getWeatherData(origin || '', false, draft.forecastSource || 'live');
    // Verify the payload is for the trip's origin — the warm service can
    // answer with another place's data from its own cache (user request:
    // never trust the answer by origin name alone).
    if (wData && !_atWeatherCoversOrigin(wData, origin)) wData = null;
    if (!wData) return out;
    var cur = (wData && wData.current) ? wData.current : null;
    var wind = (cur && typeof cur.wind === 'number') ? cur.wind : 0;
    var temp = (cur && typeof cur.temp === 'number') ? cur.temp : null;
    var rain = (cur && typeof cur.rain === 'number') ? cur.rain : 0;
    var uvi = (cur && typeof cur.uvi === 'number') ? cur.uvi : 0;
    // Amount + visibility peaks (the "how heavy" half). null until a slot in
    // the trip window states one, so an unmeasured payload raises no amount
    // advisory — the same rule the probability trackers follow via 0.
    var precipMm = null, snowMm = null, visibility = null;

    // TRIP-WINDOW days ONLY — the same window the score, insights card and
    // forecast surfaces use (atTripWindowDays).
    var days = atTripWindowDays((Array.isArray(wData.days) && wData.days.length) ? wData.days : [], draft);

    // Per-day attribution (user request): each in-window weather hazard
    // records WHICH trip day triggered it (dateKey + a whenMs when the peak
    // came from an hourly slot). The review dialog groups rows by day and
    // shows a time chip per hazard instead of a bare window-wide label.
    var _peakDay = {};   // metric -> dKey of the day with the max/min value
    var _peakWhen = {};  // metric -> whenMs of the triggering slot (best-effort)
    var _noteDay = function (d) {
      if (!d || typeof d !== 'object') return null;
      if (_whB && typeof _whB.dateKeyOfDate === 'function' && typeof d.dt === 'number') {
        return _whB.dateKeyOfDate(new Date(d.dt * 1000));
      }
      if (typeof d.dt === 'number') {
        // Local fallback (WeatherHazards not loaded): YYYY-MM-DD key.
        var _dd = new Date(d.dt * 1000);
        var _mm = String(_dd.getMonth() + 1);
        var _ddn = String(_dd.getDate());
        return _dd.getFullYear() + '-' + (_mm.length < 2 ? '0' + _mm : _mm) + '-' + (_ddn.length < 2 ? '0' + _ddn : _ddn);
      }
      return d.dateKey || null;
    };

    // OUT-OF-WINDOW hazards — the rule's single source of truth is
    // src/services/WeatherHazards.mjs (window.WeatherHazards).
    var oNotes = [];
    var seenNote = {};
    function addONote(n) {
      var k = n.icon + ':' + n.title;
      if (seenNote[k]) return;
      seenNote[k] = true;
      oNotes.push(n);
    }
    var _whB = (typeof window !== 'undefined') ? window.WeatherHazards : null;
    var _outWin = (_whB && typeof _whB.tripWindowFromDraft === 'function') ? _whB.tripWindowFromDraft(draft) : null;
    if (_whB && _outWin && Array.isArray(wData.days) && wData.days.length) {
      try {
        var _oNote = function (whenMs) {
          return String(_whB.outsideTripNote({ whenMs: whenMs }, _outWin)).replace(/^ · /, '');
        };
        for (var oi = 0; oi < wData.days.length; oi++) {
          var od = wData.days[oi];
          if (!od || typeof od !== 'object') continue;
          var odKey = (typeof _whB.dateKeyOfDate === 'function' && typeof od.dt === 'number')
            ? _whB.dateKeyOfDate(new Date(od.dt * 1000))
            : _outWin.startKey;
          if (Array.isArray(od.hourly) && od.hourly.length) {
            for (var hsi = 0; hsi < od.hourly.length; hsi++) {
              var hEntry = od.hourly[hsi];
              var hSlot = (hEntry && hEntry.slot && typeof hEntry.slot === 'object') ? hEntry.slot : hEntry;
              if (!hSlot) continue;
              var hMs = _whB.resolveSlotWhen(hEntry, odKey);
              if (hMs == null) continue;
              var hRel = _whB.relationForTime(hMs, _outWin);
              if (hRel !== 'before' && hRel !== 'after') continue;
              var hWind = Number(hSlot.wind != null ? hSlot.wind : hSlot.g);
              var hRain = Number(hSlot.rain != null ? hSlot.rain : hSlot.r);
              var hTemp = Number(hSlot.temp != null ? hSlot.temp : hSlot.t);
              if (isFinite(hWind) && hWind >= 40) {
                addONote({ icon: '🚩', title: _atT('at.hazard.windsTitle', 'High winds — gusts to {n} km/h', { n: Math.round(hWind) }), sub: _oNote(hMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
              }
              if (isFinite(hTemp) && hTemp <= 0) {
                addONote({ icon: '❄️', title: _atT('at.hazard.freezingTitle', 'Freezing low of {n}°C', { n: Math.round(hTemp) }), sub: _oNote(hMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
              }
              if (isFinite(hTemp) && hTemp >= 30) {
                addONote({ icon: '🥵', title: (hTemp >= 36 ? _atT('at.hazard.heatwaveTitle', 'Heatwave — up to {n}°C', { n: Math.round(hTemp) }) : _atT('at.hazard.hotdayTitle', 'Hot day — up to {n}°C', { n: Math.round(hTemp) })), sub: _oNote(hMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
              }
              if (isFinite(hRain) && hRain >= 60) {
                addONote({ icon: '🌧️', title: _atT('at.hazard.rainTitle', 'Heavy rain — up to {n}%', { n: Math.round(hRain) }), sub: _oNote(hMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
              }
            }
            continue;
          }
          var oMs = (typeof od.dt === 'number') ? od.dt * 1000 : NaN;
          if (isNaN(oMs)) continue;
          var oRel = _whB.relationForTime(oMs, _outWin);
          if (oRel !== 'before' && oRel !== 'after') continue; // in-window handled below
          var _pick = function (slot, valKey) {
            if (!slot) return null;
            var v = Number(slot[valKey]);
            if (!isFinite(v)) return null;
            return { val: v, whenMs: (typeof slot.dt === 'number') ? slot.dt * 1000 : oMs };
          };
          var oWind = _pick(od.peak, 'wind') || _pick(od.start, 'wind');
          var oRain = _pick(od.peak, 'rain') || _pick(od.start, 'rain');
          var oCold = _pick(od.cold, 'temp');
          var oHot = _pick(od.peak, 'temp');
          if (oWind && oWind.val >= 40) {
            addONote({ icon: '🚩', title: _atT('at.hazard.windsTitle', 'High winds — gusts to {n} km/h', { n: Math.round(oWind.val) }), sub: _oNote(oWind.whenMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
          }
          if (oCold && oCold.val <= 0) {
            addONote({ icon: '❄️', title: _atT('at.hazard.freezingTitle', 'Freezing low of {n}°C', { n: Math.round(oCold.val) }), sub: _oNote(oCold.whenMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
          }
          if (oHot && oHot.val >= 30) {
            addONote({ icon: '🥵', title: (oHot.val >= 36 ? _atT('at.hazard.heatwaveTitle', 'Heatwave — up to {n}°C', { n: Math.round(oHot.val) }) : _atT('at.hazard.hotdayTitle', 'Hot day — up to {n}°C', { n: Math.round(oHot.val) })), sub: _oNote(oHot.whenMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
          }
          if (oRain && oRain.val >= 60) {
            addONote({ icon: '🌧️', title: _atT('at.hazard.rainTitle', 'Heavy rain — up to {n}%', { n: Math.round(oRain.val) }), sub: _oNote(oRain.whenMs) + _atT('at.hazard.outsideTripSuffix', '. Not during your trip window — informational.'), severity: 'med', outsideTrip: true });
          }
        }
      } catch (_) { /* out-of-window notes are best-effort */ }
    }
    // Out-of-range trip (draft has a start date but NO forecast day falls
    // inside the window): no in-window weather advisories — today's or
    // other days' conditions must not masquerade as the trip's.
    if (!days.length && wData.days && wData.days.length && draft && draft.startDate) return oNotes;
    for (var di = 0; di < days.length; di++) {
      var d = days[di];
      if (!d || typeof d !== 'object') continue;
      var dKey = (_whB && typeof _whB.dateKeyOfDate === 'function' && typeof d.dt === 'number')
        ? _whB.dateKeyOfDate(new Date(d.dt * 1000))
        : (_outWin ? _outWin.startKey : null);
      var hourlyIn = (_whB && _outWin && typeof _whB.filterHourlySlotsInWindow === 'function' && Array.isArray(d.hourly) && d.hourly.length)
        ? _whB.filterHourlySlotsInWindow(d.hourly, _outWin, dKey)
        : null;
      if (hourlyIn && hourlyIn.length) {
        for (var hsi = 0; hsi < hourlyIn.length; hsi++) {
          var hsObj = (hourlyIn[hsi] && hourlyIn[hsi].slot && typeof hourlyIn[hsi].slot === 'object') ? hourlyIn[hsi].slot : hourlyIn[hsi];
          if (!hsObj) continue;
          var _hWhen = (_whB && typeof _whB.resolveSlotWhen === 'function') ? _whB.resolveSlotWhen(hourlyIn[hsi], dKey) : null;
          var _hDay = _noteDay(d);
          if (typeof hsObj.temp === 'number') {
            if (temp === null || hsObj.temp < temp) { temp = hsObj.temp; _peakDay.temp = _hDay; _peakWhen.temp = _hWhen; }
          }
          if (typeof hsObj.wind === 'number' && hsObj.wind > wind) { wind = hsObj.wind; _peakDay.wind = _hDay; _peakWhen.wind = _hWhen; }
          if (typeof hsObj.rain === 'number' && hsObj.rain > rain) { rain = hsObj.rain; _peakDay.rain = _hDay; _peakWhen.rain = _hWhen; }
          if (typeof hsObj.uvi === 'number' && (uvi === 0 || hsObj.uvi > uvi)) { uvi = hsObj.uvi; _peakDay.uvi = _hDay; _peakWhen.uvi = _hWhen; }
          if (typeof hsObj.precipMm === 'number' && isFinite(hsObj.precipMm) && (precipMm == null || hsObj.precipMm > precipMm)) { precipMm = hsObj.precipMm; _peakDay.precipMm = _hDay; _peakWhen.precipMm = _hWhen; }
          if (typeof hsObj.snowMm === 'number' && isFinite(hsObj.snowMm) && (snowMm == null || hsObj.snowMm > snowMm)) { snowMm = hsObj.snowMm; _peakDay.snowMm = _hDay; _peakWhen.snowMm = _hWhen; }
          if (typeof hsObj.visibility === 'number' && isFinite(hsObj.visibility) && (visibility == null || hsObj.visibility < visibility)) { visibility = hsObj.visibility; _peakDay.visibility = _hDay; _peakWhen.visibility = _hWhen; }
        }
      } else {
        var _dDay = _noteDay(d);
        if (typeof d.actualLow === 'number' && (temp === null || d.actualLow < temp)) { temp = d.actualLow; _peakDay.temp = _dDay; }
        if (d.cold && typeof d.cold.temp === 'number' && (temp === null || d.cold.temp < temp)) { temp = d.cold.temp; _peakDay.temp = _dDay; }
        if (d.peak) {
          if (typeof d.peak.wind === 'number' && d.peak.wind > wind) { wind = d.peak.wind; _peakDay.wind = _dDay; }
          if (typeof d.peak.rain === 'number' && d.peak.rain > rain) { rain = d.peak.rain; _peakDay.rain = _dDay; }
          if (typeof d.peak.uvi === 'number' && d.peak.uvi > uvi) { uvi = d.peak.uvi; _peakDay.uvi = _dDay; }
          if (typeof d.peak.precipMm === 'number' && isFinite(d.peak.precipMm) && (precipMm == null || d.peak.precipMm > precipMm)) { precipMm = d.peak.precipMm; _peakDay.precipMm = _dDay; }
          if (typeof d.peak.snowMm === 'number' && isFinite(d.peak.snowMm) && (snowMm == null || d.peak.snowMm > snowMm)) { snowMm = d.peak.snowMm; _peakDay.snowMm = _dDay; }
          if (typeof d.peak.visibility === 'number' && isFinite(d.peak.visibility) && (visibility == null || d.peak.visibility < visibility)) { visibility = d.peak.visibility; _peakDay.visibility = _dDay; }
        }
        if (d.start) {
          if (typeof d.start.wind === 'number' && d.start.wind > wind) { wind = d.start.wind; _peakDay.wind = _dDay; }
          if (typeof d.start.rain === 'number' && d.start.rain > rain) { rain = d.start.rain; _peakDay.rain = _dDay; }
          if (typeof d.start.uvi === 'number' && d.start.uvi > uvi) { uvi = d.start.uvi; _peakDay.uvi = _dDay; }
        }
      }
    }

    // Canonical wind hazard: the shared forecast/timeline engine (WT_HAZ)
    // only flags wind from 40 km/h, so a 30–39 km/h "High winds" row here
    // claimed a hazard the forecast cards never show (user report). Fire at
    // the same 40 km/h threshold AND carry the real km/h value in the
    // title — every consumer (review dialog, hero tooltip, warning titles)
    // then reads the actual gust, never a bare label.
    if (wind >= 40) {
      out.push({ icon: '🚩', title: _atT('at.hazard.windsTitle', 'High winds — gusts to {n} km/h', { n: Math.round(wind) }), sub: _atT('at.hazard.windsSub', 'Peak wind {n} km/h within the trip window. Avoid exposed ridges and secure loose gear.', { n: Math.round(wind) }), severity: 'high', dateKey: _peakDay.wind || null, whenMs: _peakWhen.wind != null ? _peakWhen.wind : null });
    }
    if (temp != null && temp <= WX_THRESH.COLD) {
      out.push({ icon: '❄️', title: _atT('at.hazard.coldTitle', 'Cold snap — pack warm layers'), sub: _atT('at.hazard.coldSub', 'Temperature {n}°C is at or below the {t}°C cold threshold.', { n: Math.round(temp), t: WX_THRESH.COLD }), severity: 'high', dateKey: _peakDay.temp || null, whenMs: _peakWhen.temp != null ? _peakWhen.temp : null });
    }
    if (rain >= WX_THRESH.RAIN) {
      out.push({ icon: '🌧️', title: _atT('at.hazard.rainLikelyTitle', 'Rain likely — pack the shell'), sub: _atT('at.hazard.rainLikelySub', 'Rain probability {n}% exceeds the {t}% threshold.', { n: Math.round(rain), t: WX_THRESH.RAIN }), severity: 'high', dateKey: _peakDay.rain || null, whenMs: _peakWhen.rain != null ? _peakWhen.rain : null });
    }
    // Amount advisories — what the probability row above cannot say. "60%
    // chance" and "12 mm per 3h" are different hazards, so a heavy block warns
    // even at 20% chance, and a 95%-chance drizzle does not duplicate the row.
    if (precipMm != null && precipMm >= PRECIP_THRESH.MM) {
      out.push({ icon: '🌧️', title: _atT('at.hazard.heavyRainTitle', 'Heavy rain — pack the shell and a pack liner'), sub: _atT('at.hazard.heavyRainSub', 'Up to {n} mm per 3h exceeds the {t} mm heavy-rain threshold — waterproofs on, liner in the pack.', { n: Math.round(precipMm), t: PRECIP_THRESH.MM }), severity: 'high', dateKey: _peakDay.precipMm || null, whenMs: _peakWhen.precipMm != null ? _peakWhen.precipMm : null });
    }
    if (snowMm != null && snowMm >= PRECIP_THRESH.SNOW_MM) {
      out.push({ icon: '🌨️', title: _atT('at.hazard.snowTitle', 'Snow — traction and a snow line'), sub: _atT('at.hazard.snowSub', 'Up to {n} mm per 3h exceeds the {t} mm snowfall threshold — microspikes and a bail-out route.', { n: Math.round(snowMm), t: PRECIP_THRESH.SNOW_MM }), severity: 'high', dateKey: _peakDay.snowMm || null, whenMs: _peakWhen.snowMm != null ? _peakWhen.snowMm : null });
    }
    if (visibility != null && visibility < FOG_THRESH.M) {
      out.push({ icon: '🌫️', title: _atT('at.hazard.fogTitle', 'Fog — visibility under 1 km'), sub: _atT('at.hazard.fogSub', 'Visibility down to {n} m (below the {t} m fog threshold) — a map, a compass and a fallback route.', { n: Math.round(visibility), t: FOG_THRESH.M }), severity: 'med', dateKey: _peakDay.visibility || null, whenMs: _peakWhen.visibility != null ? _peakWhen.visibility : null });
    }
    if (uvi >= WX_THRESH.UV) {
      out.push({ icon: '☀️', title: _atT('at.hazard.uvTitle', 'High UV at altitude — use SPF 50+'), sub: _atT('at.hazard.uvSub', 'UV index {n} is at or above the {t} exposure threshold.', { n: uvi, t: WX_THRESH.UV }), severity: 'med', dateKey: _peakDay.uvi || null, whenMs: _peakWhen.uvi != null ? _peakWhen.uvi : null });
    }
    // Heat advisory (user request 2026-09): heat detection lives in the
    // insights-owned seam + the shared forecast engine, but the factual
    // weather-only path (insights plugin OFF) never warned on a hot day.
    // Same thresholds as the hero chips + shared engine (≥36 red
    // Heatwave, ≥30 yellow Hot) over the trip-window warmest temp.
    var _warm2 = null;
    try { if (typeof atWarmestWeatherTemp === 'function') _warm2 = atWarmestWeatherTemp(wData, draft); } catch (_) {}
    if (_warm2 != null && _warm2 >= 36) {
      out.push({ icon: '🥵', title: _atT('at.hazard.heatwaveTitle', 'Heatwave — up to {n}°C', { n: Math.round(_warm2) }), sub: _atT('at.hazard.heatSub', 'High risk of heat stress. Pack extra water, avoid midday exertion, seek shade.'), severity: 'high', dateKey: _peakDay.temp || null, whenMs: _peakWhen.temp != null ? _peakWhen.temp : null });
    } else if (_warm2 != null && _warm2 >= 30) {
      out.push({ icon: '🥵', title: _atT('at.hazard.hotdayTitle', 'Hot day — up to {n}°C', { n: Math.round(_warm2) }), sub: _atT('at.hazard.hotSub', 'Stay hydrated, use sun protection, plan activity for cooler hours.'), severity: 'med', dateKey: _peakDay.temp || null, whenMs: _peakWhen.temp != null ? _peakWhen.temp : null });
    }
  } catch (_) { /* weather fetch failed — no weather hazards */ }
  return out.concat(oNotes);
}

function atDeriveAdvisories(draft) {
  if (!draft) draft = atReadTripDraft() || atReadRawTripDraft() || {};
  var wxAdv = atDeriveWeatherOnlyAdvisories(draft);
  // Insights plugin OFF → only the factual weather hazards flow (user
  // request): weather triggers the stepper + review flow independently;
  // the insights plugin adds the narrative extras on top.
  if (!atIsPluginEnabled('insights')) {
    return wxAdv;
  }
  // P-CANON: the Trip Insights & Warnings widget is the single source of
  // truth for the advisory list (weather/lunar/seasonal, all severity-
  // tagged). Every consumer — the review-hazards dialog, hero warning
  // counts, the weather-step gate, the deploy-confirm list, and the
  // briefing Quick Risks card — reads through this seam so the dialog can
  // never disagree with the insights card. Falls back to the
  // LogisticsEvaluator seam + heuristics below when the widget bridge is
  // not loaded yet.
  try {
    if (typeof window !== 'undefined' && window.InsightsWidgetAdvisories &&
        typeof window.InsightsWidgetAdvisories.derive === 'function') {
      var _iwsDraft = draft;
      var _iwsWData = null;
      if (typeof window.InsightsWidgetAdvisories.fetch === 'function') {
        try { _iwsWData = window.InsightsWidgetAdvisories.fetch(draft); } catch (_) {}
      }
      var _iwsAdv = window.InsightsWidgetAdvisories.derive(_iwsDraft, _iwsWData);
      if (Array.isArray(_iwsAdv) && _iwsAdv.length) {
        // Ensure severity is present (defensive — the widget tags it, but
        // legacy bridge versions may not) using the same icon classifier.
        var _iwsOut = [];
        for (var _ii = 0; _ii < _iwsAdv.length; _ii++) {
          var _ia = _iwsAdv[_ii];
          if (!_ia || !_ia.title) continue;
          if (!_ia.severity) {
            var _ic = String(_ia.icon || '');
            _ia.severity = (/\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B|\uD83E\uDDCA|\uD83C\uDF21\uFE0F|\uD83C\uDF27\uFE0F/.test(_ic)) ? 'high'
              : ((/\uD83D\uDCA1|\u2601\uFE0F|\uD83C\uDF24/.test(_ic)) ? 'low' : 'med');
          }
          _iwsOut.push(_ia);
        }
        // User request: weather conditions detect warnings, Active Trip must detect those hazards.
        // Merge factual weather advisories into the list, and remove placeholder "No active warnings".
        if (wxAdv && wxAdv.length) {
          _iwsOut = _iwsOut.filter(function (a) { return a.title !== 'No active warnings'; });
          for (var wi = 0; wi < wxAdv.length; wi++) {
            var wa = wxAdv[wi];
            var already = _iwsOut.some(function (ex) {
              return (ex.title && wa.title && ex.title.toLowerCase().split('—')[0].trim() === wa.title.toLowerCase().split('—')[0].trim()) ||
                     (ex.icon && wa.icon && ex.icon === wa.icon);
            });
            if (!already) _iwsOut.unshift(wa);
          }
        }
        if (_iwsOut.length) return _iwsOut;
      }
    }
  } catch (_) { /* widget seam unavailable — fall through */ }
  // Shared variable extraction — both the LogisticsEvaluator seam and the
  // fallback heuristics use these, so declare them once at function scope.
  const intensity = effortGradeOf(draft);
  const month = atGetDraftMonth(draft);
  const crew = draft.crew || 'solo';
  const duration = (typeof draft.durationDays === 'number') ? draft.durationDays : 1;

  // P4.4 real-service seam: LogisticsEvaluator.prepare() → advisory items.
  // LogisticsEvaluator is exposed on globalThis by server.js (startServer()
  // mirror) and via WeatherService.mjs's import. When P6.1 DI lands the
  // full provider injection, this path activates automatically. For now
  // it's a conditional seam — the heuristics below are the honest fallback.
  var LE = (typeof window !== 'undefined' && window.LogisticsEvaluator) ||
           (typeof globalThis !== 'undefined' && globalThis.LogisticsEvaluator);
  if (LE && typeof LE.prepare === 'function') {
    try {
      // Scenario-aware weather: pull the ACTUAL conditions through the same
      // seam as the hero + focus weather cards (live forecast when a key is
      // configured, the unified WeatherDemoState scenario in demo mode).
      // This used to build a synthetic intensity-only object, so every trip
      // showed the same constant advisories ("Standard layers" /
      // "Temperature: 12°C") regardless of the real weather. When no weather
      // data resolves (test sandbox, pre-load), fall back to the intensity
      // constants below so behavior is unchanged.
      var wData = null;
      try {
        // Weather-plugin gate (user request): weather-derived advisories
        // must NEVER appear when the weather plugin is disabled. The
        // forecast/demo data is plugin-owned, so without it this seam
        // falls back to the intensity constants below (identical to the
        // "no weather data" state).
        if (atIsPluginEnabled('weather')) {
          var ws = atWxService();
          if (ws && typeof ws.getWeatherData === 'function') {
            wData = ws.getWeatherData(draft.origin || '', false, draft.forecastSource || 'live');
          }
        }
      } catch (_) { /* weather fetch failed — intensity fallback below */ }
      // Verify payload covers the trip's origin.
      if (wData && !_atWeatherCoversOrigin(wData, draft.origin || '')) wData = null;
      var cur = (wData && wData.current) ? wData.current : null;
      var hasWx = !!(cur && typeof cur.temp === 'number');

      var targetTemp = hasWx ? Math.round(cur.temp)
        : (atIsHardEffort(intensity) ? 5 : (intensity === 'low' ? 18 : 12));
      var feel = targetTemp - 3;
      if (hasWx) {
        var _feelParsed = window.parseFeel(cur.feel, null);
        if (_feelParsed != null) feel = Math.round(_feelParsed);
      }
      var condition = hasWx ? String(cur.condition || 'N/A') : 'N/A';
      var maxWind = hasWx && typeof cur.wind === 'number' ? Math.round(cur.wind)
        : (atIsHardEffort(intensity) ? 35 : (intensity === 'low' ? 15 : 25));
      // With real weather present the rain baseline comes from the data
      // (liquid precipitation only); intensity constants are the no-data
      // fallback only.
      var maxRain = hasWx ? 0 : (atIsHardEffort(intensity) ? 40 : (intensity === 'low' ? 10 : 25));
      var filteredSlots = [];
      if (hasWx && wData && wData.days && wData.days[0] && Array.isArray(wData.days[0].hourly)) {
        var _hourly = wData.days[0].hourly;
        for (var _hi = 0; _hi < _hourly.length; _hi++) {
          var _h = _hourly[_hi] || {};
          var _slot = (_h.slot && typeof _h.slot.temp === 'number') ? _h.slot : _h;
          if (!_slot || typeof _slot.temp !== 'number') continue;
          if (typeof _slot.wind === 'number' && Math.round(_slot.wind) > maxWind) maxWind = Math.round(_slot.wind);
          // Rain counts only for liquid precipitation — a snow scenario
          // (cold) must not trigger the "Heavy Rain" advisory.
          var _condL = String(_slot.condition || '').toLowerCase();
          if (/rain|drizzle|thunder|storm|shower/.test(_condL)) {
            var _r = (typeof _slot.rain === 'number') ? Math.round(_slot.rain) : 0;
            if (_r > maxRain) maxRain = _r;
          }
          filteredSlots.push({ temp: String(Math.round(_slot.temp)) });
        }
      }
      // A real-time current read may carry its own precipitation %.
      if (hasWx && typeof cur.rain === 'number' && cur.rain > maxRain &&
          !/snow|ice/.test(String(cur.condition || '').toLowerCase())) {
        maxRain = Math.round(cur.rain);
      }

      var weather = {
        maxRain: maxRain,
        maxWind: maxWind,
        filteredSlots: filteredSlots,
        check: { temp: targetTemp, feelsLike: feel, wind: maxWind, condition: condition },
        isHighIntensity: atIsHardEffort(intensity),
      };
      var context = {
        targetTemp: targetTemp,
        sleepMode: 0, // 0 = comfort (not SLEEP_MODE_ULTRALIGHT); safe default
        gearRange: { min: 0, max: 0 },
        logicOverridden: false,
        activity: draft.activity || 'Hiking',
        weatherObj: wData || null,
      };
      var result = LE.prepare(weather, context);
      if (result) {
        // Severity follows the actual hazard, not just the trip intensity:
        // a freezing/heavy-rain/high-wind/heat advisory is a REAL red item,
        // so the demo-severe banner doesn't stack on top of it (and the
        // NEXT-button warning count reflects the actual conditions).
        var wxSev = atIsHardEffort(intensity) ? 'high' : 'med';
        if (result.weatherTooltip && /High Wind|Heavy Rain|Freezing|High UV/.test(String(result.weatherTooltip))) {
          wxSev = 'high';
        }
        // Feels-like label — match the Insights widget's wording so the
        // dialog and the card read identically ("Temperature: -3°C · feels
        // like -8°C").
        var _tempTitle = 'Temperature: ' + (result.minTemp || targetTemp) + '°C';
        if (typeof feel === 'number' && !isNaN(feel) && Math.round(feel) !== Math.round(result.minTemp || targetTemp)) {
          _tempTitle += ' · feels like ' + Math.round(feel) + '°C';
        }
        var serviceAdvisories = [
          { icon: result.weatherIcon || '⚠️', title: (result.weatherTooltip || '').split('\n')[0] || 'Weather advisory', sub: result.advice || 'See full weather card for details.', severity: wxSev },
          { icon: '👕', title: result.clothing || 'Standard layers', sub: result.clothingReason || 'standard conditions', severity: 'med' },
          { icon: '🌡️', title: _tempTitle, sub: result.sleepTxt || 'Comfortable', severity: 'med' },
        ];
        return serviceAdvisories;
      }
    } catch (_) { /* LogisticsEvaluator call failed — fall through to heuristics */ }
  }

  // Fallback: deterministic heuristics (pre-P6.1 honest MVP). Severity is
  // explicit per bullet so the NEXT/confirm deploy button + hero warning
  // teaser can count warnings (high/med) without re-guessing from icons.
  const out = [];
  if (atIsHardEffort(intensity)) {
    out.push({ icon: '🚩', title: 'High winds likely at summit', sub: '30+ km/h gusts above 10,000ft. Defer ridge walks, secure camp.', severity: 'high' });
  } else if (intensity === 'low') {
    out.push({ icon: '🌤️', title: 'Mild conditions expected', sub: 'Comfortable exertion window. Watch UV at altitude.', severity: 'low' });
  } else {
    out.push({ icon: '🌬️', title: 'Moderate winds forecast', sub: '20–28 km/h expected. Plan for exposed ridge crossings.', severity: 'med' });
  }

  if (month && (month === 12 || month <= 2)) {
    out.push({ icon: '⚠️', title: 'Black-ice risk on trail', sub: 'Sub-freezing nights + daytime thaw → slick rockwork. Microspikes recommended.', severity: 'high' });
  } else if (month && (month >= 3 && month <= 5)) {
    out.push({ icon: '🌊', title: 'Spring runoff — high creek crossings', sub: 'Snowmelt + rain means water levels peak mid-afternoon. Cross early.', severity: 'med' });
  } else if (duration >= 4) {
    // severity 'high' matches atHydrateInsightsCard's icon regex
    // (/🚩|⚠️|❄️|🐻/ → high) so the same advisory reads consistently
    // across the insights card and the NEXT-button warning count.
    out.push({ icon: '❄️', title: 'Multi-day cold snap Sat/Sun', sub: 'Pack 20°F quilt + insulated jacket + warm hat.', severity: 'high' });
  }

  if (crew === 'team' || crew === 'group') {
    out.push({ icon: '🐻', title: 'Bear canister required', sub: 'Group size triggers zone-B canister rules. Bearikade Weekender 700g recommended.', severity: 'high' });
  }

  var _stdTitle = _atT('at.hazard.standardTitle', 'Standard Conditions');
  while (out.length < 3) {
    out.push({ icon: 'ℹ️', title: _stdTitle, sub: _atT('at.hazard.standardSub', 'No extraordinary advisories at this time.'), severity: 'low' });
  }
  if (wxAdv && wxAdv.length) {
    var merged = wxAdv.slice();
    for (var oi = 0; oi < out.length; oi++) {
      if (out[oi].title !== _stdTitle) merged.push(out[oi]);
    }
    return merged;
  }
  return out.slice(0, 3);
}

// Weather advisory counts for the current draft — shared by the
// confirm-weather CTA (yellow/red warning icons) and the weather step chip
// (red-only warning). severity 'high' reads as red, 'med' as yellow.
// ── The live weather window (hero footer, trip in progress) ────────────
//
// Once the trip is live and the advisories are acknowledged, the footer used to
// keep repeating the acknowledgement — a question the walker already settled.
// On trail the useful fact is "what is the sky about to do", so the slot
// carries the ONE window that is happening now or about to, and it expires by
// itself when that window passes. Deliberately not a timeline and not a second
// forecast surface (that is what the Forecast/Timeline widgets are for): one
// line, one action, and the action is the right panel the forecast already
// lives in.
var AT_LIVE_WX_THRESH = {
  RAIN: 60,            // % chance — the advisory floor
  PRECIP_MM: 1,        // mm in the hour
  GUST: 40,            // km/h
  WIND: 35,            // km/h mean
  STEP_MS: 3 * 3600 * 1000, // OWM hourly blocks are 3 h apart
  AHEAD_MS: 3 * 3600 * 1000,  // "about to" = within 3 h
  LOOKBACK_MS: 30 * 60 * 1000 // "happening now" = started in the last 30 min
};

function _atClockLabel(ms) {
  try {
    var d = new Date(ms);
    var h = d.getHours();
    var m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  } catch (_) { return ''; }
}

/*
 * PURE: the strongest live/approaching window in a list of forecast days.
 *
 * Exported as `atLiveWeatherWindowFrom` so the suite can drive it with a
 * fixture instead of the live weather service (the caller below is the thin
 * service read). Returns null when nothing crosses a threshold inside the
 * lookahead — which is the common case, and the reason the footer key stays
 * quiet on an ordinary day.
 */
function atLiveWeatherWindowFrom(days, nowMs, opts) {
  opts = opts || {};
  var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
  var ahead = typeof opts.aheadMs === 'number' ? opts.aheadMs : AT_LIVE_WX_THRESH.AHEAD_MS;
  var back = typeof opts.lookbackMs === 'number' ? opts.lookbackMs : AT_LIVE_WX_THRESH.LOOKBACK_MS;
  if (!Array.isArray(days)) return null;
  var T = AT_LIVE_WX_THRESH;
  var hits = [];
  for (var di = 0; di < days.length; di++) {
    var d = days[di];
    if (!d || !Array.isArray(d.hourly)) continue;
    for (var hi = 0; hi < d.hourly.length; hi++) {
      var entry = d.hourly[hi];
      var slot = (entry && entry.slot && typeof entry.slot === 'object') ? entry.slot : entry;
      if (!slot || typeof slot !== 'object') continue;
      // The hourly rows carry `dt` in SECONDS (epoch). Accept a millisecond
      // stamp too, so a payload that ever changes units cannot drop the row.
      var raw = Number((entry && entry.dt != null) ? entry.dt : slot.dt);
      if (!isFinite(raw) || raw <= 0) continue;
      var ms = raw > 1e12 ? raw : raw * 1000;
      if (ms < now - back || ms > now + ahead) continue;
      var rainProb = Number(slot.rain != null ? slot.rain : slot.r);
      var precip = Number(slot.precipMm);
      var gust = Number(slot.gust);
      var wind = Number(slot.wind != null ? slot.wind : slot.g);
      var kind = '';
      if ((isFinite(rainProb) && rainProb >= T.RAIN) || (isFinite(precip) && precip >= T.PRECIP_MM)) {
        kind = 'rain';
      } else if ((isFinite(gust) && gust >= T.GUST) || (isFinite(wind) && wind >= T.WIND)) {
        kind = 'wind';
      }
      if (!kind) continue;
      hits.push({
        ms: ms,
        kind: kind,
        weight: kind === 'rain'
          ? (isFinite(precip) ? precip * 10 : 0) + (isFinite(rainProb) ? rainProb : 0)
          : (isFinite(gust) ? gust : (isFinite(wind) ? wind : 0)),
        prob: isFinite(rainProb) ? rainProb : null,
        precip: isFinite(precip) ? precip : null,
        wind: (isFinite(gust) ? gust : (isFinite(wind) ? wind : null))
      });
    }
  }
  if (!hits.length) return null;
  // What happens FIRST is what the walker needs, so the earliest hit leads;
  // the window is the contiguous run of 3-hourly blocks from there, and the
  // reported figures are that run's PEAK (not the first block's), so "rain"
  // means the heaviest hour of the run rather than its first drizzle.
  hits.sort(function (a, b) { return a.ms - b.ms; });
  var first = hits[0];
  var last = first;
  for (var i = 1; i < hits.length; i++) {
    if (hits[i].kind !== first.kind) continue;
    if (hits[i].ms - last.ms > T.STEP_MS) break;
    last = hits[i];
  }
  var peak = first;
  for (var p = 0; p < hits.length; p++) {
    if (hits[p].kind !== first.kind) continue;
    if (hits[p].ms < first.ms || hits[p].ms > last.ms) continue;
    if (hits[p].weight > peak.weight) peak = hits[p];
  }
  return {
    kind: first.kind,
    fromMs: first.ms,
    toMs: last.ms + T.STEP_MS,
    now: first.ms <= now,
    startsInMin: Math.max(0, Math.round((first.ms - now) / 60000)),
    prob: peak.prob,
    precip: peak.precip,
    wind: peak.wind
  };
}

/** The live window for THIS trip, read from the weather service the advisories use. */
function atLiveWeatherWindow() {
  if (typeof window === 'undefined') return null;
  try {
    var ws = window.__tdWeatherService;
    if (!ws || typeof ws.getWeatherData !== 'function') return null;
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    var origin = '';
    try {
      var rawD = atReadRawTripDraft() || {};
      origin = rawD.origin || rawD.originName || '';
    } catch (_) { origin = ''; }
    var wData = ws.getWeatherData(origin || '', false, draft.forecastSource || 'live');
    if (!wData) return null;
    if (typeof _atWeatherCoversOrigin === 'function' && !_atWeatherCoversOrigin(wData, origin)) return null;
    var days = atTripWindowDays((Array.isArray(wData.days) && wData.days.length) ? wData.days : [], draft);
    return atLiveWeatherWindowFrom(days, Date.now());
  } catch (_) { return null; }
}

/** The footer's copy for a live window, in the active locale. */
function atLiveWeatherHintText(win) {
  if (!win) return '';
  var from = _atClockLabel(win.fromMs);
  var to = _atClockLabel(win.toMs);
  var inH = Math.max(1, Math.round(win.startsInMin / 60));
  if (win.kind === 'rain') {
    return win.now
      ? _atT('at.hint.liveRainNow', 'Rain {from}\u2013{to} \u2014 now', { from: from, to: to })
      : _atT('at.hint.liveRainSoon', 'Rain in {n} h \u00b7 {from}\u2013{to}', { n: inH, from: from, to: to });
  }
  return win.now
    ? _atT('at.hint.liveWindNow', 'Strong gusts {from}\u2013{to} \u2014 now', { from: from, to: to })
    : _atT('at.hint.liveWindSoon', 'Gusts in {n} h \u00b7 {from}\u2013{to}', { n: inH, from: from, to: to });
}

function atWeatherWarningCounts() {
  try {
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    var advisories = atDeriveAdvisories(draft);
    var high = 0;
    var med = 0;
    var outsideTrip = 0;
    for (var i = 0; i < advisories.length; i++) {
      if (advisories[i].outsideTrip) outsideTrip++;
      else if (advisories[i].severity === 'high') high++;
      else if (advisories[i].severity === 'med') med++;
    }
    return { high: high, med: med, outsideTrip: outsideTrip };
  } catch (_) {
    return { high: 0, med: 0, outsideTrip: 0 };
  }
}

// The conditions Brief step gates deployment only when advisories exist.
// With zero hazards (no HIGH/MED advisories) there is nothing to
// acknowledge — the step is auto-satisfied and skipped (user request), so
// the deploy CTA, stepper, warning reasons, and deploy gate all treat it
// as confirmed without a user click.
function atWeatherStepSatisfied(cs) {
  // Default the state, exactly as atGearPackPending does below. Every
  // in-file caller already passed `cs`, which is why the omission never
  // showed: an external reader calling this with no argument skipped
  // `weatherConfirmed` entirely and reported the step unsatisfied even after
  // the user confirmed it (that is the Trip Dialer's 100%-while-pending bug).
  cs = cs || tdTripConfirmState || atLoadConfirmState();
  if (cs && cs.weatherConfirmed) return true;
  try {
    var counts = atWeatherWarningCounts();
    return counts.high === 0 && counts.med === 0;
  } catch (_) { return false; }
}

// Titles of the red/yellow weather advisories, for the confirm-weather CTA
// tooltip (user request: the warning icon should say WHY). Same source as
// atWeatherWarningCounts — high/med severities, in advisory order, deduped.
function atWeatherWarningTitles() {
  try {
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    var advisories = atDeriveAdvisories(draft);
    var titles = [];
    for (var i = 0; i < advisories.length; i++) {
      var a = advisories[i];
      if (!a || (a.severity !== 'high' && a.severity !== 'med')) continue;
      var t = String(a.title || '').trim();
      if (t && titles.indexOf(t) === -1) titles.push(t);
    }
    return titles;
  } catch (_) {
    return [];
  }
}

// Checklist progress (packed / IN THE CHECKLIST) — the SAME rule the gear
// widgets state, and the reason this is not the closet: a trip's checklist
// holds its OWN items — every `td_gear_checklist` entry (presence = in the
// checklist, `=== true` = packed; every tick and every "Add to gear
// checklist"/"Added to Pack" writes one), the plan's list, and the
// ghost-packed rows carried without a closet record. GearPackCore owns this
// (`gearPackChecklistProgress`, which the Gear Weight card's `Confirm gear
// packed (x/y)` button renders); this module is include-pipeline (no ESM
// imports), so the rule is mirrored here for the hero hint and the stepper's
// "N packed · M left" chips, which must agree with that card. Counting the
// closet made an added-1-of-12 trip read "1/67" (user report: "it should
// show … the total of items added to the gear checklist").
// ═══ Normalized packed/worn key sets ═══════════════════════════════════
// The ONE reason these exist: `td_gear_checklist` is keyed by the item's OWN
// name while the pack universe is keyed by the NORMALIZED name, so a raw
// `checklist[name] === true` test answers "not packed" for a decorated spelling
// (`Down Parka 🧥` — which is the catalogue's own spelling) or any case/punct
// variant. Four readers here did exactly that, and each fed a visible number:
// the hero BPW chip, the "CONFIRM GEAR PACK (x KG)" CTA, the hero Gear chip's
// "N/M packed · K required", and the wrap-up dead-weight audit.
//
// Prefer the OWNER (GearPackCore, published on the sanitized
// `window.gearPackChecklistProgress` bridge by GearPackWidget.mjs). This module
// is include-pipeline with no ESM imports, so the bridge is how it reads the
// one rule; the fallback below is the pre-boot / test path and applies the same
// normalization, so a page that boots before the widget can still answer.
function _atNormGearName(name) {
  return String(name == null ? '' : name).toLowerCase().replace(/[^a-z0-9]/g, '');
}
function _atPackedKeySetFromLocalStorage(key) {
  var set = {};
  try {
    var raw = window.localStorage && window.localStorage.getItem(key);
    if (raw === null || raw === undefined) return set;
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (var i = 0; i < parsed.length; i++) { if (parsed[i]) { var ai = _atNormGearName(parsed[i]); if (ai) set[ai] = true; } }
      return set;
    }
    if (parsed && typeof parsed === 'object') {
      for (var k in parsed) {
        if (Object.prototype.hasOwnProperty.call(parsed, k) && parsed[k] === true) {
          var nk = _atNormGearName(k);
          if (nk) set[nk] = true;
        }
      }
    }
  } catch (_) {}
  return set;
}
function _atPackedKeys() {
  try {
    if (typeof window !== 'undefined' && typeof window.gearPackChecklistProgress === 'function'
        && typeof window.gearPackChecklistProgress.packedKeys === 'function') {
      return window.gearPackChecklistProgress.packedKeys() || {};
    }
  } catch (_) {}
  return _atPackedKeySetFromLocalStorage('td_gear_checklist');
}
function _atWornKeys() {
  try {
    if (typeof window !== 'undefined' && typeof window.gearPackChecklistProgress === 'function'
        && typeof window.gearPackChecklistProgress.wornKeys === 'function') {
      return window.gearPackChecklistProgress.wornKeys() || {};
    }
  } catch (_) {}
  return _atPackedKeySetFromLocalStorage('td_gear_worn_state');
}
// The `false` entries of a gear map, normalized. A dedicated reader because
// the question is "did the user mark this USED?", and a `true` set answers the
// opposite question — the two are not interchangeable (see atDeadWeightSnapshot).
function _atUnusedKeySet() {
  var set = {};
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_gear_used_state');
    if (raw === null || raw === undefined) return set;
    var parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (var k in parsed) {
        if (Object.prototype.hasOwnProperty.call(parsed, k) && parsed[k] === false) {
          var nk = _atNormGearName(k);
          if (nk) set[nk] = true;
        }
      }
    }
  } catch (_) {}
  return set;
}
function _atPackedKeyHas(keys, name) {
  var key = _atNormGearName(name);
  return !!key && !!keys && keys[key] === true;
}

function _atRowWeight(item) {
  // THE weight a surface must print for one row: the user's typed override,
  // then the recorded weight, then the engine's estimate. Four surfaces were
  // each doing `Number(item.weight || item.weightG) || 0` instead, so a
  // weightless owned row printed 0 g in the dead-weight tab, both summary tile
  // sets and this debrief while Packed Items Summary printed its estimate for
  // the SAME row.
  try {
    if (typeof window !== 'undefined' && typeof window.gearPackResolvedWeight === 'function') {
      var seam = window.gearPackResolvedWeight(item);
      if (typeof seam === 'number' && isFinite(seam)) return seam;
    }
  } catch (_) { /* fall through to the mirror */ }
  return Number(item.weight || item.weightG) || 0;
}

function atGearChecklistProgress() {
  // Prefer the OWNER: GearPackCore.gearPackChecklistProgress, published as
  // window.gearPackChecklistProgress by GearPackWidget.mjs (its module-scope
  // bridge block). This module is include-pipeline — no ESM imports — so the
  // bridge is how it reads the ONE rule instead of trusting the mirror below;
  // the mirror stays as the pre-boot / test fallback and must keep matching it.
  try {
    if (typeof window !== 'undefined' && typeof window.gearPackChecklistProgress === 'function') {
      var seam = window.gearPackChecklistProgress();
      if (seam && typeof seam.total === 'number') {
        return { packed: Math.max(0, Number(seam.packed) || 0), total: Math.max(0, Number(seam.total) || 0) };
      }
    }
  } catch (_) { /* fall through to the mirror */ }
  var entries = {};
  var total = 0, packed = 0;
  var add = function (name, isPacked) {
    var key = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key) return;
    var e = entries[key];
    if (!e) { e = entries[key] = { packed: false }; total++; }
    if (isPacked && !e.packed) { e.packed = true; packed++; }
  };
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
    if (raw !== null && raw !== undefined) {
      var cl = JSON.parse(raw) || {};
      if (Array.isArray(cl)) {
        for (var ai = 0; ai < cl.length; ai++) add(cl[ai], true);
      } else {
        for (var k in cl) {
          if (Object.prototype.hasOwnProperty.call(cl, k)) add(k, cl[k] === true);
        }
      }
    }
  } catch (_) {}
  try {
    var plan = window.lastApiResult && Array.isArray(window.lastApiResult.totalList)
      ? window.lastApiResult.totalList : [];
    for (var pi = 0; pi < plan.length; pi++) {
      var it = plan[pi] || {};
      add(it.name || it.item || it._name, it.packed === true);
    }
  } catch (_) {}
  try {
    var gRaw = window.localStorage && window.localStorage.getItem('td_gear_packed_missing');
    if (gRaw) {
      var gMap = JSON.parse(gRaw) || {};
      for (var gk in gMap) {
        if (Object.prototype.hasOwnProperty.call(gMap, gk) && gMap[gk]) add(gk, true);
      }
    }
  } catch (_) {}
  return { packed: packed, total: total };
}

// Packed/unpacked counts for the gear stepper chip label + the pre-deploy gear
// caution copy (user request). Both read the checklist progress above, so
// "N packed · M left" and "N of M packed — review and confirm the pack" state
// the same pair as the Gear Weight card the user is looking at.
function atGearPackCounts() {
  var p = atGearChecklistProgress();
  var packedN = Math.min(p.packed, p.total);
  return { packed: packedN, unpacked: p.total - packedN };
}

// Does a real gear CONTEXT exist (a plan/closet list is resolvable)? This is
// the pre-deploy gear caution's own question (atGearPackPending) — not a
// progress count: it answers "is there a pack to confirm at all", which is why
// it still measures the trip list ∪ owned closet rather than the checklist
// progress above (an empty checklist on a trip with a full closet is exactly
// the state the caution exists to nudge).
function atGearPackedRatio() {
  try {
    var normName = function (n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var items = [];
    if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
      items = window.lastApiResult.totalList.slice();
    }
    // Owned closet union — the same resolution GearWeightWidget._getItems
    // uses, so the count matches the Weight Breakdown card.
    var closet = [];
    try {
      var rawCloset = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (rawCloset) closet = JSON.parse(rawCloset);
    } catch (_) {}
    var seen = {};
    for (var i = 0; i < items.length; i++) {
      var nm = items[i] && (items[i].name || items[i].item || items[i]._name || '');
      if (nm) seen[normName(nm)] = 1;
    }
    for (var ci = 0; ci < closet.length; ci++) {
      var key = closet[ci] && (closet[ci].name || closet[ci].item || '');
      var nKey = normName(key);
      if (!nKey || seen[nKey]) continue;
      seen[nKey] = 1;
      items.push(closet[ci]);
    }
    // Ghost-packed NOT-IN-CLOSET items (td_gear_packed_missing) are injected
    // the same way the weight card does, so a ghost-only pack counts.
    try {
      var ghostRaw = window.localStorage && window.localStorage.getItem('td_gear_packed_missing');
      if (ghostRaw) {
        var ghostMap = JSON.parse(ghostRaw) || {};
        for (var gk in ghostMap) {
          if (!Object.prototype.hasOwnProperty.call(ghostMap, gk) || !ghostMap[gk]) continue;
          var gKey = normName(gk);
          if (!gKey || seen[gKey]) continue;
          seen[gKey] = 1;
          var gd = ghostMap[gk];
          items.push({ name: gk, item: gk, weight: (gd && Number(gd.wt)) || 0, _ghost: true });
        }
      }
    } catch (_) {}
    // The PACKED rows among the published extras (the plan-derived Water
    // Carry / Food Rations / Electrolyte Tabs): no ghost carries them — Pack
    // All deliberately never ghosts them — so a packed derived row was counted
    // by the checklist progress yet missed by this ratio's own walk, drifting
    // from the Weight Breakdown card whose resolution it mirrors (its own
    // comment above). Read through the sanctioned window bridge: this view is
    // an inlined include and cannot import GearPackCore (src/shell/README.md
    // "Known Gotcha"); an absent bridge keeps the previous behaviour.
    try {
      if (typeof window.gearPackPackedExtraRows === 'function') {
        var extraRows = window.gearPackPackedExtraRows(items) || [];
        for (var xi = 0; xi < extraRows.length; xi++) items.push(extraRows[xi]);
      }
    } catch (_) {}
    // Packed through the sanitized bridge, not a private reader + a
    // `packed[name] === true` test. The checklist is keyed by the item's OWN
    // name while the universe is keyed by the NORMALIZED one, so a stored
    // `Down Parka 🧥` answered "not packed" here and the hero chip understated
    // the pack. The private reader also healed the legacy array shape itself,
    // i.e. a second copy of the rule the owner already states.
    var packedKeys = _atPackedKeys();
    var packedCount = 0;
    for (var pi = 0; pi < items.length; pi++) {
      var name = items[pi] && (items[pi].name || items[pi].item || items[pi]._name || '');
      if (name && _atPackedKeyHas(packedKeys, name)) packedCount++;
    }
    return { packed: packedCount, total: items.length };
  } catch (_) {}
  return { packed: 0, total: 0 };
}

// Gear-pack readiness for the pre-deploy hero (user request 2026-09): with
// the gearManager plugin on and a REAL gear pack in play (atGearPackedRatio
// total > 0 — a plan/closet list actually exists), the pack must be
// CONFIRMED (packedComplete, set by the gear widgets' Confirm Gear Packed
// bar → globalFinishPacking) before the hero reads green. Until then the
// hero surfaces a gear caution: footer hint + Review gear button, amber
// tints on the continue CTA and the Brief milestone. Gear stays a pure tool
// when there is no gear context (nothing to pack) and is never a hard gate
// — START remains reachable through the soft-caution review dialog.
function atGearPackPending(cs) {
  cs = cs || tdTripConfirmState || atLoadConfirmState();
  try {
    if (!cs) return false;
    // The STATE may be DERIVED rather than stored. A trip that was just created
    // has no `tripState` in its confirm document yet — the state is computed
    // from the draft's dates — so demanding the stored field made the gear
    // review vanish on a brand-new trip (user report: "just create a new trip
    // but the gear review here seems to be missing, why?"). The stored value
    // stays first (it is what the start dialog and the stamps read); the
    // derived state is the fallback, not a replacement.
    var tripState = cs.tripState
      || (typeof atDeriveTripState === 'function' ? atDeriveTripState() : '');
    if (tripState !== 'pre-deploy') return false;
    if (!atIsPluginEnabled('gearManager')) return false;
    if (cs.packedComplete) return false;
    return atHasRealGearPack();
  } catch (_) { return false; }
}

/**
 * Is there a pack to confirm at all?
 *
 * TWO answers, because the pack has two ways of existing:
 *  1. a resolvable trip list — the plan's rows ∪ the owned closet
 *     (`atGearPackedRatio`), which is what an AUTO pack draws from; and
 *  2. rows in the checklist itself (`td_gear_checklist`), which is the WHOLE
 *     pack in a MANUAL one (GearPackCore: “a manual pack's rows are exactly
 *     what the checklist says”) and can also be rows added by hand to an AUTO
 *     pack with no closet twin yet.
 *
 * Only the first was asked, so a pack that lived in the checklist alone — a
 * manual pack, or one built before the closet resolved — read as “no gear
 * context” and the footer's Review gear pack row never appeared (user report:
 * "it is not showing the Gear pack review"). A checklist with rows is a pack
 * whatever produced them; the caution is about confirming a pack, and the
 * counts it prints already come from that same checklist.
 */
function atHasRealGearPack() {
  try {
    if (atGearPackedRatio().total > 0) return true;
  } catch (_) { /* fall through to the checklist */ }
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
    if (raw === null || raw === undefined || raw === '') return false;
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.length > 0;
    if (parsed && typeof parsed === 'object') return Object.keys(parsed).length > 0;
  } catch (_) { /* an unreadable checklist is not a pack */ }
  return false;
}

// Gear-pack caution copy — the SAME reads the gear widgets use (checklist
// packed count + dialed total), so the hero footer hint, the amber CTA
// title and the start-dialog gear row can never disagree with the gear
// panels. Returns null when no gear caution is owed.
function atGearPackCautionText() {
  try {
    if (!atGearPackPending()) return null;
    var counts = atGearPackCounts();
    var packed = counts.packed;
    // The checklist's own size — the pair the Gear Weight card states, so the
    // hero hint cannot read "1 of 67" beside a card reading "1 of 12".
    var total = packed + counts.unpacked;
    var text = packed === 0
      ? 'No gear packed yet'
      : (packed < total ? packed + ' of ' + total + ' packed' : 'All ' + total + ' packed');
    return {
      text: text,
      packed: packed,
      total: total,
      // "review and confirm the pack BEFORE STARTING" was obligation language
      // for a step this view never gates: its own header note says gear "is
      // never a hard gate — START remains reachable through the soft-caution
      // review dialog", and the warning pill beside this button already reads
      // "Review N Warnings (optional)". So the pill now says what the code
      // does. `text` is unchanged, so the start-dialog's "Gear pack not
      // confirmed" row keeps its count wording.
      detail: text + _atT('at.gearCaution.optionalSuffix', ' — optional'),
    };
  } catch (_) { return null; }
}


// ─── P4.4 Trends helper ────────────────────────────────
//
// Reads ClimateTrendsRepository.get({ region, windowYears, month, intensity }).
// If the repo isn't on window (no real-data wiring yet), falls back to a
// deterministic synthesis that mirrors the repo's output shape. Today the
// synthesis IS the repo source of truth (see src/repositories/ClimateTrendsRepository.mjs).
//
// Bind hooks written:
//   data-bind="at-card-trends-delta"          — preview "Δ°C above avg"
//   data-bind="at-card-trends-window"         — preview window label
//   data-bind="at-card-trends-region-label"   — collapse region name (or "this region")
//   data-bind="at-card-trends-window-precise" — collapse "2018–2025" span
//   data-bind="at-card-trends-year-YYYY"      — per-year Δ°C value (8 rows)
//   data-bind="at-card-trends-source"         — collapse footer attribution


// ─── P4.4 Pitches helper ───────────────────────────────
//
// Module-scoped pitch pool (6 real-world campsites with elevation + shelter).
// Filters by a draft-derived elevation target (durationDays → rough altitude
// tier). Returns up to 3 pitches, sorted by elevation match descending.
//
// Bind hooks written:
//   data-bind="at-card-pitches-summary"        — preview summary count + highlight
//   data-bind="at-card-pitches-N-icon"        — top-3 pitch icon (N=1,2,3)
//   data-bind="at-card-pitches-N-name"        — top-3 pitch name
//   data-bind="at-card-pitches-N-elevation"   — top-3 pitch elevation as "X,Y00ft"

var AT_PITCH_POOL = [
  { name: 'Consultal Lake', lat: 36.58, lon: -118.25, elevationFt: 9200, shelter: 'bivy site', icon: '⛰️' },
  { name: 'Bighorn Plateau', lat: 36.62, lon: -118.35, elevationFt: 10400, shelter: 'mechanical shelter nearby', icon: '⛰️' },
  { name: 'Trail Camp', lat: 36.57, lon: -118.28, elevationFt: 8800, shelter: 'established tent pads', icon: '⛰️' },
  { name: 'Chamonix Refuge', lat: 45.92, lon: 6.87, elevationFt: 7700, shelter: 'mountain hut', icon: '🏔️' },
  { name: 'Yosemite Backcountry', lat: 37.85, lon: -119.55, elevationFt: 8600, shelter: 'established tent pads', icon: '🏕️' },
  { name: 'Dolomites Bivacco', lat: 46.53, lon: 12.03, elevationFt: 9500, shelter: 'bivouac hut', icon: '⛰️' },
];

function atBootstrapPitchPool() {
  if (typeof window === 'undefined') return;
  if (window.CURATED_LOCATIONS && Array.isArray(window.CURATED_LOCATIONS) && window.CURATED_LOCATIONS.length > 0) return;
  window.CURATED_LOCATIONS = [
    { name: 'Consultal Lake', lat: 36.58, lon: -118.25, elevationFt: 9200, shelter: 'bivy site', icon: '⛰️' },
    { name: 'Bighorn Plateau', lat: 36.62, lon: -118.35, elevationFt: 10400, shelter: 'mechanical shelter nearby', icon: '⛰️' },
    { name: 'Trail Camp', lat: 36.57, lon: -118.28, elevationFt: 8800, shelter: 'established tent pads', icon: '⛰️' },
    { name: 'Chamonix Refuge', lat: 45.92, lon: 6.87, elevationFt: 7700, shelter: 'mountain hut', icon: '🏔️' },
    { name: 'Yosemite Backcountry', lat: 37.85, lon: -119.55, elevationFt: 8600, shelter: 'established tent pads', icon: '🏕️' },
    { name: 'Dolomites Bivacco', lat: 46.53, lon: 12.03, elevationFt: 9500, shelter: 'bivouac hut', icon: '⛰️' },
  ];
}

// ── P4.4: Haversine distance helper ──────────────────────────────────
// Replaces the previous flat-earth approximation for pitch ranking.
// Returns great-circle distance in kilometres.
function atHaversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var toRad = function (deg) { return deg * Math.PI / 180; };
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function atGetPitchPool() {
  return AT_PITCH_POOL;
}

function atDerivePitches(draft) {
  const pool = atGetPitchPool();
  if (!Array.isArray(pool) || pool.length === 0) return [];

  const duration = (draft && typeof draft.durationDays === 'number') ? draft.durationDays : 1;
  // P4.4: extract trip origin coordinates from the draft so pitches are
  // ranked by proximity to the trip's starting point, NOT the user's home
  // location. The draft origin is a string like "Barcelona" or "41.38,2.17";
  // we check for lat/lon in the pool entries for distance computation.
  var originLat = null, originLon = null;
  if (draft && draft.originLat != null && draft.originLon != null) {
    originLat = draft.originLat;
    originLon = draft.originLon;
  } else if (draft && draft.origin) {
    // Try to parse "lat, lon" from the origin string.
    var coordMatch = String(draft.origin).match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
    if (coordMatch) {
      originLat = parseFloat(coordMatch[1]);
      originLon = parseFloat(coordMatch[2]);
    }
  }

  // Rank by combined score: elevation match (60%) + distance from origin (40%).
  // When origin coords are available, closer pitches score higher.
  var targetFt = 8500 + (duration - 1) * 600; // 1d → 8500ft, 7d → 12700ft
  var maxElevDiff = 5000; // normalise elevation diff to [0,1]
  var maxDistKm = 500;   // normalise distance to [0,1]

  var ranked = pool.slice().map(function (p) {
    var elev = typeof p.elevationFt === 'number' ? p.elevationFt : (p.elev || 9000);
    var elevDiff = Math.abs(elev - targetFt);
    var elevScore = 1 - Math.min(elevDiff / maxElevDiff, 1); // 0..1, higher = better

    var distScore = 0.5; // neutral when no origin coords
    if (originLat != null && originLon != null && typeof p.lat === 'number' && typeof p.lon === 'number') {
      var distKm = atHaversineKm(originLat, originLon, p.lat, p.lon);
      distScore = 1 - Math.min(distKm / maxDistKm, 1); // 0..1, closer = higher
    }

    var score = elevScore * 0.6 + distScore * 0.4;
    return { p: p, score: score };
  }).sort(function (a, b) { return b.score - a.score; });

  return ranked.slice(0, 3).map(function (r) {
    var p = r.p;
    return {
      icon: p.icon || '⛰️',
      name: p.name || '—',
      elevationFt: typeof p.elevationFt === 'number' ? p.elevationFt : 9000,
      shelter: p.shelter || 'mechanical shelter nearby',
    };
  });
}


// ─── P4.5 journal sidebar persistence ─────────────────────────────────────────
//
// Quick-add notes are persisted to localStorage under AT_JOURNAL_NOTES_KEY
// (a SEPARATE key from the structured JournalService journal — the old
// shared-key arrangement let one surface clobber the other, losing data).
// The shape is an array of { text, createdAt } objects; the latest entry is
// rendered in the Latest Note card. atReadJournalNotes migrates any legacy
// array left in the shared key on first read.
//
// Corruption tracking: when the notes key holds a value that cannot be
// parsed as an array, we keep the raw value aside and surface a notice
// (AT-D2) instead of silently returning []. The user can Reset to clear.
var _atJournalCorrupt = null; // { raw: string } or null

function atReadJournalNotes() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Canonical quick-notes key first.
      const raw = window.localStorage.getItem(AT_JOURNAL_NOTES_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            _atJournalCorrupt = null; // good data — clear any prior corruption
            return parsed;
          }
        } catch (_) {
          // Malformed JSON — surface corruption notice (AT-D2).
          _atJournalCorrupt = { raw: raw };
          return [];
        }
        //Parsed but not an array — corrupt shape.
        _atJournalCorrupt = { raw: raw };
        return [];
      }
      // Legacy migration: quick notes written before the key split live in
      // the SHARED key as an array. Move them to the notes key and free the
      // shared key for the structured JournalService object — a plain array
      // there can only be an old notes list (the structured journal is an
      // object), so the move is unambiguous and lossless.
      const sharedRaw = window.localStorage.getItem(AT_JOURNAL_KEY);
      if (sharedRaw) {
        try {
          const parsedShared = JSON.parse(sharedRaw);
          if (Array.isArray(parsedShared)) {
            window.localStorage.setItem(AT_JOURNAL_NOTES_KEY, sharedRaw);
            window.localStorage.removeItem(AT_JOURNAL_KEY);
            _atJournalCorrupt = null;
            return parsedShared;
          }
        } catch (_) { /* legacy key also corrupt — fall through */ }
      }
    }
    // NO stored notes at all is the EMPTY state, not corruption. This branch
    // used to return without touching the flag, and the flag is only cleared on
    // a successful PARSE (above) or a legacy migration — so a reader who hit a
    // corrupt store once could click Reset, watch the key disappear, and be
    // shown the same "your saved notes couldn't be read" notice forever. The
    // notice offers Reset; Reset has to be the way out of it.
    //
    // Deliberately inside the `try` and not the `catch`: storage being
    // UNAVAILABLE is a different thing from storage being empty, and that case
    // must keep whatever it knew rather than silently clearing a real fault.
    _atJournalCorrupt = null;
  } catch (_) { /* localStorage unavailable — fall through */ }
  return [];
}

function atWriteJournalNotes(notes) {
  var wrote = false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AT_JOURNAL_NOTES_KEY, JSON.stringify(notes));
      wrote = true;
    }
  } catch (_) { /* localStorage may be unavailable */ }
  if (!wrote && typeof window !== 'undefined' && window.globalShowToast) {
    try {
      window.globalShowToast('\u26A0\uFE0F', _atT('at.journal.writeFailed', 'Note not saved — storage unavailable.'), { variant: 'error', duration: 4000 });
    } catch (_) {}
  }
  // Clear corruption flag when we successfully write fresh data.
  if (wrote) _atJournalCorrupt = null;
  try {
    var activeCanvas = document.getElementById('shell-canvas');
    if (activeCanvas) {
      atHydrateHeroTools(activeCanvas);
    }
  } catch (_) {}
}

function atFormatJournalTime(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' +
      d.getUTCHours().toString().padStart(2, '0') + ':' +
      d.getUTCMinutes().toString().padStart(2, '0');
  } catch (_) { return iso; }
}

function atRenderLatestNote() {
  // Check for read corruption before reading — the read itself clears the
  // flag on success, so a good read after a bad one is handled here.
  const notes = atReadJournalNotes();
  const body = document.querySelector('[data-bind="at-latest-note-body"]');
  const time = document.querySelector('[data-bind="at-latest-note-time"]');
  if (!body) return;
  if (_atJournalCorrupt) {
    // Corrupted stored notes (AT-D2): show the notice with a Reset action.
    body.innerHTML = '<div class="empty"><strong>' + _atT('at.journal.corrupt', 'Your saved notes couldn\'t be read.') + '</strong> ' +
      _atT('at.journal.corruptMore', 'They may be from an older version of the app.') +
      ' <button type="button" class="at-journal-reset-btn" data-at-journal-reset>' + _atT('at.journal.reset', 'Reset') + '</button></div>';
    if (time) time.textContent = _atT('at.journal.corruptTime', 'Unreadable');
    // Wire the Reset button.
    const resetBtn = body.querySelector('[data-at-journal-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem(AT_JOURNAL_NOTES_KEY);
          }
        } catch (_) {}
        _atJournalCorrupt = null;
        atRenderLatestNote();
        if (typeof window.globalShowToast === 'function') {
          try {
            window.globalShowToast('\u2705', _atT('at.journal.resetDone', 'Notes reset. You can start fresh.'), { variant: 'success', duration: 2500 });
          } catch (_) {}
        }
      });
    }
    return;
  }
  if (notes.length === 0) {
    body.innerHTML = '<div class="empty"><strong>' + _atT('at.journal.emptyTitle', 'No notes yet.') + '</strong> ' + _atT('at.journal.emptyBody', 'Add your first observation from the field above or use the 📓 Journal panel later.') + '</div>';
    if (time) time.textContent = 'Today';
    return;
  }
  const latest = notes[notes.length - 1];
  body.innerHTML = '<div style="font-size: 12px; line-height: 1.5;">' +
    escapeHtml(String(latest.text || '')) +
    '<div class="meta">— ' + atFormatJournalTime(latest.createdAt) + '</div></div>';
  if (time) time.textContent = atFormatJournalTime(latest.createdAt);
}

function atWireJournalSidebar() {
  // The journal sidebar lives in the inspector slot, not the canvas, so
  // we query document for the input/button. Defensive: bail if either
  // element is missing (test sandbox, inspector not yet mounted, etc.).
  const addBtn = (typeof document !== 'undefined') ? document.getElementById('at-journal-add') : null;
  const input = (typeof document !== 'undefined') ? document.getElementById('at-journal-input') : null;
  if (!addBtn || !input) return;
  // Guard: disable when there's no valid trip draft.
  var draft = atReadTripDraft();
  if (!draft) {
    if (typeof input.setAttribute === 'function') {
      input.setAttribute('disabled', 'disabled');
      input.setAttribute('aria-disabled', 'true');
    }
    if (typeof addBtn.setAttribute === 'function') {
      addBtn.setAttribute('disabled', 'disabled');
      addBtn.setAttribute('aria-disabled', 'true');
    }
  }
  function saveNote() {
    if (!atReadTripDraft()) return;
    const text = input.value.trim();
    if (!text) return;
    const notes = atReadJournalNotes();
    notes.push({ text: text, createdAt: new Date().toISOString() });
    atWriteJournalNotes(notes);
    atRenderLatestNote();
    input.value = '';
    addBtn.textContent = '✓ Saved';
    setTimeout(function () { addBtn.textContent = '📓 Add Note'; }, 1500);
  }
  addBtn.addEventListener('click', saveNote);
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') saveNote();
  });
}

// ── AT-20: Inspector panel hydration (hydra / gear / map) ────────────
// atHydrateInspectorPanels() removed — hydration moved to *FullWidget mount functions
// (WeatherFull, InsightsFull, ScoreFull, TimerFull,
// CelestialFull, HydrationTrackerFull, GearFull, MapFull, DebriefFull, PitchFull).
// ── Canvas-head navigation badge (← Dashboard / ← Trip Designer) ──
// Mirrors TripDesignerView's td-btn-back wiring: clicking flips
// globalShellMode so the owning view re-mounts. Guarded against double
// wiring on mode transitions (same pattern as atWireHeaderMore).
// ← Trip Designer is the edit flow: it sets window.__tdEditActivePending
// before flipping, so the designer mounts with the full deployed draft
// restored (incl. activity) and its deploy CTA becomes "Update and
// continue the trip".
// ── Sidebar collapse (user request) ────────────────────────────────
// The right sidebar (Briefing / Active Trip / Journal / Gear) can be
// collapsed to a 1-column layout. State is persisted in localStorage
// so the user's preference survives reloads. Default: expanded.
var AT_SIDE_COLLAPSE_KEY = 'td_at_side_collapsed';

// Name the collapsed sidebar's expand tab after the panel the reader will land
// on (user request: "if the side head says Summary, the tab should say Summary"
// — it was pinned to the dict's Briefing entry whatever the column held).
//
// The `data-i18n` attribute is DELETED before the write: the locale walker would
// otherwise restore the static string on its next pass, which is the same
// unbinding rule the hero sub-quote rotation follows (§9.7). Localized through
// the panel's own `at.sidebar.<panel>` key when the dict has one, so a Spanish
// sidebar reads "Resumen" rather than an English panel id title-cased.
function atSetSideTabLabel(canvas, panelName) {
  if (!canvas || !panelName) return;
  var span = canvas.querySelector('#at-side-expand-tab [data-at-side-tab-label]');
  if (!span) return;
  var label = null;
  try {
    if (typeof window !== 'undefined' && window.i18nDict
        && typeof window.i18nDict['at.sidebar.' + panelName] === 'string') {
      label = window.i18nDict['at.sidebar.' + panelName];
    }
  } catch (_) { /* no dict — the readable fallback below still names the panel */ }
  if (!label) label = String(panelName).replace(/-/g, ' ');
  label = label.charAt(0).toUpperCase() + label.slice(1);
  try { span.removeAttribute('data-i18n'); } catch (_) {}
  span.textContent = label;
}

function atWireSideCollapse(canvas) {
  if (!canvas) return;
  var grid = canvas.querySelector('#at-canvas-grid');
  var collapseBtn = canvas.querySelector('#at-side-collapse-btn');
  var expandTab = canvas.querySelector('#at-side-expand-tab');
  if (!grid || !collapseBtn || !expandTab) return;

  var applyState = function (collapsed) {
    grid.classList.toggle('side-collapsed', collapsed);
    collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    // State only — the label + tooltip live in the dict and are walk-able;
    // mount must not overwrite them with a hard-coded English string.
    expandTab.hidden = !collapsed;
    if (typeof window !== 'undefined' && window.i18nDict && typeof window.i18nDict['at.sidebar.collapse'] === 'string') {
      collapseBtn.setAttribute('title', collapsed ? window.i18nDict['at.sidebar.expand'] : window.i18nDict['at.sidebar.collapse']);
    }
  };

  // Hydrate from localStorage (default: expanded = false)
  var stored = null;
  try { stored = localStorage.getItem(AT_SIDE_COLLAPSE_KEY); } catch (_) {}
  var isCollapsed = stored === 'true';
  applyState(isCollapsed);

  collapseBtn.addEventListener('click', function () {
    var nowCollapsed = !grid.classList.contains('side-collapsed');
    applyState(nowCollapsed);
    try { localStorage.setItem(AT_SIDE_COLLAPSE_KEY, nowCollapsed ? 'true' : 'false'); } catch (_) {}
  });

  expandTab.addEventListener('click', function () {
    applyState(false);
    try { localStorage.setItem(AT_SIDE_COLLAPSE_KEY, 'false'); } catch (_) {}
  });
}

function atWireCanvasHead(canvas) {
  if (!canvas) return;
  var dashBtn = canvas.querySelector('#at-btn-back-dashboard');
  if (dashBtn && dashBtn.getAttribute('data-wired-head') === null &&
      typeof dashBtn.addEventListener === 'function') {
    dashBtn.setAttribute('data-wired-head', '');
    dashBtn.addEventListener('click', function () {
      try {
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('dashboard');
        }
      } catch (_) { /* defensive — never break nav on shellMode absence */ }
    });
  }
  var designerBtn = canvas.querySelector('#at-btn-back-designer');
  if (designerBtn && designerBtn.getAttribute('data-wired-head') === null &&
      typeof designerBtn.addEventListener === 'function') {
    designerBtn.setAttribute('data-wired-head', '');
    designerBtn.addEventListener('click', function () {
      try {
        var cs = tdTripConfirmState || atLoadConfirmState();
        if (cs && cs.tripState === 'active') {
          if (typeof window.globalShowToast === 'function') {
            try {
              window.globalShowToast('\uD83D\uDD12 Trip has started — the itinerary is locked. Finish or discard the trip to plan a new one.', 'warning');
            } catch (_) {}
          }
          try {
            if (globalThis._Logger && typeof globalThis._Logger.debug === 'function') {
              globalThis._Logger.debug('[AT] back-designer: locked — tripState=active');
            }
          } catch (_) {}
          return;
        }
        if (typeof window !== 'undefined') { window.__tdEditActivePending = true; }
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
          try {
            if (globalThis._Logger && typeof globalThis._Logger.debug === 'function') {
              globalThis._Logger.debug('[AT] back-designer: opened designing mode');
            }
          } catch (_) {}
        } else {
          try {
            if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
              globalThis._Logger.warn('[AT] back-designer: globalShellMode.set missing — designer open was not routed');
            } else if (typeof console !== 'undefined' && typeof console.warn === 'function') {
              console.warn('[AT] back-designer: globalShellMode.set missing — designer open was not routed');
            }
          } catch (_) {}
        }
      } catch (e) {
        try {
          if (globalThis._Logger && typeof globalThis._Logger.error === 'function') {
            globalThis._Logger.error('[AT] back-designer: handler threw', e && e.stack || e);
          } else if (typeof console !== 'undefined' && typeof console.error === 'function') {
            console.error('[AT] back-designer: handler threw', e && e.stack || e);
          }
        } catch (_) {}
      }
    });
  }
  // Sync the designer badge's locked state (label + aria-disabled) against
  // the CURRENT trip state — called at mount AND from globalUpdateTripUI so
  // a mid-session deploy (pre-deploy → active) locks the badge without a
  // canvas re-mount. Re-applying on every UI sync is idempotent.
atSyncCanvasHeadLock(canvas);
  // ⚙️ Customize — reuses the dashboard's globalOpenDashboardCustomize
  // popover (generalized to resolve the ov-* grids in deployed mode).
  var custBtn = canvas.querySelector('#at-btn-customize');
  if (custBtn && custBtn.getAttribute('data-wired-head') === null &&
      typeof custBtn.addEventListener === 'function') {
    custBtn.setAttribute('data-wired-head', '');
    custBtn.addEventListener('click', function () {
      try {
        if (typeof window.globalOpenDashboardCustomize === 'function') {
          // Trip context: the shared popover is retitled so it doesn't say
          // "Customize dashboard" inside the Active Trip canvas.
          window.globalOpenDashboardCustomize(custBtn, {
            titleKey: 'activeTrip.customize.title',
            titleFallback: "Customize Trip's Widgets"
          });
        }
      } catch (_) { /* defensive */ }
    });
  }
}

// Sync the ← Trip Designer badge to the CURRENT trip state (user request:
// a started trip locks the designer). When tripState is 'active' the badge
// becomes disabled (aria-disabled, .at-qa-btn--locked, 🔒 label + tooltip)
// so the edit path is visibly closed; otherwise it returns to the normal
// edit badge. Idempotent — safe to call on every UI sync.
function atSyncCanvasHeadLock(canvas) {
  if (!canvas) return;
  var designerBtn = canvas.querySelector('#at-btn-back-designer');
  if (!designerBtn) return;
  var cs = tdTripConfirmState || atLoadConfirmState();
  var state = cs && cs.tripState ? cs.tripState : '';
  var locked = state === 'active';
  var finished = state === 'complete';
  try {
    if (locked) {
      designerBtn.setAttribute('aria-disabled', 'true');
      if (typeof designerBtn.classList !== 'undefined' && designerBtn.classList) {
        designerBtn.classList.add('at-qa-btn--locked');
      }
      designerBtn.textContent = '\uD83D\uDD12 Trip started';
      designerBtn.title = 'Trip has started — the itinerary is locked';
      designerBtn.setAttribute('aria-label', 'Trip has started — editing is locked');
    } else if (finished) {
      designerBtn.removeAttribute('aria-disabled');
      if (typeof designerBtn.classList !== 'undefined' && designerBtn.classList) {
        designerBtn.classList.remove('at-qa-btn--locked');
      }
      designerBtn.textContent = 'New trip';
      designerBtn.title = 'Start a new trip';
      designerBtn.setAttribute('aria-label', 'Start a new trip');
    } else {
      designerBtn.removeAttribute('aria-disabled');
      if (typeof designerBtn.classList !== 'undefined' && designerBtn.classList) {
        designerBtn.classList.remove('at-qa-btn--locked');
      }
      designerBtn.textContent = '\u2190 Trip Designer';
      designerBtn.title = '';
      designerBtn.setAttribute('aria-label', 'Back to Trip Designer');
    }
  } catch (_) { /* badge may be missing attrs in test stubs */ }
}

// ── AT customize: apply persisted widget visibility + order ──────────
// Mirrors globalArrangeDashboardWidgets for the active-trip grids
// (#ov-focus-grid / #ov-secondary-grid) so the shared ⚙️ Customize
// popover works on the Active Trip too. Only overrides a slot's display
// when the user has an explicit td_widget_visibility entry (absent keys
// keep the template default — e.g. map/celestial/debrief start hidden),
// then re-applies the shared td_widget_order for AT slots (dashboard
// slot ids in the shared key are ignored here; _commitReorder in
// DashboardCustomizeMenu merges so neither view wipes the other's order).
// Safe no-op when the ov grids aren't mounted (dashboard mode, tests
// without a DOM).
// Canonical plugin-ownership gate for AT widget slots. Mirrors the
// WidgetRegistry mount gate (catalogue pluginId) so a disabled owning
// plugin hides the slot in EVERY arrange/layout/filter path — not just at
// mount (the arrange pass runs before mount, and the step layout + filter
// clicks re-apply visibility without a re-mount). vis carries the
// persisted visibility map so the weather-derived score slot honors an
// explicit user pin (Customize) exactly like the arrange pass does.
function atSlotPluginHidden(slotId, vis) {
  // Trip Dialer is its own basic plugin (user request 2026-08): the tripDialer
  // toggle gates the slot in every arrange/layout/filter path (catalogue +
  // registry meta pluginId 'tripDialer') — the same pattern as pitch/score.
  if (slotId === 'slot-trip-dialer-at') return !atIsPluginEnabled('tripDialer');
  if (slotId === 'slot-hydration-at') return !atIsPluginEnabled('weather');
  // Pitch Guide is its own Pro plugin (2026-08 restore): the pitch toggle
  // gates the slot in every arrange/layout/filter path (catalogue + registry
  // meta pluginId 'pitch'). Disabling weather only degrades the widget to
  // sample data — it does not hide the slot.
  if (slotId === 'slot-pitch-at') {
    if (!atIsPluginEnabled('pitch')) return true;
    // Pitch Guide is overnight-only: hide the widget slot on day trips
    // (the rail tab is also hidden in RailMounts.mjs).
    try {
      if (typeof window !== 'undefined' && typeof window.atReadTripDraft === 'function') {
        var draft = window.atReadTripDraft();
        if (draft && !_atIsOvernightTrip(draft)) return true;
      }
    } catch (_) {}
    return false;
  }
  // Trip Score is insights-owned (user request 2026-08): the score derives
  // from the same advisories as Trip Insights & Warnings, so the `insights`
  // plugin toggle is the single gate (catalogue + registry meta pluginId
  // 'insights'). With the plugin off the slot clears; the user can still
  // hide it via Customize (vis[slotId] === false handled by callers).
  // RETIRED SLOT: the separate Trip Summary ov-card (`slot-debrief-at`) left the
  // Active Trip when the trip summary card itself took over the finished step's
  // recap (user requests 2026-10: the `jf-card journal-full-widget
  // jf-trip-summary` card in the focus canvas "even if the journal plugin is
  // disabled", and "remove <div id=slot-debrief-at …>"). It is `true` here —
  // forced hidden in EVERY pass — because the layout pass is not the only writer:
  // a persisted Customize toggle (`td_widget_visibility['slot-debrief-at'] ===
  // true`) outranks a step's hidden list, and that is exactly the state that
  // would resurrect the removed card on the one step it was removed from. ONE
  // owner for the rule, so the layout, arrange and filter passes cannot disagree.
  if (slotId === 'slot-debrief-at') return true;
  if (slotId === 'slot-score-at') return !atIsPluginEnabled('insights');
  if (slotId === 'slot-gearpack-at') return !atIsPluginEnabled('gearManager');
  if (slotId === 'slot-water-radar-at') return !atMapPluginEnabled();
  if (slotId === 'slot-celestial-at') return !atIsPluginEnabled('sky');
  if (slotId === 'slot-lunar-at') return !atIsPluginEnabled('lunar');
  return false;
}

function globalArrangeActiveTripWidgets(layoutStep) {
  if (typeof document === 'undefined') return;
  var focusGrid = document.getElementById('ov-focus-grid');
  var secGrid = document.getElementById('ov-secondary-grid');
  if (!focusGrid || !secGrid) return;

  var vis = {};
  try {
    if (typeof window !== 'undefined' && window.WidgetPersistence &&
        typeof window.WidgetPersistence.load === 'function') {
      vis = window.WidgetPersistence.load();
    } else if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_widget_visibility');
      if (raw) vis = JSON.parse(raw) || {};
    }
  } catch (_) {}

  var order = [];
  try {
    if (typeof window !== 'undefined' && window.WidgetPersistence &&
        typeof window.WidgetPersistence.loadOrder === 'function') {
      var o = window.WidgetPersistence.loadOrder();
      if (Array.isArray(o)) order = o;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      var oraw = window.localStorage.getItem('td_widget_order');
      if (oraw) {
        var p = JSON.parse(oraw);
        if (Array.isArray(p)) order = p;
      }
    }
  } catch (_) {}

  // The arrange pass runs standalone too (mount tails, Customize toggles,
  // i18n re-apply) — it must never resurrect a slot the ACTIVE step's
  // matrix hides. The step layout applies AT_STEP_HIDDEN_SLOTS, but the
  // plugin-ownership restore below would otherwise re-show a plugin-owned
  // slot (e.g. Trip Score with insights on) on a step where the matrix
  // hides it (the finished Summary step — the debrief recap owns the
  // wrap). When the caller knows the step (atApplyStepWidgetLayout) it
  // passes it so the explicit-step path and the state-derived path agree;
  // otherwise derive the canonical step from state like the layout does.
  var atActiveStep = layoutStep || atResolveActiveStep();
  var atStepHiddenList = (AT_STEP_HIDDEN_SLOTS[atActiveStep] || []);

  // Shared slot reconciliation: missing widget registrations and disabled
  // owning plugins become display:none grid items, so CSS Grid reflows the
  // remaining cards instead of reserving an empty tile. Slots stay in the
  // template for lazy registration and plugin re-enable.
  // The reconcile call hides a slot whose persisted toggle is false. The
  // step's REQUIRED slots must not be handed to it as hidden at all, or the
  // registry would undisplay the card this pass just arranged (user report:
  // the finished Focus section rendered empty when the Trip Summary slot
  // carried a stale hide toggle from the live steps).
  var reconcileVis = {};
  for (var rvKey in vis) {
    if (!Object.prototype.hasOwnProperty.call(vis, rvKey)) continue;
    if (atSlotRequiredByStep(atActiveStep, rvKey)) continue;
    reconcileVis[rvKey] = vis[rvKey];
  }
  try {
    if (typeof window.WidgetRegistry === 'object' &&
        typeof window.WidgetRegistry.reconcileSlots === 'function') {
      window.WidgetRegistry.reconcileSlots(focusGrid, { visibility: reconcileVis });
      window.WidgetRegistry.reconcileSlots(secGrid, { visibility: reconcileVis });
    }
  } catch (_) { /* best-effort — layout still applies local visibility */ }

  var grids = [focusGrid, secGrid];
  for (var g = 0; g < grids.length; g++) {
    var grid = grids[g];
    if (!grid || typeof grid.querySelectorAll !== 'function') continue;
    var slots = grid.querySelectorAll('[data-widget]');
    if (!slots || !slots.length) continue;
    var byId = {};
    var domOrder = [];
    for (var i = 0; i < slots.length; i++) {
      if (!slots[i] || !slots[i].id) continue;
      byId[slots[i].id] = slots[i];
      domOrder.push(slots[i].id);
    }
    // 1) Apply explicit visibility preferences (absent key = template default).
    for (var id in byId) {
      if (!Object.prototype.hasOwnProperty.call(byId, id)) continue;
      var slot = byId[id];
      if (!slot.style) continue;
      // Plugin-ownership gate: Trip Score is insights-owned (same
      // advisories as Trip Insights & Warnings), Gear Pack is
      // gearManager-owned, Water Radar is map-owned (renders on the in-app
      // Map), HydrationTracker sits under the weather surface. A disabled
      // owning plugin hides the slot regardless of mount order;
      // re-enabling restores it (arrange re-runs on plugin toggles) while
      // an explicit user pin still wins for the score slot.
      // A slot the step requires is displayed unconditionally — the finished
      // step's Trip Summary card is template-hidden and may carry a stale user
      // toggle, and blanking it empties the finished Focus section.
      if (atSlotRequiredByStep(atActiveStep, id)) {
        slot.style.display = '';
        continue;
      }
      if (id === 'slot-score-at' || id === 'slot-gearpack-at' ||
          id === 'slot-water-radar-at' || id === 'slot-hydration-at' ||
          id === 'slot-celestial-at' || id === 'slot-lunar-at') {
        if (atSlotPluginHidden(id, vis)) {
          slot.style.display = 'none';
        } else if (atStepHiddenList.indexOf(id) !== -1) {
          // The ACTIVE step's matrix hides this slot (e.g. Trip Score on
          // the finished Summary step — the debrief recap owns the wrap,
          // so the insights-owned score slot stays hidden even though the
          // plugin is on). Keeps the standalone arrange pass consistent
          // with atApplyStepWidgetLayout's step-4 hiddenList.
          slot.style.display = 'none';
        } else {
          // Plugin on: restore the slot to its visibility state — a
          // previous plugin-off pass may have left display:none, and the
          // generic vis branch below would never touch it (no override
          // key). User hide still wins.
          slot.style.display = vis[id] === false ? 'none' : '';
        }
        continue;
      }
      // A FORCED-hidden slot never reveals, whatever the user pinned: the
      // retired Trip Summary ov-card and a disabled owning plugin are one rule
      // (`atSlotPluginHidden`), and it has to be asked BEFORE the generic pins
      // below — an explicit `true` here would otherwise resurrect the card the
      // step removed (the pin outranks the step's hidden list by design).
      if (atSlotPluginHidden(id, vis)) slot.style.display = 'none';
      else if (vis[id] === false) slot.style.display = 'none';
      else if (vis[id] === true) slot.style.display = '';
    }
    // 2) Re-apply the shared order — this view's slots in persisted order
    //    first, then any unlisted slots in their natural DOM order.
    var inOrder = [];
    for (var oi = 0; oi < order.length; oi++) {
      if (byId[order[oi]] && inOrder.indexOf(order[oi]) === -1) inOrder.push(order[oi]);
    }
    var remaining = [];
    for (var di = 0; di < domOrder.length; di++) {
      if (inOrder.indexOf(domOrder[di]) === -1) remaining.push(domOrder[di]);
    }
    var orderedIds = inOrder.concat(remaining);
    if (orderedIds.length > 1 && typeof grid.appendChild === 'function') {
      for (var k = 0; k < orderedIds.length; k++) {
        grid.appendChild(byId[orderedIds[k]]); // appendChild moves the node
      }
    }
  }
  // Keep the filter pills/counts in sync with the arranged visibility.
  try { atUpdateCanvasTools(); } catch (_) {}
  // AT-37: the arrange pass can hide the last visible widget (plugin
  // toggles, Customize hide-all) or reveal one — re-sync the section
  // empty states so the message can never be stale in either direction.
  try { atSyncSectionEmptyStates(); } catch (_) {}
}

// ── Step-aware Focus / Everything-Else split (user request) ───────
// During the GEAR step (step 2 of pre-deploy: weather confirmed, gear not
// yet packed), the Focus section shows ONLY the GearPack widget; the other
// pre-deploy widgets (Insights / Score / Pitch) move under "Everything
// Else". Every other step keeps the default layout (all pre-deploy widgets
// in Focus). Implemented by physically re-parenting the slot ELEMENTS
// between the ov grids — mountProfile mounts widgets wherever their slots
// are, and moving a mounted slot carries its widget DOM, so step
// transitions need no re-mount (the arrange pass re-applies per-grid
// order + visibility). Safe no-op when grids/slots are absent (dashboard
// mode, tests without a DOM).
// Canonical Focus-grid order (AT_FOCUS_GRID_TEMPLATE) — used to restore
// demoted slots to their template position when leaving a focused step.
// Canonical Focus-grid order (AT_FOCUS_GRID_TEMPLATE) — used to restore
// demoted slots to their template position when leaving a focused step.
var AT_FOCUS_TEMPLATE_ORDER = [
  // User request: Trip Prep is the highest-priority Focus widget.
  // User request (2026-10): the hourly Timeline is a FOCUS card while the trip
  // is on trail — it sits beside the weather window it elaborates, not under
  // Everything Else (see AT_STEP_FOCUS_SLOTS for the per-step rule).
  'slot-trip-dialer-at', 'slot-trip-route-at', 'slot-weather-at', 'slot-weather-timeline-at', 'slot-insights-at', 'slot-score-at', 'slot-timer-at',
  'slot-pitch-at', 'slot-hydration-at', 'slot-water-radar-at', 'slot-map-at', 'slot-celestial-at',
  'slot-debrief-at', 'slot-elevation-at', 'slot-gearpack-at', 'slot-journal-at'
];

var AT_SECONDARY_TEMPLATE_ORDER = [
  'slot-water-radar-at',
  'slot-lunar-at', 'slot-mission-tips-at'
];

// Step → widgets that belong in the FOCUS grid per scenarios-widgets-matrix.md
// User request: Trip Prep is the highest-priority Focus widget on every
// step where it renders — it leads each step's Focus list.
// ONE owner per step: a slot that AT_STEP_SECONDARY_SLOTS demotes for this
// step (the Gear Pack card on the pre-deploy / live steps) must not be listed
// here as well. Step 3 of atApplyStepWidgetLayout skips Focus slots when it
// orders the demoted ones, so a slot in both tables used to be decided by code
// order rather than by either table — the Gear Pack card was Focus here and
// Everything Else there on four steps, silently. Group 33-E pins the rule.
// User request (2026-10): the hourly Timeline card is DETAIL, not the briefing
// decision — the weather window is what says whether to go, and the timeline is
// what you consult when you want the hour-by-hour. On the Brief (pre-trip) step
// it therefore belongs in Everything Else with the other detail cards.
// User request (2026-10, second): ON TRAIL is the opposite case and the reason
// this is per-step rather than one rule — once the trip is running, the
// hour-by-hour IS the decision (when to move, when the rain lands), so the live
// steps promote it to Focus. Its template home moved with that: the Focus grid,
// beside the weather window.
var AT_STEP_FOCUS_SLOTS = {
  'weather': ['slot-trip-dialer-at', 'slot-weather-at', 'slot-insights-at', 'slot-score-at', 'slot-water-radar-at'],
  // User request: on the gear step, the Hydration widget joins GearPack in
  // the Focus area — water capacity is important while packing.
  'gear': ['slot-trip-dialer-at', 'slot-gearpack-at', 'slot-hydration-at', 'slot-water-radar-at'],
  // User request (2026-09): the On-Trail Water Radar is useful BEFORE the
  // trip starts — the route's typed water sources + carry plan exist from
  // the designer, so the pre-launch steps (gear / start) surface the card
  // in Focus as a PRE-TRIP briefing (first fill from the trailhead + how
  // much to carry). It also stays in Focus while on trail.
  // User request (2026-09): the Waypoint Check-In card was merged into Trip
  // Route — one card owns the waypoint list AND the check-in action — so Trip
  // Route takes the Focus slot the check-in card held on the live steps.
  'start': ['slot-trip-dialer-at', 'slot-trip-route-at', 'slot-score-at', 'slot-hydration-at', 'slot-pitch-at', 'slot-timer-at', 'slot-map-at', 'slot-elevation-at', 'slot-water-radar-at'],
  // User request: the Journal canvas widget (slot-journal-at) only shows
  // once the trip is FINISHED — on the Summary step it appears under
  // Everything Else as the read-only recap. During Brief / On Trail the
  // journal stays a TOOL (hero chip, rail, full editor), never a canvas
  // widget, so it leaves the Focus grid here and is hidden by
  // AT_STEP_HIDDEN_SLOTS below.
  // User request (2026-10): the hourly Timeline joins the live steps' Focus
  // cards. On trail, "what is the next hour doing" is the decision the screen
  // exists for, and it was the one weather card parked under Everything Else.
  'ontrail': ['slot-trip-dialer-at', 'slot-trip-route-at', 'slot-weather-timeline-at', 'slot-water-radar-at'],
  'trail': ['slot-trip-dialer-at', 'slot-trip-route-at', 'slot-weather-timeline-at'],
  // User request (2026-09): on the finished Summary step the Focus section
  // shows the trip's RECAP. User request (2026-10): that recap is the Trip
  // Summary card itself — `slot-journal-at` mounted with `mode:'summary'`,
  // which renders the `jf-card journal-full-widget jf-trip-summary` markup —
  // and it must render "even if the journal plugin is disabled": the card is a
  // READ-ONLY recap of the trip on screen, not the journaling tool, so the
  // plugin's enabled flag does not decide whether the finished step has a card.
  // The separate Trip Summary ov-card (`slot-debrief-at` → DebriefWidget) was
  // retired from this step (user request: "remove <div id=slot-debrief-at …>")
  // — ONE recap, not two cards saying the same thing.
  'summary': ['slot-journal-at']
};

// Step → the slots that step REQUIRES — the step exists to show them, so a
// persisted visibility toggle, the template-hidden default, or an owning-plugin
// gate must not blank them. Exactly one entry today: the finished trip's Trip
// Summary card (`slot-journal-at` in summary mode), which a user who
// collapsed/hid it while on a live step — or any plugin pass that blanks its
// slot — would otherwise lose at exactly the moment it becomes the point of the
// screen (user report 2026-10: the finished Focus section rendered empty).
// Ordinary steps are untouched: every other slot keeps the existing rules.
var AT_STEP_REQUIRED_SLOTS = {
  'summary': ['slot-journal-at']
};

// True when `slotId` is required by `step`. ONE owner for the rule — the three
// passes that can hide a slot (atApplyStepWidgetLayout, the arrange pass, and
// the filter pass) all consult this, so they cannot disagree about which cards
// a step guarantees.
function atSlotRequiredByStep(step, slotId) {
  var required = AT_STEP_REQUIRED_SLOTS[step] || [];
  return required.indexOf(slotId) !== -1;
}

// Step → widgets that belong in the SECONDARY grid (ordered by priority)
// A slot must never appear in a step's FOCUS and SECONDARY lists at once: each
// step's Focus list is the authority for what it KEEPS, and this list only
// ORDERS what the Focus list demoted (see step 3 of atApplyStepWidgetLayout,
// which skips Focus slots). Listed here on purpose therefore also means "not in
// that step's Focus list" — the Gear Pack card is a deliberate Everything-Else
// card on the pre-deploy / live steps (gear is a tool, not an auto-advanced
// roadmap step, so its canonical Focus layout belongs to the gear step the user
// opens from the gear chip), while its template home is the Focus grid.
var AT_STEP_SECONDARY_SLOTS = {
  // User request (2026-10): the Timeline card is Everything Else on the Brief
  // step (see AT_STEP_FOCUS_SLOTS). It is NOT listed here for the live steps
  // any more: `ontrail` / `trail` keep it in Focus, and listing a slot in both
  // tables is what the invariant below forbids.
  'weather': [
    'slot-weather-timeline-at',
    'slot-gearpack-at', 'slot-lunar-at', 'slot-celestial-at', 'slot-mission-tips-at',
    'slot-pitch-at', 'slot-hydration-at', 'slot-elevation-at', 'slot-map-at',
    'slot-trip-route-at', 'slot-briefing-notes-at'
  ],
  'gear': [
    'slot-weather-at', 'slot-weather-timeline-at', 'slot-insights-at', 'slot-score-at',
    'slot-pitch-at', 'slot-elevation-at', 'slot-mission-tips-at', 'slot-map-at',
    'slot-lunar-at', 'slot-celestial-at',
    'slot-trip-route-at', 'slot-briefing-notes-at'
  ],
  'start': [
    'slot-gearpack-at', 'slot-weather-at', 'slot-weather-timeline-at', 'slot-insights-at', 'slot-celestial-at',
    'slot-lunar-at', 'slot-mission-tips-at',
    'slot-briefing-notes-at'
  ],
  'ontrail': [
    'slot-gearpack-at', 'slot-timer-at', 'slot-map-at', 'slot-elevation-at',
    'slot-hydration-at', 'slot-pitch-at', 'slot-weather-at', 'slot-insights-at',
    'slot-score-at', 'slot-mission-tips-at',
    'slot-lunar-at', 'slot-celestial-at', 'slot-briefing-notes-at'
  ],
  'trail': [
    'slot-gearpack-at', 'slot-timer-at', 'slot-map-at', 'slot-elevation-at',
    'slot-hydration-at', 'slot-pitch-at', 'slot-weather-at', 'slot-insights-at',
    'slot-score-at', 'slot-mission-tips-at', 'slot-water-radar-at',
    'slot-lunar-at', 'slot-celestial-at', 'slot-briefing-notes-at'
  ],
  // User request (2026-09): the finished Summary step shows ONLY the full
  // journal summary in Focus — the secondary grid is empty and everything
  // else is hidden.
  'summary': []
};

// Step → widgets that are HIDDEN by default per scenarios-widgets-matrix.md
var AT_STEP_HIDDEN_SLOTS = {
  'weather': ['slot-journal-at', 'slot-debrief-at', 'slot-timer-at'],
  'gear': ['slot-journal-at', 'slot-debrief-at', 'slot-timer-at'],
  'start': ['slot-journal-at', 'slot-debrief-at'],
  // Journal widget is canvas-hidden until the trip finishes (see
  // AT_STEP_FOCUS_SLOTS) — hidden here so the demoted slot never surfaces
  // in the Everything Else grid either.
  'ontrail': ['slot-debrief-at', 'slot-journal-at'],
  'trail': ['slot-debrief-at', 'slot-journal-at'],
  // Trip Prep is a planning card for the pre-deploy / live journey. On the
  // completed Summary step the recap owns the step and the draft is
  // torn down at finish, so TripDialer (which would render its idle "no trip"
  // card) is hidden rather than shown empty.
  // Trip Route is the same scope (pre-deploy / live planning surface).
  // User request (2026-09): on the finished Summary step only the recap
  // renders — every other movable slot is hidden (the gear/notes/planning
  // widgets all leave the step). User request (2026-10): `slot-debrief-at`
  // joined this list — the separate Trip Summary ov-card is retired in favour
  // of the summary card itself (see AT_STEP_FOCUS_SLOTS), so it must not be
  // re-parented into the Everything-Else grid either.
  'summary': ['slot-debrief-at', 'slot-trip-dialer-at', 'slot-weather-at', 'slot-insights-at', 'slot-score-at', 'slot-timer-at',
    'slot-pitch-at', 'slot-hydration-at', 'slot-water-radar-at', 'slot-map-at', 'slot-celestial-at',
    'slot-elevation-at', 'slot-gearpack-at', 'slot-weather-timeline-at', 'slot-lunar-at',
    'slot-mission-tips-at', 'slot-celestial-outlook-at', 'slot-trip-route-at',
    'slot-briefing-notes-at']
};

// Step → Right Inspector Panel auto-activation default
var AT_STEP_PANEL_DEFAULTS = {
  'weather': 'briefing',
  'gear': 'gear-checklist',
  'start': 'activetrip',
  'ontrail': 'activetrip',
  'trail': 'journal',
  'summary': 'summary'
};

// Session-persisted step override — set by atWireStepper clicks so the
// Focus layout follows the step the user is LOOKING at, independent of the
// confirm-state machine. Cleared whenever the confirm state advances (the
// layout then follows the canonical step again).
var tdStepFocusOverride = null;

// Session flag: the user has tapped LOG MY TRIP on a live trip, so the
// Trail & Depart step is considered done (✓) and the Journal step becomes
// the current one. Session-only (like tdStepFocusOverride) — a fresh mount
// of a live trip resumes on the Trail step again. Cleared on deploy/confirm
// advances (the machine re-derives from scratch).
var tdTrailLaunched = false;

// Production three-phase resolver. Gear and Journal remain panel/tool surfaces;
// they never become mandatory roadmap phases or start/finish gates.
function atResolveActiveStep(step) {
  if (step === 'brief' || step === 'weather') return 'weather';
  if (step === 'ontrail' || step === 'trail' || step === 'start') return step === 'trail' ? 'trail' : 'ontrail';
  if (step === 'wrap' || step === 'summary') return 'summary';
  if (tdStepFocusOverride) {
    if (tdStepFocusOverride === 'weather' || tdStepFocusOverride === 'ontrail' || tdStepFocusOverride === 'summary') {
      return tdStepFocusOverride;
    }
  }
  var cs = tdTripConfirmState || atLoadConfirmState();
  if (cs && (cs.tripState === 'complete' || cs.isComplete)) return 'summary';
  if (cs && (cs.tripState === 'active' || cs.isLive)) return 'ontrail';
  return 'weather';
}

// ── Deploy-stamp parsing + self-heal (single source of truth) ────────
// The canonical deploy/completed stamp is epoch ms (String(Date.now())) —
// written by globalDeployMission* at deploy time and preserved across
// reloads. Legacy writers (the retired globalExecuteMissionReady + the
// atSyncMissionLockState creation fallback) stored a LOCALE string
// ("06/09/2026 14:02", en-GB DD/MM/YYYY). Parsing that with new Date(str)
// is LOCALE-DEPENDENT: a US-locale browser reads "06/09/2026" as June 9,
// so every timer computed a wildly wrong elapsed time after a reload
// (user report: an active trip read "Started 30d 0h 0m" days after
// starting). atParseDeployStamp accepts epoch ms + the en-GB legacy format
// day-first + ISO/other via Date.parse and always returns epoch ms or null.
function atParseDeployStamp(raw) {
  if (raw == null || raw === '') return null;
  try {
    var s = String(raw).trim();
    if (s === '') return null;
    // Epoch ms (the canonical format).
    if (/^\d+$/.test(s)) {
      var n = Number(s);
      return isFinite(n) ? n : null;
    }
    // Legacy en-GB locale string "DD/MM/YYYY HH:MM" — both legacy writers
    // used toLocaleDateString('en-GB') + toLocaleTimeString('en-GB'). Parse
    // day-first so the result is locale-independent. Optional seconds.
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (m) {
      var d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
      return isNaN(d.getTime()) ? null : d.getTime();
    }
    var parsed = new Date(s);
    return isNaN(parsed.getTime()) ? null : parsed.getTime();
  } catch (_) { return null; }
}

// Self-heal legacy locale-string stamps to canonical epoch ms. Runs at boot
// (atInit) and on every deployed-mode sync so ALL consumers — the hero
// timer, atElapsedSinceDeploy, the timer widgets and the completed-trip
// summary (which reads the stamps copied into the confirm state) — see an
// unambiguous number. Never rewrites a valid epoch-ms stamp; never deletes
// an unparseable one (the trip stays active; surfaces show the honest
// fallback instead of a fabricated time). Returns true when any stamp was
// healed so callers can persist the corrected value.
function atCanonicalizeDeployStamps() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    var healed = false;
    var healKey = function (key, mirrorKey) {
      var raw = window.localStorage.getItem(key);
      if (!raw) return;
      var ms = atParseDeployStamp(raw);
      if (ms == null) return;
      var canonical = String(ms);
      if (raw === canonical) return;
      window.localStorage.setItem(key, canonical);
      if (mirrorKey) {
        try { window[mirrorKey] = canonical; } catch (_) {}
      }
      if (key === 'mission_deployed_at' && window.lastApiResult && typeof window.lastApiResult === 'object') {
        window.lastApiResult.deployedAt = canonical;
      }
      healed = true;
    };
    healKey('mission_deployed_at', 'mission_deployed_at');
    healKey('mission_completed_at', 'mission_completed_at');
    // Completed trips also carry the stamps INSIDE the confirm state
    // (atStampMissionCompletion copies them there before the teardown
    // clears the top-level keys) — heal those copies too so the Trip Stats
    // timeline reads the same canonical numbers.
    var csRaw = window.localStorage.getItem(AT_CONFIRM_STATE_KEY);
    if (csRaw) {
      try {
        var cs = JSON.parse(csRaw);
        if (cs && typeof cs === 'object') {
          var csChanged = false;
          var csKeys = ['mission_deployed_at', 'mission_completed_at'];
          for (var ci = 0; ci < csKeys.length; ci++) {
            var cv = cs[csKeys[ci]];
            if (cv == null) continue;
            var ms2 = atParseDeployStamp(cv);
            if (ms2 == null) continue;
            var canonical2 = String(ms2);
            if (cv !== canonical2) { cs[csKeys[ci]] = canonical2; csChanged = true; }
          }
          if (csChanged) window.localStorage.setItem(AT_CONFIRM_STATE_KEY, JSON.stringify(cs));
        }
      } catch (_) {}
    }
    return healed;
  } catch (_) { return false; }
}

// Human-readable time elapsed since the trip deployed (e.g. "3h 12m",
// "2d 4h") — shown under the Trail & Depart chip once LOG MY TRIP marks
// the step done (user request: the completed start step carries the
// elapsed sublabel). Returns null when no deploy timestamp is available.
function atElapsedSinceDeploy() {
  try {
    var raw = (typeof window !== 'undefined' && window.mission_deployed_at) ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at'));
    if (!raw) return null;
    var depMs = atParseDeployStamp(raw);
    if (depMs == null) return null;
    var sec = Math.max(0, Math.floor((Date.now() - depMs) / 1000));
    var d = Math.floor(sec / 86400);
    var h = Math.floor((sec % 86400) / 3600);
    var m = Math.floor((sec % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm';
  } catch (_) { return null; }
}

// Resolve the slots that should be in Focus for a step.
function atStepFocusSlots(step) {
  var s = atResolveActiveStep(step);
  return AT_STEP_FOCUS_SLOTS[s] || null;
}

// The full set of movable slots (Focus template + secondary template).
function atAllMovableSlots() {
  var all = [];
  var seen = {};
  for (var k in AT_STEP_FOCUS_SLOTS) {
    var f = AT_STEP_FOCUS_SLOTS[k] || [];
    for (var i = 0; i < f.length; i++) {
      if (!seen[f[i]]) { seen[f[i]] = true; all.push(f[i]); }
    }
  }
  for (var k2 in AT_STEP_SECONDARY_SLOTS) {
    var s = AT_STEP_SECONDARY_SLOTS[k2] || [];
    for (var j = 0; j < s.length; j++) {
      if (!seen[s[j]]) { seen[s[j]] = true; all.push(s[j]); }
    }
  }
  // Hidden-list slots are still movable: a slot that only ever appears in a
  // step's HIDDEN list (e.g. slot-debrief-at, which left the summary Focus
  // list when the separate Trip Summary ov-card was retired in favour of the
  // summary card itself) must be demoted out of the Focus grid and
  // display:none on every step — otherwise it stays in the template position
  // and corrupts the Focus order of the other steps (user request 2026-09:
  // Trip Prep leads the Focus grid).
  for (var k3 in AT_STEP_HIDDEN_SLOTS) {
    var h = AT_STEP_HIDDEN_SLOTS[k3] || [];
    for (var hj = 0; hj < h.length; hj++) {
      if (!seen[h[hj]]) { seen[h[hj]] = true; all.push(h[hj]); }
    }
  }
  return all;
}

// Convergent step layout: arrange Focus and Secondary grids according
// to the scenario matrix, hide step-irrelevant widgets, and expand Focus.
function atApplyStepWidgetLayout(canvas, step) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var focusGrid = canvas.querySelector('#ov-focus-grid');
  var secGrid = canvas.querySelector('#ov-secondary-grid');
  if (!focusGrid || !secGrid) return;

  var activeStep = atResolveActiveStep(step);
  var focusList = AT_STEP_FOCUS_SLOTS[activeStep] || [];
  var secondaryList = AT_STEP_SECONDARY_SLOTS[activeStep] || [];
  var hiddenList = AT_STEP_HIDDEN_SLOTS[activeStep] || [];
  var allMovable = atAllMovableSlots();

  // Read user visibility overrides
  var vis = {};
  try {
    if (typeof window !== 'undefined' && window.WidgetPersistence && typeof window.WidgetPersistence.load === 'function') {
      vis = window.WidgetPersistence.load();
    } else if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_widget_visibility');
      if (raw) vis = JSON.parse(raw) || {};
    }
  } catch (_) {}

  // 1. Arrange Focus Slots
  for (var fi = 0; fi < focusList.length; fi++) {
    var fId = focusList[fi];
    var fSlot = canvas.querySelector('#' + fId);
    if (!fSlot) continue;
    focusGrid.appendChild(fSlot);
    // Plugin-gated slots (gear pack when gearManager is off, score when
    // insights is off) must never be re-shown by the step layout — the
    // arrange pass applies the same rule (shared gate helper).
    // A slot the STEP requires is exempt from every hide rule: the finished
    // step's Trip Summary card is template-hidden and may carry a stale user
    // toggle from the live steps, and hiding it left the finished Focus
    // section empty (see AT_STEP_REQUIRED_SLOTS).
    var fForcedHidden = atSlotPluginHidden(fId, vis);
    if (!atSlotRequiredByStep(activeStep, fId) && (fForcedHidden || vis[fId] === false)) {
      if (fSlot.style) fSlot.style.display = 'none';
    } else {
      if (fSlot.style) fSlot.style.display = '';
    }
  }

  // 2. Demote all non-focus movable slots to secondary grid
  for (var mi = 0; mi < allMovable.length; mi++) {
    var mId = allMovable[mi];
    if (focusList.indexOf(mId) === -1) {
      var mSlot = canvas.querySelector('#' + mId);
      if (mSlot) secGrid.appendChild(mSlot);
    }
  }

  // 3. Arrange Secondary Slots in designated scenario priority order.
  //    A slot the step keeps in Focus is NOT a secondary slot: steps 1–2 treat
  //    the Focus list as the authority ("demote all non-focus movable slots"),
  //    and this pass only ORDERS what they left in the grid, so it has to apply
  //    the same rule. Re-appending a focus slot re-parents it out of the Focus
  //    grid — which is how the Gear Pack card, listed in FOUR steps' Focus
  //    lists AND in those steps' Everything-Else lists, ended up demoted and
  //    collapsed by step 6. The two tables agree now (Group 33-E), and this
  //    guard is what makes the Focus list the decider if they ever disagree
  //    again.
  for (var si = 0; si < secondaryList.length; si++) {
    var sId = secondaryList[si];
    if (focusList.indexOf(sId) !== -1) continue;
    var sSlot = canvas.querySelector('#' + sId);
    if (!sSlot) continue;
    secGrid.appendChild(sSlot);
  }

  // 4. Apply visibility / hidden rules to all secondary slots
  for (var sji = 0; sji < allMovable.length; sji++) {
    var slotId = allMovable[sji];
    if (focusList.indexOf(slotId) !== -1) continue;
    var secSlot = canvas.querySelector('#' + slotId);
    if (!secSlot) continue;
    // Same plugin gate as step 1 — a disabled owning plugin never reveals
    // the slot in the secondary grid either (shared gate helper).
    var forcedHidden = atSlotPluginHidden(slotId, vis);
    if (forcedHidden || vis[slotId] === false) {
      if (secSlot.style) secSlot.style.display = 'none';
    } else if (vis[slotId] === true) {
      if (secSlot.style) secSlot.style.display = '';
    } else if (hiddenList.indexOf(slotId) !== -1) {
      if (secSlot.style) secSlot.style.display = 'none';
    } else {
      if (secSlot.style) secSlot.style.display = '';
    }
  }

  // 5. The finished trip's recap (user requests 2026-09 + 2026-10). The step's
  //    REQUIRED card is the Trip Summary (`slot-journal-at` mounted with
  //    `mode:'summary'`), which renders the `jf-card journal-full-widget
  //    jf-trip-summary` markup — user request: "we need class="jf-card
  //    journal-full-widget jf-trip-summary" in the active trip → focus canvas
  //    when the trip is finished, EVEN IF THE JOURNAL PLUGIN IS DISABLED". So
  //    the plugin's enabled flag is deliberately NOT consulted here: the recap
  //    is a read-only statement about the trip on screen, not the journaling
  //    tool, and the card itself already drops the Journal tab and the per-day
  //    journal sections when the plugin is off (`_mountJournalFullSummary`).
  //    The old dedicated Debrief ov-card is gone from this step, so an empty
  //    Focus section is the failure mode this block exists to prevent.
  //    Two things need doing here, because both are applied ABOVE this pass:
  //      a. the recap slot's display — a plugin/visibility pass may have set
  //         display:none on it. Required ⇒ visible, and the registry's
  //         "unavailable" marker is cleared so nothing re-hides it later.
  //      b. the mount — the slot is in the at-complete profile, but a lazily
  //         registered widget, or a profile pass that ran before the module
  //         landed, would leave the step's required card an empty tile. Mount
  //         it through the same public seam the registry uses.
  if (activeStep === 'summary') {
    var jSlot = canvas.querySelector('#slot-journal-at');
    if (jSlot) {
      if (jSlot.style) jSlot.style.display = '';
      if (typeof jSlot.removeAttribute === 'function') jSlot.removeAttribute('data-widget-unavailable');
      // The check is for the SUMMARY card (`.jf-card`), not "something is in the
      // slot": the widget catalogue registers slot-journal-at as the compact
      // Journal widget (`data-widget="Journal"`, pluginId 'journal'), so with the
      // plugin ON the registry mounts THAT into this slot on an earlier pass. The
      // step's card is the summary, so a compact journal card is replaced here —
      // the same "summary wins on the finished step" behaviour this block always
      // had, now without the plugin flag deciding it.
      var hasRecap = false;
      try { hasRecap = !!(jSlot.querySelector && jSlot.querySelector(':scope > .jf-card')); } catch (_) {}
      if (!hasRecap && typeof window !== 'undefined' && typeof window.mountJournalFull === 'function') {
        try {
          // THE FINISHED TRIP IS ITS RECORD, not whatever draft survives.
          //
          // This preferred the live draft unconditionally, and on the finished
          // step that draft is a torn-down shell: the score is not a draft
          // field at all (it is computed), the pack and the HNP log have been
          // reset for the next trip, and the advisories are gone. So the
          // summary re-derived a score from weather alone and painted 100/100
          // "Well dialed" over a trip whose own archive entry recorded a worse
          // number (user report: "here it is not showing the real trip score").
          // The archived entry is the trip's record — the same source the
          // "View Full Summary" CTA and Trip History open — so it wins when it
          // exists, and the draft stays the fallback for a trip still in flight.
          var _jfsTrip = atReadLatestArchivedTrip() || atResolveTripSummaryDraft() || {};
          var _jfsProps = { mode: 'summary', readOnly: true, summary: true, trip: _jfsTrip };
          window.mountJournalFull(jSlot, _jfsProps);
        } catch (_) {}
      } else if (!hasRecap && typeof window !== 'undefined' && typeof window.mountJournalWidget === 'function') {
        // The summary module has not landed (early boot / partial bundle): the
        // compact journal card is the only recap available. Still better than an
        // empty required card, and it is what this step mounted before.
        try { window.mountJournalWidget(jSlot, { mode: 'summary', readOnly: true }); } catch (_) {}
      }
    }
  }

  // 6. Collapse/expand rule: focus-grid widgets are expanded by default,
  // secondary-grid widgets are collapsed (mini mode).
  try {
    var allFocusSlots = focusGrid.querySelectorAll('[data-widget]');
    for (var fsi = 0; fsi < allFocusSlots.length; fsi++) {
      var fEl = allFocusSlots[fsi];
      if (typeof window !== 'undefined' && window.WidgetRegistry && typeof window.WidgetRegistry.setWidgetState === 'function') {
        window.WidgetRegistry.setWidgetState(fEl, 'expanded');
      } else if (fEl) {
        fEl.removeAttribute('data-widget-state');
        var fWrap = fEl.querySelector(':scope > .widget, :scope > [class*="widget"]');
        if (fWrap) fWrap.removeAttribute('data-widget-state');
      }
    }
    var allSecSlots = secGrid.querySelectorAll('[data-widget]');
    for (var ssi = 0; ssi < allSecSlots.length; ssi++) {
      var sEl = allSecSlots[ssi];
      if (typeof window !== 'undefined' && window.WidgetRegistry && typeof window.WidgetRegistry.setWidgetState === 'function') {
        window.WidgetRegistry.setWidgetState(sEl, 'mini');
      } else if (sEl) {
        sEl.setAttribute('data-widget-state', 'mini');
        var sWrap = sEl.querySelector(':scope > .widget, :scope > [class*="widget"]');
        if (sWrap) sWrap.setAttribute('data-widget-state', 'mini');
      }
    }
  } catch (_) {}

  // 7. Auto-activate or close Right Inspector Panel based on step matrix
  if (step && typeof window !== 'undefined' && window.globalRightInspector) {
    var defaultPanel = AT_STEP_PANEL_DEFAULTS[activeStep];
    if (defaultPanel && typeof window.atActivatePanel === 'function') {
      try { window.atActivatePanel(defaultPanel); } catch (_) {}
    } else if (activeStep === 'trail' && typeof window.globalRightInspector.close === 'function') {
      try { window.globalRightInspector.close(); } catch (_) {}
    }
  }

  // Re-apply per-grid order + visibility after the relocation. Pass the
  // RESOLVED active step so the arrange's step-aware hidden-list check
  // (plugin-owned slots the current step hides, e.g. Trip Score on the
  // finished Summary step) agrees with this layout pass instead of
  // re-deriving from state (which may not be complete during explicit
  // summary-step flows).
  try { globalArrangeActiveTripWidgets(activeStep); } catch (_) {}
}

// ── AT filter pills (dashboard-parity dynamic toolbar) ─────────────
// Mirrors the Dashboard's globalUpdateCanvasTools for the Active Trip's
// ov-* widget grids: builds the category pills from the VISIBLE slots'
// data-widget-cat, wires a delegated click-to-filter on the bar (widgets
// hidden by persisted visibility stay hidden even when their category is
// active), and keeps the Focus / Everything-Else section counts in sync.
// Idempotent — safe to call repeatedly (arrange, mount, customize).
function _atSlotHasVisibleWidget(el) {
  if (!el || !el.style || el.style.display === 'none') return false;
  var widgetEl = (typeof el.querySelector === 'function') ? el.querySelector(':scope > .widget') : null;
  if (!widgetEl) return false;
  if (widgetEl.style && widgetEl.style.display === 'none') return false;
  // A COLLAPSED (mini) widget is still on screen — its header + mini preview
  // occupy the card, so it must keep its category pill, its share of the
  // All/section counts, and stay visible when its category is filtered. This
  // is the same rule the section empty-state check below applies. (It used to
  // exclude mini, which hid every collapsed "Everything else" card the moment
  // a category pill was clicked — the AT collapses that whole grid by
  // default.)
  return true;
}

// AT-37: canonical section empty-state sync. Shared by globalUpdateTripUI
// (mount + confirm-state syncs), globalArrangeActiveTripWidgets (arrange /
// Customize / plugin toggles) and the filter-pill click path so the
// "No … configured." message can never appear while its grid shows a
// widget card (user request: don't show the empty state if the section
// has other widgets showing). A slot counts as visible when it has a
// rendered .widget chrome root that isn't display:none; mini (collapsed)
// widgets still count — their header + mini preview stay on screen, so a
// section full of collapsed cards is not "empty".
function atSyncSectionEmptyStates(canvas) {
  if (!canvas) {
    if (typeof document !== 'undefined') canvas = document;
    else return;
  }
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var pairs = [
    ['#ov-focus-grid', '#ov-focus-empty', '#ov-focus-head'],
    ['#ov-secondary-grid', '#ov-secondary-empty', '#ov-secondary-head']
  ];
  for (var p = 0; p < pairs.length; p++) {
    var grid = canvas.querySelector(pairs[p][0]);
    var empty = canvas.querySelector(pairs[p][1]);
    var head = canvas.querySelector(pairs[p][2]);
    if (!grid || !empty || typeof grid.querySelectorAll !== 'function') continue;
    var slots = grid.querySelectorAll('[data-widget]');
    var anyVisible = false;
    for (var i = 0; i < slots.length; i++) {
      if (_atSlotHasWidgetVisible(slots[i])) { anyVisible = true; break; }
    }
    // My Notes (slot-briefing-notes-at) is a regular secondary-grid card
    // and flows through the generic visible-slot scan above — nothing
    // renders outside the two grids anymore, so no extra scan is needed.
    if (anyVisible) {
      if (typeof empty.setAttribute === 'function') {
        empty.setAttribute('hidden', '');
        empty.setAttribute('aria-hidden', 'true');
      }
      if (head && typeof head.style !== 'undefined') head.style.display = '';
    } else {
      if (typeof empty.removeAttribute === 'function') empty.removeAttribute('hidden');
      if (typeof empty.setAttribute === 'function') empty.setAttribute('aria-hidden', 'false');
      // Hide the section head when no cards are visible (TODO: also hide
      // ov-section-head when no focus cards are visible).
      if (head && typeof head.style !== 'undefined') head.style.display = 'none';
    }
  }
}

// Helper for atSyncSectionEmptyStates: true when the slot has a rendered,
// visible widget card (.widget chrome root). Mirrors the dashboard's
// _slotHasVisibleWidget — mini (collapsed) widgets count as visible.
function _atSlotHasWidgetVisible(slot) {
  if (!slot || !slot.style || slot.style.display === 'none') return false;
  var widgetEl = (typeof slot.querySelector === 'function') ? slot.querySelector(':scope > .widget') : null;
  if (widgetEl) return !widgetEl.style || widgetEl.style.display !== 'none';
  // Finished-trip Summary step: the full Trip Journal summary (jf-card,
  // mounted via mountJournalFull) renders DIRECTLY into slot-journal-at
  // without the generic .widget chrome. A visible journal summary is
  // content — the section must not claim to be empty underneath it
  // (user report: ov-focus-empty showed while the summary was on screen).
  var jfCard = (typeof slot.querySelector === 'function') ? slot.querySelector(':scope > .jf-card') : null;
  return !!jfCard && (!jfCard.style || jfCard.style.display !== 'none');
}

// i18nKey must match a 'dashboard.canvas.filter.*' entry in the view dict
// (DashboardView.html). The pill builder only emits a [data-i18n] span when
// i18nKey exists — an unknown category keeps its plain English fallback
// label instead of risking the i18n walker writing a raw key string.
var _atCatMeta = {
  'weather': { label: 'Weather', icon: '🌤️', i18nKey: 'dashboard.canvas.filter.weather' },
  'planning': { label: 'Planning', icon: '📋', i18nKey: 'dashboard.canvas.filter.planning' },
  'trips': { label: 'Trips', icon: '🏔️', i18nKey: 'dashboard.canvas.filter.trips' },
  'discovery': { label: 'Discovery', icon: '🧭', i18nKey: 'dashboard.canvas.filter.discovery' },
  'gear': { label: 'Gear', icon: '🎒', i18nKey: 'dashboard.canvas.filter.gear' },
  'celestial': { label: 'Celestial', icon: '🌙', i18nKey: 'dashboard.canvas.filter.celestial' },
  'activity': { label: 'Activity', icon: '📊', i18nKey: 'dashboard.canvas.filter.activity' }
};

// Deployed-mode extras that start hidden in the AT grid template. The
// filter bar must never reveal them — only a persisted visibility override
// (applied by globalArrangeActiveTripWidgets via Customize) can show them.
// EXCEPTION: a slot the ACTIVE STEP requires (atSlotRequiredByStep) is always
// shown. `slot-debrief-at` is the template-hidden one today — the retired Trip
// Summary ov-card — and the finished step's required recap is `slot-journal-at`
// (the summary card): the exception keeps a step that DECLARES a slot as its
// card from having that declaration overruled by a template/persisted default,
// which is the same rule that keeps a user-hidden recap from blanking the
// finished step.
var _atTemplateHiddenSlots = { 'slot-map-at': true, 'slot-debrief-at': true };

function _atReadWidgetVisibility() {
  var vis = {};
  try {
    if (typeof window !== 'undefined' && window.WidgetPersistence &&
        typeof window.WidgetPersistence.load === 'function') {
      vis = window.WidgetPersistence.load();
    } else if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_widget_visibility');
      if (raw) vis = JSON.parse(raw) || {};
    }
  } catch (_) {}
  return vis;
}

function atUpdateCanvasTools() {
  if (typeof document === 'undefined') return;
  var bar = document.getElementById('at-filters-bar');
  if (!bar) return;
  var tools = document.getElementById('at-canvas-tools');
  var catContainer = document.getElementById('at-cat-pills');
  // The chip/rail wiring lives here because this function IS the canvas's
  // "state just changed" seam — mount + every arrange, i.e. exactly when the
  // bar element has been rebuilt and needs re-binding.
  try { atInitFiltersBar(); } catch (_) { /* best-effort — the bar is chrome */ }
  if (!tools || !catContainer) return;

  var visOverride = _atReadWidgetVisibility();
  var focusGrid = document.getElementById('ov-focus-grid');
  var secGrid = document.getElementById('ov-secondary-grid');
  var grids = [];
  if (focusGrid) grids.push(focusGrid);
  if (secGrid) grids.push(secGrid);

  var allWidgetSlots = [];
  for (var gi = 0; gi < grids.length; gi++) {
    var gslots = grids[gi].querySelectorAll('[data-widget-cat]');
    for (var s = 0; s < gslots.length; s++) allWidgetSlots.push(gslots[s]);
  }

  // Count visible widgets + discover their categories. A slot the ACTIVE STEP
  // requires counts as visible even when a stale toggle for it says otherwise —
  // the same exemption every other hide predicate honours, so the badge can
  // never read 0 over a card that is on screen (the finished trip's Trip
  // Summary card).
  var catSet = {};
  var visibleCount = 0;
  var toolsStep = atResolveActiveStep();
  for (var i = 0; i < allWidgetSlots.length; i++) {
    var slot = allWidgetSlots[i];
    var slotId = slot.id;
    var isOverridden = visOverride[slotId] === false && !atSlotRequiredByStep(toolsStep, slotId);
    if (_atSlotHasVisibleWidget(slot) && !isOverridden) {
      visibleCount++;
      var cats = (slot.getAttribute('data-widget-cat') || '').split(/\s+/);
      for (var c = 0; c < cats.length; c++) {
        var cat = cats[c].trim();
        if (cat) catSet[cat] = (catSet[cat] || 0) + 1;
      }
    }
  }

  // Build category pills — only for categories with visible widgets.
  var currentFilter = bar.getAttribute('data-active-filter') || 'all';
  var pillsHtml = '';
  var catKeys = Object.keys(catSet);
  for (var j = 0; j < catKeys.length; j++) {
    var ck = catKeys[j];
    var meta = _atCatMeta[ck] || { label: ck.charAt(0).toUpperCase() + ck.slice(1), icon: '📊' };
    var isOn = currentFilter === ck;
    // Category pills follow the All-pill pattern: a translatable label wrapped
    // in a [data-i18n] span, with the count as a sibling span (so the i18n
    // walker's textContent assignment can never wipe it). Categories without
    // a dict key render their plain label without the span.
    //
    // Resolved at build time from the active locale, for the same reason as
    // DashboardView.globalUpdateCanvasTools: this function is reached from
    // globalArrangeActiveTripWidgets, which the shell's i18n re-apply calls, so
    // re-entering the walker here closed a cycle (measured at ~1,500 nested
    // passes per language switch) and now returns early under the shell's
    // re-entrancy guard. It also keeps the comparison below stable.
    var labelText = meta.label;
    if (meta.i18nKey && typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var resolvedLabel = window.globalT(meta.i18nKey);
      if (resolvedLabel && resolvedLabel !== meta.i18nKey) labelText = resolvedLabel;
    }
    var labelHtml = meta.i18nKey
      ? '<span data-i18n="' + meta.i18nKey + '">' + labelText + '</span>'
      : labelText;
    pillsHtml += '<button type="button" class="pill' + (isOn ? ' on' : '') + '" data-filter="' + ck + '" aria-pressed="' + (isOn ? 'true' : 'false') + '">'
      + meta.icon + ' ' + labelHtml + ' <span class="cat-count">' + catSet[ck] + '</span>'
      + '</button>';
  }
  // UX4: avoid destructive pill rebuild on every render (focus preservation).
  if (catContainer.innerHTML !== pillsHtml) {
    catContainer.innerHTML = pillsHtml;
    // No atReapplyI18n() here on purpose — see above.
  }

  // Update the "All" pill counter and active state.
  var allPill = bar.querySelector('.pill[data-filter="all"]');
  if (allPill) {
    var allOn = currentFilter === 'all';
    if (allOn && typeof allPill.classList.add === 'function') allPill.classList.add('on');
    else if (!allOn && typeof allPill.classList.remove === 'function') allPill.classList.remove('on');
    if (typeof allPill.setAttribute === 'function') allPill.setAttribute('aria-pressed', allOn ? 'true' : 'false');
    var allCount = allPill.querySelector('.cat-count');
    if (allCount) allCount.textContent = visibleCount;
  }

  // Chip readout — the collapsed bar's ONLY state signal. It shows the count of
  // widgets the ACTIVE filter is showing (All → every visible widget) and tints
  // the chip while a category filter is on, so closing the rail never hides the
  // fact that the canvas is filtered.
  var filtersChip = document.getElementById('at-filters-ctrl');
  if (filtersChip) {
    if (filtersChip.classList && typeof filtersChip.classList.toggle === 'function') {
      filtersChip.classList.toggle('canvas-filters-ctrl--on', currentFilter !== 'all');
    }
    var chipCount = document.getElementById('at-filters-count');
    if (chipCount) {
      var shownCount = String(currentFilter === 'all' ? visibleCount : (catSet[currentFilter] || 0));
      if (chipCount.textContent !== shownCount) chipCount.textContent = shownCount;
    }
  }

  // Focus section badge: count of VISIBLE focus slots (same predicate the
  // All pill uses, scoped to #ov-focus-grid). Restored user-request badge;
  // stays in sync because this runs on arrange, mount, and customize.
  if (focusGrid) {
    var focusCount = 0;
    var focusSlots = focusGrid.querySelectorAll('[data-widget-cat]');
    for (var fg = 0; fg < focusSlots.length; fg++) {
      var fslot = focusSlots[fg];
      if (_atSlotHasVisibleWidget(fslot) &&
          (visOverride[fslot.id] !== false || atSlotRequiredByStep(toolsStep, fslot.id))) focusCount++;
    }
    var focusCntEl = document.getElementById('ov-focus-count');
    if (focusCntEl) focusCntEl.textContent = String(focusCount);
  }

  // Everything Else section badge: count of VISIBLE secondary slots
  // (My Notes is a regular secondary card now — nothing renders outside
  // the grid, so the badge reads straight from the grid's visible slots).
  if (secGrid) {
    var secCount = 0;
    var secSlots = secGrid.querySelectorAll('[data-widget-cat]');
    for (var sg = 0; sg < secSlots.length; sg++) {
      var sslot = secSlots[sg];
      if (_atSlotHasVisibleWidget(sslot) &&
          (visOverride[sslot.id] !== false || atSlotRequiredByStep(toolsStep, sslot.id))) secCount++;
    }
    var secCntEl = document.getElementById('ov-secondary-count');
    if (secCntEl) secCntEl.textContent = String(secCount);
  }

  // ── Wire filter pill click (delegated via the bar) ──
  if (!bar.getAttribute('data-at-filter-wired')) {
    bar.setAttribute('data-at-filter-wired', 'true');
    bar.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      // Resolve the pill even when the click lands on its label/count spans
      // (the [data-i18n] label and .cat-count are siblings inside the
      // button). Without closest(), a click on the label text silently did
      // nothing and the All pill kept its highlight (user request).
      var pill = null;
      if (t && typeof t.closest === 'function') {
        try { pill = t.closest('.pill[data-filter]'); } catch (_) {}
      }
      if (!pill && t && typeof t.getAttribute === 'function' && t.getAttribute('data-filter')) {
        pill = t;
      }
      if (!pill) return;
      var filter = pill.getAttribute('data-filter');
      if (!filter) return;

      // Toggle pill active states + aria-pressed (query the bar: it holds
      // the All pill + all category pills).
      var allPills = bar.querySelectorAll('.pill[data-filter]');
      for (var p = 0; p < allPills.length; p++) {
        var active = allPills[p] === pill;
        if (typeof allPills[p].classList.toggle === 'function') allPills[p].classList.toggle('on', active);
        if (typeof allPills[p].setAttribute === 'function') allPills[p].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      bar.setAttribute('data-active-filter', filter);

      var vis = _atReadWidgetVisibility();
      // The step's required cards are exempt from every hide predicate below:
      // clicking a filter pill must not blank the finished trip's Trip Summary
      // card (template-hidden + possibly carrying a stale toggle), because the
      // step would then have nothing to show.
      var filterStep = atResolveActiveStep();
      var filterKeeps = function (slotId) { return atSlotRequiredByStep(filterStep, slotId); };
      // Reset every filtered slot to its arrangement state first so a
      // previous category filter can't cascade (only slots that actually
      // carry widget content are reset).
      var allSlots = [];
      for (var rgi = 0; rgi < grids.length; rgi++) {
        var rslots = grids[rgi].querySelectorAll('[data-widget-cat]');
        for (var rs = 0; rs < rslots.length; rs++) allSlots.push(rslots[rs]);
      }
      for (var r = 0; r < allSlots.length; r++) {
        var rslot = allSlots[r];
        if (rslot.querySelector(':scope > .widget')) {
          // Plugin-ownership gates (score/gearpack/water-radar/hydration/
          // skyline/lunar)
          // are re-applied here too: the arrange pass hides these slots,
          // but a filter click must never re-reveal a slot whose owning
          // plugin is disabled. Template-default-hidden slots
          // (map/celestial/debrief) stay hidden unless the user explicitly
          // enabled them via Customize (vis=true).
          rslot.style.display = filterKeeps(rslot.id) ? ''
            : ((atSlotPluginHidden(rslot.id, vis) || (_atTemplateHiddenSlots[rslot.id] && vis[rslot.id] !== true)) ? 'none' : '');
        } else if (rslot.style.display !== 'none') {
          rslot.style.display = 'none';
        }
      }
      // Apply the category filter (hidden-by-override + plugin-gated slots
      // stay hidden).
      for (var f = 0; f < allSlots.length; f++) {
        var fslot = allSlots[f];
        var isHidden = vis[fslot.id] === false;
        if (filterKeeps(fslot.id)) {
          fslot.style.display = '';
        } else if (filter === 'all') {
          fslot.style.display = (atSlotPluginHidden(fslot.id, vis) || isHidden || (_atTemplateHiddenSlots[fslot.id] && vis[fslot.id] !== true)) ? 'none' : '';
        } else {
          var fcats = fslot.getAttribute('data-widget-cat') || '';
          var matches = fcats.indexOf(filter) !== -1;
          fslot.style.display = (matches && !isHidden && !atSlotPluginHidden(fslot.id, vis) && _atSlotHasVisibleWidget(fslot)) ? '' : 'none';
        }
      }
      // AT-37: the filter can empty a grid (no visible widget for the
      // selected category) or reveal widgets again — re-sync the section
      // empty states so they always match what's on screen.
      try { atSyncSectionEmptyStates(); } catch (_) {}
    });
  }

  // ── Per-section widget expand/collapse (dw-sec-tools) ──
  // Persistence key matches WidgetActionMenu (td_widget_state) so the
  // section-level collapse/expand survives reloads.
  var AT_WIDGET_STATE_KEY = 'td_widget_state';
  function atReadWidgetState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(AT_WIDGET_STATE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) { return {}; }
  }
  function atWriteWidgetState(state) {
    try { window.localStorage.setItem(AT_WIDGET_STATE_KEY, JSON.stringify(state || {})); } catch (_) {}
  }

  var secTools = (typeof document.querySelectorAll === 'function')
    ? document.querySelectorAll('.ov-section-head .dw-sec-tools') : [];
  secTools.forEach(function (tools) {
    if (tools.getAttribute('data-at-sec-tools-wired') === 'true') return;
    tools.setAttribute('data-at-sec-tools-wired', 'true');
    tools.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-dw-sec-action]') : null;
      if (!btn) return;
      e.stopPropagation();
      var head = tools.closest('.ov-section-head');
      if (!head) return;
      var gridId = head.id.replace('-head', '-grid');
      var grid = document.getElementById(gridId);
      if (!grid) return;
      var action = btn.getAttribute('data-dw-sec-action');
      var newState = action === 'collapse' ? 'mini' : 'expanded';
      var widgets = grid.querySelectorAll('[data-widget]');
      var state = atReadWidgetState();
      widgets.forEach(function (w) {
        var widgetName = w.getAttribute('data-widget');
        if (widgetName) state[widgetName] = newState;
        if (typeof window !== 'undefined' && window.WidgetRegistry &&
            typeof window.WidgetRegistry.setWidgetState === 'function') {
          window.WidgetRegistry.setWidgetState(w, newState);
        } else {
          w.classList.toggle('collapsed', newState === 'mini');
        }
      });
      atWriteWidgetState(state);
    });
  });
}

// ── Header more-menu wiring ──────────────────────────────────────────
// The ⋯ menu's only share surface is the Social Share Card item; there is
// no plain "Share the trip text" item.

// Toggle the ⋯ dropdown menu visibility. Click outside closes it.

/**
 * Add the active trip to the user's calendar (⋯ menu), through js/
 * trip-calendar.mjs — the same module the trip-detail subpanel's button uses,
 * so one trip cannot produce two different events from two screens.
 *
 * The draft is read leniently (`atReadTripDraft() || atReadRawTripDraft()`):
 * a trip the user is still finishing may lack the fields `atReadTripDraft`'s
 * strict gate requires, and the calendar only needs `startDate` — refusing to
 * offer the button for a trip that has a perfectly good date would be a worse
 * lie than exporting it.
 *
 * A trip with no readable start says so rather than inventing one.
 */
function atAddTripToCalendar() {
  var draft = atReadTripDraft() || atReadRawTripDraft() || {};
  var TC = (typeof window !== 'undefined') ? window.TripCalendar : null;
  function toast(msg, kind) {
    try { if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind); } catch (_) {}
  }
  function t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var loc = (typeof window.globalDetectLocale === 'function') ? window.globalDetectLocale() : 'en';
        return window.i18nDict[key][loc] || window.i18nDict[key].en || fallback;
      }
    } catch (_) { /* fall back */ }
    return fallback;
  }
  if (!TC || typeof TC.addToCalendar !== 'function') {
    toast(t('at.more.calendarFailed', 'Could not open your calendar'), 'error');
    return;
  }
  if (!TC.canExport(draft)) {
    toast(t('at.more.calendarNoDate', 'Set a start date to add this trip to your calendar'), 'warning');
    return;
  }
  var how = TC.addToCalendar(draft);
  if (!how) {
    toast(t('at.more.calendarFailed', 'Could not open your calendar'), 'error');
    return;
  }
  toast(how === 'ics'
    ? t('at.more.calendarSaved', '📅 Calendar event downloaded')
    : t('at.more.calendarOpened', '📅 Opening your calendar…'), 'success');
}

// Social Share Card (item 14): renders the app-styled adventure card from the
// active trip's draft + last API result via the generateSocialShareHtml RPC
// (JournalService), then shows it in the shared modal inside a sandboxed
// iframe — the same flow the Journal's social-card preview uses.
function atShowSocialShareCard() {
  var draft = atReadTripDraft() || {};
  var lastResult = (typeof window !== 'undefined' && window.lastApiResult) || null;
  if (typeof window !== 'undefined' && typeof window.globalShowModalLoading === 'function') {
    try { window.globalShowModalLoading('\U0001F4F2 SOCIAL CARD', 'Baking your adventure card...'); } catch (_) {}
  }
  if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
    window.API.rpc('generateSocialShareHtml', draft, lastResult)
      .then(function (html) {
        if (typeof window !== 'undefined' && typeof window.globalCloseTopmostModal === 'function') {
          try { window.globalCloseTopmostModal(); } catch (_) {}
        }
        if (html) {
          var escaped = String(html).replace(/[&<>"]/g, function (ch) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch];
          });
          if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
            // localMount: the app runs inside a parent-hosted iframe, and
            // the shared-modal default parent-mount paints BEHIND the app
            // frame (the host stacks the app above the modal tier). Mount
            // in the LOCAL document so the preview overlays the Active Trip.
            window.globalShowSharedModal({
              id: 'at-social-share-card',
              icon: '\U0001F4F2',
              title: 'SOCIAL CARD PREVIEW',
              fullscreen: true,
              localMount: true,
              bodyHtml: '<iframe srcdoc="' + escaped + '" allow="popups" style="border:0; width:100%; height:80vh; min-height:600px; background:transparent; border-radius:8px;"></iframe>'
            });
          } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
            try { window.globalShowToast('Social card not available'); } catch (_) {}
          }
        } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('Social card could not be generated'); } catch (_) {}
        }
      })
      .catch(function () {
        if (typeof window !== 'undefined' && typeof window.globalCloseTopmostModal === 'function') {
          try { window.globalCloseTopmostModal(); } catch (_) {}
        }
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('Social card could not be generated'); } catch (_) {}
        }
      });
  } else {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('Social card not available'); } catch (_) {}
    }
  }
}

var _atMoreDocHandler = null;
var _atPluginToggledUnsub = null;
var _atNotesListenerWired = false; // notes:changed listener registered once (see atHydrateBriefingNotes)
function atWireHeaderMore(canvas) {
  if (!canvas) return;
  var moreBtn = canvas.querySelector('#at-trip-more-btn');
  var moreMenu = canvas.querySelector('#at-trip-more-menu');
  if (!moreBtn || !moreMenu) return;
  // Guard: don't double-wire on mode transitions.
  if (moreBtn.getAttribute('data-wired-more') !== null) return;
  moreBtn.setAttribute('data-wired-more', '');
  moreBtn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    var isOpen = moreMenu.classList.contains('show');
    if (!isOpen) {
      var btnRect = moreBtn.getBoundingClientRect();
      moreMenu.style.top = (btnRect.bottom + 6) + 'px';
      moreMenu.style.right = (window.innerWidth - btnRect.right) + 'px';
      moreMenu.style.left = 'auto';
    }
    moreMenu.classList.toggle('show');
    moreBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
  });
  // Close when clicking outside — replace any previous handler to avoid leaks.
  if (_atMoreDocHandler) {
    document.removeEventListener('click', _atMoreDocHandler);
  }
  _atMoreDocHandler = function (ev) {
    if (!moreMenu.classList.contains('show')) return;
    if (!moreBtn.contains(ev.target) && !moreMenu.contains(ev.target)) {
      moreMenu.classList.remove('show');
      moreBtn.setAttribute('aria-expanded', 'false');
    }
  };
  document.addEventListener('click', _atMoreDocHandler);
  // Menu items: route clicks by data-at-action
  var items = moreMenu.querySelectorAll('.at-trip-more-item[data-at-action]');
  for (var i = 0; i < items.length; i++) {
    items[i].addEventListener('click', function (ev) {
      ev.stopPropagation();
      var action = this.getAttribute('data-at-action');
      if (action === 'social-share') {
        try {
          atShowSocialShareCard();
        } catch (_) {}
      } else if (action === 'add-to-calendar') {
        // The SAME module the trip-detail panel uses, so a trip cannot get two
        // different calendar events from two screens. It decides the all-day /
        // timed shape from the draft's own start string — a date-only start is
        // an all-day block, never a fabricated midnight departure.
        try {
          atAddTripToCalendar();
        } catch (_) {}
      } else if (action === 'export-pdf') {
        try {
          // THE SAME document the wrap hub's PDF Report row and the Trip Details
          // drawer produce (user request: "route the hero's ⋯ Export PDF item
          // through the same shared trip-pack export"). This item used to fall
          // back to the legacy summary service on its own ladder, so the hero
          // could export a different report than the card one click away.
          atExportTripPdf(ev, atReadTripDraft());
        } catch (_) {}
      } else if (action === 'discard') {
        // Destructive: confirm through the shared dialog (ModalsController)
        // so an accidental tap can't wipe the trip. The canonical teardown
        // (globalDiscardActiveTrip → atClearActiveTripState + return to
        // dashboard) runs ONLY on confirm.
        var doDiscard = function () {
          try {
            if (typeof window.globalDiscardActiveTrip === 'function') {
              window.globalDiscardActiveTrip();
            }
          } catch (_) {}
        };
        if (typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: 'Discard this trip?',
            message: 'Trip data, packing state and journal notes will be removed. This cannot be undone.',
            confirmLabel: 'Discard Trip',
            cancelLabel: 'Cancel',
            iconHtml: '🗑️',
            type: 'danger',
            onConfirm: doDiscard,
          });
        } else if (typeof window.globalShowConfirmDialog === 'function') {
          // Legacy alias (V2 not yet exposed — load-order edge).
          window.globalShowConfirmDialog(
            'Discard this trip?',
            'Trip data, packing state and journal notes will be removed. This cannot be undone.',
            'Discard Trip', 'Cancel', doDiscard);
        } else {
          // Fail-safe: no shared dialog available (early-boot/test edge).
          // Do NOT discard without a confirm surface — a silent trip wipe
          // is worse than a swallowed click (mirrors the other menu items'
          // guard-and-no-op pattern).
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn('[ActiveTrip] Discard Trip needs globalShowConfirmDialogV2 — not available');
          }
        }
      }
      moreMenu.classList.remove('show');
      moreBtn.setAttribute('aria-expanded', 'false');
    });
  }
}

// ── Mission stepper (rm-step pattern): populate step states from trip data ──
// Confirmation pop-in: atPrevStepConfirmed records the last-seen confirmed
// state per step so a mid-session false→true flip (weather ack, packing,
// deploy) plays a subtle pop on the ✓ chip, while steps already confirmed
// on initial mount stay still — no replay on every load.
var atPrevStepConfirmed = null;
var atPrevStepCanvas = null;

function atHydrateStepperLegacy(canvas) {
  if (!canvas) return;
  // Reset the transition memory when a fresh canvas mounts (navigation
  // away and back) so already-confirmed steps never replay their pop.
  var freshCanvas = false;
  if (atPrevStepCanvas !== canvas) {
    atPrevStepCanvas = canvas;
    atPrevStepConfirmed = null;
    freshCanvas = true;
  }
  var state = atDeriveTripState();
  var cs = tdTripConfirmState || atLoadConfirmState();
  var wxConfirmed = cs && cs.weatherConfirmed;
  var gearDone = cs && cs.packedComplete;
  // User request: when the Trip Journal plugin is disabled, the Journal
  // (trail) step is hidden from the roadmap entirely — the chip never
  // renders (display:none) and the Journal widget slot is already gated
  // by its pluginId in the registry.
  var journalOn = atIsPluginEnabled('journal');
  // User request (same pattern): when the Gear Manager plugin is disabled
  // the GEAR step is skipped — the roadmap never shows a Gear Pack chip,
  // the confirm-gear CTA stays hidden, and the state machine advances from
  // weather straight to start.
  var gearOn = atIsPluginEnabled('gearManager');

  // UX audit Rec 3: every step chip is a clickable shortcut to its panel,
  // but they look like static progress badges — add explicit affordance
  // labels so the interactivity is discoverable (hover title + accessible
  // name). The click action per step lives in atWireStepper.
  // Skipped treatment (user request): when the trip started WITHOUT the
  // weather/gear confirm (warning dialog accepted), the unconfirmed prep
  // steps show an ORANGE tint + a "Skipped" state instead of a ✓.
  var weatherSkipped = state === 'active' && !wxConfirmed;
  var gearSkipped = state === 'active' && !gearDone;
  // Mockup v2 step-state texts: weather reads Pending → ⚠️ N Hazards (when
  // advisories exist) → Verified ✓ / Reviewed ⚠️ ✓ once confirmed; gear
  // reads Locked → Ready to Pack → Packed (X.XXkg) ✓; start reads Pending
  // → Ready to Start → On Trail ✓; journal reads On Trail → Ready to Log →
  // N Entries ✓; summary reads Final → Completed ✓. The ✓ confirmations
  // drive the same rm-confirmed class/pop as the old badge.
  var wxWarnCounts = { high: 0, med: 0 };
  try { wxWarnCounts = atWeatherWarningCounts(); } catch (_) {}
  var wxWarnTotal = wxWarnCounts.high + wxWarnCounts.med;
  var bpwG = 0;
  try { bpwG = atComputeBpwG(); } catch (_) {}
  var jrnEntries = 4;
  try {
    var jrnDraft = atReadTripDraft();
    if (jrnDraft && typeof jrnDraft.journalCount === 'number' && jrnDraft.journalCount > 0) jrnEntries = jrnDraft.journalCount;
  } catch (_) {}
  var jrnDoneText = jrnEntries + ' Entries \u2713';
  var steps = [
    { key: 'weather', afford: 'Weather briefing (click to view)', confirmed: wxConfirmed, state: wxConfirmed ? (wxWarnTotal > 0 ? 'Reviewed \u26A0\uFE0F \u2713' : 'Verified \u2713') : (weatherSkipped ? 'Skipped' : (wxWarnTotal > 0 ? (wxWarnCounts.high > 0 ? '\u26A0\uFE0F ' + wxWarnTotal + ' Hazard' + (wxWarnTotal === 1 ? '' : 's') : 'Ready to go') : 'Pending')), cls: wxConfirmed ? 'done' : (weatherSkipped ? 'skipped' : (state === 'pre-deploy' ? 'active' : '')) },
    { key: 'gear',    afford: 'Gear list (click to view)', confirmed: gearDone, state: gearDone ? ('Packed' + (bpwG > 0 ? ' (' + (bpwG / 1000).toFixed(2) + 'kg)' : '') + ' \u2713') : (gearSkipped ? 'Skipped' : (wxConfirmed ? 'Ready to Pack' : 'Locked')), cls: gearDone ? 'done' : (gearSkipped ? 'skipped' : (wxConfirmed && state === 'pre-deploy' ? 'active' : '')) },
    // Trail & Depart: always unlocked (tapping it navigates to the Active
    // Trip panel — it never starts the trip or asks). Only the summary
    // (complete) state locks the chip, since the trip is over. The state
    // text uses the same neutral Pending as weather/gear when prep is
    // incomplete.
    // Trail & Depart: when the trip is LIVE this chip is the CURRENT step
    // (user request: resuming a trip lands on the Trail step → activetrip
    // panel + Active rail tab). Only one chip is ever highlighted — the
    // Journal chip stays unlocked (available for logging) but is NOT the
    // current step, so the rail-sync picks start → the 🚀 Active tab,
    // matching the resumed trip's at-side-activetrip-panel. After the user
    // taps LOG MY TRIP (session flag tdTrailLaunched) the Trail step is
    // marked COMPLETE (✓ done) and the Journal chip becomes the current
    // step (user request: logging moves the user to the journal).
    // Trail & Depart is NEVER locked — even a completed trip shows it as
    // done (✓ green), never dimmed (user request: don't lock the start
    // step; a finished trip still shows its launch step complete).
    // Gear Manager off → the gear step is skipped entirely, so the start
    // step is ready/active as soon as weather is confirmed (gearDone is
    // never set without the plugin — treat the step as satisfied).
    // Start Trip: the launch action. Once the trip is deployed (active) or
    // complete it is done (✓) — the separate On Trail step then carries the
    // live "On Trail" state (user request: starting and being on-trail are
    // now two distinct steps, not the same chip).
    { key: 'start',   afford: 'Start Trip (click to launch live tracking & depart on trail)', confirmed: state === 'complete' || state === 'active', state: (state === 'complete' || state === 'active') ? 'Departed \u2713' : ((wxConfirmed && (gearDone || !gearOn)) ? 'Ready to Start' : 'Pending'), cls: (state === 'complete' || state === 'active') ? 'done' : ((wxConfirmed && (gearDone || !gearOn) && state === 'pre-deploy') ? 'active' : '') },
    // On Trail: the live phase — active the moment the trip is deployed and
    // the user is on trail (before LOG MY TRIP). Marked done (✓) once the
    // user taps LOG MY TRIP and moves to the Journal step.
    { key: 'ontrail', afford: 'On Trail — live navigation, waypoints & field tracking (click to view)', confirmed: state === 'complete' || (state === 'active' && tdTrailLaunched), state: (state === 'complete' || (state === 'active' && tdTrailLaunched)) ? 'On Trail \u2713' : (state === 'active' ? 'On Trail' : 'Pending'), cls: (state === 'complete' || (state === 'active' && tdTrailLaunched)) ? 'done' : (state === 'active' ? 'active' : 'locked') },
    // Journal: the field-log step (click to log notes & finish). Locked until
    // the trip is live; becomes the current step once LOG MY TRIP is tapped.
    { key: 'trail',   afford: 'Journal & Field Log (click to log notes & finish trip)', confirmed: state === 'complete', state: state === 'complete' ? jrnDoneText : (state === 'active' ? (tdTrailLaunched ? jrnDoneText : 'Ready to Log') : 'Locked'), cls: state === 'complete' ? 'done' : (state === 'active' ? (tdTrailLaunched ? 'active' : '') : 'locked') },
    // Completed summary: green ✓ done like every other completed step
    // (user request: rm-step-summary completed shows green, not the amber
    // active treatment).
    { key: 'summary', afford: 'Trip summary (click to view)', confirmed: state === 'complete', state: state === 'complete' ? 'Completed \u2713' : 'Final', cls: state === 'complete' ? 'done' : 'locked' }
  ];
  // User request: the step numbers are DYNAMIC — hidden steps (journal /
  // gear plugin off) are skipped so the roadmap never shows a gap
  // (summary renumbers to the visible count).
  // Canonical order: weather → [gear] → start → on trail → [journal] → summary.
  var stepVisibleKeys = ['weather', 'start', 'summary'];
  if (gearOn) stepVisibleKeys.splice(stepVisibleKeys.indexOf('start'), 0, 'gear');
  // On Trail is a CORE trip step (user request): it always appears right
  // after Start Trip — the trip goes on trail whether or not the Journal
  // plugin is enabled. Only the Journal (logging) step is plugin-gated.
  stepVisibleKeys.splice(stepVisibleKeys.indexOf('start') + 1, 0, 'ontrail');
  if (journalOn) {
    stepVisibleKeys.splice(stepVisibleKeys.indexOf('ontrail') + 1, 0, 'trail');
  }
  var stepNames = { weather: 'Conditions', gear: 'Gear Pack', start: 'Start Trip', ontrail: 'On Trail', trail: 'Journal', summary: 'Summary' };
  for (var i = 0; i < steps.length; i++) {
    var s = steps[i];
    var rm = canvas.querySelector('.ha-step[data-rm-step="' + s.key + '"]');
    if (rm) {
      // User request: hidden steps when their plugin is disabled — skip
      // all step hydration for them (state line, classes, ✓ pop) so a
      // disabled plugin leaves zero footprint in the roadmap (same for
      // the journal step and the gear step). On Trail is a core step and
      // always stays visible.
      if ((s.key === 'trail' && !journalOn) || (s.key === 'gear' && !gearOn)) {
        rm.style.display = 'none';
        continue;
      }
      // Dynamic numbering (user request): rewrite the pill label with its
      // position among the VISIBLE steps (e.g. 4. Summary with journal off).
      var slEl = rm.querySelector('.ha-sl');
      if (slEl) {
        var visIdx = stepVisibleKeys.indexOf(s.key);
        if (visIdx !== -1) slEl.textContent = (visIdx + 1) + '. ' + (stepNames[s.key] || '');
      }
      if (s.afford) {
        if (rm.setAttribute) rm.setAttribute('title', s.afford);
        if (rm.setAttribute) rm.setAttribute('aria-label', s.afford);
      }
      // The LIVE step's own state line + accessible name, stashed so
      // `atHydrateBreakChip` can state a logged break over them and then put
      // back exactly what this loop wrote (see its comment).
      if (s.key === 'ontrail' && rm.setAttribute) {
        rm.setAttribute('data-rm-state', String(s.state || ''));
        rm.setAttribute('data-rm-afford', String(s.afford || ''));
      }
      var confirmed = !!s.confirmed;
      // 'rm-confirmed' marks steps whose state line carries a confirmed ✓
      // (Verified ✓ / Packed … ✓ / On Trail ✓ / N Entries ✓ / Completed ✓).
      // A step can be .done with a plain text state (gear shows 'Packed')
      // — those keep the plain text line, only real ✓ confirmations pop.
      var cls = (s.cls ? ' ' + s.cls : '') + (confirmed ? ' rm-confirmed' : '');
      rm.className = 'ha-step' + cls;
      // Confirmed gear step (user request): the packed/unpacked counts merge
      // into the chip's ONE state line — e.g. "Packed (1.20kg) ✓ · 3 packed ·
      // 5 left" — so the pill needs a single label, not a separate count
      // sublabel. Unconfirmed keeps its plain Locked / Ready to Pack text.
      if (s.key === 'gear' && gearDone) {
        var cnt = atGearPackCounts();
        atSetBind(canvas, 'rm-step-state-gear',
          s.state + ' \u00b7 ' + cnt.packed + ' packed \u00b7 ' + cnt.unpacked + ' left');
      } else {
        atSetBind(canvas, 'rm-step-state-' + s.key, s.state);
      }
      var chip = rm.querySelector('.ha-ss');
      if (!confirmed) {
        // Clear any leftover pop from an interrupted animation so a later
        // transition replays cleanly (re-adding a present class would not
        // restart the animation).
        if (chip && chip.classList.contains('rm-pop')) chip.classList.remove('rm-pop');
        continue;
      }
      // Pop the ✓ chip only on an in-session transition to confirmed —
      // never on the first hydrate (mount) so existing trips stay still.
      if (atPrevStepConfirmed && !atPrevStepConfirmed[s.key]) {
        if (chip) {
          var reduceMotion = typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (!reduceMotion) {
            chip.classList.add('rm-pop');
            // Two animations share animationend; wait for the trailing
            // glow ring (0.5s) so the 0.35s scale end doesn't cut it short.
            chip.addEventListener('animationend', function (ev) {
              if (ev.animationName === 'ha-rm-glow') this.classList.remove('rm-pop');
            }.bind(chip), { once: true });
          }
        }
      }
    }
  }
  var next = {};
  for (var j = 0; j < steps.length; j++) next[steps[j].key] = !!steps[j].confirmed;
  atPrevStepConfirmed = next;

  // Rail⇄stepper parity (user request): push the step states to the
  // deployed rail so locked/done/active tabs mirror the stepper 1:1.
  // The stepper step key 'start' maps to the rail's 'depart' step.
  if (typeof window !== 'undefined' && typeof window.syncDeployedRailState === 'function') {
    try {
      var stepStates = {};
      for (var s = 0; s < steps.length; s++) {
        var stKey = steps[s].key === 'start' ? 'depart' : steps[s].key;
        stepStates[stKey] = steps[s].cls || '';
      }
      window.syncDeployedRailState(stepStates);
    } catch (_) { /* best-effort — the rail is optional */ }
  }

  // The visual rail highlight keys on aria-selected (Rail.html), which the
  // class push above doesn't set — mirror the CURRENT step so the rail tab
  // lights up on state-machine advances and initial mounts, not just on
  // chip clicks / confirm flows (user request: the 3rd step highlights the
  // rail 'active' tab).
  try {
    var activeStepKey = null;
    for (var as = 0; as < steps.length; as++) {
      var _st = steps[as];
      // Hidden steps (plugin off) must never drive the rail highlight —
      // with the gear step skipped the highlight lands on the VISIBLE
      // current step (start), not the hidden chip's rail tab.
      if ((_st.key === 'gear' && !gearOn) || ((_st.key === 'trail' || _st.key === 'ontrail') && !journalOn)) continue;
      if (_st.cls === 'active') { activeStepKey = _st.key; break; }
    }
    if (activeStepKey) atSyncRailHighlight(activeStepKey);
  } catch (_) {}

  // Handoff UX (doc Task 2): on the FIRST hydrate of a fresh pre-deploy
  // canvas, gently pulse the active step (Weather) once so the user's eye
  // lands on the first checklist action immediately after the CREATE TRIP
  // mode flip. Never on re-hydrates (weather refresh, profile changes) and
  // never on deployed trips. Reduced-motion users skip the animation.
  if (freshCanvas && state === 'pre-deploy') {
    try {
      var reduceMotion = typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduceMotion) {
        var activeStep = canvas.querySelector('.ha-step.active');
        if (activeStep && activeStep.classList &&
            !activeStep.classList.contains('rm-attention')) {
          activeStep.classList.add('rm-attention');
          activeStep.addEventListener('animationend', function (ev) {
            if (ev.animationName === 'ha-step-attention') {
              this.classList.remove('rm-attention');
            }
          }.bind(activeStep), { once: true });
        }
      }
    } catch (_) { /* animation pulse is cosmetic — never break hydrate */ }
  }
  // DEPART step warning: the trail step's chip carries a title tooltip
  // explaining exactly what's missing when weather or gear is not yet
  // confirmed in pre-deploy state (user request), mirroring the deploy
  // button wording. The old #rm-step-start-warn ⚠️ span was removed as a
  // duplicate warning (user request: one warning per step, carried by the
  // chip tooltip + state line). Gear Manager off → the gear step doesn't
  // exist, so an unpacked (never-set) gear flag can't make the depart step
  // look incomplete or list 'Gear list not packed' in the tooltip.
  if (state === 'pre-deploy') {
    var startChip = canvas.querySelector('.ha-step[data-rm-step="start"]');
    var startWarnParts = [];
    var startIncomplete = !wxConfirmed || (gearOn && !gearDone);
    if (!wxConfirmed) startWarnParts.push('Weather forecast not confirmed');
    if (gearOn && !gearDone) startWarnParts.push('Gear list not packed');
    // Chip-level tooltip: when the trail step is flagged, hovering the
    // step itself explains what's missing (overrides the afford title
    // set in the step loop above; the loop re-applies the afford text
    // on the next hydrate once the warning clears).
    if (startChip && startChip.setAttribute) {
      var chipWarnMsg = startIncomplete
        ? '\u26A0\uFE0F Before starting: ' + startWarnParts.join('; ')
        : '';
      if (chipWarnMsg) {
        startChip.setAttribute('title', chipWarnMsg);
        startChip.setAttribute('aria-label', chipWarnMsg);
      }
    }
    // WEATHER step advisory surface: the step-state line itself (⚠️ N
    // Hazards while planning, Reviewed ⚠️ ✓ once confirmed) — the old
    // #rm-step-weather-warn 🚩 chip was removed as a duplicate warning
    // (user request: one warning per step, carried by the state line).
  }
  // Item 19: persist the tapped-step underline across hydrates (the loop
  // above rebuilds rm.className, wiping the .rm-step-tapped class).
  try { atApplyStepperTapHighlight(canvas); } catch (_) {}
}

// ── Production three-phase roadmap hydration ────────────────────────
// The hero shows only the mandatory journey. The legacy six-node renderer
// remains named above for compatibility with older isolated callers, but is
// not used by the production mount.
function atHydrateStepper(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var road = canvas.querySelector('#at-rm-stepper');
  // Keep isolated legacy callers/tests safe while the mounted production
  // template uses only the three-phase roadmap. A real canvas always has
  // #at-rm-stepper; old callers provide only the former node mocks.
  if (!road) {
    var legacyProbe = canvas.querySelector('.ha-step[data-rm-step="start"]') || canvas.querySelector('#rm-step-start');
    if (legacyProbe && typeof atHydrateStepperLegacy === 'function') {
      atHydrateStepperLegacy(canvas);
    }
    return;
  }
  var state = atDeriveTripState();
  var cs = tdTripConfirmState || atLoadConfirmState();
   var activeKey = state === 'complete' ? 'summary' : (state === 'active' ? 'ontrail' : 'weather');
   var redPending = atHazardsNeedAcknowledgement(cs);
  // Zero hazards auto-satisfy the Brief step (no confirm needed), so the
  // milestone reads "Ready to start" and never shows a pending tint/badge.
  var wxSatisfied = atWeatherStepSatisfied(cs);
  var forecastPending = !wxSatisfied;
  var warnCounts = atWeatherWarningCounts();
  var yellowOnly = !redPending && warnCounts.med > 0 && warnCounts.high === 0;
  // Gear-pack caution (user request 2026-09): while the pack is unconfirmed
  // the Brief milestone reads "Review gear pack" (and tints amber below)
  // instead of "Ready to start"; once the pack is confirmed it reverts.
  var gearCaution = atGearPackCautionText();
  var gearPending = !!gearCaution;
  var gearStepActive = state === 'pre-deploy' && gearPending && wxSatisfied && !redPending;
  // User request: with only caution (MED) advisories pending, the Brief
  // step state line names them instead of claiming "Ready to start" (the
  // deploy CTA is the green confirm+start action for that case).
  var cautionLabel = warnCounts.med === 1
    ? _atT('at.roadmap.cautionOne', '1 caution advisory')
    : _atT('at.roadmap.cautionMany', '{n} caution advisories', { n: warnCounts.med || 0 });
  // Wrap node (user request 2026-09): name the finish line. The roadmap's last
  // node is where the trip ENDS, so when the draft carries a destination the
  // node reads "Ends at <place>" instead of the bare "Locked" placeholder — the
  // locked treatment (chip opacity + dimmed node) still carries the state, and
  // the accessible name keeps it too. A real state message outranks it: once the
  // trip is complete this node is the ACTIVE step, and its "Ready to review"
  // call to action keeps the line.
  var summaryState = state === 'complete' ? _atT('at.roadmap.readyToReview', 'Ready to review') : _atT('at.roadmap.locked', 'Locked');
  var summaryDest = '';
  if (state !== 'complete') {
    try {
      var destDraft = atReadTripDraft() || atReadRawTripDraft() || {};
      summaryDest = String(atFormatLocation(destDraft.destinationName || destDraft.destination || '', '') || '').trim();
    } catch (_) { summaryDest = ''; }
  }
  var summaryLine = (state !== 'complete' && summaryDest)
    ? _atT('at.roadmap.endsAt', 'Ends at {name}', { name: summaryDest })
    : summaryState;
  // The step titles name their destination in the app's OWN words, once. They
  // used to say "hazards" here, "Warnings" on the footer button, "advisories" in
  // the hint and "Insights & Warnings" in its aria-label — four words for one
  // destination in one banner, so nothing told the user whether the step, the
  // button and the panel were one thing or three. `at.roadmap.*` carries them.
  // The three roadmap steps ARE the journey band's last three stages, so their
  // NAMES come from the band (TripPrepSteps.stepFor) rather than from English
  // literals typed in here. They used to be literals, untranslated while the
  // band beside them was fully keyed — which is how the two rows came to name
  // the same moment differently ("Depart" here, "On Trail" there) and why ES
  // readers saw an English roadmap. `stageLabel` also carries the i18n key so
  // the node is TRANSLATED, not just English-by-default: the template's static
  // text is only the pre-boot fallback.
  var _bandSteps = (typeof window !== 'undefined' && window.TripPrepSteps
    && typeof window.TripPrepSteps.stepFor === 'function') ? window.TripPrepSteps : null;
  // The TEXT is resolved through `_atT`, the same translator every other string
  // on this card already uses. Stamping data-i18n alone was not enough: the
  // walker had already run before hydration, so writing `def.label` put the
  // English literal back over the translated text and the roadmap stayed
  // English in ES — which is the bug this replaced. Resolving here means the
  // node never holds an untranslated string in the first place.
  var stageLabel = function (key, fallback) {
    var st = _bandSteps && _bandSteps.stepFor(key);
    if (!st) return { label: fallback, i18nKey: '' };
    return { label: _atT(st.i18n, st.label), i18nKey: st.i18n };
  };
  var briefName = stageLabel('brief', 'Brief');
  var ontrailName = stageLabel('ontrail', 'On Trail');
  var wrapName = stageLabel('wrap', 'Wrap');
  var phaseDefs = [
    { key: 'weather', label: briefName.label, i18nKey: briefName.i18nKey, icon: '🌤️', title: _atT('at.roadmap.briefTitle', 'Brief — review the weather advisories'),
      state: state === 'pre-deploy' ? (redPending ? _atT('at.roadmap.reviewAdvisories', 'Review advisories') : (forecastPending ? (yellowOnly ? cautionLabel : _atT('at.roadmap.confirmForecast', 'Confirm forecast')) : (gearStepActive ? _atT('at.roadmap.reviewGear', 'Review gear pack') : _atT('at.roadmap.readyToStart', 'Ready to start')))) : _atT('at.roadmap.briefComplete', 'Brief complete ✓'),
      cls: state === 'pre-deploy' ? 'active' : 'done' },
    { key: 'ontrail', label: ontrailName.label, i18nKey: ontrailName.i18nKey, icon: '🥾', title: _atT('at.roadmap.onTrailTitle', 'On Trail — monitor the live trip and record notes'),
      state: state === 'active' ? _atT('at.roadmap.inProgress', 'In progress') : (state === 'complete' ? _atT('at.roadmap.tripComplete', 'Trip complete ✓') : _atT('at.roadmap.locked', 'Locked')),
      cls: state === 'active' ? 'active' : (state === 'complete' ? 'done' : 'locked') },
    { key: 'summary', label: wrapName.label, i18nKey: wrapName.i18nKey, icon: '🏁', title: _atT('at.roadmap.wrapTitle', 'Wrap — review the trip, journal, and gear audit'),
      state: summaryLine,
      // The visible line may say where the trip ends; the accessible name keeps
      // the real roadmap state (and appends the destination when the two differ).
      stateLabel: summaryState,
      // A long destination ellipsizes in the node at narrow widths, so the full
      // line also rides the hover title.
      stateTip: state !== 'complete' && summaryDest ? summaryLine : '',
      cls: state === 'complete' ? 'active' : 'locked' }
  ];
  // The rails are real layout elements rather than pseudo-elements. This
  // makes their vertical midpoint independent of the label height and keeps
  // track-1/track-2 aligned with the milestone buttons on narrow screens.
  var track1 = typeof road.querySelector === 'function' ? road.querySelector('#track-1') : null;
  var track2 = typeof road.querySelector === 'function' ? road.querySelector('#track-2') : null;
  var tripStarted = state === 'active' || state === 'complete';
  var tripComplete = state === 'complete';
  if (track1 && track1.classList) track1.classList.toggle('lit', tripStarted);
  if (track2 && track2.classList) track2.classList.toggle('lit', tripComplete);
  // Weather-step severity tint (user request): while the forecast is
  // UNCONFIRMED the Brief milestone must mirror the warning severity — red
  // when serious (RED) advisories need review, amber when only yellow (MED)
  // advisories exist. Once the user confirms the forecast the tint clears
  // and the milestone returns to its normal active blue. Same warning
  // source as the deploy CTA (atWeatherWarningCounts), so the node and the
  // footer warning never disagree.
  var wxTint = '';
  if (state === 'pre-deploy' && !wxSatisfied) {
    if (redPending || warnCounts.high > 0) wxTint = 'warn-red';
    else if (warnCounts.med > 0) wxTint = 'warn-amber';
  } else if (state === 'pre-deploy' && gearPending) {
    // Pending gear pack → amber attention tint on the Brief milestone
    // (weather red/amber above outrank it; scenario 1 amber → clears to
    // active blue once the pack is confirmed — the CTA goes green).
    wxTint = 'warn-amber';
  }
  for (var i = 0; i < phaseDefs.length; i++) {
    var def = phaseDefs[i];
    var rm = canvas.querySelector('.ha-step[data-rm-step="' + def.key + '"]');
    if (!rm) continue;
    if (rm.style) rm.style.display = '';
    if (typeof rm.removeAttribute === 'function') rm.removeAttribute('aria-hidden');
    rm.className = 'ha-step ' + def.cls + (def.key === 'weather' && wxTint ? ' ' + wxTint : '');
    rm.setAttribute('title', def.stateTip ? def.title + ' · ' + def.stateTip : def.title);
    // The accessible name always leads with the roadmap STATE; when the visible
    // line shows the destination instead, that is appended — never repeated.
    var ariaState = def.stateLabel || def.state;
    rm.setAttribute('aria-label', def.title + '. ' + ariaState
      + (def.state !== ariaState ? '. ' + def.state : ''));
    rm.setAttribute('aria-disabled', def.key === activeKey ? 'false' : 'true');
    if (def.key === activeKey) rm.setAttribute('aria-current', 'step');
    else if (typeof rm.removeAttribute === 'function') rm.removeAttribute('aria-current');
    var icon = rm.querySelector('.ha-si');
    if (icon) icon.textContent = def.icon;
    var label = rm.querySelector('.ha-sl');
    if (label) {
      label.textContent = def.label;
      // The i18n walker keys off data-i18n, so stamping it HERE is what makes
      // the roadmap translate: the template's static text is the pre-boot
      // fallback, and this hydration would otherwise overwrite a translated one
      // with the English default on every sync.
      if (def.i18nKey && typeof label.setAttribute === 'function') label.setAttribute('data-i18n', def.i18nKey);
      else if (typeof label.removeAttribute === 'function') label.removeAttribute('data-i18n');
    }
    atSetBind(canvas, 'rm-step-state-' + def.key, def.state);
    var chip = rm.querySelector('.ha-ss');
    if (chip && def.cls !== 'active' && chip.classList && chip.classList.contains('rm-pop')) chip.classList.remove('rm-pop');
    if (chip && def.cls === 'done' && atPrevStepConfirmed && !atPrevStepConfirmed[def.key] && typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      chip.classList.add('rm-pop');
    }
    // Weather warning badge on the Brief step chip — hidden once the user
    // confirms the forecast or the trip is past the Brief step.
    var weatherStep = canvas.querySelector('.ha-step[data-rm-step="weather"]');
    var weatherBadge = weatherStep ? weatherStep.querySelector('.rm-weather-badge') : null;
    if (weatherBadge) {
      var showBadge = state === 'pre-deploy' && !wxSatisfied && (warnCounts.high > 0 || warnCounts.med > 0);
      if (showBadge) {
        weatherBadge.hidden = false;
        weatherBadge.className = 'rm-weather-badge ' + (warnCounts.high > 0 && warnCounts.med > 0 ? 'warn-mixed' : (warnCounts.high > 0 ? 'warn-high' : 'warn-caution'));
        var badgeParts = [];
        var splitParts = [];
        if (warnCounts.high > 0) { badgeParts.push('\uD83D\uDEA8 ' + warnCounts.high); splitParts.push(_atT('at.bell.severe', '{n} severe', { n: warnCounts.high })); }
        if (warnCounts.med > 0) { badgeParts.push('\u26A0\uFE0F ' + warnCounts.med); splitParts.push(_atT('at.bell.caution', '{n} caution', { n: warnCounts.med })); }
        var badgeSplit = splitParts.join(_atT('at.bell.and', ' and '));
        weatherBadge.textContent = badgeParts.join(' · ');
        // Red warnings are SEVERE; yellow ones are CAUTION/advice (user
        // request: never call them "medium").
        // Same words as the bell and the hint — and it NAMES the destination,
        // because this badge is the numeric owner and a number with no
        // destination is the least actionable thing in the banner.
        weatherBadge.setAttribute('aria-label', _atT('at.roadmap.badgeLabel',
          '{split} weather advisories on this trip. Review them in Trip Insights & Warnings.', { split: badgeSplit }));
      } else {
        weatherBadge.hidden = true;
        weatherBadge.className = 'rm-weather-badge';
        weatherBadge.textContent = '';
      }
    }
  }
  atPrevStepConfirmed = { weather: state !== 'pre-deploy', ontrail: state === 'complete', summary: false };
  if (typeof window !== 'undefined' && typeof window.syncDeployedRailState === 'function') {
    try { window.syncDeployedRailState({ briefing: phaseDefs[0].cls, active: phaseDefs[1].cls, summary: phaseDefs[2].cls }); } catch (_) {}
  }
  try { atSyncRailHighlight(activeKey); } catch (_) {}
  try { atApplyStepperTapHighlight(canvas); } catch (_) {}
  try { atHydrateWrapHub(canvas); } catch (_) {}
}

// ── Mission stepper: wire rm-step click handlers ────────────────────
// ── Step chrome sync: rail tab highlight + right inspector panel ────
// A stepper-chip click both selects the matching shell-rail tab and opens
// the step's right panel. Programmatic step advances (weather confirm →
// gear, gear confirm → depart) must do the same so the rail + inspector
// never drift from the canonical step machine (user request).
  var AT_STEP_TO_TAB = { weather: 'briefing', gear: 'gear-checklist', start: 'active', ontrail: 'active', trail: 'journal', summary: 'summary' };

// Highlight the rail tab for a step: aria-selected + roving tabindex. The
// visual rail highlight keys on [aria-selected="true"] (Rail.html CSS), which
// syncDeployedRailState's class push does NOT set — so the step machine must
// mirror it explicitly or the tab stays dim (rail-active class alone is
// invisible to the CSS). Shared by atSyncStepChrome (chip/confirm advances)
// and atHydrateStepper (state-machine advances + mounts).
// Item 19: tapped-step highlight. A stepper-chip click sets
// tdStepFocusOverride (the session layout the user is viewing) but gave the
// chip no visual feedback. This marks the tapped chip with .rm-step-tapped
// (a subtle accent underline) so the user can always see which step they
// "are on"; it is distinct from the state machine's strong .active
// "you are here" chip. Re-applied at the end of atHydrateStepper because the
// chip className is rebuilt (wiping extra classes) on every hydrate.
function atApplyStepperTapHighlight(canvas) {
  if (!canvas || !canvas.querySelectorAll) return;
  var chips = canvas.querySelectorAll('.ha-step[data-rm-step]');
  for (var i = 0; i < chips.length; i++) {
    var isTapped = !!tdStepFocusOverride &&
      chips[i].getAttribute('data-rm-step') === tdStepFocusOverride;
    if (chips[i].classList) {
      if (isTapped) chips[i].classList.add('rm-step-tapped');
      else chips[i].classList.remove('rm-step-tapped');
    }
  }
}

function atSyncRailHighlight(step) {
  if (!step) return;
  var railTabId = AT_STEP_TO_TAB[step] || step;
  if (typeof document !== 'undefined') {
    var shellRail = document.getElementById('shell-rail');
    if (shellRail) {
      var railTabs = shellRail.querySelectorAll('.rail-tab[data-tab]');
      for (var t = 0; t < railTabs.length; t++) {
        var isSelected = railTabs[t].getAttribute('data-tab') === railTabId;
        railTabs[t].setAttribute('aria-selected', isSelected ? 'true' : 'false');
        railTabs[t].setAttribute('tabindex', isSelected ? '0' : '-1');
      }
    }
  }
}

function atSyncStepChrome(step) {
  if (!step) return;
  // Auto-highlight the matching rail tab (aria-selected + roving tabindex).
  atSyncRailHighlight(step);
  // Open the step's right panel (identical routing to a chip click).
  try {
    if (step === 'weather') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('briefing');
    } else if (step === 'gear') {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear-checklist');
    } else if (step === 'start' || step === 'ontrail') {
      // Start Trip / On Trail steps: route through globalShowPanel so the
      // DEDICATED at-side-activetrip-panel shows (user request). 'activetrip'
      // is NOT a registered InspectorSlot panel — globalRightInspector.
      // mountPanel would silently no-op, so globalShowPanel (→ atRoutePanel-
      // ToSideInspector → at-side-activetrip-panel) is the canonical path.
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('activetrip');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('activetrip'); } catch (_) {}
      }
      // User request: entering the Trail & Depart step scrolls the
      // workspace back to the top so the hero + stepper are in view (the
      // gear pack may have pulled the canvas down).
      try {
        var trailCanvas = document.getElementById('shell-canvas');
        if (trailCanvas) {
          if (typeof trailCanvas.scrollTo === 'function') trailCanvas.scrollTo({ top: 0, behavior: 'smooth' });
          else trailCanvas.scrollTop = 0;
        }
      } catch (_) {}
    } else if (step === 'trail') {
      // Journal step: same routing principle — 'journal' is an AT side
      // panel (at-side-journal-panel), not a registered InspectorSlot
      // panel, so globalShowPanel is the canonical path. With the journal
      // plugin off the stepper never shows this step (stepVisibleKeys),
      // so this branch is unreachable — keep the guard anyway so a
      // programmatic jump can't open a journal panel that doesn't exist.
      if (atIsPluginEnabled('journal') && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('journal');
      } else if (atIsPluginEnabled('journal') && typeof window.globalRightInspector !== 'undefined' && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('journal'); } catch (_) {}
      }
    } else if (step === 'summary') {
      if (typeof window.globalHandleDebriefStep === 'function') {
        window.globalHandleDebriefStep();
      } else if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('summary');
      }
    }
  } catch (_) {}
}

// ── Stepper back-navigation lock (user request) ───────────────────────
// Once the trip has moved past a prep step, tapping the passed chip must
// NOT re-enter that step's layout — it opens the step's full widget in a
// modal instead (see atOpenLockedStepModal). Only the Conditions
// (weather) and Gear Pack (gear) steps are locked: the Start chip stays
// navigable (completed trips keep it live per the earlier request) and
// forward jumps stay allowed.

// Canonical visible step order — the three mandatory roadmap phases.
function atStepOrderKeys() {
  return ['weather', 'ontrail', 'summary'];
}

// A prep step is back-locked when the CURRENT step sits after it in the
// visible order (e.g. on a live trip, tapping Conditions is locked).
function atIsStepBackLocked(stepKey) {
  var keys = atStepOrderKeys();
  var curIdx = keys.indexOf(atResolveActiveStep());
  var stepIdx = keys.indexOf(stepKey);
  return curIdx !== -1 && stepIdx !== -1 && stepIdx < curIdx;
}

// Locked prep-step tap → full-widget modal:
//   • weather → the full Briefing panel, read-only (no confirm CTA)
//   • gear    → the Gear Pack edit modal (same as the widget's Edit Pack)
// Returns true when a modal opened, false when no surface is available
// (the caller then falls through to the default navigation so the tap
// never dead-ends).
function atOpenLockedStepModal(step) {
  if (step === 'weather') {
    // The locked Briefing route is a read-only detail modal, not the old
    // BriefingPanel body. Reuse the existing full Forecast and Insights
    // widgets so the user gets the same data surfaces as the live workspace,
    // and mount the real Briefing side panel (.at-side-panel at-side-briefing
    // — the same surface the canvas shows) in the right column (user
    // request). The header icon is a real emoji (📋 Briefing) — a raw
    // \\u26C5 escape would render as literal text in the modal header.
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      // Forecast Detail is weather-plugin owned (same gate as the Forecast
      // widget and the hero weather block) — with the plugin off, the
      // locked briefing must NOT render a forecast surface (user request).
      // The Trip Insights section follows the same rule: it is insights-
      // plugin owned, so with that plugin off the section is omitted too
      // (user request: no at-locked-briefing-section when Trip Insights is
      // disabled).
      var wxOn = atIsPluginEnabled('weather');
      var insightsOn = atIsPluginEnabled('insights');
      var body = '<div class="at-locked-briefing-modal" data-at-locked-briefing>' +
        '<div class="at-locked-briefing-main">' +
          (wxOn
            ? '<div class="at-locked-briefing-section" data-at-locked-forecast>' +
              '<div class="at-locked-briefing-title">🌤️ Forecast Detail</div>' +
              '<div data-at-locked-forecast-mount></div>' +
            '</div>'
            : '') +
          (insightsOn
            ? '<div class="at-locked-briefing-section" data-at-locked-insights>' +
              '<div class="at-locked-briefing-title">🛡️ Trip Insights &amp; Warnings</div>' +
              '<div data-at-locked-insights-mount></div>' +
            '</div>'
            : '') +
        '</div>' +
        '<div class="at-side-panel at-side-briefing at-locked-briefing-side">' +
          '<div class="at-side-head">' +
            '<div class="at-side-title"><span class="emoji">📋</span> Briefing</div>' +
          '</div>' +
          '<div class="at-locked-briefing-copy" data-at-locked-briefing-copy></div>' +
        '</div>' +
      '</div>';
      var overlay = null;
      try {
        overlay = window.globalShowSharedModal({
          id: 'at-locked-step-briefing',
          icon: '📋',
          title: 'Briefing details',
          fullscreen: true,
          localMount: true,
          bodyHtml: body
        });
      } catch (_) { return false; }
      try {
        if (overlay && typeof overlay.querySelector === 'function') {
          var forecastHost = wxOn ? overlay.querySelector('[data-at-locked-forecast-mount]') : null;
          var insightsHost = overlay.querySelector('[data-at-locked-insights-mount]');
          if (forecastHost && typeof window.mountForecastFull === 'function') {
            window.mountForecastFull(forecastHost, { readOnly: true });
          }
          if (insightsHost && typeof window.mountInsightsFull === 'function') {
            window.mountInsightsFull(insightsHost, { readOnly: true });
          }
          // Right column = the real Briefing panel (read-only — the trip
          // has already moved past this step).
          var briefHost = overlay.querySelector('[data-at-locked-briefing-copy]');
          if (briefHost && typeof window.BriefingPanel === 'object' &&
              typeof window.BriefingPanel.getContent === 'function') {
            briefHost.innerHTML = window.BriefingPanel.getContent() || '';
            // The briefing's compact Start Conditions card is removed — the
            // full reusable Conditions Preview component (window bridge)
            // mounts into the data-conditions-preview slot marker, the same
            // swap the BriefingPanel.mount() path performs.
            if (typeof window.ConditionsPreview === 'object' &&
                typeof window.ConditionsPreview.mount === 'function') {
              try { window.ConditionsPreview.mount(briefHost, {}); } catch (_) {}
            }
          }
        }
      } catch (_) {}
      return true;
    }
    var br = (typeof window !== 'undefined' && window.BriefingPanel) || null;
    if (br && typeof br.getContent === 'function' &&
        typeof window.globalShowSharedModal === 'function') {
      var body = '<div class="br-panel">' + (br.getContent() || '') + '</div>';
      var overlay = window.globalShowSharedModal({
        id: 'at-locked-step-briefing',
        icon: '\u26C5',
        title: 'Conditions Briefing',
        fullscreen: true,
        localMount: true,
        bodyHtml: body
      });
      // Same swap as above: mount the full Conditions Preview into the slot
      // marker the briefing emits (see the mount() path).
      try {
        if (overlay && typeof overlay.querySelector === 'function' &&
            typeof window.ConditionsPreview === 'object' &&
            typeof window.ConditionsPreview.mount === 'function') {
          var briefPanel = overlay.querySelector('.br-panel');
          if (briefPanel) window.ConditionsPreview.mount(briefPanel, {});
        }
      } catch (_) {}
      return true;
    }
  }
  return false;
}

function atWireStepper(canvas) {
  if (!canvas) return;
  var stepper = canvas.querySelector('#at-rm-stepper');
  if (!stepper || stepper.getAttribute('data-wired-stepper') !== null) return;
  stepper.setAttribute('data-wired-stepper', '');

  // Rail⇄stepper parity (user request): hovering a stepper chip highlights
  // its matching deployed rail tab (and vice versa — the rail mirrors
  // hover back onto the stepper via .rm-hover-mirror). Uses the rail's
  // canonical step→tab map; falls back to a local map when the shell
  // global is unavailable (test sandboxes).
var AT_STEP_TO_TAB = { weather: 'briefing', gear: 'gear-checklist', start: 'active', ontrail: 'active', trail: 'journal', summary: 'summary' };
  function atRailTabIdForStep(stepKey) {
    if (stepKey === 'start') stepKey = 'depart';
    if (typeof window !== 'undefined' && typeof window.deployedRailTabForStep === 'function') {
      return window.deployedRailTabForStep(stepKey);
    }
    return AT_STEP_TO_TAB[stepKey] || null;
  }
  function atMirrorRailStep(stepKey, on) {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    var tabId = atRailTabIdForStep(stepKey);
    if (!tabId) return;
    var railBtn = document.querySelector('#shell-rail .rail-tab[data-tab="' + tabId + '"]');
    if (!railBtn || !railBtn.classList) return;
    if (on) railBtn.classList.add('rail-hover-mirror');
    else railBtn.classList.remove('rail-hover-mirror');
  }
  function atStepKeyOf(el) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    return el.getAttribute('data-rm-step');
  }
  stepper.addEventListener('mouseover', function (ev) {
    var el = ev.target;
    var chip = (typeof el.closest === 'function') ? el.closest('.ha-step[data-rm-step]') : null;
    if (!chip) return;
    atMirrorRailStep(atStepKeyOf(chip), true);
  });
  stepper.addEventListener('mouseout', function (ev) {
    var el = ev.target;
    var chip = (typeof el.closest === 'function') ? el.closest('.ha-step[data-rm-step]') : null;
    if (!chip) return;
    var related = ev.relatedTarget;
    var stillInside = related && typeof related.closest === 'function'
      && related.closest('.ha-step[data-rm-step]') === chip;
    if (!stillInside) atMirrorRailStep(atStepKeyOf(chip), false);
  });

  // Keyboard navigation across stepper chips.
  stepper.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      var chip = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('.ha-step[data-rm-step]') : null;
      if (chip) {
        ev.preventDefault();
        chip.click();
      }
    } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      var current = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('.ha-step[data-rm-step]') : null;
      var chips = Array.prototype.slice.call(stepper.querySelectorAll('.ha-step[data-rm-step]'));
      if (!chips.length) return;
      var idx = chips.indexOf(current);
      if (idx === -1) {
        chips[0].focus();
        return;
      }
      var nextIdx = ev.key === 'ArrowRight' ? (idx + 1) % chips.length : (idx - 1 + chips.length) % chips.length;
      if (chips[nextIdx]) {
        chips[nextIdx].focus();
        chips[nextIdx].click();
        ev.preventDefault();
      }
    }
  });

  // Delegate click on ha-step chip. Each click both opens the correct
  // right panel AND re-lays-out the Focus section for that step (user
  // request): the clicked step becomes the session layout override so the
  // Focus grid shows that step's widgets until the confirm state advances.
  stepper.addEventListener('click', function (ev) {
    var rm = ev.target.closest('.ha-step[data-rm-step]');
    if (!rm) return;
    var step = rm.getAttribute('data-rm-step');
    // Forward-skip lock (user request): the next step is always locked
    // unless the user completes the current step via the hero CTA. Tapping
    // a step AHEAD of the current one is blocked with a toast.
    var stepOrder = atStepOrderKeys();
    var curStep = atResolveActiveStep();
    var curIdx = stepOrder.indexOf(curStep);
    var clickIdx = stepOrder.indexOf(step);
    if (curIdx !== -1 && clickIdx !== -1 && clickIdx > curIdx) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast(
            '\uD83D\uDD12 ' + _atT('at.step.lockedTitle', 'Step locked'),
            _atT('at.step.lockedBody', 'Complete the current step first.'));
        } catch (_) {}
      }
      return;
    }
    // Back-navigation lock (user request): once the trip is past a prep
    // step (Conditions / Gear Pack), tapping the passed chip must NOT
    // navigate back to that step's layout — it opens the step's full
    // widget in a modal instead (briefing modal / gear pack modal).
    if (atIsStepBackLocked(step)) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      try { if (atOpenLockedStepModal(step)) return; } catch (_) {}
      if (typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast(
            '\uD83D\uDD12 ' + _atT('at.step.phaseLockedTitle', 'Phase locked'),
            _atT('at.step.phaseLockedBody', 'The trip only moves forward. Use Gear or Journal tools to review details.'));
        } catch (_) {}
      }
      return;
    }
    try {
      // Session layout override for the clicked step.
      if (step === 'weather' || step === 'gear' || step === 'start' ||
          step === 'ontrail' || step === 'trail' || step === 'summary') {
        tdStepFocusOverride = step;
        try { atApplyStepWidgetLayout(canvas, step); } catch (_) {}
        // Item 19: visually mark the tapped chip so the user knows which
        // step they are viewing (subtle accent underline).
        try { atApplyStepperTapHighlight(canvas); } catch (_) {}
        // Re-sync the deploy row: the weather-confirm CTA appears when the
        // user navigates to the weather step (unconfirmed, pre-deploy) and
        // hides again on any other step. Without this the CTA stays in the
        // state it had at the last hydrate (hidden by its template default).
        try { atHydrateDeployBtn(canvas); } catch (_) {}
      }

      // Auto-highlight the matching rail tab + open the step's right panel
      // (extracted so programmatic advances — weather confirm → gear, gear
      // confirm → depart — stay in sync with a chip click).
      atSyncStepChrome(step);

      // Brief chip = hazard-review affordance (user request): while the
      // trip is pre-deploy and serious hazards still need acknowledging,
      // the Brief chip carries the warn-red "Review hazards" state line —
      // tapping it surfaces the review-hazards dialog (the same one the
      // warn-red hero CTA opens) so the hazard list + Acknowledge action
      // are one tap away from the roadmap. Navigation/panel sync above
      // still runs first so the step chrome never drifts.
      if (step === 'weather' && atHazardsNeedAcknowledgement(tdTripConfirmState || atLoadConfirmState())) {
        try { atReviewHazards(); } catch (_) {}
      }
    } catch (_) {}
  });
}

// ── AT-8: Deploy button — hydrate state + wire click ──────────────
// Button states: pre-deploy (planning) / active (deployed) / complete.
// Reads atDeriveTripState() and syncs label + icon + class list.
// In pre-deploy the button always says START TRIP; if steps are incomplete
// it shows a warning icon and the click handler presents a confirmation
// modal listing the missing steps.
// Deploy warning reasons — ONE source of truth for the START TRIP
// warnings. Used by BOTH the deploy button's ⚠️ tooltip/aria AND the
// confirm dialog globalDeployMission shows (user request: the dialog must
// carry the reason of the warning). Pre-flight checks: weather
// unconfirmed / gear unconfirmed / weather advisories that still need
// acknowledging. Confirming the weather briefing acknowledges its
// advisories — the advisory count only counts while the briefing itself
// is still unconfirmed; once confirmed, the deploy button stops warning
// about weather advisories.
function atDeployWarningReasons() {
  var cs = tdTripConfirmState || atLoadConfirmState();
  var wxConfirmed = !!(cs && cs.weatherConfirmed);
  var reasons = [];
  // Skipped when there are no hazards — no confirmation is owed.
  if (!atWeatherStepSatisfied(cs)) reasons.push('Weather forecast not confirmed');    // Gear is a tool, not a phase gate. Its readiness is surfaced by the
    // Gear widget and hero chip, but it never appears in start reasons.

  // Deprecated pre-deploy trip (user request): the planned start time has
  // already passed — the weather/gear logic was computed for a stale window,
  // so the deploy confirm surfaces it alongside the other reasons.
  if (atPreDeployDeprecated()) {
    reasons.push('Trip start time has passed — weather and gear logic are stale');
  }
  var totalWarn = 0;
  try {
    var advisories = atDeriveAdvisories(atReadTripDraft());
    if (advisories && advisories.length) {
      for (var j = 0; j < advisories.length; j++) {
        if (advisories[j].severity === 'high' || advisories[j].severity === 'med') totalWarn++;
      }
    }
  } catch (_) {}
  if (!wxConfirmed && totalWarn > 0) {
    reasons.push(totalWarn + ' weather warning' + (totalWarn > 1 ? 's' : '') + ' acknowledged');
  }
  return reasons;
}

// Production CTA hydration for the three-phase flow. Gear readiness is
// deliberately surfaced by the existing Gear widget, but never gates Start.
// True while the hero footer still owes a Review Warnings / Review gear pack /
// Review hydration action (the same predicates those three buttons use). The
// current-location band stands down for any of them — user request: do not show
// where-am-I while there is still a review to perform.
function atFooterReviewPending(state, cs) {
  state = state || atDeriveTripState();
  cs = cs || tdTripConfirmState || atLoadConfirmState();
  if (state !== 'pre-deploy') return false;
  if (atGearPackPending(cs)) return true;
  if (atMealPlanPending(cs)) return true;
  var wxConfirmed = !!(cs && cs.weatherConfirmed);
  var redPending = atHazardsNeedAcknowledgement(cs);
  // Optional MED-only advisories → the Review Warnings button.
  if (!wxConfirmed && !redPending) {
    var counts = atWeatherWarningCounts();
    if (counts.high === 0 && counts.med > 0) return true;
  }
  return false;
}

// How many servings this trip's meal plan holds — 0 when the surface has no
// meal store at all.
//
// The count is the STORE's answer, not a second reading of the draft: the same
// `surfaceTripKey` + `getSelection` pair the rail badge and the planner itself
// use, so the footer cannot claim a plan is empty while the panel lists meals
// (and vice versa). Servings, not distinct meals, because "2 of the oats" is a
// planned breakfast — a meal every day is not zero work.
function atMealPlanPickedCount() {
  try {
    if (typeof window === 'undefined') return 0;
    var M = window.MealLibrary;
    if (!M || typeof M.getSelection !== 'function') return 0;
    var draft = null;
    try {
      if (typeof window.tdReadCreatedDraft === 'function') draft = window.tdReadCreatedDraft();
    } catch (_) { draft = null; }
    var key = null;
    try {
      key = (typeof M.surfaceTripKey === 'function') ? M.surfaceTripKey(draft || {}) : null;
    } catch (_) { key = null; }
    if (!key) return 0;
    var sel = M.getSelection(key);
    if (!sel || typeof sel !== 'object') return 0;
    var total = 0;
    for (var id in sel) {
      if (!Object.prototype.hasOwnProperty.call(sel, id)) continue;
      var n = Number(sel[id]);
      if (n > 0) total += n;
    }
    return total;
  } catch (_) { return 0; }
}

// Is the hydration & nutrition pill OWED: plugin on, pre-deploy, and the trip's
// food + water has not been CONFIRMED yet.
//
// Picking meals is not confirming them (user report: "we are not showing the
// review meals pre departure check anymore. can we show it until the user
// confirms the meals?"). The row used to stand down the moment the plan held a
// single serving, so a trip with a full day of meals — the state that most
// needs a last look before departure — was the one state with no nudge at all.
// The confirmation is the same one every other pre-departure read uses:
// `packedComplete`, written by the H&N panel's own CTA on the meals tab
// ("Confirm meals & gear") and by the gear checklist's Confirm — one gesture,
// one flag, so this row and the pack row can never disagree about whether the
// trip is confirmed. Until it is set, an empty plan AND a fully planned one are
// both still owed the press.
//
// No meal store on the surface answers NO. That is not a fallback, it is the
// contract: the pill is a comment about a plan, and a surface that does not
// carry the plan cannot make one (the tests' sandboxes, a stripped shell). The
// alternative — assuming an empty plan — would nudge every such surface with a
// claim it has no data for.
function atMealPlanPending(cs) {
  cs = cs || tdTripConfirmState || atLoadConfirmState();
  try {
    if (!cs || cs.tripState !== 'pre-deploy') return false;
    if (!atIsPluginEnabled('hydrationNutrition')) return false;
    if (typeof window === 'undefined' || !window.MealLibrary
      || typeof window.MealLibrary.getSelection !== 'function') return false;
    // MEALS ARE THEIR OWN CONFIRMATION (user request: "give meals their own
    // confirmation flag so confirming gear doesn't clear the meals review
    // row"). `packedComplete` answers the gear question; reading it here let a
    // press of the gear checklist's Confirm silence the plan's review without
    // the plan ever being looked at.
    //
    // The flag stores the plan SIZE that was confirmed, not a boolean, so the
    // confirmation invalidates itself: adding or dropping a meal, or changing a
    // serving, changes the count and the review re-opens — with no write on any
    // plan-edit path and no second owner of the state. An absent count (a trip
    // confirmed before this field existed, a fresh trip) never equals a count,
    // so those reviews stay owed.
    //
    // The size is the SERVINGS of the picks and nothing else. Shopping's "I
    // have it" ticks live in the store's separate `pantry` map (`setPantryItem`)
    // and a hand-added list line in `extras`, so stocking an ingredient — or
    // owning the whole list — can never re-open a confirmed plan. Only a change
    // to WHAT the trip eats or HOW MUCH does.
    return Number(cs.mealsConfirmedCount) !== atMealPlanPickedCount();
  } catch (_) { return false; }
}

// ONE predicate for "the footer Review hydration & nutrition pill is on
// screen", for the same reason as its gear sibling below: the current-location
// band and the hint row must ask the SAME question, so a second copy of this
// rule cannot drift from the button it describes. The hazard exclusion is
// shared for the row's own reason — an unacknowledged hazard owns this row, and
// a red REVIEW HAZARDS CTA beside an amber "Review hydration" pill is a second,
// competing instruction for something that is not what blocks.
function atFooterMealPlanPillShown(state, cs) {
  try {
    if ((state || atDeriveTripState()) !== 'pre-deploy') return false;
    if (!atMealPlanPending(cs)) return false;
    cs = cs || tdTripConfirmState || atLoadConfirmState();
    if (atHazardsNeedAcknowledgement(cs)) return false;
    return true;
  } catch (_) { return false; }
}

// ONE predicate for "the footer Review gear pack pill is on screen".
//
// It used to be re-derived independently by each consumer — `atHydrateDeployBtn`
// and `atHydrateHeroTools` each recomputed "pre-deploy + a real unconfirmed
// pack" — which is precisely the shape of bug the hero chip was written to
// prevent: its entire reason for standing down is that the pill took its
// place, so the two must be the SAME question, asked once.
//
// Gear is OPTIONAL, so the pack is never a gate on the footer CTA (user
// request, 2026-10). The green START TRIP button (#at-deploy-btn) stays put
// while the pack is unconfirmed, and this pill is the ONE gear nudge on the
// row. The CTA used to be REPURPOSED as a gear-review action
// ("REVIEW GEAR & CONTINUE (n/m)", amber) while the pill stood down beside
// it — which made an optional step look like a requirement and cost the green
// start its place in the row.
//
// The hazard exclusion (user request): a red REVIEW HAZARDS & CONTINUE CTA and
// a hint reading "Serious hazards require review before you can continue" are
// already telling the user what to do. An amber "Review gear pack" pill beside
// them is a second, competing instruction in the same row, and the pack is not
// what is blocking. Nothing is lost by dropping it — the hazard review dialog
// lists the unconfirmed pack as its first row, the CTA's title says "gear pack
// also pending", and the hero Gear tool chip comes BACK for it (this predicate
// is what that chip reads, so the two can never disagree).
function atFooterGearPillShown(state, cs) {
  try {
    if ((state || atDeriveTripState()) !== 'pre-deploy') return false;
    /* THE ROW DOES NOT NEED A PACK TO EXIST YET (user report: "I don't see the
       gear review not confirmed warning, why? can you add it?"). It used to ask
       `atGearPackCautionText()`, which first asks `atGearPackPending()` →
       `atHasRealGearPack()` — a resolvable trip list or rows already in
       `td_gear_checklist`. So on a trip whose closet is empty and whose
       checklist has never been filled the review simply did not exist: the one
       state where "nothing is packed" is most true was the one state that
       stayed silent.

       Its two siblings never asked that question. The meals row appears on an
       EMPTY plan and says "Nothing planned yet"; the warnings row appears on
       whatever hazards exist. A pack that is not confirmed is owed a review
       because it is unconfirmed, not because it is full — and the row's copy
       already has an honest line for the empty case ("Nothing packed yet"),
       plus the panel behind it is where gear gets chosen in the first place.
       So the gate is now what it means: the gear surfaces must exist
       (plugin on), the trip must be pre-deploy, and the pack must not be
       confirmed. The pack CAUTION (`atGearPackPending`) keeps its old, narrower
       question — it feeds the hint and the milestone, where "no gear context,
       stay quiet" is still the right answer. */
    if (!atIsPluginEnabled('gearManager')) return false;
    cs = cs || tdTripConfirmState || atLoadConfirmState();
    if (cs && cs.packedComplete) return false;
    // The hazard review owns the row; the red CTA is the one instruction and
    // the pack is not what blocks. The hero Gear chip returns for the pack in
    // that state (it reads this same predicate).
    if (atHazardsNeedAcknowledgement(cs)) return false;
    return true;
  } catch (_) { return false; }
}

function atHydrateDeployBtn(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var btn = canvas.querySelector('#at-deploy-btn');
  if (!btn || typeof btn.querySelector !== 'function') return;
  var state = atDeriveTripState();
  var cs = tdTripConfirmState || atLoadConfirmState();
  var wxConfirmed = !!(cs && cs.weatherConfirmed);
  // Leaving the complete state (reset/discard, or a fresh trip) re-arms the
  // celebratory morph + timer so a NEW completion celebrates again — the CTA
  // must not stay stuck on RETURN TO DASHBOARD.
  if (state !== 'complete') {
    if (atCompleteCtaMorphed) atCompleteCtaMorphed = false;
    if (atCompleteCtaTimer) {
      try { clearTimeout(atCompleteCtaTimer); } catch (_) {}
      atCompleteCtaTimer = null;
    }
  }
  // The Brief step is auto-satisfied with zero hazards — no confirm CTA,
  // deploy is available immediately (user request: skip the weather step
  // when there is nothing to acknowledge).
  var wxSatisfied = atWeatherStepSatisfied(cs);
  var redPending = atHazardsNeedAcknowledgement(cs);
  // Gear-pack caution (user request 2026-09): with the gearManager plugin on
  // and the pack still unconfirmed the continue CTA turns amber and the Brief
  // milestone tints — the pack is confirmed from the gear-checklist panel
  // (Confirm Gear Packed → globalFinishPacking), which turns everything
  // green. The gear caution is ONLY owed when a real gear pack exists, so
  // gear-less trips/tests are untouched (see atGearPackPending).
  var gearCaution = atGearPackCautionText();
  var gearPending = !!gearCaution;
  var wxCta = canvas.querySelector('#at-confirm-weather-cta');
  var gearCta = canvas.querySelector('#at-confirm-gear-cta');
  var logCta = canvas.querySelector('#at-log-trip-cta');
  var finishCta = canvas.querySelector('#at-finish-trip-cta');
  if (gearCta && gearCta.style) gearCta.style.display = 'none';
  if (logCta && logCta.style) logCta.style.display = 'none';
  // The confirm-weather CTA is about CONDITIONS only (user request 2026-10):
  // gear is optional, so a pending pack never summons it and never stands the
  // green START TRIP button down. The amber "Review gear pack (optional)" pill
  // in the hint row is the gear nudge; the CTA stays the green start.
  var showWxCta = state === 'pre-deploy' && !wxSatisfied;
  if (wxCta && wxCta.style) wxCta.style.display = showWxCta ? '' : 'none';
  if (finishCta && finishCta.style) finishCta.style.display = state === 'active' ? '' : 'none';
  if (btn.style) btn.style.display = ((state === 'pre-deploy' && wxSatisfied) || state === 'complete') ? '' : 'none';
  if (btn.classList && typeof btn.classList.remove === 'function') {
    btn.classList.remove('pre-deploy', 'active', 'complete', 'review', 'ready', 'cyan', 'emerald', 'amber', 'purple');
  }
  var label = btn.querySelector('.deploy-label');
  var icon = btn.querySelector('.deploy-icon');
  if (state === 'complete') {
    btn.classList.add('complete', 'emerald');
    if (label) label.textContent = atCompleteCtaMorphed
      ? _atT('at.cta.returnToDashboardUpper', 'RETURN TO DASHBOARD')
      : _atT('at.cta.expeditionCompleteUpper', 'EXPEDITION COMPLETED ✓');
    if (icon) icon.textContent = atCompleteCtaMorphed ? '🏠' : '✅';
    btn.setAttribute('aria-label', atCompleteCtaMorphed
      ? _atT('at.cta.returnToDashboard', 'Return to Dashboard')
      : _atT('at.cta.expeditionComplete', 'Expedition complete — return to Dashboard'));
    if (!atCompleteCtaMorphed && !atCompleteCtaTimer && canvas.ownerDocument) {
      var morphCanvas = canvas;
      atCompleteCtaTimer = setTimeout(function () {
        atCompleteCtaTimer = null;
        atCompleteCtaMorphed = true;
        try { atHydrateDeployBtn(morphCanvas); } catch (_) {}
      }, 4000);
    }
  } else if (state === 'pre-deploy') {
    btn.classList.add('pre-deploy', 'ready', 'emerald');
    if (label) label.textContent = _atT('at.cta.startTrip', 'START TRIP (DEPART ON TRAIL)');
    if (icon) icon.textContent = '\uD83D\uDE80';
    btn.setAttribute('aria-label', _atT('at.cta.startTripAria', 'Start the trip'));
    btn.setAttribute('title', _atT('at.cta.startTripAria', 'Start the trip'));
  } else {
    btn.classList.add('active', 'emerald');
    if (label) label.textContent = _atT('at.cta.finishTripWrap', 'FINISH TRIP & VIEW WRAP');
    if (icon) icon.textContent = '\uD83C\uDFC1';
    btn.setAttribute('aria-label', _atT('at.cta.finishTripWrapAria', 'Finish trip and view wrap'));
  }
  if (wxCta && typeof wxCta.querySelector === 'function') {
    var counts = atWeatherWarningCounts();
    var wxLabel = wxCta.querySelector('.cta-label');
    var wxIcon = wxCta.querySelector('.cta-ico');
    var yellowOnly = !redPending && counts.med > 0 && counts.high === 0;
    // Generic CTA copy (user request): the wording must not presume the
    // weather/forecast plugin — the gate is the conditions briefing step
    // and the hazard review, which exist regardless of plugins. Gear is
    // optional, so it never appears on this CTA any more (the amber footer
    // pill carries the pack nudge and its progress).
    if (redPending) {
      // Severe hazards always keep the review action on top — the pending
      // pack shows up as the amber gear row inside the review dialog.
      if (wxLabel) wxLabel.textContent = _atT('at.cta.reviewHazards', 'REVIEW HAZARDS & CONTINUE');
      if (wxIcon) wxIcon.textContent = '🚩';
    } else if (yellowOnly) {
      // A MED-only caution is the weather step's own soft confirmation; the
      // one-click CONFIRM & START TRIP is offered.
      if (wxLabel) wxLabel.textContent = _atT('at.cta.confirmAndStart', 'CONFIRM & START TRIP');
      if (wxIcon) wxIcon.textContent = '✅';
    } else {
      if (wxLabel) wxLabel.textContent = counts.high + counts.med > 0
        ? _atT('at.cta.reviewAdvisories', 'REVIEW ADVISORIES & CONTINUE')
        : _atT('at.cta.confirmBriefing', 'CONFIRM & CONTINUE');
      if (wxIcon) wxIcon.textContent = counts.high > 0 ? '🚩' : (counts.med > 0 ? '⚠️' : '✅');
    }
    if (wxCta.classList) {
      wxCta.classList.remove('warn-red', 'warn-amber', 'amber', 'emerald');
      // Only a SHOWN CTA carries a tint: a hidden one (weather step satisfied)
      // must not hold a stale red — an acknowledged HIGH leaves
      // `redPending` false but `counts.high > 0`, and red is reserved for a
      // review that is still OWED (user report: "review the gear is optional so
      // the colour should be amber"). A MED-only caution (yellowOnly) is the
      // soft one-click confirm, so it is emerald like the green start.
      if (showWxCta) {
        if (redPending) wxCta.classList.add('warn-red', 'amber');
        else if (yellowOnly) wxCta.classList.add('emerald');
        else if (counts.high > 0) wxCta.classList.add('warn-red', 'amber');
        else wxCta.classList.add('amber');
      }
    }
    if (typeof wxCta.setAttribute === 'function') {
      var gearNote = gearPending ? (gearCaution.detail + ' ') : '';
      if (redPending) {
        wxCta.setAttribute('aria-label', _atT('at.cta.reviewHazardsAria', 'Review serious hazards and continue'));
        wxCta.setAttribute('title', _atT('at.cta.reviewHazardsTitle', 'Review the serious hazards and explicitly continue in one action') + (gearPending ? _atT('at.cta.gearPendingSuffix', ' — gear pack also pending') : ''));
      } else if (yellowOnly) {
        wxCta.setAttribute('aria-label', _atT('at.cta.confirmBriefingAria', 'Confirm the briefing and continue'));
        wxCta.setAttribute('title', gearNote + _atT('at.cta.confirmBriefingTitle', 'Confirm the conditions briefing and start your trip in one step'));
      } else {
        wxCta.setAttribute('aria-label', _atT('at.cta.confirmAndContinue', 'Confirm and continue'));
        wxCta.setAttribute('title', gearNote + _atT('at.cta.confirmBriefingTitleSimple', 'Confirm the current conditions briefing and continue'));
      }
    }
  }
  var hint = canvas.querySelector('#at-footer-hint') || canvas.querySelector('[data-bind="at-footer-hint"]');
  var hintIcon = canvas.querySelector('[data-bind="at-footer-hint-ico"]');
  var warnCounts = atWeatherWarningCounts();
  // A live trip's footer answers a different question than the pre-departure
  // one. Once the advisories are acknowledged, repeating them is a fact the
  // walker already settled; the useful fact is the window that is happening
  // now or about to, and it carries its own action (the forecast panel).
  // Read per hydrate, so a window that has passed is simply gone next time.
  var liveWx = state === 'active' ? atLiveWeatherWindow() : null;
  var liveWxText = liveWx ? atLiveWeatherHintText(liveWx) : '';
  // Acknowledged-warnings summary (user request): once the hazard gate is
  // satisfied the footer hint carries the acknowledged advisory counts
  // ("Acknowledged 🚩 1 HIGH · ⚠️ 3 MED advisories detected on route")
  // instead of the old "No major concerns" line — the acknowledged warnings
  // stay visible in the hero footer, and tapping the summary re-opens the
  // issues dialog. Same counts as the CTA/tooltips, so they can't disagree.
  var ackParts = [];
  if (warnCounts.high > 0) ackParts.push('🚩 ' + warnCounts.high + ' HIGH');
  if (warnCounts.med > 0) ackParts.push('⚠️ ' + warnCounts.med + ' MED');
  var ackSummary = ackParts.length ? _atT('at.hint.acknowledged', 'Acknowledged {parts} advisories detected on route', { parts: ackParts.join(' · ') }) : '';
  if (hint) {
    // WHICH optional review the hint names when the weather step is otherwise
    // satisfied (scenario 1). The order is the ROWS' own — warnings → meals →
    // gear — because the hint sits directly above that list: it used to name
    // the pack only, so a trip owing both read "No gear packed yet — optional"
    // over a list that led with meals. One row order, two priorities (user
    // report: "as the meal warning shows first, instead of No gear packed yet …
    // shouldn't we mention review your meal and water first?").
    //
    // Each check is raised only while its ROW is on screen (the same predicate
    // the row and the checks chip read), so the hint can never name a review the
    // footer is not offering, and the gear signal is still carried by the amber
    // tints + the gear row while meals own the sentence. With weather warnings
    // still pending the weather message keeps priority (scenario 3).
    var mealsHintActive = !!(wxSatisfied && !redPending
      && typeof atFooterMealPlanPillShown === 'function'
      && atFooterMealPlanPillShown(state, cs));
    var gearHintActive = !!(gearPending && wxSatisfied && !redPending && !mealsHintActive);
    var _mealPicked = mealsHintActive ? atMealPlanPickedCount() : 0;
    var optionalReviewText = mealsHintActive
      ? (_mealPicked > 0
        ? _atT('at.hint.mealsPending', 'Review your meals & water — {n} serving{s} planned, not confirmed.',
            { n: _mealPicked, s: _mealPicked === 1 ? '' : 's' })
        : _atT('at.hint.mealsEmpty', 'Review your meals & water — nothing planned yet.'))
      : (gearHintActive ? (gearCaution.detail + '.') : '');
    var _hHigh = warnCounts.high || 0;
    var _hMed = warnCounts.med || 0;
    var _hSevereT = _atT('at.hint.severe', '{n} severe advisories \u2014 review required before starting.', { n: _hHigh });
    // ONE caution is spelled as one: the plural placeholder printed "1 caution
    // advisories" on every single-MED trip (user report on the footer copy).
    var _hCautionT = _hMed === 1
      ? _atT('at.hint.cautionOne', '1 caution advisory \u2014 you can start now, or review it first.')
      : _atT('at.hint.caution', '{n} caution advisories \u2014 you can start now, or review them first.', { n: _hMed });
    // A LADDER, not one nested ternary: eight conditions in one expression was
    // already the shape where the ordering claim below could not be read, and
    // the meals branch makes the order the point.
    var hintText;
    if (state === 'complete') hintText = _atT('at.hint.complete', 'Review your trip summary, journal, and gear audit.');
    else if (state === 'active') hintText = liveWxText || _atT('at.hint.active', 'Your trip is live. Add notes anytime, then finish when you are done.');
    else if (redPending) hintText = _atT('at.hint.redPending', 'Serious hazards require review before you can continue.');
    else if (optionalReviewText) hintText = optionalReviewText;
    else if (wxSatisfied) hintText = ackSummary || _atT('at.hint.ready', 'No major concerns. Ready to start.');
    else if (_hHigh > 0) hintText = _hSevereT;
    else if (_hMed > 0) hintText = _hCautionT;
    else hintText = _atT('at.hint.reviewConditions', 'Review conditions, then continue.');
    var hintTarget = (typeof hint.querySelector === 'function')
      ? (hint.querySelector('[data-bind="at-footer-hint"]') || hint)
      : hint;
    if (hintTarget) {
      if (state === 'active' && liveWx) {
        // One line, one action: the window itself, tappable into the forecast
        // panel the app already has. It outranks the location pill (a downpour
        // in twenty minutes matters more than which waypoint is next), and it
        // outranks the acknowledged-advisories summary for the same reason the
        // summary is dead weight on trail — that question is answered.
        hintTarget.innerHTML = '<button type="button" class="hint-ack-btn hint-live-btn" id="at-live-wx-hint"></button>';
        var liveBtn = (typeof hint.querySelector === 'function')
          ? hint.querySelector('#at-live-wx-hint')
          : null;
        if (liveBtn) {
          liveBtn.textContent = liveWxText;
          var liveAria = _atT('at.hint.liveWxAria', 'Open the forecast — {what}', { what: liveWxText });
          if (typeof liveBtn.setAttribute === 'function') {
            liveBtn.setAttribute('aria-label', liveAria);
            liveBtn.setAttribute('title', liveAria);
          }
          if (liveBtn.getAttribute && liveBtn.getAttribute('data-hint-wired') !== '1') {
            liveBtn.setAttribute('data-hint-wired', '1');
            liveBtn.addEventListener('click', function (ev) {
              if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
              if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
              // `tool: true` = a tool open, not step navigation: it must not
              // re-point the roadmap at the weather step or bounce through the
              // locked-step modal (the trip is past that step).
              try { atRoutePanelToSideInspector('briefing', { tool: true }); } catch (_) {}
            });
          }
        }
      } else if (state === 'complete') {
        // Completed trips own the footer hint: the celebratory wrap copy
        // wins over any acknowledged-warnings summary (the icon logic below
        // already checks complete first; the text must agree).
        hintTarget.textContent = hintText;
      } else if (state !== 'active' && wxConfirmed && !redPending && ackSummary && !gearHintActive) {
        // Pre-departure only: on trail the acknowledgement is a settled
        // question, so a live trip shows its guidance (or its weather window
        // above) instead of re-stating advisories the walker already accepted.
        // Acknowledged-warnings state (user request): the footer hint
        // carries the acknowledged advisory summary instead of the old
        // "No major concerns" line, and tapping the summary re-opens the
        // issues dialog — same behavior the hero ack bar had. Real <button>
        // = keyboard access for free.
        hintTarget.innerHTML = '<button type="button" class="hint-ack-btn" id="at-hint-open-issues" aria-label="View the acknowledged warnings">' + ackSummary + '</button>';
        var issuesBtn = (typeof hint.querySelector === 'function')
          ? hint.querySelector('#at-hint-open-issues')
          : null;
        if (issuesBtn && issuesBtn.getAttribute('data-hint-wired') !== '1') {
          issuesBtn.setAttribute('data-hint-wired', '1');
          issuesBtn.addEventListener('click', function (ev) {
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            try { atReviewHazards(); } catch (_) {}
          });
        }
      } else {
        // Every other state (including a live trip) is plain text. The live
        // hint used to splice an "Add notes" <button> into the sentence with
        // String.replace(label); that only ever matched when the translated
        // sentence happened to contain the translated label verbatim (the
        // Spanish copy does not), and the row hides .hint-txt whenever the
        // current-location pill owns the slot — so the affordance was either
        // absent or unreachable. The footer keeps the guidance text; the
        // journal stays reachable from the hero tool cluster.
        hintTarget.textContent = hintText;
      }
    }
    // The location pill shares this row (user request 2026-09). Exactly one
    // message owns the slot, so the two mode classes are exclusive:
    //   has-current-loc  → the pill has a live pointer and the slot is plain
    //                      guidance → the icon + text step aside for it.
    //   has-safety-copy  → the slot carries the blocking hazard gate or the
    //                      acknowledged-advisories summary → the guidance stays
    //                      and the pill stands down (CSS hides it, not JS).
    // They are exclusive because of width: at roughly 700px of hero — a laptop
    // viewport minus the rail and inspector — the guidance text is already
    // ellipsizing today, and a second shrinking item collapses it to nothing.
    // The band's own availability is owned by atHydrateCurrentLoc (which
    // also stands it down while a review is pending); this reads it and
    // force-hides if a Review Warnings / Review gear pack action is on screen
    // — user request: while those still need attention, do not show where-am-I.
    var hintRow = canvas.querySelector('#at-footer-hint');
    if (hintRow && hintRow.classList && typeof hintRow.classList.toggle === 'function') {
      var locBandEl = canvas.querySelector('#at-hero-current-loc');
      var showWarnNow = state === 'pre-deploy' && !wxConfirmed && !redPending
        && warnCounts.high === 0 && warnCounts.med > 0;
      // The band's rule is its OWN and it is not the pill's: the band stands
      // down while ANY review is still owed, which is atFooterReviewPending —
      // the same predicate the hero markup documents. Copying the pill's rule
      // here would be wrong in the new hazard case (the pill stands down for an
      // unacknowledged hazard while the gear review is STILL owed, and a live
      // pointer must not take the slot), and copying the OLD pill rule would be
      // wrong the other way, hiding the band for a pill that is not on screen.
      var showGearNow = atFooterReviewPending(state, cs);
      if ((showWarnNow || showGearNow) && locBandEl) {
        locBandEl.hidden = true;
        if (typeof atReleaseFooterHintSlot === 'function') atReleaseFooterHintSlot(canvas);
      }
      var bandLive = !!(locBandEl && locBandEl.hidden === false && !showWarnNow && !showGearNow);
      var slotIsGuidanceOnly = !redPending && !showWarnNow && !showGearNow
        && !(state === 'active' && liveWx)
        && !(state !== 'active' && wxConfirmed && ackSummary && !gearHintActive);
      hintRow.classList.toggle('has-current-loc', bandLive && slotIsGuidanceOnly);
      hintRow.classList.toggle('has-safety-copy', bandLive && !slotIsGuidanceOnly);
    }
  }
  if (hintIcon) hintIcon.textContent = state === 'complete' ? '🏆' : (redPending ? '🚩' : (gearHintActive ? '🎒' : ((state === 'active' && liveWx) ? (liveWx.kind === 'rain' ? '🌧️' : '💨') : ((state !== 'active' && wxConfirmed && ackSummary) ? '✅' : '👉'))));
  var warnBtn = canvas.querySelector('#at-footer-warn-btn');
  var showWarn = state === 'pre-deploy' && !wxConfirmed && !redPending && warnCounts.high === 0 && warnCounts.med > 0;
  if (warnBtn) {
    if (warnBtn.style) warnBtn.style.display = showWarn ? '' : 'none';
    if (showWarn) {
      if (typeof warnBtn.removeAttribute === 'function') warnBtn.removeAttribute('hidden');
      if (warnBtn.classList && typeof warnBtn.classList.add === 'function') {
        warnBtn.classList.add('warn-amber');
      }
      // LABEL = the subject and its count; SECOND LINE = the state (user
      // request: "remove duplicated info"). "(optional)" is not repeated here —
      // the list's caption and the chip's accessible name say it once.
      var warnCount = warnCounts.med;
      var _wS = warnCount !== 1 ? 's' : '';
      var warnLabel = (typeof warnBtn.querySelector === 'function' ? warnBtn.querySelector('.warn-btn-label') : null) || warnBtn;
      if (typeof warnLabel.textContent !== 'undefined') {
        warnLabel.textContent = _atT('at.footer.warnRowLabel', '{n} warning{s}', { n: warnCount, s: _wS });
      }
      // The first advisory's OWN title, so the row says what the forecast flags
      // instead of asking the user to go find out.
      var warnTitles = [];
      try { warnTitles = atWeatherWarningTitles() || []; } catch (_) { warnTitles = []; }
      var warnSubText = warnTitles.length
        ? String(warnTitles[0]) + (warnTitles.length > 1 ? ' +' + (warnTitles.length - 1) : '')
        : _atT('at.footer.checkWarnSub', 'See what the forecast flags on this route');
      var warnSub = (typeof warnBtn.querySelector === 'function')
        ? warnBtn.querySelector('.predep-checks-row-sub')
        : null;
      if (warnSub && typeof warnSub.textContent !== 'undefined') warnSub.textContent = warnSubText;
      if (typeof warnBtn.setAttribute === 'function') {
        var warnAria = _atT('at.footer.warnAriaOpen', 'Review {n} warning{s}', { n: warnCount, s: _wS }) +
          ' \u2014 ' + warnSubText;
        warnBtn.setAttribute('aria-label', warnAria);
        warnBtn.setAttribute('title', warnAria);
      }
    } else if (typeof warnBtn.setAttribute === 'function') {
      warnBtn.setAttribute('hidden', '');
      if (warnBtn.classList && typeof warnBtn.classList.remove === 'function') {
        warnBtn.classList.remove('warn-amber');
      }
    }
  }
  // Gear-pack review button (user request): the footer hint carries an
  // amber pill while the pack is pending — tapping opens the gear-checklist
  // full panel where the pack gets packed + confirmed. Same chrome family
  // as the weather Review Warnings pill (hint-warn-btn warn-amber).
  //
  // It is the ONE gear nudge on the row (gear is optional, so the CTA stays the
  // green START TRIP button), and it stands down only while serious hazards are
  // unacknowledged — the red CTA is the one instruction there, and the pack is
  // not what blocks; the hero Gear chip returns for the pack in that state. See
  // atFooterGearPillShown for the full rule. `gearCaution` still feeds the
  // hint, the pill's own label/aria/title, and the weather CTA's "gear also
  // pending" note.
  var gearBtn = canvas.querySelector('#at-footer-gear-btn');
  var showGearBtn = atFooterGearPillShown(state, cs);
  if (gearBtn) {
    if (gearBtn.style) gearBtn.style.display = showGearBtn ? '' : 'none';
    if (showGearBtn) {
      if (typeof gearBtn.removeAttribute === 'function') gearBtn.removeAttribute('hidden');
      // Same shape as its two siblings: the label is the SUBJECT (the progress
      // it used to carry moved to the second line, where it has room and does
      // not make the three labels different lengths), and the second line is
      // the state. "(optional)" is stated once in the list's caption.
      var gearLabel = (typeof gearBtn.querySelector === 'function' ? gearBtn.querySelector('.gear-btn-label') : null) || gearBtn;
      if (typeof gearLabel.textContent !== 'undefined') {
        gearLabel.textContent = _atT('at.footer.gearRowLabel', 'Gear pack');
      }
      /* `gearCaution` is only owed when a REAL pack exists (see
         atGearPackPending), while the ROW is shown for any unconfirmed pack —
         including the empty one. So the copy falls back to the empty reading
         rather than reaching into a null: the row must be able to say
         "Nothing packed yet" precisely because that is the case it is for. */
      var gc = gearCaution || { packed: 0, total: 0 };
      var gearSubText = gc.packed === 0
        ? _atT('at.footer.checkGearSubNone', 'Nothing packed yet')
        : _atT('at.footer.checkGearSubState', '{p} of {t} packed \u2014 not confirmed',
            { p: gc.packed, t: gc.total });
      var gearSub = (typeof gearBtn.querySelector === 'function')
        ? gearBtn.querySelector('.predep-checks-row-sub')
        : null;
      if (gearSub && typeof gearSub.textContent !== 'undefined') gearSub.textContent = gearSubText;
      if (typeof gearBtn.setAttribute === 'function') {
        var gearAria = _atT('at.footer.gearAriaOpen', 'Open the gear checklist') + ' \u2014 ' + gearSubText;
        gearBtn.setAttribute('aria-label', gearAria);
        gearBtn.setAttribute('title', gearAria);
      }
    } else if (typeof gearBtn.setAttribute === 'function') {
      gearBtn.setAttribute('hidden', '');
    }
  }
  // Hydration & nutrition review button (user request): the third optional
  // pill, between the weather and gear nudges. Same chrome family, same
  // stand-down rule (see atFooterMealPlanPillShown) — it is a nudge, not a
  // gate: the green START stays up and nothing waits on the plan.
  var mealBtn = canvas.querySelector('#at-footer-hydration-btn');
  var showMealBtn = atFooterMealPlanPillShown(state, cs);
  if (mealBtn) {
    if (mealBtn.style) mealBtn.style.display = showMealBtn ? '' : 'none';
    if (showMealBtn) {
      if (typeof mealBtn.removeAttribute === 'function') mealBtn.removeAttribute('hidden');
      var mealLabel = (typeof mealBtn.querySelector === 'function' ? mealBtn.querySelector('.hydration-btn-label') : null) || mealBtn;
      if (typeof mealLabel.textContent !== 'undefined') {
        mealLabel.textContent = _atT('at.footer.mealsRowLabel', 'Meals & water');
      }
      // The plan's STATE, not a fixed sentence: the row is owed on an empty plan
      // AND on a planned one now (picks are not a confirmation), so "Nothing
      // planned yet" would be a lie over a full day of meals. Written here
      // rather than bound with data-i18n for that reason — the same choice the
      // label above makes, and the dict keys keep both halves translated.
      var mealPicked = atMealPlanPickedCount();
      var mealSubText = mealPicked > 0
        ? _atT('at.footer.checkMealsSubServed', '{n} serving{s} planned \u2014 not confirmed',
            { n: mealPicked, s: mealPicked === 1 ? '' : 's' })
        : _atT('at.footer.checkMealsSub', 'Nothing planned yet');
      var mealSub = (typeof mealBtn.querySelector === 'function')
        ? mealBtn.querySelector('.predep-checks-row-sub')
        : null;
      if (mealSub && typeof mealSub.textContent !== 'undefined') {
        mealSub.textContent = mealSubText;
      }
      if (typeof mealBtn.setAttribute === 'function') {
        // The visible label names the subject; aria + title add the state, the
        // same shape its two siblings use. No "optional" appendix: that claim
        // belongs to the list (caption + chip name), not to each row.
        var mealAria = _atT('at.footer.hydrationAriaOpen', 'Open hydration & nutrition') + ' \u2014 ' + mealSubText;
        mealBtn.setAttribute('aria-label', mealAria);
        mealBtn.setAttribute('title', mealAria);
      }
    } else if (typeof mealBtn.setAttribute === 'function') {
      mealBtn.setAttribute('hidden', '');
    }
  }
  // Pre-departure checks cluster (user request): the chip that now stands in
  // for those three pills. Its visibility is DERIVED from the three rules
  // above — `showWarn`, `atFooterGearPillShown`, `atFooterMealPlanPillShown` —
  // and deliberately not from `atFooterReviewPending`: that predicate answers
  // "is any optional still owed", which is exactly when the chip must be ON
  // screen, so standing down on it would hide the cluster whenever it had
  // something to say. The hazard case needs no branch here either: all three
  // pills already stand down for an unacknowledged hazard, so the count — and
  // with it the chip — falls to zero on its own.
  var openChecks = (showWarn ? 1 : 0) + (showGearBtn ? 1 : 0) + (showMealBtn ? 1 : 0);
  // The NAMES of what is owed, in the list's own order (warnings → meals →
  // gear). Not a fourth rule: each name is emitted by the predicate that owns
  // its row, so the chip can never name a review the list does not hold.
  var owedNames = [];
  if (showWarn) owedNames.push(_atT('at.footer.checkWarnName', 'Warnings'));
  if (showMealBtn) owedNames.push(_atT('at.footer.checkMealsName', 'Meals'));
  if (showGearBtn) owedNames.push(_atT('at.footer.checkGearName', 'Gear pack'));
  var owedWhat = owedNames.join(' \u00B7 ');
  var checksChip = canvas.querySelector('#at-predep-checks-chip');
  if (checksChip) {
    var showChecks = state === 'pre-deploy' && openChecks > 0;
    if (checksChip.style) checksChip.style.display = showChecks ? '' : 'none';
    var checksWhat = (typeof checksChip.querySelector === 'function')
      ? checksChip.querySelector('[data-bind="at-predep-checks-what"]')
      : null;
    if (checksWhat && typeof checksWhat.textContent !== 'undefined') {
      checksWhat.textContent = showChecks ? owedWhat : '';
    }
    if (showChecks) {
      if (typeof checksChip.removeAttribute === 'function') checksChip.removeAttribute('hidden');
      var checksStatus = (typeof checksChip.querySelector === 'function')
        ? checksChip.querySelector('[data-bind="at-predep-checks-status"]')
        : null;
      if (checksStatus && typeof checksStatus.textContent !== 'undefined') {
        checksStatus.textContent = openChecks === 1
          ? _atT('at.footer.checksOpenOne', '{n} open', { n: 1 })
          : _atT('at.footer.checksOpen', '{n} open', { n: openChecks });
      }
      if (typeof checksChip.setAttribute === 'function') {
        // The count AND the names: an icon-only chip (≤900px) still announces
        // which reviews are open, so nothing is hidden behind the press.
        checksChip.setAttribute('aria-label', owedWhat
          ? _atT('at.footer.checksAriaNamed',
              'Pre-departure checks \u2014 {n} optional reviews open: {what}',
              { n: openChecks, what: owedWhat })
          : _atT('at.footer.checksAriaOpen',
              'Pre-departure checks \u2014 {n} optional reviews open', { n: openChecks }));
      }
      // First reveal of this mount: apply the persisted expansion (an absent
      // record opens the list). Later repaints leave the user's own toggle be.
      if (!atPredepChecksShown) atPredepChecksSetOpen(canvas, atPredepChecksPrefOpen(), false);
    } else {
      if (typeof checksChip.setAttribute === 'function') checksChip.setAttribute('hidden', '');
      // Nothing is owed: the list must not stay open over an empty footer. The
      // preference is NOT rewritten — this is the state, not the user's choice.
      atPredepChecksSetOpen(canvas, false, false);
    }
    atPredepChecksShown = showChecks;
  }
}

function atHasJournalEntry() {
  try { return atJournalEntryCount() > 0; } catch (_) { return false; }
}

// Finish the ACTIVE trip — shared by the deploy button's FINISH TRIP state
// and the trail-done FINISH TRIP CTA (under the Journal chip). Confirms
// through the shared modal, then archives via globalFinishMission and
// routes to the summary/debrief.
function atCompleteTrip(canvas) {
  // Journal is a tool, not a gate — finishing without notes completes
  // directly (the Wrap hub's journal card offers the note afterward).
  var _completeTrip = function () {
    if (typeof window.globalFinishMission === 'function') {
      try { window.globalFinishMission(); } catch (_) {}
    }
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('summary');
      if (typeof window.globalHandleDebriefStep === 'function') window.globalHandleDebriefStep();
      if (typeof atApplyStepWidgetLayout === 'function') atApplyStepWidgetLayout(canvas, 'summary');
    } catch (_) {}
  };
  // Finish-preview confirmation (user request): before completing the trip
  // the SHARED full-modal preview (atShowFinishPreview) shows the trip
  // summary exactly as it will be recorded — Cancel or Complete. Falls back
  // to the legacy compact confirm when no real DOM / preview is available
  // (tests, headless) so no finish path can silently skip confirmation.
  try {
    if (atShowFinishPreview({ onFinish: _completeTrip })) return;
  } catch (_) { /* fall through to the compact confirm below */ }
  if (atShowConfirmDialog({
    title: 'Complete Trip',
    message: 'Mark this trip as complete? You can review your trip log afterward.',
    confirmLabel: 'Complete',
    type: 'primary',
    onConfirm: function () { _completeTrip(); }
  })) {
    return;
  }
  _completeTrip();
}

// ── Shared finish-trip preview modal (user request) ─────────────────────────
// ONE finish confirmation for every surface that ends a trip: the Active Trip
// canvas FINISH TRIP + trail-done FINISH TRIP CTA (atCompleteTrip), the
// Journal "Complete Trip" action, and the dashboard dialer's Finish Trip
// (atCompleteActiveTrip). Before completing, the modal previews the FULL trip
// summary — composed by atComposeArchiveEntry (the SAME builder the finish
// archive persists), rendered read-only through window.mountJournalFull (the
// SAME Trip Details surface Trip History shows for a finished trip). Cancel
// closes; Complete runs opts.onFinish (the caller's existing finish steps,
// which end in globalFinishMission).
function atFinishEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Live composition of the entry the finish archive WILL write — same builder,
// same live sources (draft + lastApiResult + live journal + quick notes).
function atComposeFinishEntry() {
  var result = null;
  try {
    if (typeof window !== 'undefined' && window.lastApiResult) result = window.lastApiResult;
  } catch (_) {}
  return atComposeArchiveEntry(atReadRawTripDraft(), result);
}

// Canonical trip-chip row (TripSummaryChips.buildChipList — the SAME list the
// hero + Trip Details chips render) so even the no-journal fallback preview
// presents the trip through the shared chip vocabulary.
function atFinishChipRowHtml(entry) {
  try {
    if (typeof window === 'undefined' || !window.TripSummaryChips ||
        typeof window.TripSummaryChips.buildChipList !== 'function') return '';
    var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : entry;
    var values = {
      location: entry.locationName || entry.origin || mp.origin || mp.cityInput,
      activity: entry.activity || mp.activity,
      customActivityName: entry.customActivityName || mp.customActivityName,
      crew: entry.crew || mp.crew,
      startDate: entry.startDate || mp.startDate,
      durationDays: (typeof entry.durationDays === 'number') ? entry.durationDays : mp.durationDays,
      durationType: true
    };
    var list = window.TripSummaryChips.buildChipList(values);
    if (!list.length) return '';
    var s = '<div class="at-fp-chips">';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      s += '<span class="trip-chip"><span class="trip-chip-ico" aria-hidden="true">' +
        (c.iconHtml || atFinishEsc(c.icon)) + '</span>' +
        '<span class="trip-chip-txt">' + atFinishEsc(c.label) + '</span></span>';
    }
    s += '</div>';
    return s;
  } catch (_) { return ''; }
}

// Compact fallback (used only when window.mountJournalFull isn't loaded yet)
// — lists the trip facts the archive entry carries, so the preview never
// blocks on module load order.
function atFinishCompactHtml(entry) {
  var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : entry;
  function numOr(v, suffix) {
    if (typeof v !== 'number' || !isFinite(v) || v <= 0) return '';
    return (Math.round(v * 100) / 100) + (suffix || '');
  }
  var rows = '';
  function row(icon, label, value) {
    if (value == null || value === '') return;
    rows += '<div class="at-fp-row"><span aria-hidden="true">' + icon + '</span>' +
      '<span class="at-fp-row-k">' + atFinishEsc(label) + '</span>' +
      '<span class="at-fp-row-v">' + atFinishEsc(value) + '</span></div>';
  }
  var title = entry.title || entry.name || entry.activity || mp.activity || 'Trip';
  row('🏷️', 'Trip', title);
  var dist = numOr(entry.distance, ' km');
  var asc = numOr(entry.ascent, ' m');
  var days = numOr(entry.durationDays, ' d');
  row('📏', 'Distance', dist);
  row('⛰️', 'Ascent', asc);
  row('📅', 'Duration', days);
  try {
    var dayCount = 0, momentCount = 0;
    if (entry.days && typeof entry.days === 'object') {
      var dks = Object.keys(entry.days);
      dayCount = dks.length;
      for (var di = 0; di < dks.length; di++) {
        var dd = entry.days[dks[di]];
        if (dd && Array.isArray(dd.moments)) momentCount += dd.moments.length;
      }
    }
    row('📓', 'Journal days', dayCount > 0 ? String(dayCount) : '');
    row('📸', 'Moments', momentCount > 0 ? String(momentCount) : '');
  } catch (_) {}
  if (Array.isArray(entry.quickNotes) && entry.quickNotes.length) {
    row('📝', 'Notes', entry.quickNotes.length + ' recorded');
  }
  if (!rows) rows = '<div class="at-fp-fallback">' + atFinishEsc(_atT('at.finish.noDetails', 'No trip details to review yet.')) + '</div>';
  return '<div class="at-fp-fallback">' + rows + '</div>';
}

// Mount the canonical Trip Details content (read-only, same mount the
// post-finish "Trip Details" surface uses) into the preview host.
function atTryMountFinishSummary(host, entry) {
  try {
    if (typeof window === 'undefined' || typeof window.mountJournalFull !== 'function') return false;
    host.innerHTML = '';
    window.mountJournalFull(host, {
      mode: 'summary',
      readOnly: true,
      summary: true,
      trip: entry,
      tab: 'briefing'
    });
    var txt = (host.textContent != null) ? String(host.textContent).trim() : '';
    if (!txt.length) { host.innerHTML = ''; return false; }
    return true;
  } catch (_) {
    try { host.innerHTML = ''; } catch (_2) {}
    return false;
  }
}

// Modal chrome CSS is canonical in src/views/ActiveTripView.html
// (.at-fp-* selectors) — no runtime style injection needed here.

// Default post-finish routing for surfaces without their own canvas steps
// (dashboard dialer): same destination as the canvas finish — archive + wrap.
function atDefaultFinishMission() {
  if (typeof window.globalFinishMission === 'function') {
    try { window.globalFinishMission(); } catch (_) {}
  }
  if (typeof window.globalHandleDebriefStep === 'function') {
    try { window.globalHandleDebriefStep(); } catch (_) {}
  }
  if (typeof window.globalShowPanel === 'function') {
    try { window.globalShowPanel('summary'); } catch (_) {}
  }
}

// Shared finish-confirm opener. Returns true when the preview modal opened;
// false when no preview is possible (headless / no real DOM / empty trip) so
// callers keep their legacy compact-confirm fallback.
function atShowFinishPreview(opts) {
  opts = opts || {};
  // Real-DOM guard: the modal needs createElement + a body. An explicit
  // opts.doc (tests, embedded docs) counts as the DOM when the ambient
  // document is unavailable.
  var hasDom = (opts.doc && typeof opts.doc.createElement === 'function' && opts.doc.body)
    || (typeof document !== 'undefined' && typeof document.createElement === 'function');
  if (!hasDom) return false;
  var onFinish = (typeof opts.onFinish === 'function') ? opts.onFinish : null;
  if (!onFinish) return false;
  var entry = atComposeFinishEntry();
  if (!entry) return false;
  var doc = (opts.doc && typeof opts.doc.createElement === 'function') ? opts.doc : document;
  if (!doc.body || typeof doc.body.appendChild !== 'function') return false;
  var prevFocus = null;
  try {
    if (doc.activeElement && typeof doc.activeElement === 'object' &&
        typeof doc.activeElement.focus === 'function') prevFocus = doc.activeElement;
  } catch (_) {}
  var overlay = null;
  var card = null;
  try {
    overlay = doc.createElement('div');
    card = doc.createElement('div');
  } catch (_) { return false; }
  overlay.className = 'at-fp-overlay';
  card.className = 'at-fp-card';
  card.setAttribute('role', 'alertdialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'at-fp-title');
  var chipsHtml = atFinishChipRowHtml(entry);
  card.innerHTML =
    '<div class="at-fp-head"><span class="at-fp-head-ico" aria-hidden="true">🏁</span>' +
    '<div class="at-fp-head-t"><h3 id="at-fp-title">' + atFinishEsc(_atT('at.finish.title', 'Finish this trip?')) + '</h3>' +
    '<p id="at-fp-sub">' + atFinishEsc(_atT('at.finish.sub', 'Review the trip summary below — this is how your finished trip will be recorded.')) + '</p></div></div>' +
    '<div class="at-fp-body">' + chipsHtml + '<div class="at-fp-host" id="at-fp-host"></div></div>' +
    '<div class="at-fp-foot">' +
    '<button type="button" class="at-fp-btn at-fp-cancel" id="at-fp-cancel">' + atFinishEsc(_atT('at.finish.cancel', 'Cancel')) + '</button>' +
    '<button type="button" class="at-fp-btn at-fp-finish" id="at-fp-confirm">' + atFinishEsc(_atT('at.finish.confirm', 'Complete Trip')) + '</button>' +
    '</div>';
  // Append the card BEFORE resolving #at-fp-host (bug fix): the host lives
  // inside the card's innerHTML, so a lookup on the still-empty overlay (or
  // doc.getElementById on the not-yet-attached card) returns null in a real
  // browser and the preview silently fell back to the legacy compact confirm.
  overlay.appendChild(card);
  var host = null;
  try {
    if (typeof card.querySelector === 'function') host = card.querySelector('#at-fp-host');
    if (!host && typeof overlay.querySelector === 'function') host = overlay.querySelector('#at-fp-host');
    if (!host && typeof doc.getElementById === 'function') host = doc.getElementById('at-fp-host');
  } catch (_) {}
  if (!host) {
    try { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); else if (typeof overlay.remove === 'function') overlay.remove(); } catch (_) {}
    return false;
  }
  doc.body.appendChild(overlay);
  var mounted = atTryMountFinishSummary(host, entry);
  if (!mounted) host.innerHTML = atFinishCompactHtml(entry);
  var cancelBtn = null;
  var confirmBtn = null;
  try {
    if (typeof overlay.querySelector === 'function') {
      cancelBtn = overlay.querySelector('#at-fp-cancel');
      confirmBtn = overlay.querySelector('#at-fp-confirm');
    }
  } catch (_) {}
  var fired = false;
  var cleanup = function () {
    if (fired) return;
    fired = true;
    try {
      if (typeof doc.removeEventListener === 'function') doc.removeEventListener('keydown', onKey);
    } catch (_) {}
    try {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      else if (typeof overlay.remove === 'function') overlay.remove();
    } catch (_) {}
    try {
      if (prevFocus && prevFocus !== doc.body) prevFocus.focus({ preventScroll: true });
    } catch (_) {}
  };
  var onKey = function (e) {
    if (e && (e.key === 'Escape' || e.keyCode === 27)) { e.preventDefault(); cleanup(); }
  };
  if (cancelBtn && typeof cancelBtn.addEventListener === 'function') {
    cancelBtn.addEventListener('click', cleanup);
  }
  if (confirmBtn && typeof confirmBtn.addEventListener === 'function') {
    confirmBtn.addEventListener('click', function () {
      cleanup();
      if (onFinish) { try { onFinish(); } catch (_) { /* finish is best-effort */ } }
    });
  }
  if (typeof overlay.addEventListener === 'function') {
    overlay.addEventListener('click', function (e) { if (e && e.target === overlay) cleanup(); });
    overlay.addEventListener('keydown', onKey);
  }
  try {
    if (typeof doc.addEventListener === 'function') doc.addEventListener('keydown', onKey);
  } catch (_) {}
  if (confirmBtn && typeof confirmBtn.focus === 'function') {
    setTimeout(function () { try { confirmBtn.focus({ preventScroll: true }); } catch (_) {} }, 0);
  }
  return true;
}

// Dashboard dialer Finish Trip seam (window.atCompleteActiveTrip): opens the
// SAME finish preview; when no preview is possible it falls back to the
// canonical finish (same behavior the legacy dialer fallback provided).
function atCompleteActiveTrip() {
  var opened = false;
  try { opened = atShowFinishPreview({ onFinish: atDefaultFinishMission }); } catch (_) {}
  if (!opened) atDefaultFinishMission();
}

// ── Wrap-hub data helpers ────────────────────────────────────────────
// The finished trip's route waypoints (for the conditional GPX export).
// Mirrors the Trip Route widget's "loaded route" detection on the live
// draft (routeId + route.waypoints); the archived trip and its echoed
// missionParams are checked too so an already-archived expedition can
// still export its track. Returns [] when no route is loaded.
function atWrapTripRouteWaypoints() {
  var sources = [];
  try {
    var draft = atReadTripDraft();
    if (draft) sources.push(draft);
  } catch (_) {}
  try {
    var trip = atReadLatestArchivedTrip();
    if (trip) { sources.push(trip); if (trip.missionParams) sources.push(trip.missionParams); }
  } catch (_) {}
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    if (!s) continue;
    if (s.route && Array.isArray(s.route.waypoints) && s.route.waypoints.length) return s.route.waypoints;
    if (s.routeId && Array.isArray(s.waypoints) && s.waypoints.length) return s.waypoints;
  }
  return [];
}

function atWrapHasRoute() {
  return atWrapTripRouteWaypoints().length > 0;
}

// Recorded GPS breadcrumbs (the map's 📍 GPS trail recorder fills the one
// store `td_gps_breadcrumbs`, owned by js/gps-trail.mjs). The wrap-up hub only
// asks WHETHER a trail exists — the GPX itself is built and downloaded by that
// engine — so the menu never offers an export with nothing in it.
function atRecordedTrailCount() {
  try {
    if (typeof window !== 'undefined' && window.GpsTrail &&
        typeof window.GpsTrail.getFixes === 'function') {
      var fixes = window.GpsTrail.getFixes();
      return Array.isArray(fixes) ? fixes.length : 0;
    }
  } catch (_) {}
  return 0;
}

// Earned / total milestone counts from the canonical AchievementRepository
// (defensive: no repo in a test sandbox / pre-load → 0 / 0).
function atWrapMilestoneStats() {
  var earned = 0, total = 0;
  try {
    if (typeof window !== 'undefined' && window.AchievementRepository &&
        typeof window.AchievementRepository.getAll === 'function') {
      var all = window.AchievementRepository.getAll();
      if (Array.isArray(all)) {
        total = all.length;
        for (var i = 0; i < all.length; i++) if (all[i] && all[i].earned) earned++;
      }
    }
  } catch (_) {}
  return { earned: earned, total: total };
}

function atHydrateWrapHub(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var wrapHub = canvas.querySelector('#at-wrap-hub');
  var stepper = canvas.querySelector('#at-rm-stepper');
  var heroFooter = canvas.querySelector('#at-hero-footer');
  var scoreRing = canvas.querySelector('#at-ov-score');
  var state = atDeriveTripState();
  var isComplete = (state === 'complete');

  if (wrapHub) {
    wrapHub.hidden = !isComplete;
  }
  if (stepper) {
    if (isComplete) {
      if (stepper.setAttribute) stepper.setAttribute('hidden', '');
    } else {
      if (stepper.removeAttribute) stepper.removeAttribute('hidden');
    }
  }
  if (heroFooter && heroFooter.style) {
    if (isComplete) heroFooter.style.display = 'none';
  }
  if (scoreRing) {
    if (isComplete && scoreRing.classList) scoreRing.classList.add('finished');
  }

  if (!isComplete || !wrapHub) return;

  var gearOn = atIsPluginEnabled('gearManager');
  var journalOn = atIsPluginEnabled('journal');
  var achievementsOn = atIsPluginEnabled('achievements');
  var readyCount = 0;
  // Six cards now: Hydration & Nutrition, Gear & Audit, Trail Journal, Gear
  // care, Milestones, Share & Export.
  var totalCount = 6;

  // Plugin-gated cards (user request): with the owning plugin disabled the
  // wrap card must not link to a surface its plugin doesn't provide — hide
  // the card and drop it from the progress count (gear → gearManager,
  // journal → journal, Milestones → achievements; Share & Export is core
  // and always shown). Same atIsPluginEnabled gate as the deploy row / tabs.
  var cardGear = wrapHub.querySelector('#at-wrap-card-gear');
  if (cardGear) {
    if (!gearOn) {
      cardGear.classList.add('at-wrap-card-hidden');
      totalCount--;
    } else {
      cardGear.classList.remove('at-wrap-card-hidden');
    }
  }
  var cardJournal = wrapHub.querySelector('#at-wrap-card-journal');
  if (cardJournal) {
    if (!journalOn) {
      cardJournal.classList.add('at-wrap-card-hidden');
      totalCount--;
    } else {
      cardJournal.classList.remove('at-wrap-card-hidden');
    }
  }
  var cardBadges = wrapHub.querySelector('#at-wrap-card-badges');
  if (cardBadges) {
    if (!achievementsOn) {
      cardBadges.classList.add('at-wrap-card-hidden');
      totalCount--;
    } else {
      cardBadges.classList.remove('at-wrap-card-hidden');
    }
  }

  // HNP card is core — always shown (same rule as Share & Export).
  var cardHnp = wrapHub.querySelector('#at-wrap-card-hnp');
  if (cardHnp) cardHnp.classList.remove('at-wrap-card-hidden');

  // GEAR CARE is core too, and it states HOW MANY steps this trip's kit needs:
  // "care plan" over a trip with nothing to do is a door to an empty room, so
  // the count is what earns the card its place (and it comes from the same
  // `atCarePlan()` the dialog renders, so the two can never disagree).
  var cardCare = wrapHub.querySelector('#at-wrap-card-care');
  if (cardCare) {
    cardCare.classList.remove('at-wrap-card-hidden');
    var careItems = [];
    try { careItems = atCarePlan(); } catch (_) { careItems = []; }
    var careCountEl = wrapHub.querySelector('[data-bind="at-wrap-care-count"]');
    if (careCountEl) {
      // PROGRESS, not just size: the plan is tickable now, so the card says how
      // far through it the reader is. A plan with nothing in it keeps the old
      // honest "0 care steps" — there is no advance to report.
      var careProg = { done: 0, total: careItems.length, pct: 0 };
      try {
        var careGC = (typeof window !== 'undefined') ? window.GearCare : null;
        if (careGC && typeof careGC.progressOf === 'function') {
          careProg = careGC.progressOf(careItems, atCareTripKey()) || careProg;
        }
      } catch (_) { /* the plain count below is the fallback */ }
      careCountEl.textContent = careProg.total === 0
        ? _atT('wrapHub.care.count', '{n} care steps', { n: 0 })
        : _atT('wrapHub.care.progress', '{done} of {total} steps done', { done: careProg.done, total: careProg.total });
    }
  }

  // THE TRIP'S OWN RECORD, one lookup for the three cards that describe it
  // (user report: after finishing, the wrap hub said "No items yet" / "No trail
  // notes yet" / "Review dead weight" over a trip that had a full meal log,
  // journal notes and unused gear). The live stores — today's consumption
  // bucket, the live journal, the live checklist — are the NEXT trip's the
  // moment the finish teardown runs, so a finished trip reads the entry it
  // archived. Live remains the fallback for a record written before these
  // snapshots existed.
  var wrapEntry = null;
  var wrapReview = null;
  if (isComplete) {
    try { wrapEntry = atReadLatestArchivedTrip(); } catch (_) { wrapEntry = null; }
    try { wrapReview = atArchivedTripReview(wrapEntry); } catch (_) { wrapReview = null; }
  }

  // 1. Gear / Dead Weight status
  var dwCount = 0;
  var recGear = (wrapReview && Array.isArray(wrapReview.gear)) ? wrapReview.gear : null;
  if (recGear && recGear.length) {
    // The RECORD's own unused flags: this trip's pack, with this trip's answers.
    for (var _gi = 0; _gi < recGear.length; _gi++) {
      if (recGear[_gi] && recGear[_gi].unused === true) dwCount++;
    }
  } else {
    try {
      if (typeof atGetDeadWeightAuditItems === 'function') {
        var items = atGetDeadWeightAuditItems();
        dwCount = (items && items.length) ? items.length : 0;
      }
    } catch (_) {}
  }
  var dwReviewed = false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      dwReviewed = window.localStorage.getItem('td_active_trip_dead_weight_reviewed') === '1';
    }
  } catch (_) {}

  var badgeGear = wrapHub.querySelector('#at-wrap-badge-gear');
  if (gearOn && cardGear && badgeGear) {
    // AUDITED is a user action, not a count (user report: the card read
    // "✓ Audited" before anyone audited anything — a pack with no unused items
    // simply had nothing to find). The flag is the only source of truth; the
    // count can only describe the review the user still owes.
    if (dwReviewed) {
      cardGear.className = 'at-wrap-card status-done';
      badgeGear.className = 'at-wrap-card-badge emerald';
      badgeGear.textContent = _atT('wrapHub.gear.done', '✓ Audited');
      readyCount++;
    } else {
      cardGear.className = 'at-wrap-card status-attention';
      badgeGear.className = 'at-wrap-card-badge amber';
      badgeGear.textContent = '⚠️ ' + dwCount + ' ' + _atT('wrapHub.gear.unused', 'Unused');
    }
  }
  if (gearOn) atSetBind(canvas, 'at-wrap-gear-weight', dwReviewed ? _atT('wrapHub.gear.verified', 'Verified ✓') : (dwCount > 0 ? (dwCount + ' ' + _atT('wrapHub.gear.unusedItems', 'unused items')) : _atT('wrapHub.gear.review', 'Review dead weight')));

  // 2. Journal status (user request 2026-09): the card body must say how
  // many entries + how complete the log is ("3 entries · 62%") instead of
  // the generic "Add trail note" — same status line as the hero chip
  // (atJournalStatusText), so the two surfaces never diverge.
  // The entry's own notes/moments outrank the live journal (the finish teardown
  // clears it): the card must not claim "No trail notes yet" over a logged trip.
  var recNotes = wrapEntry ? atArchivedJournalCount(wrapEntry) : 0;
  var hasNotes = recNotes > 0 ? true : atHasJournalEntry();
  var journalText = recNotes > 0
    ? (recNotes === 1 ? _atT('at.journalChip.oneMoment', '1 moment') : _atT('at.journalChip.moments', '{n} moments', { n: recNotes }))
    : atJournalStatusText();
  var badgeJournal = wrapHub.querySelector('#at-wrap-badge-journal');
  if (journalOn && cardJournal && badgeJournal) {
    if (hasNotes) {
      cardJournal.className = 'at-wrap-card status-done';
      badgeJournal.className = 'at-wrap-card-badge emerald';
      badgeJournal.textContent = _atT('wrapHub.journal.done', '✓ Logged');
      readyCount++;
    } else {
      cardJournal.className = 'at-wrap-card status-journal';
      badgeJournal.className = 'at-wrap-card-badge purple';
      badgeJournal.textContent = _atT('wrapHub.journal.badge', '✍️ Notes');
    }
  }
  if (journalOn) atSetBind(canvas, 'at-wrap-journal-count', journalText);

  // 3. Milestones & Badges (plugin-gated: hidden + not counted when the
  // achievements plugin is disabled). User request 2026-09: the card must
  // say whether the user actually completed any milestone ("3 of 12
  // unlocked") and only counts as DONE once at least one badge is earned —
  // so the progress number maps 1:1 to the ✓ badges shown on the cards.
  var badgeBadgeEl = wrapHub.querySelector('#at-wrap-badge-badges');
  if (achievementsOn) {
    var ms = atWrapMilestoneStats();
    if (ms.total > 0) {
      atSetBind(canvas, 'at-wrap-badge-count', ms.earned + ' ' + _atT('wrapHub.badges.of', 'of') + ' ' + ms.total + ' ' + _atT('wrapHub.badges.unlocked', 'unlocked'));
    } else {
      atSetBind(canvas, 'at-wrap-badge-count', _atT('wrapHub.badges.none', 'No milestones yet'));
    }
    if (ms.earned > 0) {
      readyCount++;
      if (cardBadges) cardBadges.className = 'at-wrap-card status-done';
      if (badgeBadgeEl) {
        badgeBadgeEl.className = 'at-wrap-card-badge emerald';
        badgeBadgeEl.textContent = '✓ ' + ms.earned + ' ' + _atT('wrapHub.badges.earned', 'earned');
      }
    } else if (badgeBadgeEl) {
      badgeBadgeEl.className = 'at-wrap-card-badge blue';
      badgeBadgeEl.textContent = _atT('wrapHub.badges.empty', '✨ Milestones');
    }
  }

  // 4. Share & Export — always available (capability, not a task). The
  // GPX option only shows when the trip has a loaded route (user request:
  // "export GPX should only appear if we have a loaded route").
  var gpxExportItem = wrapHub.querySelector('#at-wrap-export-gpx');
  if (gpxExportItem) {
    if (atWrapHasRoute()) {
      gpxExportItem.classList.remove('at-wrap-export-item-hidden');
    } else {
      gpxExportItem.classList.add('at-wrap-export-item-hidden');
    }
  }
  // Recorded Track — the SAME capability rule (offer it only when there is
  // something to export). The trail deliberately outlives the route: a hike
  // recorded without a planned route still exports its breadcrumb.
  var trailExportItem = wrapHub.querySelector('#at-wrap-export-trail');
  if (trailExportItem) {
    if (atRecordedTrailCount() > 0) {
      trailExportItem.classList.remove('at-wrap-export-item-hidden');
    } else {
      trailExportItem.classList.add('at-wrap-export-item-hidden');
    }
  }

  // 5. Hydration & Nutrition status — counts as done when any item is
  //    consumed today. Reads the same store the HNP panel/widget write to,
  //    so the badge reflects real consumption state.
  var badgeHnp = wrapHub.querySelector('#at-wrap-badge-hnp');
  var bindHnpCount = wrapHub.querySelector('[data-bind="at-wrap-hnp-count"]');
  // REVIEWED is a user action, like the gear audit: a trip whose log is empty
  // but which the user has opened and read is settled, and the card must say so
  // instead of keeping the amber "Review" (user request: "tapping … should mark
  // this as reviewed"). The flag is claimed by the card's own press.
  var hnpReviewed = false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      hnpReviewed = window.localStorage.getItem('td_active_trip_hnp_reviewed') === '1';
    }
  } catch (_) {}
  var todayIso = (function () {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();
  var hnpStore = (typeof window !== 'undefined' && window.hnpConsumptionStore) ? window.hnpConsumptionStore : null;
  var hnpCount = hnpStore ? hnpStore.getConsumptionCount(todayIso) : { consumed: 0, total: 0 };
  var hnpConsumed = hnpCount.consumed || 0;
  var hnpTotal = hnpCount.total || 0;
  // THE TRIP'S OWN LOG when the record has one: `todayIso` asked about TODAY,
  // so on any day after the finish (and for every archived trip) the card
  // counted a bucket the trip never touched.
  var recHnp = (wrapReview && wrapReview.hnp && typeof wrapReview.hnp === 'object') ? wrapReview.hnp : null;
  if (recHnp) {
    var recConsumed = Number(recHnp.consumed) || 0;
    var recServings = Number(recHnp.servings) || 0;
    if (recConsumed > 0 || recServings > 0) {
      hnpConsumed = recConsumed;
      hnpTotal = recServings;
    }
  }
  if (bindHnpCount) {
    bindHnpCount.textContent = hnpTotal > 0
      ? (hnpConsumed + ' / ' + hnpTotal + ' ' + _atT('wrapHub.hnp.count', 'Items logged'))
      : _atT('wrapHub.hnp.empty', 'No items yet');
  }
  if (cardHnp && badgeHnp) {
    if (hnpConsumed > 0) {
      cardHnp.className = 'at-wrap-card status-done';
      badgeHnp.className = 'at-wrap-card-badge emerald';
      badgeHnp.textContent = _atT('wrapHub.hnp.done', '✓ Logged');
      readyCount++;
    } else if (hnpReviewed) {
      // Opened and read, with nothing logged: the review is done, not owed.
      cardHnp.className = 'at-wrap-card status-done';
      badgeHnp.className = 'at-wrap-card-badge emerald';
      badgeHnp.textContent = _atT('wrapHub.hnp.reviewed', '✓ Reviewed');
      readyCount++;
    } else {
      cardHnp.className = 'at-wrap-card status-hnp';
      badgeHnp.className = 'at-wrap-card-badge amber';
      badgeHnp.textContent = _atT('wrapHub.hnp.badge', '⚠️ Review');
    }
  }

  readyCount++;
  // "tasks done" (user request): the old "N / M Ready" didn't say WHICH
  // cards were ready — the per-card ✓ badges now answer that, and this
  // label spells out that the number counts completed wrap tasks.
  atSetBind(canvas, 'at-wrap-progress-text', readyCount + ' / ' + totalCount + ' ' + _atT('wrapHub.progress.tasksDone', 'tasks done'));
  var progressFill = wrapHub.querySelector('#at-wrap-progress-fill');
  if (progressFill && progressFill.style) {
    progressFill.style.width = Math.round((readyCount / totalCount) * 100) + '%';
  }
  var progressBar = wrapHub.querySelector('.at-wrap-progress-bar-bg');
  if (progressBar) {
    var pct = Math.round((readyCount / totalCount) * 100);
    progressBar.setAttribute('aria-valuenow', String(pct));
  }

  // The record doors last: they describe the RECORD this hub belongs to, so
  // they are hydrated from the same newest-archived entry every card above
  // reads, and they are hidden when no record exists to edit.
  atHydrateWrapRecord(canvas);
}

function atWireWrapHub(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var wrapHub = canvas.querySelector('#at-wrap-hub');
  if (!wrapHub || wrapHub.getAttribute('data-wired-wrap-hub') !== null) return;
  wrapHub.setAttribute('data-wired-wrap-hub', '');

  var wireAction = function (selector, handler) {
    var el = wrapHub.querySelector(selector);
    if (!el) return;
    el.addEventListener('click', handler);
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        handler();
      }
    });
  };

  wireAction('#at-wrap-card-gear', function () {
    try {
      // THE CHECKLIST BELONGS TO THE LIVE TRIP (user report: "in the summary
      // … same with the gear checklist — everything seems reset").
      // `gear-checklist` mounts with the live pack, so on a finished trip it
      // opened an empty/unchecked checklist and the audited trip's gear was
      // unreachable from the wrap. Route a finished trip to its archived Trip
      // Details instead — the read-only surface that still has that pack.
      // The dead-weight flag is only claimed by the LIVE branch: opening a
      // read-only record is not an audit, and stamping it here is what made the
      // card say "Audited" without the user having reviewed anything.
      if (atTripIsFinished()) {
        // THE PACK RECORD FIRST when the finish snapshot survived: it is the
        // whole pack (every category, every item, used/unused, weights), which
        // is what "audit the archived trip's pack" means. The names-only audit
        // below stays as the fallback for a trip finished before it existed.
        // EDITABLE in summary mode (user request: "packed gear review … we
        // should be able to edit this withOUT the Reopen pack audit button"):
        // this card IS the review's door, so it opens the rows already writable
        // instead of a read-only copy behind a second, narrower button. The
        // "edited after the trip" stamp is stated inside the modal, beside the
        // rows it describes.
        if (atShowArchivedPackReview(atCurrentRecordEntry(), {
          editable: true,
          onSaved: function () { atHydrateWrapHub(canvas); }
        })) {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem('td_active_trip_dead_weight_reviewed', '1');
          }
          atHydrateWrapHub(canvas);
          return;
        }
        // THE ARCHIVED AUDIT FIRST (user request: "let the dead-weight audit
        // work against an archived trip's pack, not just the live one"). The
        // snapshot taken at finish is the record of what went unused, so it is
        // what the review shows — opening it IS the review, which is why the
        // card's flag is claimed here. Trip Details is the fallback for a trip
        // finished before the snapshot existed.
        if (atShowArchivedDeadWeightAudit()) {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem('td_active_trip_dead_weight_reviewed', '1');
          }
          atHydrateWrapHub(canvas);
          return;
        }
        if (atOpenWrapSummaryDetails()) { atHydrateWrapHub(canvas); return; }
        // A FINISHED TRIP HAS NO LIVE PACK TO AUDIT. Falling through here used
        // to open the live checklist AND claim the review, which is how a closed
        // trip could report "Audited" for a pack it never showed. Say so and
        // leave the card asking.
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('\u2696\uFE0F ' + _atT('wrapHub.gear.auditTitle', 'Dead weight audit'),
              _atT('wrapHub.gear.auditNoRecord', 'No dead-weight record was saved for this trip.'));
          }
        } catch (_) {}
        atHydrateWrapHub(canvas);
        return;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_active_trip_dead_weight_reviewed', '1');
      }
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear-checklist');
      atHydrateWrapHub(canvas);
    } catch (_) {}
  });

  // Journal card (finished trip): the LIVE journal surface has already
  // been archived at finish, so globalShowPanel('journal') renders blank
  // (user report: "after I completed the trip … the journal appears blank,
  // all data lost").
  //
  // A FINISHED TRIP NOW REVIEWS ITS RECORD (user request: "instead of open
  // journal, lets have another audit journal … show a dialog as we do here but
  // this time with the content of the journal"). The earlier fix opened the
  // journal editor handed the archived trip, but that is still the WRITE
  // surface — this card is the wrap-up, so it shows what was logged: quick
  // notes and the day-by-day moments, read-only, in the same shared modal the
  // pack and HNP reviews use.
  wireAction('#at-wrap-card-journal', function () {
    try {
      if (atTripIsFinished() && atShowArchivedJournalReview()) {
        atHydrateWrapHub(canvas);
        return;
      }
    } catch (_) { /* no record / no modal surface — fall through to the editor */ }
    // Live trip (or a record written before the journal snapshot): the journal
    // editor, handed the trip so its entries are the ones on screen.
    try {
      var jTarget = document.getElementById('at-canvas-inspector-journal');
      var jTrip = null;
      try { jTrip = atResolveTripSummaryDraft() || null; } catch (_) { jTrip = null; }
      if (jTarget && typeof window.journalOpenEditModal === 'function') {
        if (window.journalOpenEditModal(jTarget, jTrip ? { trip: jTrip } : {})) return;
      }
    } catch (_) { /* fall through to the archived summary */ }
    try {
      if (atOpenWrapSummaryDetails()) return;
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('journal');
    } catch (_) {}
  });

  // Milestones & Badges card → the ACHIEVEMENTS surface (user request: it
  // previously opened the Trip Stats summary panel, which contains no
  // badges/records). Same ladder TripDialer's wrap summary uses — the
  // achievements full panel first, the generic summary panel only as a
  // fallback when the achievements surface isn't available.
  wireAction('#at-wrap-card-badges', function () {
    try {
      if (typeof window.globalOpenWidgetFullPanel === 'function' &&
          window.globalOpenWidgetFullPanel('Achievements')) return;
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('achievements');
    } catch (_) {}
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('summary');
    } catch (_) {}
  });

  // Share & Export card → a small export MENU (user request 2026-09): PDF
  // Report, GPX Track (route only), and a Social Card image. Previously the
  // card went straight to PDF and GPX/Card were listed but never wired.
  var exportCard = wrapHub.querySelector('#at-wrap-card-export');

  // PDF Report — the trip's OWN document, built by the shared composed export
  // (`PrintExport.openTripPackPdf` through `_jfExportTripPackPdf`): the summary
  // page followed by one page per plugin the trip used.
  //
  // It does NOT open the right panel first any more (user report: the row
  // "opened the trip summary card in the right panel and then exported a blank
  // PDF"). That path mounted the summary into `.at-side-panel`, and the
  // summary's own JF_PRINT_CSS hides `.at-side-panel` for print — so printing
  // the mounted card could only ever produce a blank page. The shared export
  // renders its own print document, which cannot inherit the shell's print
  // rules, and it is the same document the Trip Details drawer's Export PDF
  // produces: one export, one output.
  function _wrapExportPdf(ev) {
    var pdfTrip = null;
    try { pdfTrip = atResolveTripSummaryDraft() || atReadTripDraft() || null; } catch (_) { pdfTrip = null; }
    // HOW it renders lives in ONE helper (atExportTripPdf) — the hero's ⋯
    // Export PDF item calls the same one, so the two entry points cannot drift
    // into two different documents.
    atExportTripPdf(ev, pdfTrip);
  }

  // GPX Track — only reachable when the trip has a loaded route. Builds the
  // GPX from the shared mapLeaflet builder and downloads it via the shared
  // text-download helper (no local XML / blob code duplicated here).
  function _wrapExportGpx() {
    var done = false;
    try {
      var wps = atWrapTripRouteWaypoints();
      if (!wps.length) {
        try { if (typeof window.globalShowToast === 'function') window.globalShowToast('No route loaded to export.', 'warn'); } catch (_) {}
        return;
      }
      var mapL = (typeof window !== 'undefined') ? window.mapLeaflet : null;
      if (mapL && typeof mapL.buildGpx === 'function' && typeof mapL.downloadTextFile === 'function') {
        // The waypoints below come from the live trip first
        // (atWrapTripRouteWaypoints), so the FILE NAME must describe that same
        // trip — an archived-first lookup named a live trip's GPX after the last
        // finished one.
        var trip = atResolveTripSummaryDraft() || {};
        var gName = trip.name || trip.title || trip.tripName || trip.origin || 'UL Trip Route';
        var gpx = mapL.buildGpx({ name: gName, waypoints: wps });
        if (gpx) {
          var fName = String(gName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'trip';
          mapL.downloadTextFile({ filename: fName + '.gpx', text: gpx });
          try { if (typeof window.globalShowToast === 'function') window.globalShowToast('📍 GPX track exported.', 'success'); } catch (_) {}
          done = true;
        }
      }
    } catch (_) {}
    if (!done) {
      try { if (typeof window.globalShowToast === 'function') window.globalShowToast('GPX export unavailable.', 'warn'); } catch (_) {}
    }
  }

  // Recorded Track — the breadcrumb the map's GPS recorder captured during
  // the trip. The document + the download live in the GpsTrail engine (the
  // owner of td_gps_breadcrumbs, and the same call the map's ⋮ menu makes), so
  // this only supplies the subject: the file is named after the trip this hub
  // is showing. Hidden by atHydrateWrapHub when no trail was recorded, so this
  // fires only on a trail that exists (or on the rare
  // clear-between-render-and-click race, which the engine reports honestly).
  function _wrapExportTrail() {
    try {
      var gt = (typeof window !== 'undefined') ? window.GpsTrail : null;
      if (!gt || typeof gt.exportTrackGpx !== 'function') {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_atT('wrapHub.export.trailUnavailable', 'Trail export unavailable. Please update the app.'), 'warn');
        }
        return;
      }
      var trip = atResolveTripSummaryDraft() || {};
      gt.exportTrackGpx({ name: trip.name || trip.title || trip.tripName || trip.origin || '' });
    } catch (_) {}
  }

  // Social Card — a shareable PNG summary image drawn to a canvas (no
  // external screenshot dependency). Trip name, emoji, and the key stats
  // are painted onto a branded card and downloaded as "<trip>-card.png".
  function _wrapExportCard() {
    var done = false;
    try {
      if (typeof document === 'undefined') return;
      // Same subject rule as the PDF/GPX exports (live trip first): the card
      // used to be painted from the newest ARCHIVED trip while a live one was
      // on screen, so the shared image carried another trip's name and stats.
      var trip = atResolveTripSummaryDraft() || {};
      var name = trip.name || trip.title || trip.tripName || trip.origin || 'Expedition';
      var canvas = document.createElement('canvas');
      canvas.width = 1080; canvas.height = 1350;
      var ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) return;
      var dist = (trip.distance != null ? trip.distance : (trip.missionParams && trip.missionParams.distance)) || '—';
      var days = trip.durationDays || (trip.missionParams && trip.missionParams.durationDays)
        || (trip.missionParams && trip.missionParams.duration) || '—';
      var ascent = trip.ascent != null ? trip.ascent : (trip.missionParams && (trip.missionParams.ascent || trip.missionParams.elevationGain));
      ascent = (ascent != null) ? ascent : '—';
      var startDate = trip.startDate || (trip.missionParams && trip.missionParams.startDate) || '';
      if (startDate) { try { startDate = String(startDate).slice(0, 10); } catch (_) {} }

      // Background
      var g = ctx.createLinearGradient(0, 0, 0, 1350);
      g.addColorStop(0, '#0f172a'); g.addColorStop(0.55, '#16224a'); g.addColorStop(1, '#0b1024');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      // Accent ring
      ctx.strokeStyle = 'rgba(16,185,129,0.55)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(540, 340, 130, 0, Math.PI * 2); ctx.stroke();
      // Emoji
      ctx.font = '110px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(trip.icon || '🏆', 540, 330);
      // Title
      ctx.fillStyle = '#10b981'; ctx.font = '700 44px sans-serif';
      ctx.fillText('Expedition Complete', 540, 560);
      // Trip name
      ctx.fillStyle = '#ffffff'; ctx.font = '800 72px sans-serif';
      ctx.fillText(String(name).slice(0, 22), 540, 650);
      // Date line
      ctx.fillStyle = '#94a3b8'; ctx.font = '500 34px sans-serif';
      ctx.fillText(startDate ? 'Finished ' + startDate : '', 540, 720);
      // Stats row
      var stats = [
        { lbl: 'Distance', val: String(dist) + ' km' },
        { lbl: 'Days', val: String(days) },
        { lbl: 'Ascent', val: String(ascent) + ' m' }
      ];
      var sx = 180, sy = 900;
      for (var i = 0; i < stats.length; i++) {
        ctx.fillStyle = 'rgba(148,163,184,0.9)'; ctx.font = '600 32px sans-serif';
        ctx.fillText(stats[i].lbl, sx, sy);
        ctx.fillStyle = '#ffffff'; ctx.font = '800 46px sans-serif';
        ctx.fillText(stats[i].val, sx, sy + 64);
        sx += 360;
      }
      // Footer
      ctx.fillStyle = 'rgba(148,163,184,0.6)'; ctx.font = '500 30px sans-serif';
      ctx.fillText('Trip Dialer', 540, 1240);

      var url = canvas.toDataURL('image/png');
      var a = document.createElement('a');
      a.href = url;
      a.download = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') + '-card.png';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      try { if (typeof window.globalShowToast === 'function') window.globalShowToast('🖼️ Social card saved.', 'success'); } catch (_) {}
      done = true;
    } catch (_) {}
    if (!done) {
      try { if (typeof window.globalShowToast === 'function') window.globalShowToast('Social card export unavailable.', 'warn'); } catch (_) {}
    }
  }

  // ── Export DIALOG (one door, four builders) ──
  // The options are mounted in the shared modal (atOpenWrapExportDialog), not a
  // menu anchored inside the card: the hub's own stacking context clipped the
  // popover on a narrow canvas, and the capability rows it held (GPX / Recorded
  // Track) were decided at hydrate time, so a route added afterwards never
  // appeared. The dialog builds them when it OPENS, and owns the focus trap and
  // Escape handling the popover had to re-implement here.
  var _wrapExportActions = {
    pdf: _wrapExportPdf,
    gpx: _wrapExportGpx,
    trail: _wrapExportTrail,
    card: _wrapExportCard
  };
  if (exportCard) {
    // A real <button>: Enter/Space already dispatch click, so there is no
    // keydown twin to double-fire the dialog.
    exportCard.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      // No modal surface (headless / partial boot): PDF is the primary export,
      // so the card still does the one thing it can rather than dead-ending.
      if (!atOpenWrapExportDialog(_wrapExportActions)) _wrapExportPdf(ev);
    });
  }

  // HNP card → open the Hydration & Nutrition panel (same surface the
  // dashboard and Active Trip use for per-day consumption tracking).
  // Gear care card → the aftercare plan for the trip that just ended. No
  // "reviewed" flag: care is advice, not a task the record has to admit to.
  wireAction('#at-wrap-card-care', function () {
    try { atShowGearCareModal(canvas); } catch (_) {}
  });

  wireAction('#at-wrap-card-hnp', function () {
    try {
      // The REGISTERED panel id (src/views/index-shell.html, fixtures/plugin-
      // surfaces.json5). This read `hydration-nutrition` — a name no panel is
      // registered under — so the CTA silently did nothing (user report: "this
      // should open the hydration and nutrition full panel").
      //
      // ON A FINISHED TRIP it goes to the archived record instead (user report:
      // opening it from the summary "everything seems 'reset' — I cannot really
      // review the trip's hydration and nutrition data"). The HNP panel is a
      // live LOGGING surface: it mounts against the current plan and today's
      // consumption store, so for a logged trip it is the next trip's empty
      // counter. Trip Details carries that trip's own days (water, calories,
      // food) and is read-only.
      // MARK REVIEWED once a surface actually opened — the press is the review.
      var markReviewed = function () {
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem('td_active_trip_hnp_reviewed', '1');
          }
        } catch (_) { /* storage is best-effort; the badge still repaints */ }
        atHydrateWrapHub(canvas);
      };
      if (atTripIsFinished()) {
        // The trip's own plan and consumption log, from the finish snapshot —
        // the live panel resolves its bucket from a draft the teardown removed,
        // which is why it looked "reset".
        if (atShowArchivedHnpReview()) { markReviewed(); return; }
        if (atOpenWrapSummaryDetails()) { markReviewed(); return; }
      }
      if (typeof window.globalShowPanel === 'function') {
        try { window.globalShowPanel('hydration-and-nutrition'); } catch (_) { /* the panel owns its own mount */ }
        markReviewed();
        return;
      }
      atHydrateWrapHub(canvas);
    } catch (_) {}
  });

  wireAction('#at-wrap-btn-dashboard', function () {
    try {
      if (typeof window.globalReturnToDashboard === 'function') {
        window.globalReturnToDashboard();
      } else if (typeof window.globalShellMode !== 'undefined' &&
                 typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('dashboard');
      }
    } catch (_) {}
  });
}

function atWireDeployBtn(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#at-deploy-btn');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-deploy') !== null) return;
  btn.setAttribute('data-wired-deploy', '');
  btn.addEventListener('click', function () {
    var state = atDeriveTripState();
    var cs = tdTripConfirmState || atLoadConfirmState();
    if (state === 'active') {
      // Active → finish trip (require confirmation).
      atCompleteTrip(canvas);
    } else if (state === 'complete') {
      // Complete → go back to the Dashboard. Uses the SAME canonical
      // navigation as globalDiscardActiveTrip / globalArchiveTrip:
      // globalReturnToDashboard syncs legacy extras + flips the shell mode
      // (DashboardView's onChange listener re-mounts the canvas). The old
      // globalSwitchShellMode reference was never defined and fell through
      // to legacy globalChangeStep(0), which only toggles retired
      // .setup-step DOM and never touched the shell canvas (user report:
      // "return to dashboard CTA doesn't work").
      if (typeof window.globalReturnToDashboard === 'function') {
        try { window.globalReturnToDashboard(); } catch (_) {}
      } else if (typeof window.globalShellMode !== 'undefined' &&
                 typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('dashboard'); } catch (_) {}
      }
    } else {
      // Pre-deploy → start the trip. The incomplete-steps warning dialog
      // (with auto-confirm of weather + gear on accept) lives INSIDE
      // globalDeployMission — the single choke point every start path
      // (this button + the ActiveTrip widget's START TRIP CTA) goes through.
      if (typeof window.globalDeployMission === 'function') {
        try { window.globalDeployMission(); } catch (_) {}
      }
      if (typeof window.globalUpdateTripUI === 'function') {
        try { window.globalUpdateTripUI(canvas); } catch (_) {}
      }
    }
  });

  // Wire the LOG MY TRIP CTA (trail step, live trips) → move the user to
  // the Journal step (user request: the CTA is the deliberate next action
  // that moves the user off the trail step; deploy never auto-opens
  // journal). Mirrors a Journal chip tap exactly: set the session step
  // override, apply the step's focus layout, re-sync the deploy row, then
  // atSyncStepChrome highlights the 📓 Journal rail tab and opens the
  // journal right panel (at-side-journal-panel).
  var logCta = canvas.querySelector('#at-log-trip-cta');
  if (logCta && typeof logCta.getAttribute === 'function' && logCta.getAttribute('data-wired-log-cta') === null) {
    logCta.setAttribute('data-wired-log-cta', '');
    logCta.addEventListener('click', function () {
      try {
        tdStepFocusOverride = 'trail';
        // User request: logging marks the Trail & Depart step as COMPLETE
        // (✓ done chip) and the Journal step becomes the current one —
        // re-hydrate the stepper so the ✓ pop plays and the rail sync
        // pushes depart:done / trail:active to the sidebar. Persisted so a
        // reload resumes on the Journal step, not back on Trail.
        atSetTrailLaunched(true);
        try { atHydrateStepper(canvas); } catch (_) {}
        try { atApplyStepWidgetLayout(canvas, 'trail'); } catch (_) {}
        try { atHydrateDeployBtn(canvas); } catch (_) {}
      } catch (_) {}
      atSyncStepChrome('trail');
      if (typeof window.globalShowToast === 'function') {
        try { window.globalShowToast('\uD83D\uDCD3 Journal', 'Log your trip progress and reflections.'); } catch (_) {}
      }
    });
  }

  // Wire the FINISH TRIP CTA (trail step done, live trips) → the final
  // action of a live trip: same confirm-then-finish flow as the deploy
  // button's FINISH TRIP state (shared atCompleteTrip).
  var finishCta = canvas.querySelector('#at-finish-trip-cta');
  if (finishCta && typeof finishCta.getAttribute === 'function' && finishCta.getAttribute('data-wired-finish-cta') === null) {
    finishCta.setAttribute('data-wired-finish-cta', '');
    finishCta.addEventListener('click', function () {
      atCompleteTrip(canvas);
    });
  }

  // Wire the Brief CTA: RED hazards require a separate explicit review /
  // acknowledgment; the next click is then the explicit forecast confirm.
  var wxCta = canvas.querySelector('#at-confirm-weather-cta');
  if (wxCta && typeof wxCta.getAttribute === 'function' && wxCta.getAttribute('data-wired-wx-cta') === null) {
    wxCta.setAttribute('data-wired-wx-cta', '');
    wxCta.addEventListener('click', function () {
      var current = tdTripConfirmState || atLoadConfirmState();
      var counts = atWeatherWarningCounts();
      var yellowOnly = !atHazardsNeedAcknowledgement(current) && counts.med > 0 && counts.high === 0;
      // Gear never reaches this CTA any more: the pack is optional, so the
      // footer's green START TRIP button stays up and the amber "Review gear
      // pack (optional)" pill is the gear route (see atFooterGearPillShown).
      if (atHazardsNeedAcknowledgement(current)) {
        try { atReviewHazards(); } catch (_) {}
      } else if (yellowOnly) {
        if (typeof window.globalConfirmWeather === 'function') {
          try { window.globalConfirmWeather(); } catch (_) {}
        }
        if (typeof window.globalDeployMission === 'function') {
          try { window.globalDeployMission(); } catch (_) {}
        }
      } else if (typeof window.globalConfirmWeather === 'function') {
        try { window.globalConfirmWeather(); } catch (_) {}
      }
      atHydrateDeployBtn(canvas);
    });
  }

  // Wire the gear-confirm CTA in the deploy row (mirrors the weather CTA).
  var gearCta = canvas.querySelector('#at-confirm-gear-cta');
  if (gearCta && typeof gearCta.getAttribute === 'function' && gearCta.getAttribute('data-wired-gear-cta') === null) {
    gearCta.setAttribute('data-wired-gear-cta', '');
    gearCta.addEventListener('click', function () {
      // Confirming is unconditional: the gear pack is OPTIONAL, so an empty
      // pack confirms through the same path as a full one (user request — the
      // "1 element must be packed" validation is removed). "Nothing packed" is
      // the CHECKLIST's own state, not a gate.
      if (typeof window.globalFinishPacking === 'function') {
        try { window.globalFinishPacking(); } catch (_) {}
      }
      // Immediately swap back to deploy button.
      gearCta.style.display = 'none';
      if (btn && btn.style) btn.style.display = '';
      atHydrateDeployBtn(canvas);
    });
  }
}

// ── AT-10: Trip Insights & Warnings card ──────────────────────────
// Ports .ov-insights-card from mockup :1972. Uses atDeriveAdvisories()
// (the same data source as the briefing advisory card) so advisory
// data stays in sync across both views.
function atHydrateInsightsCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-insights-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  var advisories = atDeriveAdvisories(draft);
  if (!advisories || !advisories.length) {
    // No advisories — hide the card entirely. Section head is also hidden
    // by atSyncSectionEmptyStates when no focus cards are visible.
    if (card.style) card.style.display = 'none';
    return;
  }
  // Classify severity — prefer the canonical severity tag (atDeriveAdvisories
  // always tags it), fall back to the same icon classifier the Insights
  // widget uses. LOW (green) advisories are counted too (user request:
  // “include how many greens”).
  var highCount = 0;
  var medCount = 0;
  var lowCount = 0;
  for (var i = 0; i < advisories.length; i++) {
    var _ai = advisories[i];
    var _asev = _ai.severity || ((/\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B|\uD83E\uDDCA|\uD83C\uDF21\uFE0F|\uD83C\uDF27\uFE0F/.test(String(_ai.icon || ''))) ? 'high'
      : ((/\uD83D\uDCA1|\u2601\uFE0F|\uD83C\uDF24/.test(String(_ai.icon || ''))) ? 'low' : 'med'));
    if (_asev === 'high') highCount++;
    else if (_asev === 'med') medCount++;
    else lowCount++;
  }
  if (card.style) {
    card.style.display = '';
    // Set accent border based on whether there are HIGH advisories.
    card.style.borderLeft = highCount > 0
      ? '4px solid #e74c3c'
      : '4px solid rgba(255,255,255,0.15)';
  }
  // Update counts.
  atSetBind(canvas, 'ov-insight-high', highCount + ' HIGH');
  atSetBind(canvas, 'ov-insight-med', medCount + ' MED');
  atSetBind(canvas, 'ov-insight-low', lowCount + ' LOW');
  // Update sub text.
  atSetBind(canvas, 'ov-insight-sub',
    advisories.length + ' advisories found for your trip window');
  // Populate advice list. All advisories render (no silent cap); when the
  // list grows long it becomes a scroll region (max-height + overflow-y),
  // mirroring the dashboard Insights widget (user request: scrollview for
  // long hazard lists). Region semantics + tabindex keep it keyboard
  // scrollable (AGENTS.md §5.2).
  var list = canvas.querySelector('#ov-advice-list');
  if (!list || typeof list.innerHTML === 'undefined') return;
  var html = '';
  var maxItems = advisories.length;
  for (var j = 0; j < maxItems; j++) {
    var a = advisories[j];
    var cls = /🚩|⚠️|❄️|🐻/.test(a.icon) ? 'critical' : 'advisory';
    html += '<div class="ov-advice-item ' + cls + '">' +
      '<div class="ai" aria-hidden="true">' + (a.icon || '⚠️') + '</div>' +
      '<div>' +
        '<div class="at">' + (a.title || '') + '</div>' +
        '<div class="as">' + (a.sub || '') + '</div>' +
      '</div>' +
    '</div>';
  }
  list.innerHTML = html;
  if (advisories.length > 5) {
    try {
      list.className = (list.className ? list.className + ' ' : '') + 'ov-advice-list--scroll';
      list.setAttribute('role', 'region');
      list.setAttribute('tabindex', '0');
    } catch (_) { /* best-effort — the class alone already scrolls */ }
  }
}

// ── AT-11: Trip Score card ───────────────────────────────────────
// Ports .ov-score-card from mockup :2024. Uses atComputeWeatherScore()
// for the total and replicates heuristic penalties for breakdown items.
// Canonical deduction label → i18n key (user request 2026-09). Mirror of
// the widget maps: the RENDER layer localizes through _atT; the canonical
// keeps English labels because internal grouping matches on them.
var AT_DED_LABEL_KEYS = {
  'Wind impact': 'wind',
  'Rain impact': 'rain',
  'Temp impact': 'temp',
  'UV exposure': 'uv',
  'Pack weight': 'pack',
  'Route pacing': 'route',
  'Night safety': 'night',
  'No headlamp': 'headlamp',
  'Hydration demand': 'hydration',
  'Tick season': 'tick',
  'Hunting season': 'hunting'
};
function _atDedLabel(label) {
  var k = AT_DED_LABEL_KEYS[label];
  return k ? _atT('widget.score.ded.' + k, label) : (label || '');
}

function atHydrateScoreCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-score-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Score total — same source as the hero score ring.
  var score = atComputeWeatherScore(draft);
  if (typeof score !== 'number' || isNaN(score)) return;
  // ── Dial ────────────────────────────────────────────────────
  atSetBind(canvas, 'ov-scorecard-num', score);
  var dial = canvas.querySelector('#ov-score-dial');
  if (dial && dial.style && typeof dial.style.setProperty === 'function') {
    dial.style.setProperty('--sc-pct', score);
    var dialColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f1c40f' : '#ff7675');
    dial.style.setProperty('--sc-color', dialColor);
  }
  // ── Advice (localized — user request 2026-09) ────────────────
  var advice = score >= 80 ? _atT('widget.score.hero.great', 'Good conditions, no major concerns')
    : (score >= 60 ? _atT('widget.score.hero.ok', 'Good conditions, with caution')
    : '\u26A0\uFE0F ' + _atT('widget.score.hero.tough', 'Challenging conditions — review advisories'));
  atSetBind(canvas, 'ov-scorecard-advice', advice);
  // ── Breakdown: replicate heuristic penalties ──────────────────
  var deductions = [];
  var totalDed = 0;
  // Weather-plugin gate (user request): mirrors atComputeTripScore — no
  // weather-derived deductions when the weather plugin is disabled.
  if (atIsPluginEnabled('weather')) {
  try {
    var ws = atWxService();
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = draft.origin || '';
      var fcSource = draft.forecastSource || 'live';
      var wData = ws.getWeatherData(origin || '', false, fcSource);
      // Verify payload covers the trip's origin.
      if (wData && !_atWeatherCoversOrigin(wData, origin)) wData = null;
      // Whole-trip parity: trip-window worst-day aggregation (canonical).
      wData = atAggregateWeather(wData, draft);
      if (wData && wData.current) {
        var c = wData.current;
        var wind = typeof c.wind === 'number' ? c.wind : 0;
        // Gusts over sustained wind — mirrors atComputeTripScore.
        var gust = typeof c.gust === 'number' ? c.gust : 0;
        if (gust > wind) wind = gust;
        var rain = typeof c.rain === 'number' ? c.rain : 0;
        var temp = typeof c.temp === 'number' ? c.temp : 0;
        // Amount half of the rain hazard — same bounded pair as the canonical
        // score (probability + amount share PRECIP_RAIN_CAP).
        var precipMm = typeof c.precipMm === 'number' && isFinite(c.precipMm) ? c.precipMm : 0;
        var snowMm = typeof c.snowMm === 'number' && isFinite(c.snowMm) ? c.snowMm : 0;
        // Feel arrives as a string ("-8°C") from both providers — parse it
        // so the breakdown mirrors the canonical atComputeTripScore math.
        var feel = window.parseFeel(c.feel, temp);
        var uvi = typeof c.uvi === 'number' ? c.uvi : 0;
        if (wind >= WX_THRESH.WIND) {
          var windPen = Math.round((wind - 25) * 1.2);
          deductions.push({ icon: '💨', label: 'Wind impact', val: windPen, pct: Math.min(100, windPen * 8) });
          totalDed += windPen;
        }
        var rainPen = (rain >= WX_THRESH.RAIN) ? Math.round(rain / 5) : 0;
        var precipPen = (precipMm >= PRECIP_THRESH.MM)
          ? Math.min(PRECIP_PENALTY_CAP, Math.round(precipMm / 2)) : 0;
        if (rainPen + precipPen > PRECIP_RAIN_CAP) precipPen = Math.max(0, PRECIP_RAIN_CAP - rainPen);
        if (rainPen > 0) {
          deductions.push({ icon: '🌧️', label: 'Rain impact', val: rainPen, pct: Math.min(100, rainPen * 5) });
          totalDed += rainPen;
        }
        if (precipPen > 0) {
          deductions.push({ icon: '🌧️', label: 'Heavy rain', val: precipPen, pct: Math.min(100, precipPen * 5) });
          totalDed += precipPen;
        }
        if (snowMm >= PRECIP_THRESH.SNOW_MM) {
          var snowPen = Math.min(8, Math.round(snowMm));
          deductions.push({ icon: '🌨️', label: 'Snow impact', val: snowPen, pct: Math.min(100, snowPen * 10) });
          totalDed += snowPen;
        }
        // Activity-aware heat/cold gates — mirrors the canonical
        // atComputeTripScore (heat uses the atHeatPenalty ladder, cold the
        // feels-like one; both grade by the trip's effort intensity — user
        // decision 2026-09).
        var _scInten = effortGradeOf(draft);
        var _scHeatGate = Math.min(30, 36 - _atHeatDrop(_scInten) - 1);
        var _scColdGate = 2 + Math.round(_atColdRise(_scInten) / 2);
        if (feel <= _scColdGate || temp >= _scHeatGate) {
          var tempPen = temp >= _scHeatGate ? atHeatPenalty(temp, _scInten) : atColdPenalty(feel, _scInten);
          if (tempPen > 0) {
            deductions.push({ icon: '🌡️', label: 'Temp impact', val: tempPen, pct: Math.min(100, tempPen * 10) });
            totalDed += tempPen;
          }
        }
        if (uvi >= WX_THRESH.UV) {
          deductions.push({ icon: '☀️', label: 'UV exposure', val: 5, pct: 50 });
          totalDed += 5;
        }
        // Hydration demand (mirrors atComputeTripScore) — heat × effort.
        var _scHyd = atComputeHydrationPenalty(draft, wData);
        if (_scHyd && _scHyd.canScore && _scHyd.val > 0) {
          deductions.push({ icon: '💧', label: 'Hydration demand', val: _scHyd.val, pct: Math.min(100, _scHyd.val * 5) });
          totalDed += _scHyd.val;
        }
      }
    }
  } catch (_) {}
  } // end weather-plugin gate
  // ── Gear weight deduction (mirrors atComputeTripScore) ────────
  // Gear-manager gate (user request): packed gear list is
  // gearManager-owned. With the plugin disabled the designer's
  // packWeight goal is skipped too (no gear penalty without the Gear Pack).
// The SAME helper as the hero score (atComputeTripScore), so the card and the
  // full panel can never report two different pack weights for one trip.
  var _pw2 = atPackWeightPenalty();
  if (_pw2.row) {
    if (_pw2.penalty > 0) {
      deductions.push({ icon: '⚖️', label: 'Pack weight', val: _pw2.penalty, pct: Math.min(100, _pw2.penalty * 5) });
    } else {
      deductions.push({ icon: '⚖️', label: 'Pack weight', val: 0, pct: 0 });
    }
    totalDed += _pw2.penalty;
  }
  // ── Route pacing deduction (mirrors atComputeTripScore) ────────
  var _scRoutePen = atComputeRoutePenalty(draft);
  if (_scRoutePen > 0) {
    deductions.push({ icon: '🗺️', label: 'Route pacing', val: _scRoutePen, pct: Math.min(100, _scRoutePen * 5) });
    totalDed += _scRoutePen;
  }
  // ── Night/timing safety deduction (mirrors atTripScore) ──
  var _scSafety = atComputeSafetyPenalty(draft);
  var _scNight = !!(_scSafety && _scSafety.canScore && _scSafety.val > 0);
  if (_scNight) {
    deductions.push({ icon: '🌙', label: 'Night safety', val: _scSafety.val, pct: Math.min(100, _scSafety.val * 5) });
    totalDed += _scSafety.val;
  }
  // Headlamp mirror (atTripScore parity): darkness + no packed lighting.
  if (_scNight && atHeadlampStatus() === false) {
    deductions.push({ icon: '🔦', label: 'No headlamp', val: SAFETY_NO_HEADLAMP_PENALTY, pct: 50 });
    totalDed += SAFETY_NO_HEADLAMP_PENALTY;
  }
  // Seasonal hazards mirror (atTripScore parity): tick/hunting med rows.
  var _scSeason = atComputeSeasonPenalty(draft, wData);
  if (_scSeason && _scSeason.hazards) {
    for (var _shi = 0; _shi < _scSeason.hazards.length; _shi++) {
      var _sh = _scSeason.hazards[_shi];
      deductions.push({ icon: _sh.icon, label: _sh.label, val: _sh.val, pct: Math.min(100, _sh.val * 5) });
      totalDed += _sh.val;
    }
  }
  // Render deductions.
  var list = canvas.querySelector('#ov-score-breakdown');
  if (list && typeof list.innerHTML !== 'undefined') {
    var html = '';
    for (var i = 0; i < deductions.length; i++) {
      var d = deductions[i];
      html += '<div class="ov-score-ded">' +
        '<span class="di" aria-hidden="true">' + d.icon + '</span>' +
        '<span class="dl">' + _atDedLabel(d.label) + '</span>' +
        '<span class="dv">−' + d.val + '</span>' +
        '<div class="dtrack"><div class="dfill" style="width:' + d.pct + '%;"></div></div>' +
      '</div>';
    }
    list.innerHTML = html;
  }
  // ── Base + deductions footer (localized) ─────────────────────
  var dedTotal = totalDed || (100 - score);
  atSetBind(canvas, 'ov-score-ded-total', '−' + dedTotal);
  var _scFactorN = deductions.length;
  var _scFactorSub = _scFactorN === 0
    ? _atT('widget.score.hero.factorsNone', 'No factors reduced your score')
    : (_scFactorN === 1
      ? _atT('widget.score.hero.factorsOne', '1 factor reduced your score')
      : _atT('widget.score.hero.factorsMany', '{n} factors reduced your score', { n: _scFactorN }));
  atSetBind(canvas, 'ov-scorecard-sub', _scFactorSub);
  // ── Analysis window (localized) ──────────────────────────────
  var _scWinTxt = draft.startDate || _atT('widget.score.hero.yourWindow', 'your trip window');
  var _scWindowText = _atT('widget.score.hero.analyzed', 'Analyzed: {window}', { window: _scWinTxt });
  if (draft.duration) {
    _scWindowText += Number(draft.duration) === 1
      ? ' · ' + _atT('widget.score.hero.day', '1 day')
      : ' · ' + _atT('widget.score.hero.days', '{n} days', { n: draft.duration });
  }
  atSetBind(canvas, 'ov-score-window', _scWindowText);
  // ── Border-left accent ────────────────────────────────────────
  if (card.style) {
    card.style.borderLeft = score >= 80
      ? '4px solid #10b981'
      : (score >= 60 ? '4px solid #f1c40f' : '4px solid #ff7675');
  }
}

// ── AT-14: Weather Snapshot card ────────────────────────────────
// Ports .ov-weather-card from mockup :2093. Uses live weather data
// from __tdWeatherService (same source as briefing weather card).
function atHydrateWeatherFocusCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-weather-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Fetch live weather data.
  var wData = null;
  try {
    var ws = atWxService();
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = draft.origin || '';
      var fcSource = draft.forecastSource || 'live';
      wData = ws.getWeatherData(origin || '', false, fcSource);
    }
  } catch (_) {}
  // Verify payload covers the trip's origin.
  if (wData && !_atWeatherCoversOrigin(wData, origin || '')) wData = null;
  // …and state the SAME current reading the Conditions card states (one source
  // of truth for "Now", see `_atWithSharedNow`).
  wData = _atWithSharedNow(wData, origin || '');
  var hasLive = !!(wData && wData.current);
  // ── Hero temp + description ──────────────────────────────────
  if (hasLive) {
    var nowTemp = Math.round(wData.current.temp);
    // The line reads "Now 17°C / 11°C" — the second figure is TODAY's low,
    // from the same day range the hero capsule states (a current-slot tempMin
    // is an "at the moment" band, not a day's low).
    var nowLow = atTodayHiLo(wData).lo;
    atSetBind(canvas, 'ov-wx-temp', (nowTemp != null ? nowTemp : '--') + '°C');
    atSetBind(canvas, 'ov-wx-lo', nowLow != null ? ' / ' + Math.round(nowLow) + '°C' : '');
    // Feel arrives as a string ("-8°C") — parse it instead of rounding the
    // raw string (which would render "feels like NaN°C" in demo mode).
    var _feelRaw = window.parseFeel(wData.current.feel, NaN);
    var feel2 = isNaN(_feelRaw) ? nowTemp : Math.round(_feelRaw);
    atSetBind(canvas, 'ov-wx-desc', 'feels like ' + feel2 + '°C');
    atSetBind(canvas, 'ov-wx-wind', (wData.current.wind || '--') + ' km/h');
    atSetBind(canvas, 'ov-wx-rain', (wData.current.rain || '--') + '%');
    atSetBind(canvas, 'ov-wx-uv', wData.current.uvi != null ? wData.current.uvi : '--');
    atSetBind(canvas, 'ov-weather-badge', 'Live');
    var badge = canvas.querySelector('#ov-weather-badge');
    if (badge && badge.classList) {
      badge.classList.remove('warning', 'success');
      badge.classList.add('success');
    }
  } else {
    var wxCard = canvas.querySelector('#ov-weather-card');
    if (wxCard && wxCard.style) wxCard.style.display = 'none';
    atSetBind(canvas, 'ov-wx-temp', '--°C');
    atSetBind(canvas, 'ov-wx-lo', '');
    atSetBind(canvas, 'ov-wx-desc', 'Weather data unavailable');
    atSetBind(canvas, 'ov-wx-wind', '-- km/h');
    atSetBind(canvas, 'ov-wx-rain', '--%');
    atSetBind(canvas, 'ov-wx-uv', '--');
    atSetBind(canvas, 'ov-weather-badge', 'Unconfirmed');
  }
  // ── 4-day forecast tiles ─────────────────────────────────────
  // TODO: regenerate ov-wx-spark SVG points from the whole-day list so the
  // sparkline matches the tile data instead of showing static mockup coords.
  var daysEl = canvas.querySelector('#ov-wx-days');
  if (daysEl && typeof daysEl.innerHTML !== 'undefined') {
    // The bridge's whole-day list (today first), or a payload `daily` when one
    // is already present — the tiles' own read is unchanged, they were simply
    // always empty before the fill existed.
    var daily = (wData && (wData.wholeDays || wData.daily)) ? (wData.wholeDays || wData.daily) : [];
    var dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    var html = '';
    for (var d = 0; d < 4; d++) {
      var day = daily[d] || {};
      var hi = day.tempMax != null ? Math.round(day.tempMax) + '°' : '--';
      var lo = day.tempMin != null ? Math.round(day.tempMin) + '°' : '--';
      var icon = day.icon || '⛅';
      var now = new Date();
      now.setDate(now.getDate() + d);
      var name = dayNames[now.getDay()];
      html += '<div class="ov-wx-day">' +
        '<div class="d">' + name + '</div>' +
        '<div class="i">' + icon + '</div>' +
        '<div class="h">' + hi + '</div>' +
        '<div class="l">' + lo + '</div>' +
      '</div>';
    }
    daysEl.innerHTML = html;
  }
  // ── Border accent ────────────────────────────────────────────
  if (card.style) card.style.borderLeft = '4px solid #06b6d4';
}

// Wire the weather card's acknowledge + open-detail buttons.
function atWireWeatherFocusCard(canvas) {
  if (!canvas) return;
  // Acknowledge button → call central confirm flow.
  var ack = canvas.querySelector('#ov-confirm-weather');
  if (ack && typeof ack.getAttribute === 'function' && ack.getAttribute('data-wired-wx-ack') === null) {
    ack.setAttribute('data-wired-wx-ack', '');
    ack.addEventListener('click', function () {
      if (typeof window.globalConfirmWeather === 'function') {
        try { window.globalConfirmWeather(); } catch (_) {}
      }
    });
  }
  // Open detail → open weather inspector panel + expand briefing weather card.
  var btn = canvas.querySelector('#ov-weather-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-wx-detail') !== null) return;
  btn.setAttribute('data-wired-wx-detail', '');
  btn.addEventListener('click', function () {
    try {
      // Trip context is a property of the surface (see ForecastWidget /
      // ForecastFullWidget): the Active Trip opens the SAME Forecast Detail
      // panel the dashboard opens, so it must say that this instance belongs
      // to the trip canvas — otherwise its detail view would render the plain
      // forecast while the card behind it is trip-aware.
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('weather', { activeTripSummary: true });
    } catch (_) {}
  });
}

// Format a seconds value for the hero timer: plain HH:MM:SS under 24h, and
// a days/hours/minutes readout ("4d 8h 58m") once it crosses 24h — a
// 104-hour countdown is unreadable as 104:58:15 (user request).
function atFormatHeroTimer(secs) {
  secs = Math.max(0, Math.floor(Number(secs) || 0));
  var d = Math.floor(secs / 86400);
  if (d > 0) {
    var dh = Math.floor((secs % 86400) / 3600);
    var dm = Math.floor((secs % 3600) / 60);
    return d + 'd ' + dh + 'h ' + dm + 'm';
  }
  var h = Math.floor(secs / 3600);
  var m = Math.floor((secs % 3600) / 60);
  var s = secs % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

// ── A logged break, stated on the LIVE STEP ─────────────────────────┐
// User request: "show a running break on the trail step and trip timeline
// too". The hero and the mission clock already say it; the roadmap's On Trail
// step is the other place the user looks to ask "where is the trip right now",
// and it kept reading "On Trail" through a pause the user had logged.
//
// ONE read (`WaypointCheckins.activeTripBreak`, the same one the hero and the
// clock use) and ONE correction: the chip's own state line and accessible name
// are STASHED by the roadmap hydrator (`data-rm-state` / `data-rm-afford`), so
// this swaps them while a break runs and puts back exactly what the roadmap
// wrote. Restoring from a stash instead of re-deriving the state here means the
// break display can never invent a second copy of the step vocabulary ("On
// Trail" vs "On Trail ✓" vs "Ready to Log" are the roadmap's answers, not
// this function's).
//
// Live trips only: a finished trip's open record is history, and the step's
// done-state must not be overridden by a pause from a trip that is over.
function atHydrateBreakChip(canvas, draft) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  var chip = canvas.querySelector('.ha-step[data-rm-step="ontrail"]');
  if (!chip) return;
  var brk = null;
  try {
    if (atDeriveTripState() === 'active' && typeof window !== 'undefined' && window.localStorage) {
      var WC = window.WaypointCheckins;
      if (WC && typeof WC.activeTripBreak === 'function') {
        brk = WC.activeTripBreak(window.localStorage, draft || atReadTripDraft() || {}) || null;
      }
    }
  } catch (_) { brk = null; }
  var ss = (typeof chip.querySelector === 'function') ? chip.querySelector('.ha-ss') : null;
  var base = (typeof chip.getAttribute === 'function') ? chip.getAttribute('data-rm-state') : null;
  var afford = (typeof chip.getAttribute === 'function') ? chip.getAttribute('data-rm-afford') : null;
  if (brk && brk.label) {
    if (ss) ss.textContent = '\u2615 On break';
    if (chip.classList && typeof chip.classList.add === 'function') chip.classList.add('is-break');
    // The chip's accessible name is its own aria-label, so the state line alone
    // would never be announced: the pause joins the name for the same reason.
    if (afford && typeof chip.setAttribute === 'function') {
      chip.setAttribute('aria-label', afford + ' \u2014 ' + brk.label);
    }
    return;
  }
  if (ss && base) ss.textContent = base;
  if (chip.classList && typeof chip.classList.remove === 'function') chip.classList.remove('is-break');
  if (afford && typeof chip.setAttribute === 'function') chip.setAttribute('aria-label', afford);
}

// Hydrate the hero timer + state badge.
function atHydrateHeroTimer(canvas) {
  if (!canvas) return;
  var state = atDeriveTripState();
  // Lenient draft read: the countdown only needs startDate. The strict
  // atReadTripDraft gate (origin + activity + startDate) would hide the
  // "Starts in" countdown for trips whose origin/activity aren't set, so
  // fall back to the raw draft — user request (countdown to trip start).
  var draft = atReadTripDraft() || atReadRawTripDraft() || {};
  var timerText = '--:--:--';
  var subText = 'Not started yet';
  // Timestamps come from window OR localStorage — after a reload the
  // window mirrors are gone, so a resumed trip must fall back to storage
  // (mirrors atElapsedSinceDeploy + TimerWidget).
  var _deployedRaw = (typeof window !== 'undefined' && window.mission_deployed_at) ||
    (window.localStorage && window.localStorage.getItem('mission_deployed_at'));
  var _completedRaw = (typeof window !== 'undefined' && window.mission_completed_at) ||
    (window.localStorage && window.localStorage.getItem('mission_completed_at'));
  if (state === 'active' && _deployedRaw) {
    try {
      var deployedMs = atParseDeployStamp(_deployedRaw);
      if (deployedMs != null) {
        var elapsed = Math.max(0, Math.floor((Date.now() - deployedMs) / 1000));
        timerText = atFormatHeroTimer(elapsed);
        // User request: once START TRIP is clicked the stack reads "Started"
        // and the countup starts from 00:00:00 (mission_deployed_at is
        // re-stamped at deploy time by globalDeployMission).
        subText = 'Started';
      }
    } catch (_) {}
  } else if (state === 'active') {
    // Item 22: live trip without a deploy timestamp must not read "Not
    // started yet" beside the "Live on Trail" state badge.
    subText = 'Live on Trail';
  } else if (state === 'complete') {
    if (_completedRaw) {
      try {
        var completedMs = atParseDeployStamp(_completedRaw);
        var depMs = atParseDeployStamp(_deployedRaw || _completedRaw);
        if (depMs != null && completedMs != null) {
          var dur = Math.max(0, Math.floor((completedMs - depMs) / 1000));
          timerText = atFormatHeroTimer(dur);
          subText = 'Total';
        }
      } catch (_) {}
    } else {
      subText = 'Finished';
    }
  } else if (state === 'pre-deploy' && draft.startDate) {
    try {
      var startMs = new Date(draft.startDate).getTime();
      if (!isNaN(startMs)) {
        var diff = Math.floor((startMs - Date.now()) / 1000);
        // User request: a pre-deploy trip whose planned start time has
        // already passed is stale — show the warning sub instead of a
        // meaningless clamped "Starts in 00:00:00" countdown (the banner
        // #at-ov-hero-deprecated carries the Update Trip CTA).
        if (diff < 0) {
          timerText = '00:00:00';
          subText = 'Start time passed';
        } else {
          timerText = atFormatHeroTimer(diff);
          subText = 'Starts in';
        }
      }
    } catch (_) {}
  }
  // Past-planned-end warning (user request): a deployed trip whose planned
  // end (startDate + durationDays) has passed + 60 min grace reads
  // "Past planned end · 1h 20m". Informational only — the count-up keeps
  // running and nothing is blocked or auto-completed.
  var overdue = atDeriveTripOverdue();
  if (overdue && state === 'active') {
    subText = 'Past planned end \u00B7 ' + overdue.label;
  }
  // Break awareness (user request: "the trip status and the trip timer are aware
  // of it... the active trip's hero banner too"). A break the user LOGGED is a
  // fact about where they are, so the hero must not keep counting as if they
  // were walking. ONE read: `WaypointCheckins.activeTripBreak` — it resolves
  // this trip's route key and words the pause — so the mission clock, this
  // hero, the roadmap's live step and the full panel's timeline cannot describe
  // one pause four different ways.
  if (state === 'active') {
    try {
      var _brkWc = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (_brkWc && typeof _brkWc.activeTripBreak === 'function' && window.localStorage) {
        var _brkOpen = _brkWc.activeTripBreak(window.localStorage, draft);
        if (_brkOpen && _brkOpen.label) subText = _brkOpen.label;
      }
    } catch (_) { /* break store absent — the plain elapsed copy stands */ }
  }
  // …and the LIVE STEP states it too (user request: "show a running break on
  // the trail step"). Same read, same words — see `atHydrateBreakChip`.
  try { atHydrateBreakChip(canvas, draft); } catch (_) {}
  atSetBind(canvas, 'at-hero-timer', timerText);
  atSetBind(canvas, 'at-hero-timer-sub', subText);
  // Timer color by state, driven from CSS (user request): the LIVE trip's
  // countup reads in the accent blue via a `.live` class on the stack; the
  // pre-deploy "Starts in" countdown and the complete total keep the
  // neutral text colors (the old orange countdown read like a warning —
  // amber is reserved for real advisories). No inline hex.
  var timerStack = (typeof canvas.querySelector === 'function') ? canvas.querySelector('.ha-timer-stack') : null;
  if (timerStack && timerStack.classList) {
    if (state === 'active' || state === 'complete') timerStack.classList.add('live');
    else timerStack.classList.remove('live');
    // Stale pre-deploy warning (user request): orange tint + warning icon
    // when the planned start time has passed.
    if (subText === 'Start time passed' || (overdue && state === 'active')) timerStack.classList.add('warn');
    else timerStack.classList.remove('warn');
  }
}

function atWireHeroTimer(canvas) {
  if (!canvas) return;
  atHydrateHeroTimer(canvas);
}

// ── Footer Review Warnings button (user request) ─────────────────────
// The footer hint's warning action: open the advisory briefing, then scroll
// to the Trip Insights & Warnings widget and flash it for a few seconds
// (globalScrollToInsights owns the scroll + highlight). Mirrors the hero
// warning-teaser wiring (role semantics live on the native <button>).
function atWireFooterWarnBtn(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#at-footer-warn-btn');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-footer-warn') !== null) return;
  btn.setAttribute('data-wired-footer-warn', '');
  function goWarnings() {
    // Open the same hazards review dialog used by red (serious) hazards.
    // Shows both high + med advisories in one list so the user can review
    // everything before continuing.
    try { atReviewHazards(); return; } catch (_) {}
    // Fallback: open the insights panel + scroll if atReviewHazards fails.
    try {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        window.globalOpenWidgetFullPanel('Insights');
      }
    } catch (_) {}
    try {
      if (typeof window.globalScrollToInsights === 'function') {
        var sev = 'med';
        try { var counts = atWeatherWarningCounts(); if (counts.high > 0) sev = 'high'; } catch (_) {}
        window.globalScrollToInsights(sev);
      } else {
        var target = canvas.querySelector('#slot-insights-at') || canvas.querySelector('#ov-insights-card');
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    } catch (_) {}
  }
  btn.addEventListener('click', goWarnings);
  btn.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      goWarnings();
    }
  });
}

// Footer Review gear-pack button (user request 2026-09): the footer hint's
// gear-caution action — opens the gear-checklist full panel (the same route
// the rail's Gear Pack tab takes), where the user packs + confirms the pack
// (Confirm Gear Packed → globalFinishPacking flips packedComplete → the deploy
// row re-hydrates green). Native <button> = Enter/Space for free.
function atWireFooterGearBtn(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#at-footer-gear-btn');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-footer-gear') !== null) return;
  btn.setAttribute('data-wired-footer-gear', '');
  function goGear() {
    try {
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('gear-checklist');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('gear-checklist'); } catch (_) {}
      }
    } catch (_) { /* best-effort */ }
  }
  btn.addEventListener('click', goGear);
  btn.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      goGear();
    }
  });
}

// Footer Review hydration & nutrition button (user request): the pill's action
// — opens the hydration-and-nutrition panel, the surface that picks the meals
// and states the water/food targets. Same route as the rail tab
// (`globalShowPanel`), with the inspector mount as the pre-load fallback, so
// the pill works before the shell's registry answers.
// Native <button> = Enter/Space for free.
function atWireFooterHydrationBtn(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#at-footer-hydration-btn');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-footer-hydration') !== null) return;
  btn.setAttribute('data-wired-footer-hydration', '');
  function goMeals() {
    try {
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('hydration-and-nutrition');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('hydration-and-nutrition'); } catch (_) {}
      }
    } catch (_) { /* best-effort */ }
  }
  btn.addEventListener('click', goMeals);
  btn.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      goMeals();
    }
  });
}

// ── Pre-departure checks cluster ──────────────────────────────────────────
// The persisted EXPANSION of the optional-review list. An absent record is a
// first visit and answers `true` (the list mounts open); anything unreadable
// answers the same, because the safe default here is "show the checks", not
// "hide them". See AT_PREDEP_CHECKS_KEY for the shape and owner.
function atPredepChecksPrefOpen() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    var raw = window.localStorage.getItem(AT_PREDEP_CHECKS_KEY);
    if (!raw) return true;
    var parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.expanded === 'boolean') {
      return parsed.expanded;
    }
  } catch (_) { /* unreadable → first-visit default */ }
  return true;
}

function atPredepChecksSavePref(expanded) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(AT_PREDEP_CHECKS_KEY, JSON.stringify({ expanded: !!expanded }));
  } catch (_) { /* storage full / private mode — the in-DOM state still holds */ }
}

// ONE writer for the list's open/closed state: aria-expanded on the chip (the
// control), the `hidden` attribute on the panel (the list), and — when asked —
// the persisted preference. `persist: false` is for hydration, which reflects
// state it just read and must never rewrite.
function atPredepChecksSetOpen(canvas, open, persist) {
  if (!canvas) return;
  var chip = canvas.querySelector('#at-predep-checks-chip');
  var panel = canvas.querySelector('#at-predep-checks-panel');
  var isOpen = !!open;
  if (chip) {
    if (typeof chip.setAttribute === 'function') {
      chip.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
    if (chip.classList && typeof chip.classList.toggle === 'function') {
      chip.classList.toggle('open', isOpen);
    }
  }
  if (panel) {
    if (isOpen) {
      if (typeof panel.removeAttribute === 'function') panel.removeAttribute('hidden');
      else panel.hidden = false;
    } else if (typeof panel.setAttribute === 'function') {
      panel.setAttribute('hidden', '');
    } else {
      panel.hidden = true;
    }
  }
  if (persist !== false) atPredepChecksSavePref(isOpen);
}

// The chip is the list's only control: a native <button> (Enter/Space come for
// free), toggling the panel it names with aria-controls. Re-wiring is guarded
// because the canvas re-mounts while the node may survive a repaint.
function atWirePredepChecksChip(canvas) {
  if (!canvas) return;
  // Wiring happens once per canvas mount, so this is where a fresh canvas
  // re-arms the "apply the persisted expansion on first reveal" flag.
  atPredepChecksShown = false;
  var chip = canvas.querySelector('#at-predep-checks-chip');
  if (!chip || typeof chip.getAttribute !== 'function' || typeof chip.addEventListener !== 'function') return;
  if (chip.getAttribute('data-wired-predep-checks') !== null) return;
  chip.setAttribute('data-wired-predep-checks', '');
  chip.addEventListener('click', function () {
    var open = chip.getAttribute('aria-expanded') === 'true';
    atPredepChecksSetOpen(canvas, !open);
  });
}

// User request: clicking the hero mission-score ring (#at-ov-score) scrolls
// to the Trip Score widget in the Focus grid and flashes it. Mirrors the
// header-weather block pattern (role=button + tabindex + Enter/Space). The
// ring renders as a static readout; wiring promotes it to an interactive
// control at mount (same timing as the other hero wires).
function atWireScoreRing(canvas) {
  if (!canvas) return;
  var ring = canvas.querySelector('#at-ov-score');
  if (!ring || typeof ring.getAttribute !== 'function') return;
  if (ring.getAttribute('data-wired-score-ring') !== null) return;
  ring.setAttribute('data-wired-score-ring', '');
  ring.setAttribute('role', 'button');
  ring.setAttribute('tabindex', '0');
  if (ring.style) ring.style.cursor = 'pointer';
  ring.addEventListener('click', function () {
    // User request: tapping the hero mission-score ring opens the Trip
    // Score full panel as a modal right panel (same as tapping the Score
    // widget). Falls back to scrolling to the widget if the panel can't open.
    var opened = false;
    try {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        opened = window.globalOpenWidgetFullPanel('Score') === true;
      }
    } catch (_) {}
    if (!opened) { try { globalScrollToScore(); } catch (_) {} }
  });
  ring.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ring.click();
    }
  });
}


// ── Overview-section canonical hide/show toggles ──────────────────────
// Mirrors the dashboard's .dw-section-head collapse: click the head to
// collapse/expand the section's widget grid, persist under a namespaced
// key (td_at_ov_section_collapse), keep aria-expanded + title in sync.
// Wired on every deployed-mode mount (fresh canvas nodes each time, so
// the data-ov-collapse-wired guard is defensive against double calls).
// User request: the FOCUS section always mounts EXPANDED — a previously
// collapsed focus state is never re-applied on load (the widget grid is
// the trip's primary surface; the persisted value only restores the
// secondary section). In-session collapse still works and persists, so
// the next mount simply starts fresh again.
function atWireOverviewToggles(canvas) {
  if (!canvas || typeof window === 'undefined') return;
  // Default state — focus mounts EXPANDED (the trip's primary surface);
  // the "Everything Else" secondary section mounts COLLAPSED so the AT
  // canvas opens to the primary widgets first (user request). Returning
  // users who explicitly expanded/collapsed a section keep their choice
  // via localStorage['td_at_ov_section_collapse']; only explicit boolean
  // overrides the default.
  var collapsed = { focus: false, secondary: true };
  try {
    if (window.localStorage) {
      var raw = window.localStorage.getItem(AT_OV_COLLAPSE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.secondary === 'boolean') {
            collapsed.secondary = parsed.secondary;
          }
          // collapsed.focus deliberately NOT restored — the focus grid
          // always mounts expanded (user request).
        }
      }
    }
  } catch (_) { /* best-effort */ }

  var sections = [
    { headId: 'ov-focus-head', wrapId: 'ov-focus-section', key: 'focus' },
    { headId: 'ov-secondary-head', wrapId: 'ov-secondary-section', key: 'secondary' }
  ];
  for (var si = 0; si < sections.length; si++) {
    var cfg = sections[si];
    var head = canvas.querySelector('#' + cfg.headId);
    var wrap = canvas.querySelector('#' + cfg.wrapId);
    if (!head || !wrap) continue;
    // aria-expanded lives on the head (the role=button control); the wrap
    // carries only the visual .collapsed state.
    if (collapsed[cfg.key]) {
      wrap.classList.add('collapsed');
      head.setAttribute('aria-expanded', 'false');
    } else {
      head.setAttribute('aria-expanded', 'true');
    }
    if (head.dataset.ovCollapseWired) continue;
    head.dataset.ovCollapseWired = 'true';
    // NOTE: capture head/wrap/canvas refs in the IIFE — the loop uses var,
    // so bare references would all resolve to the LAST section at click time.
    head.addEventListener('click', function (cfgRef, headRef, wrapRef, canvasRef) {
      return function () {
        var isNowCollapsed = !wrapRef.classList.contains('collapsed');
        wrapRef.classList.toggle('collapsed');
        headRef.setAttribute('aria-expanded', isNowCollapsed ? 'false' : 'true');
        // Count hidden widgets from the LIVE slots (the cnt badge is only
        // bound on the dashboard — AT never populates it, so parseInt('—')
        // would always report "0 widgets hidden").
        var n = 0;
        try {
          var slots = wrapRef.querySelectorAll('[data-widget]');
          for (var si2 = 0; si2 < slots.length; si2++) {
            var slotEl = slots[si2];
            if (!slotEl) continue;
            var hidden = false;
            try {
              hidden = slotEl.style && slotEl.style.display === 'none';
            } catch (_) { /* best-effort */ }
            if (!hidden) n++;
          }
        } catch (_) { /* best-effort */ }
        headRef.title = isNowCollapsed
          ? (n + ' widget' + (n !== 1 ? 's' : '') + ' hidden — click to expand')
          : 'Click to collapse this section';
        collapsed[cfgRef.key] = isNowCollapsed;
        try {
          if (window.localStorage) {
            window.localStorage.setItem(AT_OV_COLLAPSE_KEY, JSON.stringify(collapsed));
          }
        } catch (_) { /* best-effort */ }
      };
    }(cfg, head, wrap, canvas));
    // Keyboard support: the head is a role="button" custom control.
    head.addEventListener('keydown', function (headRef) {
      return function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (typeof e.target.click === 'function') e.target.click();
          else if (headRef && typeof headRef.click === 'function') headRef.click();
        }
      };
    }(head));
  }
}


// ─── Mode-change listener ───────────────────────────────────────────────────

function globalActiveTripOnModeChange(mode) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // P4.6-fix: Skip entirely when mode is 'designing'. TripDesignerView's
  // onChange listener fires BEFORE this one (index-shell.html include order)
  // and has already mounted the Trip Designer form. Proceeding would either
  // clear the canvas or fall through to the deployed-mode handler and mount
  // AT_CANVAS_TEMPLATE on top of the Trip Designer content.
  if (mode === 'designing') return;
  // D.3 PR-N — sync legacy mission-lock state machine so the legacy tab-change
  // gate at NavigationController.html:73-90 (which fires the
  // "Complete gear checklist to proceed." / "Trip is started and locked."
  // toasts when !window.isMissionLocked) doesn't fire incorrectly for users
  // in the new active-trip workspace. Mirrors the legacy
  // globalExecuteMissionReady / globalExecuteMissionUnlock blocks exactly.
  // Idempotent: no-op when state already matches the target mode.
  atSyncMissionLockState(mode);
  if (mode !== 'deployed') {
    const canvasClear = document.getElementById('shell-canvas');
    if (canvasClear) canvasClear.innerHTML = '';
    if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
      try { window.globalRightInspector.close(); } catch (_) { /* defensive */ }
    }
    return;
  }
  const canvas = document.getElementById('shell-canvas');
  if (!canvas) return;
  canvas.innerHTML = AT_CANVAS_TEMPLATE;
  // The template ships [data-i18n] chrome; translate it now that it is in the
  // DOM (the bridge's boot walk ran before this injection).
  atReapplyI18n();

  // Fresh-trip gear checklist baseline (user report: Gear Pack showed items
  // as already packed on a brand-new trip). The gear widgets treat the LIVE
  // checklist key (td_gear_checklist) as authoritative even when it is '{}',
  // so seeding an empty checklist here blocks the stale plan-time snapshot —
  // lastApiResult.packedItems echoes the previous session's legacy
  // gear_checklist_state — from rendering items as packed on a trip the user
  // just created. Only seeded when the key is absent: an in-progress or
  // dashboard-shared checklist is never touched. The legacy key is cleared
  // too, matching the dashboard's "Fresh trip, fresh checklist" rule so the
  // NEXT plan (edit/re-plan) starts clean.
  try {
    if (window.localStorage) {
      var isFreshGearSession = window.localStorage.getItem('td_gear_checklist') === null;
      if (isFreshGearSession) {
        window.localStorage.setItem('td_gear_checklist', '{}');
        window.localStorage.removeItem('td_gear_used_state');
        window.localStorage.removeItem('td_camp_checklist');
        window.localStorage.removeItem('td_active_trip_dead_weight_audit');
        window.localStorage.removeItem('td_active_trip_dead_weight_reviewed');
        // The HNP review flag is per-TRIP too, and it was the one review key this
        // reset left behind — so a new trip's wrap hub opened on "✓ Reviewed"
        // over a consumption log nobody had read (user report).
        window.localStorage.removeItem('td_active_trip_hnp_reviewed');
        // The ghost map is per-TRIP pack state ("packed and not in the closet"),
        // so it belongs to this reset too. It was the one pack key nothing ever
        // removed, and a ghost packed on the last trip came back as an
        // already-packed row on this one — the same report this reset was
        // written for, arriving through a second key. Routed through the owner
        // (GearPackCore, via the sanitized bridge) with the direct removal as
        // the pre-boot fallback, since this file is include-pipeline.
        //
        // STILL A DECLARED NON-OWNER WRITE (deliberate, 2026-09-29): migrating
        // this block to the owner's `resetTripPack()` seam needs the suite's
        // sandbox to publish the same `gearPackChecklistProgress` bridge the
        // app does (see TripDialerWidget.tests.js `buildSandbox` for the
        // pattern) — without it the seed never happens and
        // "deployed mount seeds an empty live checklist" fails. The WORN SPLIT
        // is cleared for this path by AT_ACTIVE_TRIP_KEYS, which now names it.
        try {
          if (typeof window.gearPackChecklistProgress === 'function'
              && typeof window.gearPackChecklistProgress.clearTripScoped === 'function') {
            window.gearPackChecklistProgress.clearTripScoped();
          } else {
            window.localStorage.removeItem('td_gear_packed_missing');
          }
        } catch (_) {
          try { window.localStorage.removeItem('td_gear_packed_missing'); } catch (_) {}
        }
      }
      window.localStorage.removeItem('gear_checklist_state');
    }
  } catch (_) {}

  // Navigation transition (user request): entering the Active Trip is a
  // NEXT navigation — the canvas slides in from the right. Also auto-scroll
  // to the top so the trip hero is the first thing the user sees.
  try {
    if (typeof window.globalAnimateCanvasEnter === 'function') {
      window.globalAnimateCanvasEnter('fwd');
    }
  } catch (_) { /* best-effort */ }
  try { canvas.scrollTop = 0; } catch (_) { /* best-effort */ }

  if (typeof window.globalRenderScenarioBanners === 'function') {
    try {
      window.globalRenderScenarioBanners(canvas, '.at-hero', 'deployed');
    } catch (_) { /* swallow — non-blocking */ }
  }

  // AT-31/32: Load confirmation state.
  tdTripConfirmState = atLoadConfirmState();
  // Load the persisted LOG MY TRIP flag so a reload of a live trip resumes
  // on the Journal step (not silently reverted to Trail).
  tdTrailLaunched = atLoadTrailLaunched();

  // Hydrate the trip-card header from the designer's draft.
  atHydrateHeaderFromDraft(canvas);
  // Trip draft fetch (PR-SEP-17): server copy is authoritative when a session
  // exists and it's not older than local; local draft is the offline/signed-out
  // fallback. This replaces the AppCache.peek-only offline path (offline-app §4.2).
  if (!atReadTripDraft()) {
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getTripDraft', 'active').then(function (serverDraft) {
          if (serverDraft && serverDraft.data && typeof serverDraft.data === 'object'
              && serverDraft.data.origin && serverDraft.data.activity && serverDraft.data.startDate) {
            try {
              window.localStorage.setItem(AT_DRAFT_KEY, JSON.stringify(serverDraft.data));
            } catch (_) { /* quota — best-effort */ }
            atHydrateHeaderFromDraft(canvas);
            atRefreshTripMapPreview(canvas);
          }
        }).catch(function (_) {
          // Fetch failed (offline, no session, etc.) — fall back to local draft
          // which atReadTripDraft already checked. Silent; mount continues.
        });
      }
    } catch (_) { /* best-effort — fetch must never break mount */ }
  }
  // Put the hero's gear surfaces in the gear-mutation chain. GearPackCore
  // announces every checklist write as `td:gear-closet-changed` (the same
  // announcement BriefingPanel already listens to), and the AT did not — so a
  // tick had no path to the hero at all. Deliberately the narrow pair, not
  // `globalUpdateTripUI`: a checkbox should repaint the two chips that state the
  // count, not re-run the stepper, the deploy CTA and the step-aware layout.
  atWireHeroGearSync(canvas);
  // Hydrate the shared Trip Map Preview card (origin pin / loaded-route
  // polyline + details) from the draft + its routeId.
  atRefreshTripMapPreview(canvas);
  // P4.2: hydrate briefing cards' expanded state from localStorage
  // BEFORE wiring click handlers — that way the handlers see the correct
  // starting aria-expanded values when they fire.
  atHydrateBriefingCards(canvas);
  // Wire the sidebar collapse/expand toggle.
  atWireSideCollapse(canvas);
  // Wire the canvas-head navigation badges (← Dashboard / ✏️ Trip Designer).
  atWireCanvasHead(canvas);
  // Wire the more menu (⋯) dropdown in the trip header.
  atWireHeaderMore(canvas);
  // Wire the hero weather block click → open the briefing. (The dedicated
  // atWireHeroWeather call below handles the click/keyboard + warning-chip
  // routing; the retired atWireHeaderWeather used a stale #at-header-weather
  // id that never existed in the template.)
  // User request: score-ring click → scroll to + flash the Trip Score widget.
  atWireScoreRing(canvas);
  // Deprecated pre-deploy trip (user request): wire the Update Trip banner.
  atWireDeprecatedBanner(canvas);
  // Footer warning action (user request): Review Warnings button → Trip
  // Insights & Warnings + flash the widget.
  atWireFooterWarnBtn(canvas);
  // Footer gear-pack caution (user request): Review gear pack button → the
  // gear-checklist full panel (confirm the pack → green state).
  atWireFooterGearBtn(canvas);
  // Footer hydration & nutrition caution (user request): the row between the
  // weather and gear check → the hydration-and-nutrition panel (pick meals).
  atWireFooterHydrationBtn(canvas);
  // Pre-departure checks cluster (user request): ONE chip for those three
  // optional reviews, expanding inline beneath the footer row. The wire also
  // re-arms the persisted-expansion flag for this fresh canvas (a repaint of
  // the same canvas must not reopen a list the user just closed).
  atWirePredepChecksChip(canvas);
  // Mission stepper: populate + wire.
  atHydrateStepper(canvas);
  atWireStepper(canvas);
  // Hero tools + the Wrap hub (journal + dead-weight audit moved here).
  atWireHeroTools(canvas);
  atWireWrapHub(canvas);
  atHydrateWrapHub(canvas);
  // Deploy button: hydrate state + wire click.
  atHydrateDeployBtn(canvas);
  atWireDeployBtn(canvas);
  // Focus grid cards — mounted via WidgetRegistry dispatch with state profiles.
  if (typeof window.WidgetRegistry === 'object' &&
      typeof window.WidgetRegistry.mountSlots === 'function') {
    // B7 PR-N: define state-based widget profiles (runs once — duplicate calls are no-ops).
    var wr = window.WidgetRegistry;
    if (typeof wr.setProfile === 'function') {
      wr.setProfile('at-pre-deploy', [
        'ActiveTripFull', 'GearPack', 'Insights', 'Score', 'Pitch', 'Journal', 'Forecast', 'HydrationTracker', 'TripDialer',
        'WeatherTimeline', 'NearbyTrails', 'Skyline', 'LunarPhase', 'CelestialOutlook', 'TrailTips', 'Notes', 'TripRoute',
        // Map + Elevation Profile must be in the pre-deploy profile too:
        // atApplyStepWidgetLayout arranges slot-map-at / slot-elevation-at
        // into the secondary grid on the pre-deploy steps, and mountProfile
        // CLEARS any slot whose widget is missing from the profile — the
        // revealed slot would otherwise sit empty (same pattern as the
        // HydrationTracker / TripDialer entries above).
        'Map', 'ElevationProfile'
      ]);
      wr.setProfile('at-active', [
        // Trip Score stays mounted WHILE ON TRAIL (user request): it was
        // missing from this profile, so mountProfile CLEARED its slot even
        // though every on-trail step layout lists 'slot-score-at' in its
        // secondary grid — the score card vanished the moment the trip
        // started. The score reads live weather + packed gear, so it stays
        // meaningful on trail; only the completed/Summary recap drops it.
        'ActiveTripFull', 'GearPack', 'Timer', 'Map', 'HydrationTracker', 'Pitch', 'Journal', 'Forecast', 'Insights', 'Score', 'TripDialer',
        'WeatherTimeline', 'NearbyTrails', 'Skyline', 'LunarPhase', 'CelestialOutlook', 'TrailTips', 'ElevationProfile', 'Notes', 'TripRoute'
      ]);
      // User request (2026-09): the finished trip's profile is a POST-TRIP
      // recap — the live/pre-trip planning widgets (Trip Score, Forecast,
      // Weather Timeline, Trip Insights) do not mount on a completed trip
      // (they make no sense in the debrief state; their slots are hidden by
      // AT_STEP_HIDDEN_SLOTS.summary). My Notes IS part of the finished
      // recap (the user asked for it on the debrief step), so it mounts
      // here.
      wr.setProfile('at-complete', [
        'Debrief', 'Journal', 'GearPack', 'Notes',
        'NearbyTrails', 'CelestialOutlook',
        // Map + Elevation Profile mount on the Summary step too — the
        // summary step layout arranges their slots into Everything Else
        // (AT_STEP_HIDDEN_SLOTS.summary does not hide them), and
        // mountProfile clears any slot missing from the profile.
        'Map', 'ElevationProfile'
      ]);
    }
    // Mount only widgets for the current trip state profile. Falls back to
    // mountSlots when mountProfile isn't available (older WidgetRegistry builds).
    var tripState = atDeriveTripState();
    var profileName = 'at-' + tripState;
    // UX audit Rec 4: opt the gear widgets into the confirm-packing CTA
    // (the dashboard's GearPack slot must NOT render it — context-less).
    // compact: the ActiveTripFull Focus-grid slot renders the compact card
    // (the right inspector mounts the full tabbed panel with no props).
    // Active Trip canvas widgets are always read-only summaries. Their edit
    // affordances route to the existing full-panel owners (Gear Pack's
    // checklist + companion modal, Journal's full editor), so the canvas
    // never exposes a second editable checklist or journal form.
    var atWidgetProps = {
      mode: 'summary',
      readOnly: true,
      activeTripSummary: true,
      showConfirm: false,
      compact: true,
      routeId: (function () {
        try {
          var d = atReadTripDraft();
          return (d && d.routeId) ? d.routeId : null;
        } catch (_) { return null; }
      })(),
    };
    // Step-aware Focus/Everything-Else split: at the GEAR step (weather
    // confirmed, gear not packed) the Focus grid shows only GearPack and
    // the other pre-deploy widgets move under "Everything Else". Must run
    // BEFORE mountProfile so widgets mount into their step-appropriate
    // grids (slots are re-parented here; mountProfile mounts wherever the
    // slots live). The call re-runs a second time inside globalUpdateTripUI
    // (invoked right after this block) — intentionally redundant, both
    // passes are idempotent via the parentNode guard.
    try { atApplyStepWidgetLayout(canvas); } catch (_) {}
    if (typeof wr.mountProfile === 'function') {
      wr.mountProfile(canvas, profileName, atWidgetProps);
    } else {
      wr.mountSlots(canvas, atWidgetProps);
    }
    // Record the profile actually applied to this canvas so a mid-session
    // state change (pre-deploy → active) can re-run mountProfile (see
    // globalUpdateTripUI) instead of leaving new-profile widgets unmounted.
    _atAppliedWidgetProfile = profileName;

    // Filter-bar refresh: the arrange pass (with its atUpdateCanvasTools
    // call) runs BEFORE widgets mount, so rebuild the pills now that the
    // profile's widgets are actually in the slots — otherwise the bar
    // renders with zero pills on first paint.
    try { atUpdateCanvasTools(); } catch (_) {}

    // ── P5.7 — Attach the canonical widget-action-menu (⋯ hide / collapse /
    // settings) onto every AT widget slot so the AT chrome matches the
    // dashboard. Pass slotId tagged 'at-' so AT hide keys stay namespaced
    // away from the dashboard slot IDs (e.g. 'slot-conditions').
    // pluginId=null disables the Settings action — appropriate for AT widgets
    // which don't link back to a single owning plugin.
    //
    // RE-MOUNT CORRECTNESS: each widget's mount() overwrites slotEl.innerHTML,
    // which wipes the ⋯ / ▾ buttons the previous attach() injected. The
    // data-wam-wired guard survives the wipe on the slot ELEMENT, so a naive
    // attach() would short-circuit and leave the slot button-less. Strip the
    // guard before each attach so the buttons come back cleanly on every
    // mode change (pre-deploy → active → complete). detach() below also
    // clears the guard, so this is defensive against both call orderings.
    // slotId source-of-truth is the template-declared `id` on each AT widget
    // slot (`slot-…-at`, see AT_CANVAS_TEMPLATE). Reading slotEl.id keeps
    // localStorage hide keys keyed by slot, not by widget name, so Dashboard's
    // `slot-conditions` and AT's `slot-conditions-at` can coexist.
    if (typeof window !== 'undefined' && window.widgetActionMenu &&
        typeof window.widgetActionMenu.attach === 'function') {
      var atSlots = canvas.querySelectorAll('[data-widget]');
      for (var ai = 0; ai < atSlots.length; ai++) {
        var atSlotEl = atSlots[ai];
        var atWidgetName = atSlotEl.getAttribute('data-widget');
        if (!atWidgetName) continue;
        if (!atSlotEl.id) {
          // Template-declared id is required (= localStorage hide-key source-of-truth).
          // Skip + warn so a future template edit that drops an id surfaces as a DevTools
          // signal rather than silently producing a widget with no ⋯ menu.
          console.warn('AT widget slot missing id (skipped):', atWidgetName);
          continue;
        }
        try {
          atSlotEl.removeAttribute('data-wam-wired');  // clear stale guard so attach re-injects ⋯ buttons after innerHTML wipe
          window.widgetActionMenu.attach(
            atSlotEl,
            atWidgetName,
            null,    // pluginId — disable Settings action in AT
            atSlotEl.id
          );
        } catch (_) { /* best-effort — never break the mount step */ }
      }
    }

    // ── Deferred widget-state + WAM re-apply ──────────────────
    // Async widgets re-render their DOM after mount, wiping mini state
    // and WAM menus. Two-pass deferred re-apply mirrors DashboardView.
    var _atReapplyAfterAsync = function () {
      try {
        if (typeof window === 'undefined' || !window.localStorage || !canvas || !canvas.isConnected) return;
        var raw = window.localStorage.getItem('td_widget_state');
        var state = raw ? JSON.parse(raw) : {};
        var atSlots = canvas.querySelectorAll('[data-widget]');
        for (var ai = 0; ai < atSlots.length; ai++) {
          var as = atSlots[ai];
          var an = as.getAttribute('data-widget');
          if (!an || !as.isConnected || as.style.display === 'none') continue;
          // Mini-state re-apply. The DESIRED state is a persisted per-widget
          // choice when there is one, else whatever the slot currently
          // carries — the step layout collapses the whole "Everything else"
          // grid by default and only user-set choices get a
          // td_widget_state entry, so a persisted-only check missed every
          // async widget that re-rendered itself back to a full (clipped)
          // body. setWidgetState re-applies the DOM state on every call, so
          // only the stale-wrapper case actually reaches it.
          if (typeof window.WidgetRegistry === 'object' &&
              typeof window.WidgetRegistry.setWidgetState === 'function') {
            var desired = (state[an] === 'mini' || state[an] === 'expanded')
              ? state[an]
              : window.WidgetRegistry.getWidgetState(as);
            var wrapper = as.querySelector(':scope > .widget');
            if (wrapper && wrapper.getAttribute('data-widget-state') !== desired) {
              window.WidgetRegistry.setWidgetState(as, desired);
            }
          }
          // WAM re-attach (async renders wipe the ⋯ menu)
          if (!as.querySelector('.wam-trigger') &&
              typeof window.widgetActionMenu === 'object' &&
              typeof window.widgetActionMenu.attach === 'function') {
            as.removeAttribute('data-wam-wired');
            window.widgetActionMenu.attach(as, an, null, as.id || null);
          }
        }
      } catch (_) { /* best-effort */ }
      // AT-37: async widgets render their .widget card AFTER the mount-time
      // sync — re-run the section empty-state sync so a late-rendered
      // widget hides the message instead of leaving it stale on screen
      // (both Focus and Everything-Else).
      try { atSyncSectionEmptyStates(); } catch (_) {}
    };
    setTimeout(_atReapplyAfterAsync, 500);
    setTimeout(_atReapplyAfterAsync, 1500);
  }
  else {
    // Legacy fallback for smoke tests that may not have WidgetRegistry.
    try { canvas.querySelector('[data-widget="Insights"]').innerHTML = '…'; } catch (_) {}
    try { canvas.querySelector('[data-widget="Score"]').innerHTML = '…'; } catch (_) {}
    try { canvas.querySelector('[data-widget="Timer"]').innerHTML = '…'; } catch (_) {}

    try { canvas.querySelector('[data-widget="Pitch"]').innerHTML = '…'; } catch (_) {}
  }
  // AT-31/32: Sync all UI from confirm state.
  globalUpdateTripUI(canvas);
  // Apply persisted widget visibility/order for the AT grids (mirrors the
  // dashboard arrange; no-op when the ov grids or overrides are absent).
  try { globalArrangeActiveTripWidgets(); } catch (_) {}
  // Canonical overview hide/show toggles — click the Focus / Everything-Else
  // heads to collapse their grids; state persisted + restored per mount.
  try { atWireOverviewToggles(canvas); } catch (_) {}
  // Set inspector content so it's ready when user clicks to open, but
  // don't auto-open — user opens panels from sidebar or roadmap buttons.
  // hideFullscreen (user request — TODO): the AT right panel IS the full
  // widget set, so the sheet-head ⛶ Full screen toggle is redundant; the
  // InspectorSlot hides it for this content (restored on next mountPanel).
  if (window.globalRightInspector) {
    try {
      window.globalRightInspector.setContent(AT_INSPECTOR_TEMPLATE, { hideFullscreen: true });
    } catch (e) {}
  }
  // Mount Full widgets (journal + inspector panels)
  try { if (window.mountJournalFull) window.mountJournalFull(document.getElementById('at-insp-journal')); } catch (_) {}
  // Mount Full widgets (extracted inspector panels) — each reads draft + hydrates.
  try { if (window.mountWeatherFull) window.mountWeatherFull(document.getElementById('at-insp-weather')); } catch (_) {}
  try { if (window.mountInsightsFull) window.mountInsightsFull(document.getElementById('at-insp-insights')); } catch (_) {}
  try { if (window.mountScoreFull) window.mountScoreFull(document.getElementById('at-insp-score')); } catch (_) {}
  try { if (window.mountCelestialFull) window.mountCelestialFull(document.getElementById('at-insp-celestial')); } catch (_) {}
  try { if (window.mountTimerFull) window.mountTimerFull(document.getElementById('at-insp-timer')); } catch (_) {}
  // User request (2026-08): the legacy Hydration panel (at-insp-hydration /
  // HydrationFullWidget) is REMOVED — the Hydration Tracker Full is the
  // canonical hydration surface and the only one mounted.
  try { if (window.mountHydrationTrackerFull) window.mountHydrationTrackerFull(document.getElementById('at-insp-hydration-tracker')); } catch (_) {}
  try { if (window.mountPackWeightSummaryFull) window.mountPackWeightSummaryFull(document.getElementById('at-insp-pack-weight')); } catch (_) {}
  try {
    // activeTripSummary is the flag the elevation surfaces branch on to describe
    // the TRIP's own route (js/elevation-profile.mjs resolveRoute) — the same
    // signal MapWidget/JournalWidget use. Without it this panel charted whatever
    // the saved-route library happened to hold first, i.e. a route the trip was
    // not on (user report). `routeId` stays for the library association.
    var _epDraft = atReadTripDraft() || {};
    if (window.mountElevationProfileFull) {
      window.mountElevationProfileFull(document.getElementById('at-insp-elevation'), {
        routeId: _epDraft.routeId || null,
        activeTripSummary: true
      });
    }
  } catch (_) {}
  try { if (window.mountGearFull) window.mountGearFull(document.getElementById('at-insp-gear')); } catch (_) {}
  try { if (window.mountMapFull) window.mountMapFull(document.getElementById('at-insp-map')); } catch (_) {}
  // Legacy DebriefFull retired (user request): the routed 'summary' panel
  // (mountSummaryFull) is the single right-panel summary — no duplicate
  // tiles mount here anymore.
  try { if (window.mountPitchFull) window.mountPitchFull(document.getElementById('at-insp-pitch')); } catch (_) {}
  try { if (window.mountNotesFull) window.mountNotesFull(document.getElementById('at-insp-notes')); } catch (_) {}

  // ── Populate the Gear Pack right panel when GearPack is in the active
  // profile (user request: the weight/category cards are wrapped in ONE
  // .at-side-gear panel, revealed by the Gear Pack rail tab). The panel
  // chrome + visibility is owned by globalShowPanel routing; here we only
  // mount the widgets so the panel is ready when opened.
  var gearPackSlot = canvas.querySelector && canvas.querySelector('#slot-gearpack-at');
  var gearPackVisible = gearPackSlot && gearPackSlot.children.length > 0 &&
    gearPackSlot.querySelector('.at-card');
  if (gearPackVisible) {
    atMountGearSideWidgets();
    // Closet-drift toasts: on return to an active trip, alert the user to
    // gear-closet changes since the pack baseline (weight edits, lighter
    // alternatives, ghost-packed items now in the closet). One-shot per
    // mount — the widget refreshes its baseline so each change surfaces
    // exactly once.
    atRunClosetDriftCheck();
  }

  // AT-30: Register panels and show the default panel based on trip state.
  // User request: the sidebar mirrors the stepper — with the journal plugin
  // disabled there IS no journal panel, so never default into it (complete
  // trips land on summary, trail-launched live trips stay on the Active
  // Trip panel). Same atIsPluginEnabled('journal') gate as the stepper.
  var _jrnOn = atIsPluginEnabled('journal');
  var _defaultPanel = 'briefing';
  try {
    var _cs = tdTripConfirmState || atLoadConfirmState();
    var _tripState = _cs.tripState || atDeriveTripState();
    if (_tripState === 'complete') {
      // Wrap is a summary/debrief destination; Journal remains a tool
      // reachable from the hero/rail instead of replacing the wrap surface.
      _defaultPanel = 'summary';
    } else if (_tripState === 'active') {
      // User request: resuming a live trip opens the dedicated Active Trip
      // panel (at-side-activetrip-panel) + highlights the 🚀 Active tab.
      // Once LOG MY TRIP was tapped (persisted tdTrailLaunched) the Journal
      // panel (at-side-journal-panel) is the default instead — reload must
      // not revert the user back to the Trail step.
      _defaultPanel = (tdTrailLaunched && _jrnOn) ? 'journal' : 'activetrip';
    } else {
      // pre-deploy: show the first uncompleted step. The roadmap is the
      // three-phase Brief → On Trail → Wrap — Gear is an OPTIONAL tool, not
      // a step, so weather-confirmed always advances to the depart/ready
      // state and NEVER opens the gear-checklist panel (user request: the
      // sidebar must not move to the Gear Pack button or mount the Gear
      // Pack Companion when resuming a trip; gear is available on demand
      // from its own tool surfaces). The Plan panel was removed (user
      // request) — the Briefing panel is the single pre-deploy side
      // surface whether or not weather is confirmed.
      _defaultPanel = 'briefing';
    }
  } catch (_) { _defaultPanel = 'briefing'; }
  // The mount-time default routes to the current step's SIDE panel — it
  // must never pop the full-screen Gear Pack edit modal on restart / when
  // opening the active trip (user report). { noModal: true } is honored by
  // the gear-checklist routing; explicit user actions (rail tab, stepper
  // chip, Edit Pack) still open the full edit surface.
  window.globalShowPanel(_defaultPanel, { noModal: true });
  // Wire the journal sidebar input/button (defined in AT_INSPECTOR_TEMPLATE).
  atWireJournalSidebar();
}

// ─── Trip-designer draft hydration (unchanged from P4.1) ─────────────────────

// Trip weather envelope → the hero's whole-trip weather chip
// (docs/weather-providers.md). Reads the envelope persisted in the
// deployed handoff, RE-ANCHORS it to the trip's remaining route from the
// route-scoped check-ins (the same routeKey the Trip Route card's check-in and
// ActiveTripFullWidget use), and renders a compact label. Returns '' (chip
// hidden) when the handoff has no envelope, or no envelope helper loaded.
function atTripEnvelopeChipText(draft) {
  if (!draft || !draft.tripEnvelope) return '';
  var env = draft.tripEnvelope;
  try {
    if (typeof window !== 'undefined' && window.WaypointCheckins && window.localStorage
        && typeof window.tdTripEnvelopeRemaining === 'function') {
      var routeKey = atRouteKey(draft);
      var checkins = window.WaypointCheckins.loadCheckins(window.localStorage, routeKey);
      env = window.tdTripEnvelopeRemaining(env, checkins) || env;
    }
  } catch (_) { /* best-effort — fall back to the full-trip envelope */ }
  var label = '';
  if (typeof window !== 'undefined' && typeof window.tdTripEnvelopeSummary === 'function') {
    try {
      var sum = window.tdTripEnvelopeSummary(env);
      if (sum) {
        label = sum.tempText + ' · 💨' + sum.windText;
        var hz = (sum.hazards || []).map(function (h) { return h.icon; }).join('');
        if (hz) label += ' · ' + hz;
        if (sum.reanchored) label += ' · ' + sum.reanchoredLabel;
        else if (sum.basis !== 'forecast') label += ' · ' + sum.basisLabel;
      }
    } catch (_) { /* fall through to the minimal format below */ }
  }
  if (!label && env && env.lo != null && env.hi != null) {
    label = Math.round(env.lo) + '–' + Math.round(env.hi) + '°C';
    if (env.wind != null) label += ' · 💨' + Math.round(env.wind) + ' km/h';
  }
  return label;
}

function atHydrateHeaderFromDraft(canvas) {
  if (!canvas) return;
  // Raw (ungated) read — the hero shows whatever the draft carries, so it uses
  // the module's own reader instead of re-implementing localStorage access.
  var draft = atReadRawTripDraft();
  // Cover photo banner: only render when draft.photoUrl is a validated
  // http(s) URL. The banner sits behind the hero content with a bottom
  // scrim so the title/chips stay readable on any photo. The journal
  // stores its cover photo on a separate localStorage key (journal_draft),
  // so fall back there when the main draft has no photo.
  var heroEl = canvas && typeof canvas.querySelector === 'function'
    ? canvas.querySelector('.at-hero')
    : null;
  if (heroEl) {
    var photoUrl = (draft && (draft.photoUrl || draft.coverPhoto)) || '';
    var safePhoto = '';
    if (typeof photoUrl === 'string' && /^https?:\/\//i.test(photoUrl.trim())) {
      safePhoto = photoUrl.trim();
    }
    // Journal cover photo fallback (journal_draft.photoUrl).
    if (!safePhoto && typeof window !== 'undefined' && window.localStorage) {
      try {
        var jRaw = window.localStorage.getItem('journal_draft');
        if (jRaw) {
          var jDraft = JSON.parse(jRaw);
          if (jDraft && typeof jDraft === 'object') {
            var jPhoto = jDraft.photoUrl || jDraft.coverPhoto || '';
            if (typeof jPhoto === 'string' && /^https?:\/\//i.test(jPhoto.trim())) {
              safePhoto = jPhoto.trim();
            }
          }
        }
      } catch (_) { /* malformed journal draft — ignore */ }
    }
    var banner = canvas.querySelector('#at-hero-banner');
    var bannerImg = canvas.querySelector('#at-hero-banner-img');
    if (banner && bannerImg) {
      if (safePhoto) {
        bannerImg.src = safePhoto;
        banner.hidden = false;
        heroEl.classList.add('has-banner');
      } else {
        banner.hidden = true;
        try { bannerImg.removeAttribute('src'); } catch (_) {}
        heroEl.classList.remove('has-banner');
      }
    }
  }
  const titleEl = canvas.querySelector('[data-bind="at-trip-title"]');
  if (titleEl && draft) {
    // Hero title (user request: the trip name must live at at-trip-title):
    // prefer the user's trip name FIRST — independent of whether the
    // draft carries an origin — then fall back to the friendly
    // origin → destination (atFormatLocation shortens/resolves raw pasted
    // coordinates so they never leak into the title). Any non-empty name
    // (typed or auto-generated, including the designer's 'Outing' /
    // 'My Adventure' seeds) wins over the location fallback — the
    // Dashboard hero shows the same name, so both surfaces agree. The
    // improved designer autofill bakes the destination into the name
    // ("Scenic Hike to Summit Ridge"), so the "→ destination" suffix is
    // appended only when the name does NOT already name the destination
    // — never "... to Summit Ridge → Summit Ridge".
    var tripName = String(draft.tripName || '').trim();
    var toLoc = (draft.destinationName || draft.destination || '');
    if (toLoc) toLoc = atFormatLocation(toLoc, toLoc);
    var heroTitle = '';
    if (tripName) {
      var toSeg = toLoc ? String(toLoc).split(/[,:;–—]/)[0].trim().toLowerCase() : '';
      var nameHasDest = !!toSeg && tripName.toLowerCase().indexOf(toSeg) !== -1;
      heroTitle = (toLoc && !nameHasDest) ? (tripName + ' → ' + toLoc) : tripName;
    } else if (draft.origin) {
      var fromLoc = atFormatLocation(draft.originName || draft.origin, '');
      heroTitle = toLoc
        ? (fromLoc + ' → ' + toLoc)
        : (fromLoc + ' · ' + _atT('at.hero.activeSuffix', 'Active Trip'));
    } else {
      heroTitle = _atT('at.hero.titleFallback', 'Trip Active');
    }
    titleEl.textContent = heroTitle || _atT('at.hero.titleFallback', 'Trip Active');
    // One-line description: shown beneath the title when draft.desc or
    // draft.description is set. Clamped to 2 lines via CSS.
    var descEl = canvas.querySelector('#at-hero-desc');
    var descTextEl = canvas.querySelector('[data-bind="at-hero-desc"]');
    if (descEl && descTextEl && draft) {
      var descVal = String(draft.desc || draft.description || '').trim();
      if (descVal) {
        descTextEl.textContent = descVal;
        descEl.hidden = false;
      } else {
        descEl.hidden = true;
      }
    }
  }
  // Row-2 CANONICAL trip-summary chips (user request): location · activity ·
  // crew · start · duration, hydrated via the shared TripSummaryChips
  // component — the SAME ordering + formatters as the Trip Designer hero, so
  // every surface reads identically. Location shows the origin when the user
  // has entered one; empty chips stay hidden (no placeholder pills). The
  // AT-only extras (day · intensity · distance · elevation) keep the
  // atHydrateHeroStat contract below.
  var actLabel = '';
  var actEmoji = '🏔️';
  if (draft && draft.activity) {
    if (draft.activity === 'custom') {
      actLabel = draft.customActivityName || 'Custom activity';
      actEmoji = (typeof tdExtractCustomEmoji === 'function' && tdExtractCustomEmoji(draft.customActivityName)) || '✏️';
    } else {
      actLabel = String(draft.activity);
    }
  }
  atSyncTripChips(canvas, draft, actEmoji);
  // Current-location band: the hero's PRIMARY "where am I" indicator (user
  // request — the small row-2 chip hid on hover and was easy to miss). The
  // chip stays in step underneath so the row never contradicts the band.
  atHydrateCurrentLoc(canvas, draft);
  atSyncCurrentLocChip(canvas, draft);
  atHydrateChipsHint(canvas, draft);
  // Effort grade: the canonical shared resolver (effortGradeOf) so the badge is
  // never blank when the activity implies a grade (walk→low, hike→mod,
  // cycle→high, run→veryHigh) even if the user never explicitly chose intensity, and so it
  // states the SAME grade the Conditions card, hydration and pacing computed.
  var intensityVal = effortGradeOf(draft) || '';
  // Day chip: the trip day derived from draft.todayDay (defaults to 1,
  // same fallback as the Today card) — the hero Day badge lives in the
  // canonical chip row now (user request), not as a standalone Row-1 pill.
  // User request: with a duration set, the badge reads "Day 1/2" (day /
  // total days); when the duration is LESS than a day (quick loop) there
  // is no day concept, so the badge is hidden entirely.
  var dayNum = draft && draft.todayDay != null ? draft.todayDay : 1;
  var dayLabel = 'Day ' + dayNum;
  if (draft && typeof draft.durationDays === 'number') {
    var totalDays = Math.max(1, Math.round(draft.durationDays));
    if (draft.durationDays >= 1 && totalDays >= 2) {
      dayLabel += '/' + totalDays;
    } else {
      // No day to be on: a sub-day loop has none, and a ONE-DAY trip's
      // "Day 1/1" is a fraction that cannot change (user request: "in this
      // case we don't need to show this. as it is only 1 day's trip so the
      // 1/1 is not useful"). Only a trip that spans MORE than one day earns
      // the chip.
      dayLabel = '';
    }
  }
  atHydrateHeroStat(canvas, 'day', dayLabel);
  atHydrateHeroStat(canvas, 'intensity', intensityVal
    ? intensityVal.charAt(0).toUpperCase() + intensityVal.slice(1) : '');
  // Rich hero weather block (condition icon + hi/lo temps + summary +
  // warning chips). Uses live weather when available; falls back to the
  // intensity heuristic otherwise.
  atHydrateHeroWeather(canvas, draft);
  // Hero row-2 extra badges: distance · elevation. Shown ONLY when the
  // draft carries a real value (no empty "--" pills). Duration lives in the
  // canonical chip row (TripSummaryChips) — never duplicated here.
  atHydrateHeroStat(canvas, 'distance', atHeroDistanceLabel(draft && draft.distance));
  // Elevation: the designer now stores the loaded route's ascent as
  // draft.ascent, so the badge renders instead of staying permanently hidden.
  atHydrateHeroStat(canvas, 'elevation', draft && typeof draft.ascent === 'number' && draft.ascent > 0
    ? String(Math.round(draft.ascent)) + ' m' : '');
  // Trip weather envelope chip — the whole trip's weather, re-anchored to the
  // remaining route from the check-ins (docs/weather-providers.md).
  var atEnvText = atTripEnvelopeChipText(draft);
  atHydrateHeroStat(canvas, 'envelope', atEnvText);
  try {
    var atEnvChip = canvas.querySelector('.ha-stat[data-stat="envelope"]');
    if (atEnvChip && atEnvText && atEnvChip.setAttribute) atEnvChip.setAttribute('title', atEnvText);
  } catch (_) { /* badge may be missing in test stubs */ }
  // Mockup v2 BPW chip: base pack weight from the REAL pack (see
  // atHydrateHeroBpw) — hidden when nothing is packed, green (UL) when
  // under the 4.5 kg target.
  atHydrateHeroBpw(canvas);
  // Gear packed chip: packed/total from the live checklist — hidden when the
  // gearManager plugin is off.
  atHydrateHeroGearPacked(canvas);
  try { atHydrateHeroHydration(canvas); } catch (_) { /* best-effort */ }
  // Day + Time badge beside the trip name (Trip Designer hero reuse — the
  // same formatStartBadge formatter + draft.startDate the designer badge
  // uses). Hidden when the start is unset or the shared component is absent.
  var atStartBadge = canvas.querySelector('[data-bind="at-hero-start"]');
  var atStartDay = canvas.querySelector('[data-bind="at-hero-start-day"]');
  var atStartTime = canvas.querySelector('[data-bind="at-hero-start-time"]');
  if (atStartBadge && atStartDay && atStartTime) {
    var atStartParts = (window.TripSummaryChips && typeof window.TripSummaryChips.formatStartBadge === 'function')
      ? window.TripSummaryChips.formatStartBadge(draft && draft.startDate)
      : atHeroStartParts(draft && draft.startDate);
    if (atStartParts) {
      atStartDay.textContent = atStartParts.day;
      atStartTime.textContent = atStartParts.time;
      atStartBadge.hidden = false;
    } else {
      atStartBadge.hidden = true;
    }
  }
  atHydrateOutboxPill(canvas);
  // Merged hero pills must run LAST — after the canonical chip hydration
  // (syncChips) AND the stat hydration (distance) so each pair's
  // visibility reflects the final hidden state of its children.
  atSyncChipPairs(canvas);
}

// ── Merged hero pills (user request) ──────────────────────────────────
// The hero chip row renders date+duration and activity · intensity · distance
// as ONE pill each (.trip-chip-pair) — the same pairing on BOTH heroes
// (dashboard markup is the reference). Each pair's visibility follows its
// children (a pair with only one populated chip still shows as a single
// pill); the highlighted activity chip tints the whole activity-dist pair
// green.
function atSyncChipPairs(canvas) {
  // Shared by the Active Trip hero (#at-hero-chips) and the Dashboard hero
  // (#dashboard-trip-chips) — the dashboard passes its heroRoot, which
  // contains the trip-chip row.
  var row = (canvas && typeof canvas.querySelector === 'function')
    ? (canvas.querySelector('#at-hero-chips') || canvas.querySelector('#dashboard-trip-chips')) : null;
  if (!row || typeof row.querySelectorAll !== 'function') return;
  var pairs = row.querySelectorAll('[data-chip-pair]');
  for (var i = 0; i < pairs.length; i++) {
    var pair = pairs[i];
    var kids = (typeof pair.querySelectorAll === 'function')
      ? pair.querySelectorAll('.trip-chip') : [];
    var anyVisible = false;
    var hasHighlight = false;
    for (var j = 0; j < kids.length; j++) {
      if (!kids[j].hidden) anyVisible = true;
      if (kids[j].classList && typeof kids[j].classList.contains === 'function'
          && kids[j].classList.contains('highlight')) hasHighlight = true;
    }
    pair.hidden = !anyVisible;
    var tinted = hasHighlight && anyVisible;
    if (pair.classList && typeof pair.classList.toggle === 'function') {
      pair.classList.toggle('is-highlight', tinted);
    }
    if (tinted) {
      // The pair carries the green tint — drop the child's .highlight so
      // the merged pill renders as ONE tone (the child class would
      // otherwise paint a separate green segment inside the pill).
      for (var k = 0; k < kids.length; k++) {
        if (kids[k].classList && typeof kids[k].classList.remove === 'function') {
          kids[k].classList.remove('highlight');
        }
      }
    }
  }
}

// ── Outbox pending-upload pill (offline-app proposal §3.2) ─────────────
// Shows ⏳ Pending upload beside the trip name while the trip's save is
// queued in the offline outbox (saved offline, uploads on reconnect); hides
// the moment the outbox flushes. The SOURCE OF TRUTH is the outbox queue
// (window.OfflineOutbox.pending()), never persisted metadata — so a stale
// pill can never survive a completed upload or a logout wipe.
function atHydrateOutboxPill(canvas) {
  var pill = (canvas && typeof canvas.querySelector === 'function')
    ? canvas.querySelector('[data-bind="at-outbox-pill"]') : null;
  if (!pill) return;
  var labelEl = (typeof pill.querySelector === 'function')
    ? pill.querySelector('[data-bind="at-outbox-pill-label"]') : null;
  if (labelEl) {
    try { labelEl.textContent = _atBriefingT('at.outbox.pending', 'Pending upload'); } catch (_) {}
  }
  var update = function () {
    try {
      if (typeof window === 'undefined' || !window.OfflineOutbox ||
          typeof window.OfflineOutbox.pending !== 'function') {
        pill.hidden = true;
        return;
      }
      window.OfflineOutbox.pending().then(function (items) {
        var hasTripSave = Array.isArray(items) &&
          items.some(function (it) { return it && it.kind === 'trip.save'; });
        pill.hidden = !hasTripSave;
      }).catch(function () { pill.hidden = true; });
    } catch (_) { pill.hidden = true; }
  };
  update();
  // Flip to hidden the moment a flush completes (uploaded or exhausted).
  try {
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.on === 'function') {
      window.PluginEventBus.on('offline-outbox', 'flushed', update);
    }
  } catch (_) { /* best-effort */ }
}

// ── Canonical row-2 chips (TripSummaryChips delegation) ─────────────
// Hydrates the five canonical chips (#at-hero-chips) via the shared
// TripSummaryChips component — the SAME code path the Trip Designer hero
// uses, so both surfaces read identically (user request). Falls back to
// hiding every canonical chip when the component isn't wired (test-sandbox
// edge), so the row never renders empty pill chrome.
function atSyncTripChips(canvas, draft, activityEmoji) {
  if (!canvas || !draft) return;
  try {
    var row = canvas.querySelector('#at-hero-chips');
    if (!row) return;
    if (window.TripSummaryChips && typeof window.TripSummaryChips.syncChips === 'function') {
      window.TripSummaryChips.syncChips(row, {
        location: draft.originName || draft.origin,
        activity: draft.activity,
        customActivityName: draft.customActivityName,
        crew: draft.crew,
        startDate: draft.startDate,
        durationDays: draft.durationDays,
        // The trip's SHAPE rides with the length. An overnight plan stores a
        // FRACTIONAL durationDays (the distance to tomorrow's sunrise), so
        // without it the chip read those hours through the quick-trip lens —
        // "⚡ Quick Trip · 14h" for a trip that camps (user report). The raw
        // spellings are handed over as they are: TripSummaryChips.
        // resolveDurationSource is the ONE place that decides what they mean,
        // so this surface cannot drift from the designer hero or the dashboard
        // (see _atIsOvernightTrip for the same vocabulary elsewhere).
        durationSource: draft.durationSource,
        tripType: draft.tripType,
        duration: (typeof draft.duration === 'string') ? draft.duration : undefined,
        activityIcon: activityEmoji,
        // User request: the AT hero duration chip carries the trip type
        // ('⛺ 2-Day Trip · 2d') with the designer's td-rng-type green
        // treatment instead of the plain '⏱ 2d' pill — one glance tells
        // both the type and the length.
        durationType: true
      });
      // Mockup v2: the activity chip is the highlighted "What" pill
      // (green accent) — the canonical chips row's highlighted sibling.
      // Scoped to the AT hero via `.at-hero .trip-chip.highlight` so the
      // shared TripSummaryChips chrome stays untouched.
      try {
        var actChip = row.querySelector('[data-chip="activity"]');
        if (actChip && actChip.classList && typeof actChip.classList.add === 'function') {
          actChip.classList.add('highlight');
        }
      } catch (_) { /* chip row may be a stub — cosmetic only */ }
      return;
    }
    // Component absent — hide every canonical chip AND the row so it never
    // renders empty pill chrome (same contract as the designer's fallback).
    var chips = row.querySelectorAll('[data-chip]');
    for (var i = 0; i < chips.length; i++) chips[i].hidden = true;
    if (row.style) row.style.display = 'none';
  } catch (_) { /* row may be missing in test stubs */ }
}

// Route waypoints for the active trip. The resolution rule (inline geometry,
// then the saved route named by routeId) is owned by RouteUiHelpers
// (js/route-ui-helpers.mjs, loaded before this view by index-shell.html) so
// the hero band, the check-in widget and the trip dialer can never disagree
// about which route the trip is on.
function atResolveRouteWaypoints(draft) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.readActiveRouteWaypoints === 'function') {
      return window.RouteUiHelpers.readActiveRouteWaypoints(draft) || [];
    }
  } catch (_) { /* best-effort — no route geometry is a valid state */ }
  return [];
}

// The route-scoped bucket check-ins/pace belong to (shared rule — the check-in
// widget and the Active Trip full panel write the same key).
function atRouteKey(draft) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
      return window.RouteUiHelpers.activeRouteKey(draft);
    }
  } catch (_) { /* fall through to the local rule */ }
  return (draft && draft.routeId) ? String(draft.routeId) : 'default';
}

// Canonical "where am I" for the hero: the check-in pointer (first waypoint
// with no check-in — the SAME pointer the check-in widget and the trip
// weather envelope re-anchor read). Returns null when the trip has no route
// waypoints (nothing honest to point at).
function atCurrentLocation(draft) {
  var wps = atResolveRouteWaypoints(draft);
  if (!wps.length || typeof window === 'undefined' || !window.WaypointCheckins
      || typeof window.WaypointCheckins.currentWaypoint !== 'function') {
    return null;
  }
  var routeKey = atRouteKey(draft);
  var checkins = [];
  try { checkins = window.WaypointCheckins.loadCheckins(window.localStorage, routeKey) || []; } catch (_) { checkins = []; }
  var current = null;
  try { current = window.WaypointCheckins.currentWaypoint(wps, checkins); } catch (_) { current = null; }
  var complete = false;
  try { complete = window.WaypointCheckins.isComplete(wps, checkins); } catch (_) { complete = false; }
  return { waypoints: wps, current: current, complete: complete, total: wps.length };
}

// ── Place display names for the hero's "where am I" surfaces ──────────
// A waypoint picked on the map is stored with a RAW coordinate name
// ("38.9840, -3.9298"). When that point IS the user's saved home base, the
// coordinates are strictly worse copy than the name the user already gave
// the place: nobody reads "next: 38.9840, -3.9298" as "you are at home".
// The band and the matching row-2 chip resolve through this ONE helper so
// the two surfaces can never disagree, and the label reuses the shell's
// existing key for exactly this case (location.homeBase) rather than
// inventing a second phrase for it.
//
// "Is this label a coordinate or a name?" is NOT answered here. It is the
// shared owner's (RouteUiHelpers.isCoordinateLabel / .coordinatePair —
// js/route-ui-helpers.mjs, loaded before this view by index-shell.html),
// alongside tripPlaceLabel for the "what do we CALL this end" question.
// This file used to carry its own regex, one of four private copies with
// four different separator rules: the hero's matched a comma only, so a
// waypoint stored as "38.9840 -3.9298" kept its numbers here while the Trip
// Dialer read the very same label as a coordinate. A missing bridge leaves
// the label untouched — the conservative reading, and this view never
// invents a name for a place it cannot resolve.
/** The home-label family, asked without depending on the designer's global
 *  being loaded yet (this view also runs standalone in tests): the designer's
 *  `tdIsHomeLabel` when present, else the same literals inline. */
function atIsHomeLabel(value) {
  try {
    if (typeof tdIsHomeLabel === 'function') return !!tdIsHomeLabel(value);
  } catch (_) { /* not loaded — fall through */ }
  var v = String(value == null ? '' : value).trim().toLowerCase();
  if (typeof v.normalize === 'function') {
    try { v = v.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* keep raw */ }
  }
  return v === 'my location' || v === 'mylocation' || v === 'home base' || v === 'homebase'
    || v === 'mi ubicacion' || v === 'base' || v === 'base de inicio';
}

function atPlaceSeams() {
  try {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    return (RH && typeof RH.isCoordinateLabel === 'function') ? RH : null;
  } catch (_) { return null; }
}


/** The home base's NAME, the way a user would say it — or '' when the
 *  place was never resolved to one. `GlobalLocationStore.homeLabel()` is the
 *  owner (AGENTS: the store owns the PREDICATE; this owns the LABEL, and every
 *  surface asks the store rather than re-deriving "is this coordinate pair the
 *  home?"). Asking with NO fallback is deliberate: the fallback is the caller's
 *  localized word, and a store that answered "Home" here would put English in
 *  a Spanish banner. */
function atHomeBaseName() {
  if (typeof window === 'undefined') return '';
  try {
    var store = window.globalLocationStore;
    if (store && typeof store.homeLabel === 'function') {
      return String(store.homeLabel() || '').trim();
    }
  } catch (_) { /* no store yet — the caller keeps its own word */ }
  return '';
}

/** The saved home base as { lat, lon }, or null. Store first (the live
 *  value), then the persisted keys — after a restart the store may not be
 *  loaded yet while the coordinates survive, which is the same fallback
 *  order the conditions/weather seams use. */
function atReadHomeBase() {
  if (typeof window === 'undefined') return null;
  try {
    if (window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
      var home = window.globalLocationStore.getHomeLocationFlat();
      if (home && typeof home.lat === 'number' && isFinite(home.lat)) {
        var hlon = (typeof home.lon === 'number') ? home.lon : home.lng;
        if (typeof hlon === 'number' && isFinite(hlon)) return { lat: home.lat, lon: hlon };
      }
    }
  } catch (_) { /* fall through to the persisted keys */ }
  try {
    if (window.localStorage) {
      var raw = window.localStorage.getItem('user_location_coords');
      var c = raw ? JSON.parse(raw) : null;
      if (c && typeof c.lat === 'number' && typeof c.lon === 'number'
          && isFinite(c.lat) && isFinite(c.lon)) {
        return { lat: c.lat, lon: c.lon };
      }
    }
  } catch (_) { /* no home base known — the raw name stands */ }
  return null;
}

/** True when the two coordinates are the same place (≈200 m — wide enough
 *  for a 4-decimal store plus GPS jitter, far tighter than the next stop). */
function atSamePlace(aLat, aLon, bLat, bLon) {
  if (typeof aLat !== 'number' || typeof aLon !== 'number') return false;
  if (typeof bLat !== 'number' || typeof bLon !== 'number') return false;
  return Math.abs(aLat - bLat) < 0.002 && Math.abs(aLon - bLon) < 0.002;
}

/** Display name for a place in the hero: the user's own name when there is
 *  one, 'My location' when a coordinate-named point is the saved home base,
 *  and the stored name otherwise. Never invents a name for an unrelated
 *  coordinate — a pinned mid-route point with no name keeps its numbers. */
function atPlaceDisplayName(name, lat, lon) {
  var raw = String(name == null ? '' : name).trim();
  if (!raw) return '';
  var RH = atPlaceSeams();
  if (!RH || !RH.isCoordinateLabel(raw)) return raw;
  var home = atReadHomeBase();
  if (home && atSamePlace(lat, lon, home.lat, home.lon)) {
    // The NAME first: the home object carries both a place name and coordinates,
    // and the name is the part a user recognises. The localized "Home base" is
    // the fallback for a home reverse-geocoding never named.
    return atHomeBaseName() || _atT('location.homeBase', 'Home base');
  }
  return raw;
}

// Keep the small row-2 location chip in step with the prominent band: once a
// check-in exists the chip names the CURRENT waypoint, not the planned start.
function atSyncCurrentLocChip(canvas, draft) {
  if (!canvas || !draft) return;
  try {
    var row = canvas.querySelector('#at-hero-chips');
    if (!row) return;
    var chip = row.querySelector('[data-chip="location"]');
    if (!chip) return;
    var info = atCurrentLocation(draft);
    if (!info || !info.current) return;
    var label = atPlaceDisplayName(info.current.name, info.current.lat, info.current.lon);
    var txt = chip.querySelector('.trip-chip-txt');
    if (txt) txt.textContent = label;
    chip.hidden = false;
    if (chip.setAttribute) chip.setAttribute('title', label);
  } catch (_) { /* chip row may be a stub — cosmetic only */ }
}

// Hiding the band always releases the footer's shared hint slot. Without this
// a stale .hf-hint.has-current-loc (set on an earlier tick) could hide BOTH the
// guidance text and the now-hidden band, leaving an empty footer row.
function atReleaseFooterHintSlot(canvas) {
  try {
    var row = canvas.querySelector('#at-footer-hint');
    if (row && row.classList && typeof row.classList.remove === 'function') {
      row.classList.remove('has-current-loc');
      row.classList.remove('has-safety-copy');
    }
  } catch (_) { /* chrome stub — cosmetic only */ }
}

// Hydrate the hero footer's CURRENT-location band (user request 2026-09: it
// moved out of the title stack and into the footer's hint slot). Shows the
// check-in pointer + progress + the next leg. Hidden with no route waypoints
// AND once every waypoint is checked in — a finished trip has nothing left to
// point at, and atHydrateWrapHub hides the whole footer then, so the band no
// longer renders a "Trip complete · n/n" state of its own.
function atHydrateCurrentLoc(canvas, draft) {
  if (!canvas || !draft) return;
  var box = canvas.querySelector('#at-hero-current-loc');
  if (!box) return;
  // User request: while the footer still owes a warnings or gear-pack review,
  // the current-location band stays down — those actions own the hint slot.
  if (typeof atFooterReviewPending === 'function' && atFooterReviewPending()) {
    box.hidden = true;
    atReleaseFooterHintSlot(canvas);
    return;
  }
  var info = atCurrentLocation(draft);
  if (!info || !info.current || info.complete) {
    box.hidden = true;
    atReleaseFooterHintSlot(canvas);
    return;
  }
  var nameEl = canvas.querySelector('[data-bind="at-hero-current-loc-name"]');
  var metaEl = canvas.querySelector('[data-bind="at-hero-current-loc-meta"]');
  var nextEl = canvas.querySelector('[data-bind="at-hero-current-loc-next"]');
  var hereLabel = atPlaceDisplayName(info.current.name, info.current.lat, info.current.lon);
  if (nameEl) nameEl.textContent = hereLabel;
  if (metaEl) metaEl.textContent = (info.current.index + 1) + '/' + info.total;
  var wps = info.waypoints;
  var nxt = (info.current.index + 1 < wps.length) ? wps[info.current.index + 1] : null;
  if (nextEl) {
    if (nxt && nxt.name) {
      // Key must match the dict entry ('at.hero.currentLoc.next') — the bare
      // 'hero.currentLoc.next' this used to pass missed the dict, so the
      // Spanish line was unreachable and every locale read English.
      var nextLabel = atPlaceDisplayName(nxt.name, nxt.lat, nxt.lon);
      nextEl.textContent = _atT('at.hero.currentLoc.next', 'next: {name}', { name: String(nextLabel) });
      nextEl.hidden = false;
    } else { nextEl.hidden = true; nextEl.textContent = ''; }
  }
  box.hidden = false;
  // Tap / Enter / Space → open the check-in widget (the action; this band is
  // the status). Wired once per element.
  if (box.getAttribute && box.getAttribute('data-wired-at-current-loc') === null) {
    if (box.setAttribute) box.setAttribute('data-wired-at-current-loc', '');
    var open = function () { if (typeof globalScrollToCheckIn === 'function') globalScrollToCheckIn(); };
    if (typeof box.addEventListener === 'function') {
      box.addEventListener('click', open);
      box.addEventListener('keydown', function (e) {
        if (e && (e.key === 'Enter' || e.key === ' ')) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          open();
        }
      });
    }
  }
}

// Compact hint shown when chips are collapsed (hover-reveal). Reads the
// same draft data as atSyncTripChips — through the SAME formatters — to
// build a one-line summary: "Hike · Solo · 12.4 km". Hidden on touch
// devices via CSS.
//
// Two contracts worth knowing:
//   • the labels come from TripSummaryChips' own formatters (activity
//     display names, crew label), so the collapsed hint can never disagree
//     with the chip row it stands in for — a raw lowercase state value
//     ('solo', 'hike') is exactly what made the hint read like debug output;
//   • the span DROPS its data-i18n attribute once hydrated. The element
//     carries data-i18n="at.hero.chips.loading" as its pre-hydration
//     placeholder, and every globalReapplyI18n() pass (shell mount, language
//     sync, panel refresh) would otherwise stamp "Loading…" back over the
//     live summary — the reported "the hint never shows my trip" bug.
function atHydrateChipsHint(canvas, draft) {
  if (!canvas) return;
  try {
    var el = canvas.querySelector('#at-chips-hint-text');
    if (!el) return;
    var SC = (typeof window !== 'undefined') ? window.TripSummaryChips : null;
    var fmtActivity = (SC && typeof SC.formatActivity === 'function')
      ? SC.formatActivity
      : function (id, custom) { return id === 'custom' ? (custom || 'Custom') : (id ? String(id) : ''); };
    var fmtCrew = (SC && typeof SC.formatCrew === 'function')
      ? SC.formatCrew
      : function (crew) { return crew ? 'Solo' : ''; };
    var parts = [];
    if (draft && draft.activity) {
      var act = fmtActivity(draft.activity, draft.customActivityName);
      if (act) parts.push(act);
    }
    if (draft && draft.crew) {
      var crew = fmtCrew(draft.crew);
      if (crew) parts.push(crew);
    }
    if (draft && typeof draft.distance === 'number' && draft.distance > 0) {
      parts.push(draft.distance.toFixed(1) + ' km');
    }
    el.textContent = parts.length ? parts.join(' · ') : '';
    // Hydrated: the placeholder key must go, even for an empty summary —
    // otherwise the next i18n pass resurrects "Loading…" over a live hint.
    if (typeof el.removeAttribute === 'function') el.removeAttribute('data-i18n');
  } catch (_) { /* hint may be missing in test stubs */ }
}

// ── PR-AT-PARITY-1: hero tool cluster ────────────────────────────────
// These helpers deliberately read the existing Gear Pack and Journal
// persistence seams. They are status shortcuts only: no tool interaction
// changes tripState or the three-phase roadmap.
// The ONE read of the structured journal behind the hero Journal chip. The
// chip's entry count and its completion % are two halves of one claim ("N
// moments · P%" describes the structured log), so both are read here in a
// single pass and derived from the SAME state (audit C1: the count used to
// prefer the quick-notes list — a separate key the completion model never
// saw — so the chip could read "3 moments · 5%"). Returns null when the
// service is unavailable (older bundle / pre-load race).
function _atJournalRead() {
  try {
    var svc = window.JournalService;
    if (!(svc && typeof svc.readJournalState === 'function')) return null;
    var state = svc.readJournalState() || {};
    var days = state.days && typeof state.days === 'object' ? state.days : {};
    var count = 0;
    for (var dayKey in days) {
      if (!Object.prototype.hasOwnProperty.call(days, dayKey)) continue;
      var day = days[dayKey] || {};
      if (Array.isArray(day.moments)) count += day.moments.length;
      if (typeof day.notes === 'string' && day.notes.trim()) count++;
    }
    var pct = null;
    if (typeof svc.journalCompletion === 'function') {
      var enabled = (typeof window.atIsPluginEnabled === 'function')
        ? window.atIsPluginEnabled
        : function () { return true; };
      var completion = svc.journalCompletion(state, enabled);
      pct = completion ? completion.pct : null;
    }
    return { count: count, pct: pct };
  } catch (_) { return null; }
}

function atJournalEntryCount() {
  var read = _atJournalRead();
  if (read && read.count > 0) return read.count;
  var notes = atReadJournalNotes();
  if (Array.isArray(notes) && notes.length) return notes.length;
  return read ? read.count : 0;
}

// Journal completion % across the trip's journal days (user request): the
// hero Journal chip shows how filled-out the log is, not just the entry
// count. Uses the ONE canonical completeness model
// (JournalService.journalCompletion) with the trip's plugin gates supplying
// the denominator. It previously divided by a hardcoded 10 while the Full
// panel's denominator shrank with the plugin set, so a trip with a plugin off
// could never read 100% here even when the panel said every section was
// logged (audit 2026-09 J3). Returns null when there is no journal state / no
// days, so callers can fall back to count-only text.
function atJournalCompletionPct() {
  var read = _atJournalRead();
  // The % is withheld unless the count above IS the structured one: when the
  // chip fell back to the quick-notes list (a day-less key), a completion %
  // would be a claim about a record those notes are not part of.
  if (!read || !read.count) return null;
  return read.pct;
}

// Combined hero chip status line: moment count + completion %. Kept in one
// helper so the initial hydration and the live badge sync never diverge.
function atJournalStatusText() {
  var count = atJournalEntryCount();
  if (!count) return _atT('at.journalChip.noNotes', 'No trail notes yet');
  var base = count === 1
    ? _atT('at.journalChip.oneMoment', '1 moment')
    : _atT('at.journalChip.moments', '{n} moments', { n: count });
  var pct = atJournalCompletionPct();
  return (pct == null) ? base : base + ' · ' + pct + '%';
}

function atGearToolStatus() {
  var counts = atGearPackCounts();
  var required = 0;
  var packedRequired = 0;
  // A CONFIRMED pack is settled: the user has signed off on what they are
  // taking, so no required recommendation is OUTSTANDING any more. The amber
  // tool-warn tint AND the "· N required" suffix both key on `missing`, so
  // gating the scan here clears both at once (user report: the hero Gear chip
  // "remained amber" after confirming the pack — it warned "1 required item
  // missing" about a recommendation the user had consciously left behind).
  // Confirmation is the same state the footer pill (atGearPackPending) and the
  // deploy CTA read, so the hero cannot disagree with them.
  var _cs = tdTripConfirmState || (typeof atLoadConfirmState === 'function' ? atLoadConfirmState() : null);
  var _packConfirmed = !!(_cs && _cs.packedComplete);
  try {
    var list = window.lastApiResult && Array.isArray(window.lastApiResult.totalList)
      ? window.lastApiResult.totalList : [];
    var packedKeys = _atPackedKeys();
    for (var i = 0; !_packConfirmed && i < list.length; i++) {
      var item = list[i] || {};
      // Gear engine retired the 'must'/'auto' badge pair in favor of
      // RECOMMENDED/OPTIONAL tiers. The pack's own count tests
      // _badge === _tierWord('RECOMMENDED') || _must === true.
      // GearKit.TIER.RECOMMENDED === 'recommended'.
      var isRequired = item._must === true || item.must === true || item.required === true || item.mandatory === true || item._badge === 'recommended';
      if (!isRequired) continue;
      required++;
      var name = item.name || item.item || item._name || '';
      if (name && _atPackedKeyHas(packedKeys, name)) packedRequired++;
    }
  } catch (_) {}
  var missing = required > 0 ? Math.max(0, required - packedRequired) : 0;
  // User request: with nothing packed yet the chip status reads REVIEW GEAR
  // FIRST instead of "0/n packed" — the tool's job at that point is to
  // prompt the user to start packing, not to report an empty count. The
  // required-item detail stays in the aria-label (and the amber tool-warn
  // tint carries the missing state), so the compact chip keeps the nudge.
  var checklistTotal = counts.packed + counts.unpacked;
  // "Review gear (optional)", not "Review gear first": the qualifier is the
  // point. The footer's pill says "Review gear pack (optional)" and the pack is
  // never a hard gate (AGENTS: gear is a CAUTION — START stays reachable), so a
  // chip that dropped the word told the user the product was stricter than it
  // is. One seam, one wording, both surfaces.
  var text = counts.packed === 0
    ? _atT('at.gearChip.reviewOptional', 'Review gear (optional)')
    : counts.packed + '/' + (checklistTotal || counts.packed) + ' ' + _atT('at.gearChip.packed', 'packed');
  if (missing > 0 && counts.packed > 0) text += ' · ' + missing + ' ' + _atT('at.gearChip.required', 'required');
  return { text: text, missing: missing, packed: counts.packed, total: checklistTotal || counts.packed };
}

/**
 * Close the hero's Gear Pack panel — the ONE way that panel is dismissed.
 *
 * User request: "when confirmed gear we should close the gear checklist panel".
 * The panel has no close button of its own, so its visibility is owned by the
 * panel router (`atRoutePanelToSideInspector`). A second raw
 * `style.display = 'none'` at a call site would therefore hide the panel while
 * the rail tab that opened it still claimed to be current.
 *
 * Focus: the control that pressed is usually INSIDE the panel we just hid, so
 * focus would fall to <body> and a keyboard user loses their place. It goes to
 * the control that re-opens what we closed — the rail's Gear Pack tab. The hero
 * chip that used to own that job was REMOVED (user request: the sidebar already
 * offers Gear and Journal), so the sidebar tab is the surface to return to; on
 * a host without the rail there is nothing to focus and focus is left alone.
 */
function atCloseGearToolPanel() {
  try {
    var panel = document.getElementById('at-side-gear-panel');
    if (!panel || !panel.style) return false;
    if (panel.style.display === 'none') return false;
    panel.style.display = 'none';
    var canvas = document.getElementById('shell-canvas');
    if (canvas) atHydrateHeroTools(canvas);
    var railTab = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
      ? document.querySelector('.rail-tab[data-tab="gear-checklist"]')
      : null;
    if (railTab && typeof railTab.focus === 'function') {
      try { railTab.focus(); } catch (_) {}
    }
    return true;
  } catch (_) { return false; }
}

function atHydrateHeroTools(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  // The hero's gear surface — the `🧰 n/m packed` row chip — is hydrated HERE,
  // not only from `atHydrateHeaderFromDraft`. Packing or unpacking one item used
  // to repaint only one of the two surfaces that stated it and leave the other
  // stale (user: "this is not updated when the gear checklist packs or
  // unpacks"); one owner means a repaint cannot paint half the fact. The tool
  // chips that used to be hydrated here were REMOVED (user request: the sidebar
  // already offers Gear and Journal), so the row chip is the whole job.
  atHydrateHeroGearPacked(canvas);
  // Keep the optional Gear Pack sidebar status in sync with the same live
  // checklist read. The rail helper is absent in isolated tests/early boot, so
  // this remains a safe no-op there.
  try {
    if (typeof window.globalRefreshSidebarBadges === 'function') window.globalRefreshSidebarBadges();
  } catch (_) {}
}

function atWireHeroTools(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  if (typeof window.addEventListener === 'function' &&
      (!canvas.getAttribute || canvas.getAttribute('data-at-tools-events') === null)) {
    if (typeof canvas.setAttribute === 'function') canvas.setAttribute('data-at-tools-events', '');
    window.addEventListener('journal:saved', function () {
      atHydrateHeroTools(canvas);
      atHydrateWrapHub(canvas);
    });
  }
  atHydrateHeroTools(canvas);
}

function atDeadWeightSnapshot() {
  var items = [];
  var deadWeight = 0;
  try {
    var cachedRaw = window.localStorage && window.localStorage.getItem('td_active_trip_dead_weight_audit');
    if (cachedRaw) {
      var cached = JSON.parse(cachedRaw);
      // The field is NAMED with its unit (the audit's D6): this number is kg,
      // and every other weight surface in the app counts grams. The old key
      // `deadWeight` read as grams to anyone who did not scroll up, and a
      // documents written by the previous build are still in localStorage —
      // they hold the same number, so both spellings are accepted on read and
      // only the unit-suffixed one is written.
      if (cached && Array.isArray(cached.items) && !window.lastApiResult) {
        var cachedKg = cached.deadWeightKg != null ? cached.deadWeightKg : cached.deadWeight;
        return { items: cached.items, deadWeightKg: Number(cachedKg) || 0 };
      }
    }
  } catch (_) {}
  try {
    // Normalized key sets, not raw maps tested by exact name (see the
    // _atPackedKeys note). This one is the wrap-up audit: the user marks an
    // item unused through the AT dead-weight toggle — which writes the
    // checklist and the used flag correctly — and a stored spelling variant
    // made `packed[name] !== true` skip the row, so the debrief reported
    // "0 g · No dead weight" for gear the user had explicitly flagged.
    var packedKeys = _atPackedKeys();
    // Only an EXPLICIT `false` marks dead weight. "No entry" means the user
    // never classified the item, which is the common case (packing through
    // Core writes `used = true`, but a row packed before that, or through a
    // surface that only writes the checklist, has none) — treating absent as
    // dead weight would report the whole pack as waste.
    var unusedKeys = _atUnusedKeySet();
    var list = window.lastApiResult && Array.isArray(window.lastApiResult.totalList) ? window.lastApiResult.totalList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var name = item.name || item.item || item._name || '';
      if (!name || !_atPackedKeyHas(packedKeys, name) || !_atPackedKeyHas(unusedKeys, name)) continue;
      // THE weight seam, not the raw read. This site used
      // `Number(item.weight || item.weightG) || 0`, which ignores the user's
      // typed override AND the engine estimate, so the debrief reported 0 g for
      // a weightless row that the pack elsewhere weighed. This module is an
      // inlined include and cannot import, so it reads the owner's seam through
      // the same bridge pattern as `atGearChecklistProgress`; the raw read stays
      // only as the pre-boot / test fallback.
      var weight = _atRowWeight(item);
      items.push(name);
      deadWeight += weight;
    }
  } catch (_) {}
  return { items: items, deadWeightKg: deadWeight / 1000 };
}

/**
 * The wrap-up audit's ITEM LIST — the read half of `atDeadWeightSnapshot`.
 *
 * The wrap hub's Gear card asks "is anything left to review?", and this is how
 * it answers (`atHydrateWrapHub`). It used to call this name WITHOUT ONE
 * DEFINITION anywhere in the tree, so `typeof atGetDeadWeightAuditItems ===
 * 'function'` was false on every render, `dwCount` stayed 0, and the card took
 * its `dwCount === 0` branch every time: "✓ Audited", READY in the wrap-up
 * progress bar, and a "Verified ✓" pill — on a trip whose gear pane had just
 * read "480 g (1 unused)" (user report: the Active Trip's cards must agree with
 * the dead weight they link to).
 *
 * It answers from the snapshot rather than re-deriving the rule here. That is
 * not just tidiness: the finish path captures this snapshot BEFORE the teardown
 * and re-persists it to `td_active_trip_dead_weight_audit` AFTER it
 * (`globalFinishMission`), because `atClearActiveTripState` removes the checklist
 * AND the used-state map (`AT_ACTIVE_TRIP_KEYS`) — and it nulls the in-memory
 * result through `ApiResults.clear()`. So on the wrap screen, which is the
 * screen this card exists for, the persisted copy is the only surviving record
 * (the pack keys are deliberately cleared so the next trip starts unpacked).
 * `atDeadWeightSnapshot` already prefers that copy once the live result is gone,
 * which is exactly the state the wrap hub renders in. A second derivation here
 * would find nothing packed and report the trip as clean.
 */
function atGetDeadWeightAuditItems() {
  try {
    var snap = atDeadWeightSnapshot();
    return (snap && Array.isArray(snap.items)) ? snap.items : [];
  } catch (_) { return []; }
}

/**
 * A weather condition → its glyph. ONE owner: the hero reading and the
 * Conditions card's 4-day tiles both name a condition, and a second private
 * map is how the same "Clouds" came to mean two different icons on one
 * screen. Unknown / missing conditions return null so the caller keeps its
 * own fallback (the intensity icon for the hero, the neutral ⛅ for a tile).
 */
var AT_COND_ICONS = {
  clear: '☀️', sunny: '☀️', clouds: '⛅', overcast: '☁️', rain: '🌧️',
  drizzle: '🌦️', snow: '❄️', thunderstorm: '⛈️', fog: '🌫️', mist: '🌫️',
  haze: '🌫️', smoke: '🌫️', wind: '🌬️', tornado: '🌪️', dust: '🌪️'
};
function atConditionIcon(cond) {
  var key = String(cond == null ? '' : cond).toLowerCase().trim();
  return AT_COND_ICONS[key] || null;
}

/**
 * TODAY's high/low for the hero capsule + the focus weather card.
 *
 * A hi/lo pair is a DAY range, so today's own sources lead and the current
 * slot's pair comes last (user report: the hero showed "17° 15°" beside a
 * "Now 17°C" reading — a 2° band, not a day). Two traps this avoids:
 *   • `wData.current.tempMin/tempMax` is OpenWeather's "/weather" pair, which
 *     its own docs describe as the temperature "at the moment". Preferring it
 *     is what printed a near-now band as the day's high and low.
 *   • the /forecast list only carries blocks from the next 3h step, so the
 *     block extremes MISS what the day has already done — the 15:00 peak and
 *     this morning's cold are both gone by mid-afternoon. That is why the
 *     day's OWN extremes (days[0].actualHigh/actualLow, which the service
 *     computes for today from the provider's observed min/max and falls back
 *     to the block extremes only when the provider carries none) lead, and
 *     the future-only peak/cold blocks only FILL a side nothing else answered
 *     (user report: "it should show today's max and min temperatures").
 *
 * Order: today's daily range → today's real extremes (actualHigh/actualLow) →
 * the remaining warmest/coldest blocks (a side the day's own extremes did not
 * answer) → the current slot's pair. Nothing here invents a number: the caller
 * keeps its intensity heuristic for the empty case, and `null` is a real
 * answer.
 *
 * `wData.wholeDays` is the WHOLE calendar day, and it is the source that
 * answers "today's max and min" rather than "the extremes of the 3-hour steps
 * still ahead" (user report: the hero showed a collapsed pair beside a "Now
 * 21°C" — the reading itself, because late in a day the remaining blocks are
 * all the reading and a day with no blocks left falls back to the current
 * slot). The weather pipeline does not carry it (the normalized payload is
 * built from the 3-hourly list), so the AT bridge fills it from the
 * `getDailyForecast16` RPC and `wholeDays[0]` is TODAY by construction — the
 * bridge attaches nothing unless the list's own first entry IS today's local
 * date, so this step can never print another day's range. (`daily` is still
 * read as a fallback: its shape is pinned here by the resolver's own tests,
 * and the bridge deliberately does not write that key — see the fill.)
 */
function atTodayHiLo(wData) {
  var out = { hi: null, lo: null };
  if (!wData) return out;
  var num = function (v) {
    if (v == null || typeof v !== 'number' || !isFinite(v)) return null;
    return Math.round(v);
  };
  // The whole calendar day, filled by the AT bridge (`wholeDays`). A payload
  // `daily` entry is still accepted as a fallback — the resolver's own tests
  // pin that shape — but it is never what the bridge writes.
  var wd0 = (wData.wholeDays && wData.wholeDays[0]) ? wData.wholeDays[0] : null;
  var d0 = (wData.daily && wData.daily[0]) ? wData.daily[0] : null;
  var day0 = (wData.days && wData.days[0]) ? wData.days[0] : null;
  var cur = wData.current || null;
  // 1. Today's daily forecast range — the whole calendar day, not just the
  //    steps in hand. Attached by the bridge from `getDailyForecast16`, which
  //    only ever splices a list whose OWN first entry is today, so index 0 is
  //    today by construction and never the next day's range.
  if (wd0) { out.hi = num(wd0.tempMax); out.lo = num(wd0.tempMin); }
  if (d0) {
    if (out.hi == null) out.hi = num(d0.tempMax);
    if (out.lo == null) out.lo = num(d0.tempMin);
  }
  if (day0) {
    // 2. Today's REAL extremes — the whole day, including the hours already
    //    behind us. For idx 0 the service answers these from the provider's
    //    observed day min/max and only falls back to the block extremes when
    //    the provider carries none, so this is the day's max/min whenever the
    //    live payload can state it.
    if (out.hi == null) out.hi = num(day0.actualHigh);
    if (out.lo == null) out.lo = num(day0.actualLow);
    // 3. The blocks still AHEAD of "now" fill a side the day's own extremes
    //    did not answer (mock / manual payloads), plus the legacy `hot` alias.
    if (out.hi == null && day0.peak) out.hi = num(day0.peak.temp);
    if (out.hi == null && day0.hot) out.hi = num(day0.hot.temp);
    if (out.lo == null && day0.cold) out.lo = num(day0.cold.temp);
  }
  // 4. The current slot's pair ("at the moment" — last resort, and the only
  //    source an incomplete payload can offer).
  if (cur) {
    if (out.hi == null) out.hi = num(cur.tempMax != null ? cur.tempMax : cur.hi);
    if (out.lo == null) out.lo = num(cur.tempMin != null ? cur.tempMin : cur.lo);
  }
  return out;
}

/**
 * Hero weather block hydration (mockup .trip-weather port).
 *
 * Renders the rich trip-weather block in the hero row: a condition icon,
 * hi/lo temps and warning chips (🚩 Wind / ❄️ Cold / ☀️ UV / 🌧️ Rain). Uses
 * the SAME live source as the briefing + focus weather cards
 * (__tdWeatherService.getWeatherData) so every surface shows the same
 * numbers; falls back to the intensity heuristic when live data is
 * unavailable. Also wires the block + chips (briefing open / scroll to
 * insights) once per element.
 */
function atHydrateHeroWeather(canvas, draft) {
  if (!canvas) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  var intensity = effortGradeOf(draft);
  var wxIcons = { low: '☀️', mod: '⛅', high: '🌬️' };

  // Fetch live weather once (same seam as atComputeWeatherScore /
  // atHydrateWeatherFocusCard).
  var wData = null;
  try {
    var ws = atWxService();
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = draft.origin || '';
      var fcSource = draft.forecastSource || 'live';
      wData = ws.getWeatherData(origin || '', false, fcSource);
    }
  } catch (_) {}
  // Verify payload covers the trip's origin.
  if (wData && !_atWeatherCoversOrigin(wData, origin || '')) wData = null;
  // ONE "Now" reading across surfaces: the Conditions card's own numbers win
  // when it has them, so the hero capsule and the card can never print two
  // different current temperatures for one trip (see `_atWithSharedNow`).
  wData = _atWithSharedNow(wData, origin || '');
  var cur = (wData && wData.current) ? wData.current : null;
  var hasLive = !!cur;

  var temp = hasLive && cur.temp != null ? Math.round(cur.temp) : atDeriveTemp(intensity);
  var icon = wxIcons[intensity] || '⛅';
  var chips = [];

  if (hasLive) {
    // Icon from the live condition, falling back to the intensity icon.
    var _condIcon = atConditionIcon(cur.condition);
    if (_condIcon) icon = _condIcon;

    var wind = cur.wind != null ? Math.round(cur.wind) : null;

    // Warning chips (mirror the mockup's Wind / Cold / UV, plus Rain). The
    // wind chip fires at the SAME canonical threshold as the review-dialog
    // advisory + forecast cards (40 km/h gusts, WT_HAZ) and carries the
    // real value — a 30–39 km/h breeze never claims a hazard the forecast
    // surfaces don't flag (user report), and the tooltip shows the km/h.
    if (wind != null && wind >= 40) {
      chips.push({ icon: '🚩', label: 'Wind', severity: 'high', title: 'High winds — gusts to ' + wind + ' km/h' });
    }
    if (temp != null && temp <= WX_THRESH.COLD) {
      chips.push({ icon: '❄️', label: 'Cold', severity: 'high', title: 'Multi-day cold snap — pack warm layers' });
    }
    if (cur.uvi != null && cur.uvi >= WX_THRESH.UV) {
      chips.push({ icon: '☀️', label: 'UV', severity: 'med', title: 'High UV at altitude — use SPF 50+' });
    }
    if (cur.rain != null && cur.rain >= WX_THRESH.RAIN) {
      chips.push({ icon: '🌧️', label: 'Rain', severity: 'high', title: 'Rain likely — pack the shell' });
    }
    // Amount chips (the half probability cannot state). A 20%-chance 15 mm
    // block raises "Heavy rain" even though the Rain chip stays silent —
    // "how heavy" is the question a hiker packs for (user request).
    if (cur.precipMm != null && isFinite(Number(cur.precipMm)) && Number(cur.precipMm) >= PRECIP_THRESH.MM) {
      chips.push({ icon: '🌧️', label: 'Heavy rain', severity: 'high', title: _atT('at.chip.heavyRainTitle', 'Heavy rain — up to {n} mm per 3h · pack a waterproof shell and a pack liner', { n: Math.round(Number(cur.precipMm)) }) });
    }
    if (cur.snowMm != null && isFinite(Number(cur.snowMm)) && Number(cur.snowMm) >= PRECIP_THRESH.SNOW_MM) {
      chips.push({ icon: '🌨️', label: 'Snow', severity: 'high', title: _atT('at.chip.snowTitle', 'Snow — up to {n} mm per 3h · traction and a snow line on the route', { n: Math.round(Number(cur.snowMm)) }) });
    }
    // Fog: visibility under 1 km. Only when the payload states it — a missing
    // visibility is not "clear", it is "not measured".
    if (cur.visibility != null && isFinite(Number(cur.visibility)) && Number(cur.visibility) < FOG_THRESH.M) {
      chips.push({ icon: '🌫️', label: 'Fog', severity: 'med', title: _atT('at.chip.fogTitle', 'Fog — visibility down to {n} m · navigation and a fallback route', { n: Math.round(Number(cur.visibility)) }) });
    }
    // Gusts: the wind chip fires on the mean speed, so an exposed ridge whose
    // mean stays under 40 km/h but whose gusts reach 70 said nothing.
    if (cur.gust != null && isFinite(Number(cur.gust)) && Number(cur.gust) >= 40
        && Number(cur.gust) > Number(cur.wind || 0)) {
      chips.push({ icon: '💨', label: 'Gusts', severity: 'high', title: _atT('at.chip.gustsTitle', 'High gusts — up to {n} km/h · secure loose gear on exposed ground', { n: Math.round(Number(cur.gust)) }) });
    }
    // Heat chip (user request 2026-09): heat detection was added to the
    // shared forecast hazard engine (Forecast widget / timeline) but never
    // backfilled into the hero chips — a 36° day graded hot/red in the
    // forecast yet raised no warning here. Same thresholds as the shared
    // engine (≥36 red Heatwave, ≥30 yellow Hot) over the TRIP-WINDOW
    // warmest temp (atWarmestWeatherTemp), so a future hot day inside the
    // trip warns even when "now" at the origin is cooler.
    var _warm = null;
    try { if (typeof atWarmestWeatherTemp === 'function') _warm = atWarmestWeatherTemp(wData, draft); } catch (_) {}
    if (_warm != null && _warm >= 36) {
      chips.push({ icon: '🥵', label: 'Heatwave', severity: 'high', title: 'Heatwave — up to ' + Math.round(_warm) + '°C · high risk of heat stress' });
    } else if (_warm != null && _warm >= 30) {
      chips.push({ icon: '🥵', label: 'Hot', severity: 'med', title: 'Hot day — up to ' + Math.round(_warm) + '°C · hydrate + plan around midday heat' });
    }
  } else {
    // No live data: keep the intensity-derived preview (icon + temp). The
    // hi/lo line was removed from the hero weather cell at the user's request
    // (the hero shows the glance reading; the Forecast briefing carries the
    // day's range), so there is no slot here to fabricate a range into — and
    // the block must not, because a fake range is not a fallback, it is a
    // different number than the one the forecast would have given.
    //
    // A fabricated SAFETY advisory would be worse: `intensity` is the trip's
    // EFFORT GRADE (walk→low, hike→mod, cycle→high, run→veryHigh), not the
    // weather, so a failed forecast turned into a "gust risk on your ridges"
    // claim would turn the user's choice of sport into a fabricated hazard.
    // The honest state for "no forecast" is the one the block already shows:
    // the intensity-derived preview temperature, the neutral icon, and no hi/lo
    // line. The demo badge on the Conditions card is where a demo payload
    // declares itself.
  }

  var wxPluginOn = atIsPluginEnabled('weather');

  var wxEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('#at-hero-weather') : null;
  if (wxEl && wxEl.style) {
    wxEl.style.display = wxPluginOn ? '' : 'none';
  }
  var sepEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('.ha-telemetry-sep') : null;
  if (sepEl && sepEl.style) {
    sepEl.style.display = wxPluginOn ? '' : 'none';
  }
  // Trip Score is insights-owned (user request 2026-08): the hero score
  // ring hides with the insights plugin off; the weather plugin does NOT
  // gate it (intensity-heuristic fallback keeps it visible with weather
  // off). Same gate as the score widget + slot.
  var scoreEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('#at-ov-score') : null;
  if (scoreEl && scoreEl.style) {
    scoreEl.style.display = atIsPluginEnabled('insights') ? '' : 'none';
  }

  var wxTempEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('.wx-temp-now') : null;
  if (wxTempEl && wxTempEl.style) {
    wxTempEl.style.display = wxPluginOn ? '' : 'none';
  }

  atSetBind(canvas, 'at-header-wx-icon', icon);
  var wxTempValEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('.wx-temp-now .wx-temp-val') : null;
  if (wxTempValEl) {
    wxTempValEl.textContent = temp + '°C';
  } else {
    atSetBind(canvas, 'at-header-wx-temp', 'Now ' + temp + '°C');
  }

  // The capsule now shows only icon + current temp — the hi/lo line was removed
  // from the weather cell at the user's request (the hero shows the glance
  // reading; the Forecast briefing carries the day's range). The whole reading
  // is still carried in the button's accessible name, so a screen-reader user
  // is not left with less than the visual state: "Open weather briefing. Now 18°C."
  if (wxEl && typeof wxEl.setAttribute === 'function') {
    var bits = [];
    if (temp != null) bits.push(_atT('at.hero.wx.now', 'Now') + ' ' + temp + '°C');
    var ariaBase = _atT('at.hero.wx.aria', 'Open weather briefing');
    wxEl.setAttribute('aria-label', bits.length ? ariaBase + '. ' + bits.join(' · ') : ariaBase);
    if (typeof wxEl.removeAttribute === 'function') wxEl.removeAttribute('data-i18n-aria-label');
  }

  // Color-grade the hero temp with universal grading (GearKit).
  try {
    var tcFn = (typeof window !== 'undefined' && window.GearKit && typeof window.GearKit.tempColorForDisplay === 'function')
      ? window.GearKit.tempColorForDisplay : null;
    if (tcFn) {
      var wxTempValEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('.wx-temp-now .wx-temp-val') : null;
      if (wxTempValEl) wxTempValEl.style.color = tcFn(temp);
    }
  } catch (_) { /* cosmetic — never block hydration */ }
  // Roadmap weather step: mirror the live-condition icon (same source as
  // the header) so the stepper chip shows the real condition when
  // available, not the static template emoji.
  atSetBind(canvas, 'rm-step-icon-weather', icon);
  // Demo / API-key badge: with the weather plugin ON but its OpenWeather
  // key missing, the telemetry capsule shows the canonical plugin-demo-badge
  // (same strategy as Gear Pack / Forecast — click opens the API-key
  // configuration). When the plugin is OFF the whole block is hidden above.
  var demoEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('#at-hero-wx-demo') : null;
  if (demoEl && typeof demoEl.innerHTML !== 'undefined') {
    demoEl.innerHTML = wxPluginOn ? atWeatherDemoBadge() : '';
  }

  // Moon phase indicator: show only during dark hours (between sunset and
  // sunrise). Uses the real moon fraction from LunarUtils and an SVG shadow
  // offset to render the current phase.
  try {
    var moonEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('#at-hero-moon') : null;
    var moonLabelEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('[data-bind="at-hero-moon-label"]') : null;
    var moonShadowEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('.moon-shadow') : null;
    if (moonEl) {
      var isDark = false;
      var moonPhase = 0;
      var moonPhaseName = '';
      // Get sunset/sunrise from weather data
      if (wData && wData.current) {
        var sunRise = wData.current.sunrise;
        var sunSet = wData.current.sunset;
        var now = Date.now();
        // Parse sunrise/sunset times
        var riseMs = _parseTimeToMs(sunRise, now);
        var setMs = _parseTimeToMs(sunSet, now);
        if (riseMs && setMs) {
          // Dark hours: after sunset OR before sunrise
          if (setMs > riseMs) {
            isDark = now > setMs || now < riseMs;
          } else {
            // Sunset is before sunrise (e.g., polar regions or crossing midnight)
            isDark = now > setMs && now < riseMs;
          }
        }
      }
      // Calculate moon phase
      var luFn = (typeof window !== 'undefined' && window.LunarUtils && typeof window.LunarUtils.lunarFrac === 'function')
        ? window.LunarUtils.lunarFrac : null;
      var luNameFn = (typeof window !== 'undefined' && window.LunarUtils && typeof window.LunarUtils.lunarPhaseName === 'function')
        ? window.LunarUtils.lunarPhaseName : null;
      if (luFn) {
        moonPhase = luFn(Date.now());
        moonPhaseName = luNameFn ? luNameFn(moonPhase) : '';
      }
      if (isDark && moonShadowEl) {
        // Render moon phase via SVG shadow offset
        // Phase 0 (new moon) = fully shadowed, 0.5 (full) = no shadow
        var shadowOffset = (0.5 - Math.abs(moonPhase - 0.5)) * 96;
        var isWaxing = moonPhase < 0.5;
        moonShadowEl.setAttribute('cx', isWaxing ? (50 + shadowOffset) : (50 - shadowOffset));
        moonEl.style.display = '';
        if (moonLabelEl) moonLabelEl.textContent = moonPhaseName;
      } else if (moonEl) {
        moonEl.style.display = 'none';
      }
    }
  } catch (_) { /* cosmetic — never block hydration */ }

  var warnEl = (typeof canvas.querySelector === 'function') ? canvas.querySelector('#at-hero-wx-warn') : null;
  if (warnEl && typeof warnEl.innerHTML !== 'undefined') {
    // Item 21: once the weather step is REVIEWED (CONFIRM WEATHER BRIEFING
    // sets weatherConfirmed), the hero warning display (icon + chips) is
    // removed — the advisories were acknowledged, the block goes quiet.
    var wxConfState = atLoadConfirmState();
    if (wxConfState && wxConfState.weatherConfirmed) {
      warnEl.innerHTML = '';
      if (warnEl.style) warnEl.style.display = 'none';
    } else {
      if (warnEl.style) warnEl.style.display = '';
      // Item 20: leading warning icon with a counter badge — a compact 🚨
      // (any high) / ⚠️ (med-only) signal showing the advisory count, with
      // a tooltip naming the advisories. Markup is hard-coded + advisory
      // titles only (no user input). The per-warning chips follow so each
      // advisory still gets its own label + tooltip.
      var warnMarkup = '';
      if (chips.length > 0) {
        var hiCnt = 0;
        for (var ci = 0; ci < chips.length; ci++) {
          if (chips[ci].severity === 'high') hiCnt++;
        }
        var bellIco = hiCnt > 0 ? '\uD83D\uDEA8' : '\u26A0\uFE0F';
        var bellCls = hiCnt > 0 ? 'high' : 'med';
        var advTitles = chips.map(function (c) { return c.title; }).join(' · ');
        // A REAL button, sibling of the weather cell, with its OWN destination:
        // the advisories review (atReviewHazards — the same seam the footer's
        // "Review Warnings" opens), not the Forecast briefing the cell opens.
        //
        // NO count badge, and that is the point: the numeric statement of "how
        // many advisories" belongs to ONE owner, the Brief step's own badge
        // (🚩 severe · ⚠️ caution). The bell said "2" in the same 250px banner
        // while the step said "🚩 1 · ⚠️ 1" — the same fact counted twice, in two
        // different vocabularies, one hover apart. The bell now says only THAT
        // there is something to review; the step says how much.
        //
        // The accessible name still carries the count and the severity split
        // (nothing is lost to a screen reader), and the tooltip names every
        // advisory. Markup is hard-coded + advisory titles only — no user input.
        // The id was missing (only a class + a data hook), so the hero's most
        // safety-critical control was unaddressable by id, un-assertable by a
        // test, and showed up as a bare `button#` in the clarity audit. It is
        // also the only hazard affordance in the capsule, which is why its hit
        // area is asserted rather than assumed (.at-wx-warn-bell::after).
        warnMarkup = '<button type="button" id="at-wx-warn-bell" class="at-wx-warn-bell ' + bellCls + '" title="' + escapeHtml(advTitles)
          + '" aria-label="' + escapeHtml(atAdvisoryBellLabel(hiCnt, chips.length - hiCnt)) + '" data-wx-warn-bell>'
          + bellIco + '</button>';
      }
      // Bell-only (user request 2026-09): the compact 🚨/⚠️ bell conveys that
      // advisories are pending; the per-advisory chip spans are dropped from
      // the hero capsule (the bell's tooltip and accessible name carry them).
      warnEl.innerHTML = warnMarkup;
    }
  }
  atWireHeroWeather(canvas);
}

/**
 * Canonical weather demo / API-key badge (user request): when the weather
 * plugin is enabled but its API key is missing, surfaces carrying live
 * weather show the same gold "Demo data" badge + deep-link strategy as the
 * Gear Pack card (`_weatherDemoBadge` in GearPackCore) and the Forecast
 * widget. Detection goes through the canonical PluginKeyAvailability
 * status seam (window.__apiKeyStatus DTO — never raw credentials); the
 * click prefers the canonical globalOpenWeatherApiKeyConfig flow, then
 * DemoDataDialog.openApiKeyConfig, then the preferences API-keys section.
 * Returns '' when the key is configured (or the seam is unavailable).
 */
function atIsWeatherDemo() {
  // Delegate to WeatherDemoState (single source of truth).
  try {
    var WDS = (typeof window !== 'undefined') ? window.WeatherDemoState : null;
    if (WDS && typeof WDS.isWeatherDemo === 'function') {
      return WDS.isWeatherDemo();
    }
    var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
    if (PKA && typeof PKA.computeStatus === 'function') {
      var st = PKA.computeStatus('weather');
      if (st && (st.available === false || st.demo === true)) return true;
    }
  } catch (_) { /* seam unavailable — treat as live */ }
  return false;
}

function atWeatherDemoBadge() {
  var isDemo = atIsWeatherDemo();
  var badgeKey = '';
  if (isDemo) {
    try {
      var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
      if (PKA && typeof PKA.computeStatus === 'function') {
        var st = PKA.computeStatus('weather');
        badgeKey = st && st.keyName ? String(st.keyName) : '';
      }
    } catch (_) { /* best-effort badge key */ }
  }
  if (!isDemo) return '';

  // Canonical demo badge (user request): NO inline onclick — role=button +
  // tabindex; atWireHeroWeather's delegated handler opens the shared
  // DemoDataDialog explainer whose "Add API key" action deep-links to the
  // OpenWeather key config.
  var title = 'Weather API key required for live data — showing demo data. Click to manage API keys' +
    (badgeKey ? ' (' + badgeKey + ')' : '') + '.';
  return '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
    ' aria-label="Demo data — add API key" title="' + title + '">' +
    '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> Demo data' +
    '</span>';
}

/** Canonical OpenWeather demo dialog (Forecast/GearPack parity). */
function atOpenWeatherDemoDialog() {
  if (typeof window === 'undefined') return;
  if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
    try {
      window.DemoDataDialog.open({
        providerKey: 'openweather',
        icon: '🌤️',
        accent: '#38bdf8',
        accent2: '#0e7490',
        accentSoft: 'rgba(56,189,248,0.14)',
        accentBorder: 'rgba(56,189,248,0.4)',
        titleKey: 'widget.demoData.dialog.title',
        titleFallback: 'Demo data',
        bodyKey: 'widget.demoData.dialog.body',
        bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.',
        actionKey: 'widget.demoData.dialog.action.apiKey',
        actionFallback: 'Add API key',
        dismissKey: 'widget.demoData.dialog.dismiss',
        dismissFallback: 'Maybe later'
      });
      return;
    } catch (_) { /* fall through */ }
  }
  if (typeof window !== 'undefined' && typeof window.globalOpenWeatherApiKeyConfig === 'function') {
    try { window.globalOpenWeatherApiKeyConfig(); return; } catch (_) {}
  }
  if (typeof window !== 'undefined' && window.DemoDataDialog &&
      typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
    try { window.DemoDataDialog.openApiKeyConfig('openweather'); } catch (_) {}
  }
}

/**
 * Wire the hero weather block interactions once per element:
 * - click / Enter / Space on the block opens the weather briefing;
 * - click / Enter / Space on a warning chip scrolls to Insights without
 *   bubbling to the block (mockup behaviour: chips are tertiary CTAs).
 * Idempotent via a per-element marker so repeated hydrates don't stack
 * listeners.
 */
function atWireHeroWeather(canvas) {
  if (!canvas || typeof canvas.querySelector !== 'function') return;
  try {
    var wx = canvas.querySelector('#at-hero-weather');
    if (!wx || !wx.addEventListener || wx.__atWxWired) return;
    wx.__atWxWired = true;
    var openBriefing = function () {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        try { window.globalOpenWidgetFullPanel('Forecast'); } catch (_) { /* defensive */ }
      } else if (typeof window.globalShowPanel === 'function') {
        try { window.globalShowPanel('forecast'); } catch (_) {
          try { window.globalShowPanel('briefing'); } catch (_) { /* defensive */ }
        }
      }
    };
    // Canonical demo badge (user request): the telemetry "Demo data" pill
    // opens the shared demo-data dialog — never the weather briefing.
    function openDemoBadge(e) {
      try { if (e && e.stopPropagation) e.stopPropagation(); } catch (_) {}
      try { if (e && e.preventDefault) e.preventDefault(); } catch (_) {}
      atOpenWeatherDemoDialog();
    }
    wx.addEventListener('click', function (e) {
      if (e && e.target && typeof e.target.closest === 'function' &&
          e.target.closest('[data-gp-action="demo-api-keys"]')) {
        openDemoBadge(e);
        return;
      }
      openBriefing();
    });
    wx.addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.key === ' ')) {
        if (e.target && typeof e.target.closest === 'function' &&
            e.target.closest('[data-gp-action="demo-api-keys"]')) {
          openDemoBadge(e);
          return;
        }
        try { if (e.preventDefault) e.preventDefault(); } catch (_) {}
        openBriefing();
      }
    });
    // The advisory bell is wired HERE rather than by the parent cell's handler,
    // because it is no longer inside it: it opens the advisories review, and the
    // cell opens the Forecast briefing. Two affordances, two destinations — and
    // the bell is a real <button>, so it needs no synthetic role/keyboard shim.
    var bell = (typeof canvas.querySelector === 'function') ? canvas.querySelector('[data-wx-warn-bell]') : null;
    if (bell && bell.addEventListener && !bell.__atWxBellWired) {
      bell.__atWxBellWired = true;
      var openAdvisories = function (ev) {
        try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
        try { atReviewHazards(); } catch (_) { /* the hint + step line still carry the counts */ }
      };
      bell.addEventListener('click', openAdvisories);
      bell.addEventListener('keydown', function (ev) {
        if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
          try { if (ev.preventDefault) ev.preventDefault(); } catch (_) {}
          openAdvisories(ev);
        }
      });
    }
    var chips = (typeof wx.querySelectorAll === 'function') ? wx.querySelectorAll('.at-trip-wx-chip') : [];
    for (var i = 0; i < chips.length; i++) {
      (function (chip) {
        if (!chip.addEventListener) return;
        var goInsights = function (e) {
          try { if (e && e.stopPropagation) e.stopPropagation(); } catch (_) {}
          // Mockup intent: scroll the canvas to the Insights cards. Fall
          // back to opening the Insights panel when the scroll helper is
          // not loaded, so the chips are never inert.
          if (typeof window.globalScrollToInsights === 'function') {
            try { window.globalScrollToInsights(); } catch (_) { /* defensive */ }
          } else if (typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('insights'); } catch (_) { /* defensive */ }
          }
        };
        chip.addEventListener('click', goInsights);
        chip.addEventListener('keydown', function (e) {
          if (e && (e.key === 'Enter' || e.key === ' ')) {
            try { if (e.preventDefault) e.preventDefault(); } catch (_) {}
            goInsights(e);
          }
        });
      })(chips[i]);
    }
  } catch (_) { /* wiring is cosmetic — never block hydration */ }
}

/**
 * Hero row-2 badge hydration. Shows the badge (and its preceding separator)
 * only when `value` is non-empty; hides it otherwise so the row never renders
 * placeholder dashes. Mirrors the trip designer's hero-chip treatment.
 */
/**
 * The hero distance chip's ONE label — whole kilometres, rounded UP.
 *
 * A computed route stores full precision, and printing the stored number raw
 * put `209.32070000000002 km` on the chip (user report: "we should round up the
 * kms shown in this case — 210 km"). Both surfaces that hydrate this badge
 * (the Active Trip hero and the dashboard hero's mirror of it) read THIS seam,
 * so they cannot state the trip two different ways.
 *
 * Rounding is UP, at the precision we print (user decision over the app's
 * nearest-rounding): a trip distance must never read as LESS than it is, so
 * 209.3207 → 210 km rather than 209. Below a kilometre the printed precision is
 * one decimal, so the ceiling moves to the tenth — rounding a real 0.4 km walk
 * to "0 km" would hide it. The ceiling applies in KILOMETRES, before the unit
 * conversion, so it describes the trip's own magnitude.
 *
 * The unit and the digit grouping come from the canonical
 * `Units.formatDistance`, so a user on imperial sees miles here like every
 * other distance readout instead of a hard-coded "km". Empty (not "0 km") for
 * an absent/invalid value, so the chip hides as it always has.
 */
function atHeroDistanceLabel(km) {
  var n = Number(km);
  if (!isFinite(n) || n <= 0) return '';
  var decimals = n < 1 ? 1 : 0;
  var rounded = (decimals === 1) ? Math.ceil(n * 10) / 10 : Math.ceil(n);
  try {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
      return window.Units.formatDistance(rounded, { inKm: true, decimals: decimals });
    }
  } catch (_) { /* unit seam unavailable — format below */ }
  return (decimals ? rounded.toFixed(1) : String(rounded)) + ' km';
}

function atHydrateHeroStat(canvas, stat, value) {
  if (!canvas || !stat) return;
  try {
    var pill = canvas.querySelector('.ha-stat[data-stat="' + stat + '"]');
    if (!pill) return;
    var vl = pill.querySelector('[data-bind]');
    if (value) {
      if (vl) vl.textContent = value;
      if (typeof pill.removeAttribute === 'function') pill.removeAttribute('hidden');
    } else {
      if (typeof pill.setAttribute === 'function') pill.setAttribute('hidden', '');
    }
  } catch (_) { /* badge may be missing in test stubs */ }
}

// Base pack weight in GRAMS from the REAL pack — lastApiResult.totalList
// (carry/worn/consumable item weights) + td_gear_checklist (packed) +
// td_gear_worn_state (worn), the same source the Gear Weight / pack
// surfaces use. BPW = packed CARRY items only (worn + consumables are
// excluded, matching the canonical weight breakdown). Shared by the hero
// BPW chip (atHydrateHeroBpw) and the gear-confirm CTA label
// (mockup v2 "CONFIRM GEAR PACK (4.18 KG)"). Returns 0 when nothing is
// packed (callers hide the chip / drop the weight suffix).
function atComputeBpwG() {
  var bpwG = 0;
  try {
    var totalList = (typeof window !== 'undefined' && window.lastApiResult &&
      Array.isArray(window.lastApiResult.totalList)) ? window.lastApiResult.totalList : [];
    // Both maps come from the sanitized bridge as NORMALIZED key sets. They
    // used to be read raw and tested by exact name, which under-reported
    // against any stored spelling variant — and this number feeds the hero BPW
    // chip, the "CONFIRM GEAR PACK (x KG)" CTA and the trip score's pack-weight
    // penalty tier, so a decorated key read as "carrying nothing".
    var packedKeys = _atPackedKeys();
    var wornKeys = _atWornKeys();
    for (var i = 0; i < totalList.length; i++) {
      var it = totalList[i];
      if (!it) continue;
      var name = it.name || it.item || it._name || '';
      if (!name) continue;
      // The BPW figure the hero chip prints — through the SAME seam as every
      // gear surface, not the raw read. This was a FIFTH site doing
      // `Number(it.weight || it.weightG) || 0`, so a weightless row reported
      // 0 g here while the pack weighed it.
      var wt = _atRowWeight(it);
      var isWorn = _atPackedKeyHas(wornKeys, name) || it.weightType === 'worn' || Number(it.weightType) === 1;
      var isCons = it.weightType === 'consumable' || Number(it.weightType) === 2;
      var packed = _atPackedKeyHas(packedKeys, name);
      if (packed && !isWorn && !isCons) bpwG += wt;
    }
  } catch (_) {}
  return bpwG;
}

// SOS stat on the DASHBOARD hero (DashboardView.mjs calls this with its own
// hero root): the emergency contact configured in the User Profile full panel
// (td_user_profile → emergencyName / emergencyPhone), shown while a trip is
// live and hidden otherwise (no placeholder dashes).
//
// The Active Trip hero's own SOS pill was removed (user request 2026-10-17) —
// the panel footer's #atf-sos-btn is the one SOS on that screen — so this seam's
// only caller is the dashboard hero's `.sos-chip` stat. It stays exported
// because that stat is a real surface: the dashboard mirrors the AT's badges
// when a trip is active. The chip's click handler (atWireHeroSosChip) is wired
// by the same caller, so a chip that becomes visible is already operable.
function atHydrateHeroSos(canvas) {
  if (!canvas) return;
  // Gate on trip state — the SOS chip is only meaningful while the user
  // is actually on trail. atDeriveTripState is the canonical seam; every
  // other hero chip / hero CTA reads it the same way.
  var tripState = 'pre-deploy';
  try { tripState = (typeof atDeriveTripState === 'function') ? atDeriveTripState() : 'pre-deploy'; } catch (_) {}
  if (tripState !== 'active') {
    atHydrateHeroStat(canvas, 'sos', '');
    return;
  }
  var name = '';
  var phone = '';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_user_profile');
      if (raw) {
        var parsed = JSON.parse(raw) || {};
        name = String(parsed.emergencyName || '').trim();
        phone = String(parsed.emergencyPhone || '').trim();
      }
    }
  } catch (_) {}
  // Empty string (not 'SOS' alone) when unset — atHydrateHeroStat shows
  // the chip only for truthy values, so a bare "SOS" pill must never render
  // without an actual contact. The chip stays compact (just "SOS", user
  // request) — the full contact is shown by the emergency dialog the
  // click handler opens (atWireHeroSosChip → runEmergencySosAction).
  var text = (name || phone) ? 'SOS' : '';
  atHydrateHeroStat(canvas, 'sos', text);
}

// i18n (same established in-shell pattern as ActiveTripFullWidget —
// window._sharedPanel.t wraps window.globalT against the bridge dict;
// falls back to the English fallback string when not wired).
var _atSosPanel = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };
function _atSosT(key, fallback) {
  if (typeof _atSosPanel.t === 'function') return _atSosPanel.t(key, fallback || key);
  return fallback || key;
}

// Reads the profile's emergency contact (same td_user_profile source as
// atHydrateHeroSos) — kept local so the hero SOS flow is self-sufficient.
function _atReadEmergencyContact() {
  var name = '';
  var phone = '';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_user_profile');
      if (raw) {
        var parsed = JSON.parse(raw) || {};
        name = String(parsed.emergencyName || '').trim();
        phone = String(parsed.emergencyPhone || '').trim();
      }
    }
  } catch (_) {}
  return { name: name, phone: phone };
}

function _atOpenEmergencySetup() {
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      if (window.globalRightInspector.mountPanel('profile', { section: 'emergency' })) return;
    }
  } catch (_) {}
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    window.globalShowToast(_atSosT('widget.activeTrip.sos.setupUnavailable', '⚠️ Emergency setup unavailable — open User Profile → Emergency Contact.'), 'error');
  }
}

// Hero SOS fallback coords wiring — mirrors the widget's _wireSosCoords.
// Auto-fires geolocation on dialog open and wires the copy button.
function _atWireSosCoords(overlayEl) {
  if (!overlayEl || typeof overlayEl.querySelector !== 'function') return;
  var C = (typeof window !== 'undefined' && window.CoordFormatter) || null;
  function _sosToast(msg, type) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'error');
    }
  }
  function _fetchCoords() {
    if (typeof navigator === 'undefined' || !navigator.geolocation ||
        typeof navigator.geolocation.getCurrentPosition !== 'function') return;
    navigator.geolocation.getCurrentPosition(function (pos) {
      try {
        if (!C) return;
        var coords = pos.coords || {};
        var b = C.bundle(coords.latitude, coords.longitude, {
          altitudeM: (typeof coords.altitude === 'number' && isFinite(coords.altitude)) ? coords.altitude : undefined
        });
        var dd = overlayEl.querySelector('[data-sos-dd]');
        var dms = overlayEl.querySelector('[data-sos-dms]');
        var utm = overlayEl.querySelector('[data-sos-utm]');
        var mgrs = overlayEl.querySelector('[data-sos-mgrs]');
        var alt = overlayEl.querySelector('[data-sos-alt]');
        if (dd) dd.textContent = b.dd;
        if (dms) dms.textContent = b.dms;
        if (utm) utm.textContent = (b.utm && b.utm.label) || '—';
        if (mgrs) mgrs.textContent = b.mgrs;
        if (alt) alt.textContent = b.altitude || '—';
      } catch (_) {}
    }, function () {
      _sosToast(_atSosT('widget.activeTrip.sos.unavailable', '⚠️ Location unavailable — enable location access and try again.'), 'error');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  _fetchCoords();
  var copyBtn = overlayEl.querySelector('#atf-sos-copy');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var altLabel = _atSosT('widget.activeTrip.sos.altitude', 'Altitude');
      function read(sel, label) {
        var el = overlayEl.querySelector(sel);
        var v = el ? el.textContent : '';
        return (v && v !== '—') ? (label + ': ' + v) : null;
      }
      var parts = [
        read('[data-sos-dd]', 'DD'), read('[data-sos-dms]', 'DMS'),
        read('[data-sos-utm]', 'UTM'), read('[data-sos-mgrs]', 'MGRS'),
        read('[data-sos-alt]', altLabel)
      ].filter(Boolean);
      if (!parts.length) {
        _sosToast(_atSosT('widget.activeTrip.sos.noCoords', 'Get your location first, then copy.'), 'error');
        return;
      }
      var text = parts.join('\n');
      var onCopied = function () { _sosToast(_atSosT('widget.activeTrip.sos.copied', 'Coordinates copied'), 'success'); };
      var fallback = function () {
        try {
          var ta = document.createElement('textarea');
          ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select(); document.execCommand('copy');
          document.body.removeChild(ta); onCopied();
        } catch (_) {
          _sosToast(_atSosT('widget.activeTrip.sos.copyFailed', 'Could not copy coordinates — copy them manually.'), 'error');
        }
      };
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(onCopied, fallback);
        } else { fallback(); }
      } catch (_) { fallback(); }
    });
  }
}

// User request: the hero SOS chip triggers the EXACT same emergency flow as
// the Active Trip widget's #atf-sos-btn. The shared action lives on
// window.runEmergencySosAction (set by ActiveTripFullWidget) — but that is
// only defined while the widget is mounted, so the hero ALSO carries a
// self-contained copy of the dialog flow. Preferring the widget's shared
// action keeps both surfaces identical; the local fallback guarantees the
// hero still shows the emergency contact dialog (never a dead error toast)
// when the widget is absent. This wire promotes the static chip to a
// keyboard-operable control (role=button + tabindex, Enter/Space) the same
// way the score ring and warning teaser are promoted at mount.
function atWireHeroGearSync(canvas) {
  if (!canvas || typeof window === 'undefined' || !window.addEventListener) return;
  // Guarded on the CANVAS, not the window: `#shell-canvas` is one node for the
  // whole session and every view mounts into it, so a window-level guard would
  // let the first trip's listener outlive its own mount and then re-hydrate a
  // hero belonging to whichever view came next.
  if (canvas.__atGearSyncWired) return;
  canvas.__atGearSyncWired = true;
  var onGearChanged = function () {
    try {
      atHydrateHeroTools(canvas);
      // The footer pill states the same count and stands down in the same two
      // states, so it is part of "the gear fact changed" too.
      try { atHydrateDeployBtn(canvas); } catch (_) {}
    } catch (_) { /* best-effort — a chip must never break a pack toggle */ }
  };
  window.addEventListener('td:gear-closet-changed', onGearChanged);
  // The trip WEATHER ENVELOPE lands asynchronously and can land after this
  // canvas painted, and two hero facts are weather-driven: the gear chip's
  // missing-required count and the BPW chip's grams both come from the gear
  // pack's weather band, which the envelope widens by the route-wide worst
  // hour. So an envelope that arrives late would leave both stating the
  // origin-only answer. Same narrow repaint as above, same release.
  try {
    var envEvt = (window.TripEnvelope && window.TripEnvelope.EVENT) || 'td:weather-envelope-updated';
    var onEnvelope = function () {
      try { atHydrateHeroTools(canvas); } catch (_) {}
      try { atHydrateHeroBpw(canvas); } catch (_) {}
    };
    window.addEventListener(envEvt, onEnvelope);
    canvas.addEventListener('td:at-hero-gear-sync-release', function () {
      window.removeEventListener(envEvt, onEnvelope);
    });
  } catch (_) { /* no event seam — the hero reads the value on its next hydrate */ }
  // Released with the canvas: a mode switch clears its children, and the AT
  // remounts into the SAME node, so the guard is reset there.
  canvas.addEventListener('td:at-hero-gear-sync-release', function () {
    window.removeEventListener('td:gear-closet-changed', onGearChanged);
    canvas.__atGearSyncWired = false;
  });
}

// Click/keyboard wiring for the `.sos-chip` stat — the dashboard hero's (see
// atHydrateHeroSos; the Active Trip hero no longer draws one). Promotes the
// plain span to a button and runs the app's shared SOS chain, with a
// self-contained dialog fallback because the dashboard hero can render before
// the Active Trip widget that owns `runEmergencySosAction` has mounted.
function atWireHeroSosChip(canvas) {
  if (!canvas) return;
  var sosChip = canvas.querySelector('.ha-stat[data-stat="sos"]');
  if (!sosChip || typeof sosChip.getAttribute !== 'function' ||
      sosChip.getAttribute('data-wired-sos-chip') !== null) return;
  sosChip.setAttribute('data-wired-sos-chip', '');
  sosChip.setAttribute('role', 'button');
  sosChip.setAttribute('tabindex', '0');
  function handleSosClick() {
    if (typeof window !== 'undefined' && typeof window.runEmergencySosAction === 'function') {
      window.runEmergencySosAction();
      return;
    }
    var contact = _atReadEmergencyContact();
    var showDialog = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
      ? window.globalShowConfirmDialogV2 : null;
    if (!showDialog) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        if (contact.name || contact.phone) {
          window.globalShowToast('🚨 ' + (contact.name || '') + (contact.phone ? ' · ' + contact.phone : ''), 'success');
        } else {
          window.globalShowToast(_atSosT('widget.activeTrip.sos.noContactToast', '🚨 No emergency contact set — add one in your profile.'), 'error');
        }
      }
      return;
    }
    if (contact.name || contact.phone) {
      var telHref = contact.phone ? ('tel:' + String(contact.phone).replace(/[^+\d]/g, '')) : '';
      var coordsHtml = '<div class="atf-sos-coords">'
        + '<div class="atf-sos-coords-hdr">'
        + '<span class="atf-sos-coords-title">' + _atSosT('widget.activeTrip.sos.rawCoords', 'Raw coordinates') + '</span>'
        + '<span class="atf-sos-cta-row">'
        + '<button type="button" class="atf-sos-mini" id="atf-sos-copy">📋 ' + _atSosT('widget.activeTrip.sos.copy', 'Copy') + '</button>'
        + '</span>'
        + '</div>'
        + '<div class="atf-sos-grid">'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">DD</div><div class="atf-sos-box-val" data-sos-dd>—</div></div>'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">DMS</div><div class="atf-sos-box-val" data-sos-dms>—</div></div>'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">UTM</div><div class="atf-sos-box-val" data-sos-utm>—</div></div>'
        + '<div class="atf-sos-box"><div class="atf-sos-box-lbl">MGRS</div><div class="atf-sos-box-val" data-sos-mgrs>—</div></div>'
        + '</div>'
        + '<div class="atf-sos-alt"><span>' + _atSosT('widget.activeTrip.sos.altitude', 'Altitude') + '</span> <b data-sos-alt>—</b></div>'
        + '<div class="atf-sos-protocol"><b>' + _atSosT('widget.activeTrip.sos.protocol', 'SOS protocol') + ':</b> ' + _atSosT('widget.activeTrip.sos.protocolBody', 'Whistle: 3 blasts every 30 s. Flash: 6 flashes every 60 s. Stay put unless in immediate danger; conserve phone battery.') + '</div>'
        + '</div>';
      showDialog({
        title: _atSosT('widget.activeTrip.sos.title', '🚨 Emergency SOS'),
        messageHtml: '<div class="atf-sos-body">'
          + '<div class="atf-sos-line"><span class="atf-sos-label">' + _atSosT('widget.activeTrip.sos.contact', 'Contact') + '</span><span class="atf-sos-value">' + escapeHtml(contact.name || '—') + '</span></div>'
          + '<div class="atf-sos-line"><span class="atf-sos-label">' + _atSosT('widget.activeTrip.sos.phone', 'Phone') + '</span>'
          + (telHref
            ? '<a class="atf-sos-call" href="' + escapeHtml(telHref) + '" rel="noopener noreferrer">' + escapeHtml(contact.phone || '—') + '</a>'
            : '<span class="atf-sos-value">' + escapeHtml(contact.phone || '—') + '</span>')
          + '</div>'
          + coordsHtml
          + '</div>',
        confirmLabel: _atSosT('widget.activeTrip.sos.edit', '✏️ Edit contact'),
        cancelLabel: _atSosT('widget.activeTrip.sos.close', 'Close'),
        type: 'danger',
        onConfirm: _atOpenEmergencySetup,
        onOpen: function (overlayEl) { _atWireSosCoords(overlayEl); }
      });
    } else {
      showDialog({
        title: _atSosT('widget.activeTrip.sos.noContactTitle', '🚨 No emergency contact set'),
        messageHtml: '<div class="atf-sos-warn"><span aria-hidden="true">⚠️</span><span>' + _atSosT('widget.activeTrip.sos.noContactBody', 'No emergency contact is configured yet — add a name and phone so your trip card can show who to call in an emergency.') + '</span></div>',
        confirmLabel: _atSosT('widget.activeTrip.sos.setupNow', 'Set up now'),
        cancelLabel: _atSosT('widget.activeTrip.sos.close', 'Close'),
        type: 'warning',
        onConfirm: _atOpenEmergencySetup
      });
    }
  }
  if (typeof sosChip.addEventListener === 'function') {
    sosChip.addEventListener('click', handleSosClick);
    sosChip.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        handleSosClick();
      }
    });
  }
}

// Hero BPW chip (mockup v2's highlighted 🎒 "BPW 4.18 kg (UL)" pill):
// base pack weight from the REAL pack via atComputeBpwG. Under the 4.5 kg
// UL target the chip shows the green highlight + "(UL)" suffix; over
// target it stays neutral (no highlight) so the user sees the delta at a
// glance. Hidden entirely when nothing is packed yet (no placeholder
// dashes).
function atHydrateHeroBpw(canvas) {
  if (!canvas) return;
  var bpwG = atComputeBpwG();
  var text = '';
  if (bpwG > 0) {
    var kg = (bpwG / 1000).toFixed(2);
    text = 'BPW ' + kg + ' kg' + (bpwG <= 4500 ? ' (UL)' : '');
  }
  atHydrateHeroStat(canvas, 'bpw', text);
  // Mockup v2: the BPW pill is a highlight chip like the activity "What"
  // pill — green accent while under the UL target. Scoped to the AT hero
  // (.at-hero .trip-chip.highlight) so shared chrome stays untouched.
  try {
    var chip = canvas.querySelector('.ha-stat[data-stat="bpw"]');
    if (chip && chip.classList && typeof chip.classList.add === 'function') {
      if (bpwG > 0 && bpwG <= 4500) chip.classList.add('highlight');
      else if (typeof chip.classList.remove === 'function') chip.classList.remove('highlight');
    }
  } catch (_) { /* cosmetic — chip may be a stub */ }
}

// Gear packed chip (🧰): packed/total from the live checklist, painted from
// atGearToolStatus() — the hero's ONE place for the count since the tool chips
// were removed (user request: the sidebar already offers Gear): "x/y packed"
// once items are in, with the missing-required suffix when a must-have is still
// out, and hidden while nothing is packed. Gated on the gearManager plugin (no
// gear concept without it); hidden otherwise via the ha-stat empty-value rule.
function atHydrateHeroGearPacked(canvas) {
  if (!canvas) return;
  var text = '';
  if (atIsPluginEnabled('gearManager')) {
    try {
      var st = atGearToolStatus();
      // ONE fact, ONE place — and the place MOVED (user request 2026-10-02).
      // The hero's tool chips were SHORTCUTS to surfaces the sidebar already
      // offers one click away; they are gone now (user request), so this row
      // chip is the hero's single place for the number. The stand-down this
      // used to need went with them — it existed only because the gear tool
      // chip printed the same string verbatim in the same banner ("🧰 3/8
      // packed" beside "🎒 Gear 3/8 packed · 2 required", measured live).
      //
      // Two things this chip is still careful about. It paints on `packed > 0`
      // rather than on any English string, so a translation cannot change when
      // it appears; and with nothing packed it stays hidden, because a chip with
      // no stat to state is duplication, not information — the pre-deploy nudge
      // belongs to the amber footer pill (#at-footer-gear-btn).
      text = (st && st.packed > 0) ? st.text : '';
    } catch (_) {}
  }
  atHydrateHeroStat(canvas, 'gear', text);
}

function atHydrateHeroHydration(canvas) {
  if (!canvas) return;
  var text = '';
  try {
    if (atIsPluginEnabled('hydrationNutrition')) {
      var n = atMealPlanPickedCount();
      if (n > 0) text = n + ' meal' + (n !== 1 ? 's' : '');
    }
  } catch (_) { text = ''; }
  atHydrateHeroStat(canvas, 'hydration', text);
}

function atFormatDate(value) {
  if (!value) return '';
  try {
    const parts = value.split('T');
    if (!parts.length) return value;
    const datePart = parts[0];
    const timePart = parts[1] || '';
    const ymd = datePart.split('-').map(function (s) { return parseInt(s, 10); });
    const y = ymd[0], m = ymd[1], d = ymd[2];
    if (!y || !m || !d) return value;
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const hhmm = timePart ? timePart.substring(0, 5) : '';
    return months[m - 1] + ' ' + d + ', ' + hhmm;
  } catch (_) { return value; }
}

// Day + Time badge parts for the hero (Trip Designer hero reuse — the same
// TripSummaryChips.formatStartBadge surface). Local fallback for sandbox /
// broken-include edges; returns { day, time } or null.
function atHeroStartParts(value) {
  if (!value) return null;
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return null;
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((dStart - dayStart) / 86400000);
    let day;
    if (diffDays === 0) day = 'Today';
    else if (diffDays === 1) day = 'Tomorrow';
    else {
      const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      day = wd + ', ' + months[d.getMonth()] + ' ' + d.getDate();
    }
    const h = d.getHours();
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    const mins = String(d.getMinutes()).padStart(2, '0');
    return { day: day, time: h12 + ':' + mins + ' ' + ampm };
  } catch (_) { return null; }
}

// Live now-clock moved to the shell footer (#footer-datetime, user request):
// the hero no longer carries a current-time badge — the footer pill owns it.

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function atGetLocale() {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage && window.localStorage.getItem('td_locale');
    return (saved === 'es' || saved === 'en') ? saved : 'en';
  } catch (_) { return 'en'; }
}

// The advisory bell's accessible name — ONE sentence that names the severity
// split, the count, and the destination, because the bell itself no longer
// carries a numeric badge (the Brief step's badge owns the count; see the
// writer). Uses the app's own severity words — "severe" for red, "caution" for
// yellow — so the bell, the step state line and the footer hint cannot describe
// the same advisories in three vocabularies.
function atAdvisoryBellLabel(hiCnt, medCnt) {
  var parts = [];
  if (hiCnt > 0) parts.push(_atT('at.bell.severe', '{n} severe', { n: hiCnt }));
  if (medCnt > 0) parts.push(_atT('at.bell.caution', '{n} caution', { n: medCnt }));
  var split = parts.join(_atT('at.bell.and', ' and '));
  return _atT('at.bell.label', '{split} weather advisories. Review Trip Insights & Warnings.', { split: split });
}

// Hazard/advisory copy helper (user request: hazards were untranslated).
// Resolves a flat at.hazard.* key through window.i18nDict ({en, es} object
// entries — the shell merges the canonical bridge dict into it) and
// interpolates {n} / {t} placeholders. Falls back to the English string so
// sandboxes and pre-dict renders behave exactly as before.
function _atT(key, fallback, vars) {
  var s = fallback;
  try {
    if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
      var entry = window.i18nDict[key];
      s = entry[atGetLocale()] || entry.en || fallback;
    }
  } catch (_) { /* fall back to English */ }
  if (vars) {
    for (var vk in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, vk)) {
        s = s.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return s;
}

// ── AT-35: Toast notification system ────────────────────────────────────
// Canonical implementation lives in src/utils/GlobalCore.html.
// All callers in this file use window.globalShowToast(title, message, {variant, duration})
// which GlobalCore now maps to its native (message, type, duration) contract.

// ── AT-35: Quick add note from overview ───────────────────────────────
// Accepts text + optional mood, saves to the journal notes store, and
// shows a confirmation toast. Exposed as window.globalQuickAddNote(text, mood?).
function globalQuickAddNote(text, mood) {
  // Require text argument (no-args fallback was removed with the overview note-row).
  if (!text || typeof text !== 'string') {
    return;
  }
  if (!text || typeof text !== 'string' || !text.trim()) return;
  try {
    var notes = atReadJournalNotes();
    if (!Array.isArray(notes)) notes = [];
    notes.push({
      text: text.trim(),
      mood: mood || 'good',
      createdAt: new Date().toISOString()
    });
    atWriteJournalNotes(notes);
    atRenderLatestNote();
    if (typeof window.globalShowToast === 'function') {
      try {
        window.globalShowToast('\u2705 Note saved', 'Quick note added to journal.', { variant: 'success', duration: 2500 });
      } catch (_) {}
    }
  } catch (_) { /* best-effort */ }
}

// ── AT-36: Unmount cleanup ──────────────────────────────────
// Called when the shell transitions away from 'deployed' mode.
// Cleans up document-level listeners, clears the canvas, closes
// the inspector, and unmounts WidgetRegistry slots so no
// orphaned DOM nodes or event handlers persist.
function globalUnmountActiveTripView() {
  // Stop the "Now" capsule timer: it exists for a mounted hero, and a view
  // switch must not leave it painting into a canvas that is gone.
  atClearNowRefreshInterval();
  // Remove the document click listener for the more-menu leak fix.
  if (_atMoreDocHandler) {
    document.removeEventListener('click', _atMoreDocHandler);
    _atMoreDocHandler = null;
  }
  // Unregister the plugin:toggled listener to avoid leaking across view transitions.
  if (_atPluginToggledUnsub) {
    try { _atPluginToggledUnsub(); } catch (_) {}
    _atPluginToggledUnsub = null;
  }
  // Clear the event bus so no orphaned widget listeners survive a view switch.
  if (typeof window.globalAppEventBus === 'object' && typeof window.globalAppEventBus.clear === 'function') {
    try { window.globalAppEventBus.clear(); } catch (_) {}
  }
  // Clear the canvas.
  const canvas = document.getElementById('shell-canvas');
  if (canvas) canvas.innerHTML = '';
  // Close the inspector.
  if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
    try { window.globalRightInspector.close(); } catch (_) {}
  }
  // Unmount WidgetRegistry slots.
  if (typeof window.WidgetRegistry === 'object' &&
      typeof window.WidgetRegistry.unmountSlots === 'function') {
    try { window.WidgetRegistry.unmountSlots(canvas); } catch (_) {}
    // ── P5.7 — Detach the widget-action-menu from every AT slot that was
    // wired on mount. widgetActionMenu.detach is safe to call on slots
    // that were never attached (no-ops). Mirrors the dashboard's cleanup
    // pattern so re-mounts start from a clean chrome state.
    if (typeof window !== 'undefined' && window.widgetActionMenu &&
        typeof window.widgetActionMenu.detach === 'function') {
      var atSlotted = canvas.querySelectorAll('[data-widget]');
      for (var di = 0; di < atSlotted.length; di++) {
        try { window.widgetActionMenu.detach(atSlotted[di]); } catch (_) {}
      }
    }
  }
  // Reset trip confirm state so the next mount starts fresh.
  tdTripConfirmState = null;
}

// ─── P4.1 module init (preserved) ────────────────────────────────────

function atInit() {
  if (typeof window === 'undefined') return;
  if (window.__atListenerRegistered) return;
  // Self-heal legacy locale-string deploy stamps at load (see
  // atCanonicalizeDeployStamps): runs on EVERY boot — dashboard-only
  // sessions included, where the deployed-mode sync never fires — so no
  // surface (hero timer, timer widgets, completed-trip summary) can read a
  // locale-ambiguous stamp (user report: "Started 30d 0h 0m" after a
  // server restart).
  try { atCanonicalizeDeployStamps(); } catch (_) { /* best-effort */ }
  // Live-weather bridge (user request 2026-09): install the real-data seam
  // BEFORE any consumer (hero / score / advisories / canvas widgets) reads
  // weather, so a valid key is never served mock data. No-op when another
  // __tdWeatherService already exists (test stubs / WidgetsPanel preview).
  try { atEnsureWeatherBridge(); } catch (_) { /* best-effort */ }
  // P4.4: bootstrap pitch pool before registering the mode-change
  // listener so atDerivePitches() finds the pool on first render.
  atBootstrapPitchPool();
  if (!window.globalShellMode || typeof window.globalShellMode.onChange !== 'function') return;
  window.globalShellMode.onChange(globalActiveTripOnModeChange);
  window.__atListenerRegistered = true;

  // Plugin toggles change which AT widgets mount (WidgetRegistry gates
  // every mount by its owning plugin) and which step sections render.
  // Re-apply the deployed canvas immediately — same-tab via the canonical
  // `plugin:toggled` bus event (emitted by PreferencesPanel), cross-tab
  // via `plugin_*` storage events. No-op unless the Active Trip canvas is
  // actually mounted (deployed mode with the AT grids present). Mirrors
  // the mount block: step layout → profile re-mount (plugin gate) → WAM
  // re-inject (mountProfile wipes the ⋯ buttons) → trip UI + canvas tools.
  var _atReapplyPluginLayout = function () {
    try {
      if (typeof document === 'undefined') return;
      var canvas = document.getElementById('shell-canvas');
      if (!canvas) return;
      if (typeof window.globalShellMode !== 'undefined' &&
          typeof window.globalShellMode.check === 'function' &&
          window.globalShellMode.check() !== 'deployed') return;
      if (!canvas.querySelector('#ov-focus-grid')) return; // not the AT canvas
      var wr = window.WidgetRegistry;
      if (!wr || typeof wr.mountProfile !== 'function') return;
      // A step-gating plugin toggle (journal / gearManager) invalidates
      // any session stepper-click layout override — the step may no
      // longer exist, so re-derive the canonical step (mirrors how
      // confirm-state advances clear the override). A disabled journal
      // also nulls the LOG-MY-TRIP flag: with no journal there is no
      // trail-launched state to resume on.
      try {
        tdStepFocusOverride = null;
        if (!atIsPluginEnabled('journal')) {
          tdTrailLaunched = false;
          try { atSetTrailLaunched(false); } catch (_) {}
        }
      } catch (_) {}
      // Rail ⇄ stepper parity: the deployed sidebar hides tabs whose
      // plugin is disabled (journal / gear-checklist) — re-render it so
      // a mid-session toggle drops the button without a mode flip. Runs
      // BEFORE globalUpdateTripUI so the fresh tabs receive the stepper's
      // locked/done/active state push (syncDeployedRailState) on top.
      try {
        if (typeof window !== 'undefined' && typeof window.globalRefreshSidebar === 'function') {
          window.globalRefreshSidebar();
        }
      } catch (_) {}
      try { atApplyStepWidgetLayout(canvas); } catch (_) {}
      try {
        var _toggleProfile = 'at-' + atDeriveTripState();
        wr.mountProfile(canvas, _toggleProfile, {
          mode: 'summary',
          readOnly: true,
          activeTripSummary: true,
          showConfirm: false,
          compact: true,
        });
        _atAppliedWidgetProfile = _toggleProfile;
      } catch (_) {
        try {
          wr.mountSlots(canvas, {
            mode: 'summary',
            readOnly: true,
            activeTripSummary: true,
            showConfirm: false,
            compact: true,
          });
        } catch (_2) {}
      }
      if (typeof window !== 'undefined' && window.widgetActionMenu &&
          typeof window.widgetActionMenu.attach === 'function') {
        var atSlots = canvas.querySelectorAll('[data-widget]');
        for (var ai = 0; ai < atSlots.length; ai++) {
          var asEl = atSlots[ai];
          var asName = asEl.getAttribute('data-widget');
          if (!asName || !asEl.id) continue;
          try {
            asEl.removeAttribute('data-wam-wired');
            window.widgetActionMenu.attach(asEl, asName, null, asEl.id);
          } catch (_3) {}
        }
      }
      try { globalUpdateTripUI(canvas); } catch (_) {}
      // Weather plugin toggle: the hero weather block, score ring, and
      // warning teaser show/hide on the weather plugin (atHydrateOverview
      // gates them) — re-run the briefing-card hydration so a toggle
      // applies without waiting for a re-mount.
      try { atHydrateBriefingCards(canvas); } catch (_) {}
      try { atUpdateCanvasTools(); } catch (_) {}
      try { atRefreshTripMapPreview(canvas); } catch (_) {}
    } catch (_) { /* best-effort — never break a plugin toggle */ }
  };
  if (window.globalAppEventBus && typeof window.globalAppEventBus.on === 'function') {
    try { _atPluginToggledUnsub = window.globalAppEventBus.on('plugin:toggled', _atReapplyPluginLayout); } catch (_) {}
  }
  if (typeof window.addEventListener === 'function') {
    try {
      window.addEventListener('storage', function (e) {
        var k = (e && e.key) || '';
        if (k.indexOf('plugin_') === 0) _atReapplyPluginLayout();
      });
    } catch (_) {}
    // Waypoint check-in sync: when any surface records a check-in, re-hydrate
    // the hero current-location band and the row-2 location chip so they
    // reflect the updated progress without waiting for a full canvas re-mount.
    try {
      window.addEventListener('td:waypoint-checkin', function () {
        try {
          var draft = atReadRawTripDraft();
          atHydrateCurrentLoc(canvas, draft);
          atSyncCurrentLocChip(canvas, draft);
        } catch (_) { /* best-effort — never break the check-in flow */ }
      });
    } catch (_) {}
  }
  // Dependency-refresh rule (user request): when a widget's depended
  // plugin refreshes its data (PluginEventBus data:updated), the widget
  // must re-render too. The registry's dependsOn meta declares the
  // widget→plugin graph (never plugin→plugin, so it cannot cycle); here
  // we re-run the same idempotent layout re-apply that plugin toggles
  // already use. A busy guard coalesces bursts (several AT widgets read
  // the same plugin) and prevents re-entrancy if a re-mount triggers
  // another data:updated (the graph is static, so this is belt-and-
  // suspenders against any future dynamic dependency).
  var _atDepRefreshBusy = false;
  var _atDepRefreshQueued = false;
  var _atDepRefresh = function (pluginId) {
    if (typeof window === 'undefined' || !window.WidgetRegistry ||
        typeof window.WidgetRegistry.pluginHasDependents !== 'function' ||
        !window.WidgetRegistry.pluginHasDependents(pluginId)) return;
    if (_atDepRefreshBusy) { _atDepRefreshQueued = true; return; }
    _atDepRefreshBusy = true;
    try { _atReapplyPluginLayout(); } catch (_) { /* best-effort */ }
    _atDepRefreshBusy = false;
    if (_atDepRefreshQueued) {
      _atDepRefreshQueued = false;
      try { _atDepRefresh(pluginId); } catch (_) { /* best-effort */ }
    }
  };
  if (typeof window !== 'undefined' && window.PluginEventBus &&
      typeof window.PluginEventBus.onAny === 'function') {
    try {
      window.PluginEventBus.onAny(function (pluginId, eventType) {
        if (eventType !== 'data:updated') return;
        // Weather data landing (live-bridge async fill / Forecast refresh)
        // must also re-hydrate the trip-hero weather surfaces (hero temp
        // block + score ring + briefing weather card) — the dep-refresh
        // below only re-mounts widget slots, which never cover the hero.
        if (pluginId === 'weather') {
          try { atRehydrateWeatherHeroes(); } catch (_) { /* best-effort */ }
        }
        _atDepRefresh(pluginId);
      });
    } catch (_) {}
  }

  // The deployed trip draft was rewritten ON THIS TAB.
  //
  // `localStorage` fires `storage` only in OTHER tabs, so a same-tab write is
  // invisible without an explicit announcement — which is what
  // `tdAnnounceDraftSaved` → `at:draft_saved` exists for (TripDialer,
  // BriefingPanel and the Active Trip companion already subscribe). The
  // Active Trip canvas itself did not, so a moved start date left the score
  // ring, the Trip Insight card and the deploy footer describing the PREVIOUS
  // window (user report).
  //
  // The Trip Dialer already listens to this event and re-renders; this is the
  // canvas's half of the same contract.
  try {
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('at:draft_saved', function () {
        atRehydrateAfterDraftChange();
      });
    }
  } catch (_) {}

  try {
    if (typeof window.globalShellMode.check === 'function') {
      const resolved = window.globalShellMode.check();
      globalActiveTripOnModeChange(resolved);
    }
  } catch (_) {}
}

// ── Shared Trip Map Preview card ──────────────────────────────────────
// Hydrate the reusable TripMapPreviewCard (window.TripMapPreviewCard,
// loaded before this module in index-shell.html) from the trip draft.
// When the trip was created from a saved route, the route is looked up by
// draft.routeId via SavedRoutesPanel.getRoutes() (synchronous localStorage
// read — single source of truth) so the full waypoint polyline + route
// details render; otherwise the card shows the origin pin / empty-state
// guidance. Module-scope (no window export): only consumed by the
// deployed-mode mount handler.
// Manual trip → a real route in the Active Trip (user request). The shared
// card does the routing; applying INLINE writes the geometry onto the deployed
// handoff (draft.route) so the AT card, its fullscreen drill-in and the
// check-in surfaces all read it like a loaded route. No library write — that
// is the explicit Save action below.
//
// Route-slot only (user requirement): the calculated route carries its own
// geometry + stats + named POI waypoints, and it must NOT rewrite the trip the
// user described — where it goes (origin/destination/stops) and the trip's own
// fields (name, distance) stay exactly as they arrived. The stats are read off
// the route by the surfaces that need them.
function atApplyCalculatedRoute(canvas, route) {
  if (!canvas || !route || typeof window === 'undefined' || !window.localStorage) return;
  var draft = atReadTripDraft() || {};
  if (!draft || typeof draft !== 'object') return;
  draft.route = route;
  draft.routeId = '';
  try { window.localStorage.setItem(AT_DRAFT_KEY, JSON.stringify(draft)); } catch (_) { return; }
  atRefreshTripMapPreview(canvas);
  if (typeof window.globalShowToast === 'function') {
    var msg = (typeof window.globalT === 'function' && window.globalT('designer.canvas.map.routeReady'))
      || 'Route calculated';
    window.globalShowToast(msg, 'success');
  }
}

// Explicit opt-in: copy the inline calculated route into the Saved Routes
// library. Only from here on does the deployed trip carry a routeId.
function atSaveCalculatedRoute(canvas, route) {
  if (!canvas || !route || typeof window === 'undefined' || !window.localStorage) return;
  if (!window.SavedRoutesPanel || typeof window.SavedRoutesPanel.saveRoute !== 'function') return;
  var saved = null;
  try {
    saved = window.SavedRoutesPanel.saveRoute({
      // AT's Calculate path — same declaration as the designer's, so a routed
      // trip is never labelled with the library's "estimates" note.
      statsSource: 'calculated',
      name: route.name, activity: route.activity,
      customActivityName: route.customActivityName || null,
      distance: route.distance, duration: route.duration,
      ascent: route.ascent, descent: route.descent,
      waypoints: route.waypoints, transportMode: route.transportMode,
      routeFeature: route.routeFeature, gpx: route.gpx
    });
  } catch (_) { saved = null; }
  if (!saved) return;
  var draft = atReadTripDraft() || {};
  // The library entry is the single source of truth now — drop the inline
  // copy so the handoff never carries two copies of the same geometry.
  draft.routeId = saved.id;
  draft.routeName = saved.name;
  draft.route = null;
  try { window.localStorage.setItem(AT_DRAFT_KEY, JSON.stringify(draft)); } catch (_) { return; }
  atRefreshTripMapPreview(canvas);
}

/* Open the Active Trip's canvas preview in the FULL read-only Map panel — the
   ONE drill-in both the whole-surface tap and the card's visible ⛶ button run
   (see the expand affordance in TripMapPreviewCard.mjs). The route is read off
   the card at CALL time (it stores what the last refresh was handed), so the
   button can never open a stale route; `fallback`/`inlineRoute` are this
   mount's resolved values, used before the card has been refreshed. Returns
   true when a map was opened. */
function atOpenCanvasMapReadOnly(canvas, fallback, inlineRoute) {
  if (!canvas || typeof canvas.querySelector !== 'function') return false;
  var card = canvas.querySelector('#td-canvas-map-card');
  var current = (card && card._tdRoute) || fallback || inlineRoute || null;
  // Prefer the resolved saved route; otherwise open the trip's OWN chain
  // (origin → stops → destination) through the shared assembler the MAP
  // button and the Trip Route widget already use. Before this the tap bailed
  // unless a saved route existed, so a manual trip's preview looked tappable
  // but did nothing.
  var props = null;
  if (current) {
    props = {
      routeId: current.id, routeName: current.name || '', waypoints: current.waypoints || [],
      transportMode: current.transportMode || 'walk', routeFeature: current.routeFeature || null,
      readOnly: true
    };
  } else if (typeof window.globalGetActiveTripRoute === 'function') {
    var data = null;
    try { data = window.globalGetActiveTripRoute(); } catch (_) { data = null; }
    if (data && Array.isArray(data.waypoints) && data.waypoints.length) {
      props = { waypoints: data.waypoints, transportMode: data.transportMode,
        routeFeature: data.routeFeature || null, readOnly: true };
      if (data.routeId) { props.routeId = data.routeId; props.routeName = data.routeName || ''; }
    }
  }
  if (!props) return false;
  try {
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('map', props, { push: true, fullscreen: true });
      return true;
    }
  } catch (_) { /* best-effort */ }
  return false;
}

function atRefreshTripMapPreview(canvas) {
  if (!canvas || typeof window === 'undefined') return;
  // User request: with the In-App Map plugin disabled the Trip Map Preview
  // card must not render. Guard both the template include (above) and here
  // so a runtime plugin toggle while the trip is mounted also hides it.
  if (!atMapPluginEnabled()) {
    var mapCard = canvas.querySelector ? canvas.querySelector('#td-canvas-map-card') : null;
    if (mapCard && mapCard.parentNode && typeof mapCard.parentNode.removeChild === 'function') {
      try { mapCard.parentNode.removeChild(mapCard); } catch (_) {}
    }
    return;
  }
  if (!window.TripMapPreviewCard) {
    // Load-order regression guard (index-shell.html must include the module
    // BEFORE this view): never break the mount, but surface the missing
    // card once so the silent drop is diagnosable.
    if (!atRefreshTripMapPreview._warned && window.console && window.console.warn) {
      atRefreshTripMapPreview._warned = true;
      window.console.warn('[ActiveTripView] TripMapPreviewCard not loaded — Trip Map Preview card skipped (check index-shell.html include order).');
    }
    return;
  }
  // The map is useful as soon as the trip has a placed origin, even when the
  // rest of the handoff is not complete yet. The strict atReadTripDraft gate
  // (origin + activity + startDate) belongs to the mission surfaces; using it
  // here made a start-only Active Trip silently refresh the card with `{}`
  // while the same start rendered in the Trip Designer. The map path is
  // read-only and coordinate-only, so use the lenient raw draft instead.
  var draft = atReadRawTripDraft() || {};
  // One by-id lookup owner (RouteUiHelpers.findSavedRoute → the panel's live
  // list, else the td_saved_routes key) instead of a fourth local scan.
  var route = null;
  if (draft.routeId && typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.findSavedRoute === 'function') {
    try { route = window.RouteUiHelpers.findSavedRoute(draft.routeId); } catch (_) { route = null; }
  }
  // A MANUAL trip's calculated route lives inline on the handoff (draft.route,
  // no library id). It is a real route object, so the card handles it exactly
  // like a loaded one (user request: same treatment for loaded and manual).
  var inlineRoute = (draft.route && Array.isArray(draft.route.waypoints) && draft.route.waypoints.length)
    ? draft.route : null;
  if (!route && inlineRoute) route = inlineRoute;
  try {
    // The WHOLE draft, not just the origin (user request): with no coordinate
    // route applied the card draws the trip's own chain — start → stops →
    // destination — from the same shared resolver the designer's distance
    // strip uses, so a manual trip shows its route here too.
    window.TripMapPreviewCard.refresh(canvas, draft, route, {
      getState: function () { return atReadTripDraft() || {}; },
      getRoute: function () { return inlineRoute || route || null; },
      onCalculated: function (r) { atApplyCalculatedRoute(canvas, r); },
      onSave: function (r) { atSaveCalculatedRoute(canvas, r); },
      // The card's visible ⛶ button: the same drill-in as the surface tap, so
      // the affordance and the implicit gesture can never diverge.
      onExpand: function () { atOpenCanvasMapReadOnly(canvas, route, inlineRoute); }
    });
    if (route) window.TripMapPreviewCard.refreshRouteDetails(canvas, route);
  } catch (_) { /* best-effort */ }
  // Open-in-full-map: the whole preview map is tappable AND the card carries
  // a visible ⛶ button (both run atOpenCanvasMapReadOnly, so there is ONE
  // drill-in, same as the Trip Designer). Wired once per mount; only acts when
  // the card marks the map tappable (data-tappable="true" = a coordinate route
  // / trip chain).
  var mapArea = canvas.querySelector('.td-insp-map');
  // === null (not truthiness): the guard attribute is set to '' on wire,
  // and '' is falsy — a truthiness check would re-wire on every call.
  if (mapArea && mapArea.getAttribute('data-wired-at-map-tap') === null &&
      typeof mapArea.addEventListener === 'function') {
    mapArea.setAttribute('data-wired-at-map-tap', '');
    // Click-vs-drag disambiguation: when a REAL Leaflet map renders inside
    // the preview (coordinate route), dragging to pan also fires a click on
    // release. Track pointer-down so a genuine pan (>6px) does NOT open the
    // fullscreen drill-in — only a stationary tap does.
    var atMapDown = null;
    mapArea.addEventListener('pointerdown', function (e) {
      atMapDown = { x: e.clientX, y: e.clientY };
    });
    var atOpenMapDrillIn = function (e) {
      if (mapArea.getAttribute('data-tappable') !== 'true') return;
      if (atMapDown && e && typeof e.clientX === 'number') {
        var dx = e.clientX - atMapDown.x;
        var dy = e.clientY - atMapDown.y;
        atMapDown = null;
        if (Math.sqrt(dx * dx + dy * dy) > 6) return; // drag = pan, not a tap
      }
      atMapDown = null;
      atOpenCanvasMapReadOnly(canvas, route, inlineRoute);
    };
    mapArea.addEventListener('click', atOpenMapDrillIn);
    mapArea.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        atOpenMapDrillIn();
      }
    });
  }
}

function globalMountActiveTripView(canvasEl, props) {
  props = props || {};
  if (!canvasEl) return;

  // Prime the live-weather bridge for the trip origin (cache-first async
  // fill) so the deployed canvas renders real data once it lands and the
  // dep-refresh event re-applies the weather surfaces. Never blocks mount.
  try { atPrimeTripWeather(); } catch (_) { /* best-effort */ }
  // …and the TRIP-WIDE weather envelope, for the same reason and the same
  // "never blocks mount" bargain.
  try { atPrimeTripEnvelope(); } catch (_) { /* best-effort */ }

  // Clear dashboard hero from #shell-header (P2.12 split — defined in
  // DashboardView.mjs and exposed on window). Best-effort wrap in case
  // the helper module isn't loaded yet in a partial bootstrap state.
  try { window.globalClearShellHeader(); } catch (_) { /* best-effort */ }

  // Mount contract: the actual canvas/inspector mount happens in the
  // `globalShellMode.onChange('deployed')` listener registered at init.
  // We only flip the mode here; the listener is the single mount path.
  // Guard against redundant flips if the caller runs twice.
  try {
    var current = (typeof window.globalShellMode.check === 'function')
      ? window.globalShellMode.check()
      : null;
    if (current !== 'deployed') {
      window.globalShellMode.set('deployed');
    }
  } catch (_) { window.globalShellMode.set('deployed'); }
}

/**
 * D.3 PR-N — Sync the legacy mission-lock state machine when the shell
 * mode flips to/from 'deployed'. Sets `window.isMissionLocked` +
 * `mission_deployed_at` + `lastApiResult.deployedAt` so every downstream
 * consumer (e.g. the compatibility navigation seam in NavigationController,
 * the dashboard active-trip banner, and GlobalCore.html's `isLocked`
 * derivation) sees the correct state without manual coupling per call site.
 *
 * Why not reuse the legacy `globalExecuteMissionReady()` directly? That
 * function has UI side effects that the silent shell-mode flip should NOT
 * trigger: it fires `globalFireMissionCommitSequence()` confetti, opens a
 * deployment modal, sends a `NotificationCenter.tripReady()` toast, and
 * writes via `API.rpc('setMissionLockState')`. Mirroring only the pure
 * state-mutation lines here keeps the new shell path side-effect-free;
 * the modern shell remains the canonical active-trip owner.
 *
 * Idempotent: returns early when the state already matches the target
 * mode so re-renders / mode re-broadcasts don't churn localStorage.
 * Defensive try/catch — never break a mode flip on state-sync failure.
 *
 * @param {string} mode - the shell mode being transitioned to ('deployed' or anything else)
 */
/**
 * Persist mission lock state through the server RPC, or queue it in the
 * durable offline outbox when offline (offline-app proposal §4.3). The
 * outbox replays `saveMissionState` on reconnect; the single
 * idempotencyKey means repeated offline toggles collapse to the newest
 * state (last-writer-wins — the server stores one mission state per user,
 * so replaying the final state is correct).
 * @param {Object} payload - { isMissionLocked, missionDeployedAt? }
 */
function _atPersistMissionState(payload) {
  if (typeof window === 'undefined') return;
  try {
    var online = (typeof window.ConnectionMonitor !== 'undefined' &&
      window.ConnectionMonitor && typeof window.ConnectionMonitor.getSnapshot === 'function')
      ? window.ConnectionMonitor.getSnapshot().status !== 'offline'
      : (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (online) {
      if (window.API && typeof window.API.rpc === 'function') {
        window.API.rpc('saveMissionState', payload).catch(function () {});
      }
    } else if (window.OfflineOutbox && typeof window.OfflineOutbox.enqueue === 'function') {
      window.OfflineOutbox.enqueue('mission.save', [payload], { idempotencyKey: 'mission.save::state' })
        .catch(function () {});
    }
  } catch (_) { /* defensive — never break a mode flip on persist failure */ }
}

function atSyncMissionLockState(mode) {
  if (typeof window === 'undefined') return;
  try {
    // Self-heal legacy locale-string stamps to canonical epoch ms FIRST so
    // the reload-safe guard below and every timer consumer see an
    // unambiguous number (user report: "Started 30d 0h 0m" after a server
    // restart — a legacy "DD/MM/YYYY HH:MM" stamp parsed as June 9 in a
    // US-locale browser). Guarded so the standalone vm test of this
    // function (which extracts it without the helper) still runs.
    try { if (typeof atCanonicalizeDeployStamps === 'function') atCanonicalizeDeployStamps(); } catch (_) {}
    if (mode === 'deployed') {
      // Reload-safe idempotency: the window mirror (isMissionLocked) does
      // NOT survive a page reload, so also consult the persisted flag —
      // otherwise a live trip re-entering 'deployed' mode at boot would
      // re-stamp mission_deployed_at with a locale string and clobber the
      // epoch-ms stamp globalDeployMission wrote (user report: after
      // restarting the app the hero timer read "Started 177d 23h 0m" —
      // "03/09/2026" parsed as March 9 in a US-locale browser instead of
      // September 3). Preserving the existing stamp keeps the countup
      // anchored to the real deploy time.
      // isLocked() consults BOTH the window projection and the persisted key,
      // which is exactly the guard these two lines spelled out by hand.
      if ((globalThis.TripLifecycle || window.TripLifecycle).isLocked()) return; // already locked — no-op
      (globalThis.TripLifecycle || window.TripLifecycle).lock();
      // Never overwrite an existing deploy stamp — only write the fallback
      // (human-readable creation marker) when the trip has no stamp yet.
      // globalDeployMission re-stamps with epoch ms at deploy time; that
      // value must survive reloads so the timer stays anchored.
      var existing = window.localStorage && window.localStorage.getItem('mission_deployed_at');
      var now = new Date();
      var datePart = now.toLocaleDateString('en-GB');
      var timePart = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      var timestamp = existing || (datePart + ' ' + timePart);
      try { window.localStorage.setItem('mission_deployed_at', timestamp); } catch (_) {}
      // Phase 136 — persist mission state to MongoDB for cross-device sync.
      // Offline (offline-app §4.3): queue in the durable outbox so the
      // deploy survives to reconnect (same LWW idempotency key — a later
      // unlock replays as the final state).
      _atPersistMissionState({ isMissionLocked: true, missionDeployedAt: timestamp });
      if (window.lastApiResult && typeof window.lastApiResult === 'object') {
        window.lastApiResult.deployedAt = timestamp;
      }
      // Sync any legacy UI components that watch the lock state (stepper
      // visibility, "Edit Details" CTA, mission badge, etc).
      if (typeof window.globalSyncDeploymentUI === 'function') {
        try { window.globalSyncDeploymentUI(window.lastApiResult); } catch (_) {}
      }
    } else {
      // The mirror (`window.isMissionLocked`) does NOT survive a page reload, so
      // consulting it ALONE made this a no-op after a refresh: the boot-time
      // load-order fallback sets the mirror to `false` (DashboardView's stale
      // mission-state sweep), the guard below then returned early, and
      // `mission_deployed_at` was never removed. That stale key is exactly what
      // `hasActiveTripInProgress()` (TripDialerWidget) reads, so the dashboard
      // kept offering "Your trip is live — View Active Trip" for a trip that was
      // over (user report). The DEPLOY branch above already fixed this half of
      // the same problem for the same reason ("reload-safe idempotency: the
      // window mirror does not survive a page reload, so also consult the
      // persisted flag"); this is the mirror of that fix.
      var persistedLockedOnUnlock = !!(window.localStorage && window.localStorage.getItem('is_mission_locked') === 'true');
      var hasDeployStamp = !!(window.localStorage && window.localStorage.getItem('mission_deployed_at'));
      if (window.isMissionLocked === false && !persistedLockedOnUnlock && !hasDeployStamp) return; // already unlocked — no-op
      try { (globalThis.TripLifecycle || window.TripLifecycle).unlock(); } catch (_) {}
      try { window.localStorage.removeItem('mission_deployed_at'); } catch (_) {}
      // Phase 136 — persist mission state to MongoDB for cross-device sync
      _atPersistMissionState({ isMissionLocked: false });
      if (window.lastApiResult && typeof window.lastApiResult === 'object') {
        try { delete window.lastApiResult.deployedAt; } catch (_) {}
      }
      if (typeof window.globalSyncDeploymentUI === 'function') {
        try { window.globalSyncDeploymentUI(window.lastApiResult); } catch (_) {}
      }
    }
  } catch (_) { /* defensive — never break mount on state-sync failure */ }
}

// ── AT-31/32: Confirmation flows + deploy state machine ──────────────
// Ported from mockup globalConfirmWeather() :3194, globalDeployMission(),
// and globalUpdateTripUI() :3246. Manages weather acknowledge, gear
// packing, and deploy/active/complete state transitions.
// All functions use tdTripConfirmState for persistence.


function atHasRedHazards() {
  try { return atWeatherWarningCounts().high > 0; } catch (_) { return false; }
}

// What the user's acknowledgement was given FOR.
//
// The advisory TITLES alone were the whole fingerprint, which made an
// acknowledgement portable between two different trips' windows: move the
// start date and, if the new window produced the same severity bands with the
// same interpolated numbers, the fingerprint was byte-identical and the old
// acknowledgement silently carried over. The window is part of what was
// acknowledged — the same "High winds — gusts to 52 km/h" row on Tuesday is a
// different statement from the same row on Saturday.
//
// The TRIP WINDOW leads the fingerprint, unconditionally — the user's
// acknowledgement was given FOR these days, and moving the trip is a
// different question even when the forecast produces the same sentences. It is
// read from the draft rather than from the advisories because an advisory's
// `dateKey` is only populated when the WeatherHazards bridge is loaded; a
// fingerprint that silently degraded to "the titles" in that case is the very
// hole this closes.
//
// Each hazard then contributes severity + title + its own trip-day
// attribution, so a re-attributed hazard is a different acknowledgement too.
// Rows are de-duplicated and emitted in the order the list renders, so a stable
// list gives a stable fingerprint.
function atHazardFingerprint() {
  try {
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    var windowKey = String(draft.startDate || '') + '..'
      + String(draft.durationDays == null ? '' : draft.durationDays);
    var parts = [windowKey];
    var seen = {};
    var advisories = atDeriveAdvisories(draft);
    for (var i = 0; i < (advisories || []).length; i++) {
      var a = advisories[i];
      if (!a) continue;
      var title = String(a.title || '').trim();
      if (!title) continue;
      if (a.severity !== 'high' && a.severity !== 'med') continue;
      if (a.outsideTrip) continue;
      var row = String(a.severity || '') + '|' + title + '|' + (a.dateKey || a.dateISO || '');
      if (seen[row]) continue;
      seen[row] = true;
      parts.push(row);
    }
    return parts.join('||');
  } catch (_) { return ''; }
}

function atHazardsNeedAcknowledgement(cs) {
  var state = cs || tdTripConfirmState || atLoadConfirmState();
  if (!atHasRedHazards()) return false;
  if (!state || !state.hazardsAcknowledged) return true;
  var current = atHazardFingerprint();
  // Older acknowledgments may not have a fingerprint. Treat them as stale so
  // a serious advisory can never be silently carried across the migration.
  return !state.hazardFingerprint || !current || state.hazardFingerprint !== current;
}

// Shared confirmation dialog for the Active Trip surfaces. Prefers the
// shell's always-bundled globalShowConfirmDialogV2 (ModalsController) over
// the AllGearManager fragment's globalShowDeleteConfirmModal — the fragment
// is lazy-loaded and only defines its modal once the Gear Inventory has been
// opened, so a fresh Active Trip canvas used to silently skip every confirm
// (user report: RED hazards → no dialog appeared). Returns true when a
// dialog was shown so callers can keep their previous no-modal fallback.
function atShowConfirmDialog(opts) {
  if (typeof window.globalShowConfirmDialogV2 === 'function') {
    window.globalShowConfirmDialogV2(opts);
    return true;
  }
  if (typeof window.globalShowDeleteConfirmModal === 'function') {
    window.globalShowDeleteConfirmModal(opts);
    return true;
  }
  return false;
}

// Read the mission-score number the surface currently DISPLAYS — the hero
// ring (#at-ov-score-num, bound by atHydrateOverview on the deployed AT
// canvas and its mirrored dashboard capsule). This is the value the hero +
// Trip Score widget show, so dialogs that carry the score anchor to it and
// can never disagree with the screen (user report: review dialog printed a
// heuristic 83/100 while the hero showed the real 71/100). Returns null
// when no ring has rendered a real score yet (the markup default "0"
// counts as no score).
function _atRingScore() {
  try {
    if (typeof document === 'undefined') return null;
    var els = [];
    var canvas = (typeof document.getElementById === 'function')
      ? document.getElementById('shell-canvas') : null;
    if (canvas && typeof canvas.querySelector === 'function') {
      var inCanvas = canvas.querySelector('#at-ov-score-num');
      if (inCanvas) els.push(inCanvas);
    }
    if (typeof document.querySelector === 'function') {
      var any = document.querySelector('#at-ov-score-num');
      if (any) els.push(any);
    }
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el) continue;
      var raw = (el.textContent != null) ? String(el.textContent) : '';
      var n = parseInt(raw, 10);
      if (isFinite(n) && n > 0 && n <= 100) return n;
    }
  } catch (_) { /* best-effort — callers fall back to a fresh computation */ }
  return null;
}

function atReviewHazards() {
  var cs = tdTripConfirmState || atLoadConfirmState();
  // List BOTH severity tiers — the red (high) serious hazards and the
  // yellow (med) advisories — with a matching icon per item (user request:
  // "show the serious and the normal ones, add a yellow icon for the normal
  // ones"). Built from the same advisory source as atWeatherWarningTitles
  // so the dialog can never disagree with the hero footer counts.
  var items = [];
  var highItems = [];
  var medItems = [];
  var seenKeys = {};
  try {
    var advisories = atDeriveAdvisories(atReadTripDraft());
    for (var ai = 0; ai < advisories.length; ai++) {
      var adv = advisories[ai];
      if (!adv || (adv.severity !== 'high' && adv.severity !== 'med')) continue;
      if (adv.outsideTrip) continue;
      var rawTitle = String(adv.title || '').trim();
      if (!rawTitle) continue;
      var normKey = rawTitle.replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (seenKeys[normKey]) continue;
      seenKeys[normKey] = true;
      // title/sub ride SEPARATELY so the shared confirm dialog highlights
      // each hazard's title (bold) with its detail as a muted caption;
      // name keeps the merged "title · sub" line for legacy dialog paths.
      // time: per-hazard when (user request) — resolved from the advisory's
      // whenMs/dateKey through the canonical WeatherHazards labeler when the
      // data knows one (out-of-window notes carry it); empty otherwise, so
      // the dialog never fabricates a moment.
      var _advTime = '';
      try {
        if (typeof window !== 'undefined' && window.WeatherHazards &&
            typeof window.WeatherHazards.hazardTimeLabel === 'function' &&
            (adv.whenMs != null || adv.dateKey || adv.dateISO)) {
          _advTime = String(window.WeatherHazards.hazardTimeLabel(adv) || '');
        } else if (adv.whenMs != null && isFinite(Number(adv.whenMs))) {
          // Local fallback (WeatherHazards not loaded): "Thu Sep 12 · 14:00".
          var _td = new Date(Number(adv.whenMs));
          var _days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
          var _mons = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
          var _hh = String(_td.getHours());
          var _mi = String(_td.getMinutes());
          _advTime = _days[_td.getDay()] + ' ' + _mons[_td.getMonth()] + ' ' + _td.getDate()
            + ' · ' + (_hh.length < 2 ? '0' + _hh : _hh) + ':' + (_mi.length < 2 ? '0' + _mi : _mi);
        }
      } catch (_) { /* time resolution is best-effort */ }
      // dateKey: the trip day this hazard hits (peak-day attribution from
      // the weather derivation, or the advisory's own day when present).
      // The dialog groups rows under per-day headers when hazards span
      // multiple trip days (user request).
      var _advDayKey = adv.dateKey || adv.dateISO || '';
      if (!_advDayKey && adv.whenMs != null) {
        try {
          if (typeof window !== 'undefined' && window.WeatherHazards &&
              typeof window.WeatherHazards.dateKeyOfDate === 'function') {
            _advDayKey = window.WeatherHazards.dateKeyOfDate(new Date(adv.whenMs));
          } else {
            var _kd = new Date(Number(adv.whenMs));
            var _km = String(_kd.getMonth() + 1);
            var _kdn = String(_kd.getDate());
            _advDayKey = _kd.getFullYear() + '-' + (_km.length < 2 ? '0' + _km : _km) + '-' + (_kdn.length < 2 ? '0' + _kdn : _kdn);
          }
        } catch (_) {}
      }
      var entry = {
        name: rawTitle + (adv.sub ? ' · ' + adv.sub : ''),
        title: rawTitle,
        sub: adv.sub || '',
        time: _advTime,
        dayKey: _advDayKey,
        severity: adv.severity || 'med',
        emoji: adv.icon || (adv.severity === 'high' ? '🚩' : '⚠️')
      };
      if (adv.severity === 'high') highItems.push(entry);
      else medItems.push(entry);
    }
  } catch (_) { /* advisory derivation unavailable — title-only fallback below */ }
  var finishReview = function () {
    cs.hazardsAcknowledged = true;
    cs.hazardFingerprint = atHazardFingerprint();
    // The action deliberately names both commitments. This removes one click
    // from the RED departure path without silently inferring consent.
    cs.weatherConfirmed = true;
    tdTripConfirmState = cs;
    atSaveConfirmState();
    var canvas = document.getElementById('shell-canvas');
    if (canvas) { try { globalUpdateTripUI(canvas); } catch (_) {} }
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('✓ Hazards acknowledged · Briefing confirmed', 'You can start the trip when ready.'); } catch (_) {}
    }
  };
  // Trip-score advice (user request): the dialog must carry the overall
  // readiness verdict so the user weighs the hazards against the aggregate
  // score — red hazards alone can still be safe to continue, while a
  // 10/100 far-from-ready trip says so explicitly. The advice line is
  // de-duplicated against the verdict (user request): the <60 verdict
  // already says “Challenging conditions”, so the sub drops the repeated
  // “Difficult conditions” and keeps only the actionable advice.
  // messageHtml is the trusted rich-message path: the score line is built
  // from numbers + fixed verdict constants (NO user input), matching the
  // ModalsController contract (messageHtml bypasses escaping by design).
  //
  // Score SOURCE (user report): the dialog used to re-derive the number
  // from a fresh live-weather read at open time, which could silently fall
  // back to the no-weather intensity heuristic (mod → 83 “Well dialed”)
  // even though the hero ring / Trip Score surfaces on the same screen
  // showed the real 71/100 heatwave score — the dialog then contradicted
  // the score the user was looking at. It must never disagree with the
  // surface: prefer the score the hero ring / mirrored capsule already
  // displays (#at-ov-score-num); fall back to a fresh canonical
  // computation only when no ring value is rendered; and NEVER print a
  // pure-heuristic verdict (no live weather AND no real deductions) — omit
  // the block instead of claiming readiness beside the serious hazards.
  var scoreHtml = '';
  try {
    var _scDraft = atReadTripDraft() || {};
    var _scN = _atRingScore();
    if (_scN == null) {
      var _scInfo = atComputeTripScore(_scDraft);
      if (_scInfo && typeof _scInfo.score === 'number') {
        var _pureHeuristic = !_scInfo.hasLiveWeather
          && (!Array.isArray(_scInfo.deductions) || _scInfo.deductions.length === 0);
        if (!_pureHeuristic) _scN = _scInfo.score;
      }
    }
    if (typeof _scN === 'number' && isFinite(_scN)) {
      var _scV = _scN >= 80 ? _atT('widget.score.verdict.great', 'Well dialed') : (_scN >= 60 ? _atT('widget.score.verdict.ok', 'Some caution needed') : _atT('widget.score.verdict.tough', 'Challenging conditions'));
      // The dialog lists hazards the user is about to acknowledge, so the
      // advice must never claim "No major concerns" next to a 39° heatwave
      // (user report: 83/100 “Well dialed — Strong readiness. No major
      // concerns.” while acknowledging a heatwave walk is contradictory).
      // The verdict still reads overall readiness, but the sub points AT the
      // hazards above. It says "hazards", never "serious hazards": this list
      // also serves an all-MED review, where the word overstates the tier
      // (the per-row HIGH/MED badges are what carry severity).
      var _scS = _scN >= 80 ? _atT('at.score.dialog.great', 'Strong readiness overall \u2014 but the hazards above need your attention before you start.')
        : (_scN >= 60 ? _atT('at.score.dialog.ok', 'Mostly ready \u2014 but the hazards above need your attention before you start.')
        : _atT('at.score.dialog.tough', 'Consider postponing or adjusting the route.'));
      // Double <br>s give the score block real breathing room (user
      // request) — the paragraph, the score line and the advice read as
      // three distinct sections instead of one run-on sentence.
      scoreHtml = '<br><br><b>\uD83C\uDFAF ' + _atT('at.score.dialog.tripScore', 'Trip Score {n}/100', { n: _scN }) + ' \u2014 ' + _scV + '</b><br><br>' + _scS;
    }
  } catch (_) { /* score unavailable — the hazards still list */ }
  var baseMsg = _atT('at.score.dialog.baseMsg', 'These conditions may affect your route. Review and acknowledge them before continuing.');
  items = [];
  // ORDER (user request, twice over):
  //   1. the WEATHER warnings LEAD the list — they are the reason this dialog
  //      exists ("show the weather warnings before the gear pack or hydration
  //      warnings"), so the reader meets the conditions first and the two
  //      housekeeping rows last;
  //   2. in that housekeeping tail, food + water before the pack (the earlier
  //      request), which is the same order the hero footer's pills use.
  // The tail is collected here and appended AFTER the hazard rows below — and
  // after the multi-day grouping, which rebuilds `items` from the hazard rows.
  var _mealGearRows = [];
  var _hasMealRow = false;
  try {
    if (atMealPlanPending(cs)) {
      _hasMealRow = true;
      // The row names the STATE the plan is in. Picks no longer clear it (see
      // atMealPlanPending: only a confirmation does), so a planned-but-
      // unconfirmed day must not be described as "not planned" — the count is
      // the plan store's own answer, the same read the footer row uses.
      var _mealRowPicked = atMealPlanPickedCount();
      _mealGearRows.push(_mealRowPicked > 0
        ? {
          name: 'Hydration & nutrition not confirmed',
          title: _atT('at.dialog.mealsTitleReady', 'Hydration & nutrition not confirmed'),
          sub: _atT('at.dialog.mealsSubReady', 'Your meals are picked \u2014 confirm them in the panel \u2014 optional'),
          emoji: '\uD83C\uDF7D\uFE0F',
        }
        : {
          name: 'Hydration & nutrition not planned',
          title: _atT('at.dialog.mealsTitle', 'Hydration & nutrition not planned'),
          sub: _atT('at.dialog.mealsSub', 'No meals or water planned yet \u2014 optional'),
          emoji: '\uD83C\uDF7D\uFE0F',
        });
    }
  } catch (_) { /* no meal store on this surface — nothing to state */ }
  // The accept label names the NEXT step: with the pack still unconfirmed
  // the dialog's own gear row makes "Review Gear" the action after
  // acknowledge; without it the generic "Continue" stays.
  var _hasGearRow = false;
  try {
    var _gRow = atGearPackCautionText();
    if (_gRow) {
      _hasGearRow = true;
      _mealGearRows.push({ name: 'Gear pack not confirmed \u2014 ' + _gRow.text, title: 'Gear pack not confirmed', sub: _gRow.text, emoji: '\uD83C\uDF92' });
    }
  } catch (_) {}
  // Each hazard rides as { title, sub, severity, time } — NOT a pre-merged
  // "title · sub" name with the sub appended a SECOND time (user report: the
  // dialog repeated the sub line and never highlighted the title). The
  // shared confirm dialog renders title as the bold heading and sub as the
  // muted caption; severity + time feed the tier badge and the time chip.
  var toItem = function (h) {
    return {
      name: h.title || h.name,
      title: h.title || h.name,
      sub: h.sub || '',
      severity: h.severity || 'med',
      time: h.time || '',
      dayKey: h.dayKey || '',
      emoji: h.emoji || (h.severity === 'high' ? '\uD83D\uDEA9' : '\u26A0\uFE0F')
    };
  };
  items = items.concat(highItems.map(toItem), medItems.map(toItem));
  if (!items.length) {
    items = atWeatherWarningTitles().slice(0, 5).map(function (title) { return { name: title, title: title, sub: '', severity: 'high', time: '', dayKey: '', emoji: '\uD83D\uDEA9' }; });
  }
  // Multi-day grouping (user request): when hazards carry per-day
  // attribution and span more than one trip day, insert a day-header row
  // before each day's hazards so the list reads "Day 1 · Thu Apr 10 …"
  // instead of a flat window-wide pile. Single-day / unattributed hazards
  // stay flat (the header would be noise).
  try {
    var _dayGroups = {};
    var _dayOrder = [];
    var _hasDayItems = false;
    for (var _gi = 0; _gi < items.length; _gi++) {
      var _gIt = items[_gi];
      if (!_gIt || !_gIt.dayKey) continue;
      _hasDayItems = true;
      if (!_dayGroups[_gIt.dayKey]) { _dayGroups[_gIt.dayKey] = []; _dayOrder.push(_gIt.dayKey); }
      _dayGroups[_gIt.dayKey].push(_gIt);
    }
    if (_hasDayItems && _dayOrder.length > 1) {
      var _grouped = [];
      for (var _di = 0; _di < _dayOrder.length; _di++) {
        var _dk = _dayOrder[_di];
        var _dayLbl = _dk;
        try {
          if (typeof window !== 'undefined' && window.WeatherHazards &&
              typeof window.WeatherHazards.hazardTimeLabel === 'function') {
            var _lbl = String(window.WeatherHazards.hazardTimeLabel({ dateKey: _dk }) || '');
            if (_lbl) _dayLbl = _lbl;
          } else if (/^\d{4}-\d{2}-\d{2}$/.test(_dk)) {
            // Local fallback (WeatherHazards not loaded): "Thu Sep 12".
            var _pd = new Date(_dk + 'T00:00:00');
            if (!isNaN(_pd.getTime())) {
              var _pw = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
              var _pm = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
              _dayLbl = _pw[_pd.getDay()] + ' ' + _pm[_pd.getMonth()] + ' ' + _pd.getDate();
            }
          }
        } catch (_) {}
        _grouped.push({ dayHeader: _dayLbl, dayKey: _dk });
        _grouped = _grouped.concat(_dayGroups[_dk]);
      }
      items = _grouped;
    }
  } catch (_) { /* grouping is best-effort — flat list stays valid */ }
  // …and the housekeeping rows LAST. This is the whole point of collecting
  // them: appended any earlier, the multi-day grouping above would rebuild
  // `items` from the hazard rows and silently drop both.
  if (_mealGearRows.length) items = items.concat(_mealGearRows);
  // Worst tier present in the FINAL list. Computed last so it describes what
  // the dialog actually renders: the advisory loop above is the only thing
  // that can mark a row 'high'; the gear row (`atGearPackCautionText`) and
  // the day headers it inserts carry no severity field and so never count.
  // An empty list keeps the red default via the fallback rows above, which
  // are built at 'high'.
  var _hasHigh = false;
  for (var _ti = 0; _ti < items.length; _ti++) {
    if (items[_ti] && items[_ti].severity === 'high') { _hasHigh = true; break; }
  }
  // The accept action's label — the review surface the row list points at.
  var _acceptLabel = _hasMealRow
    ? _atT('at.score.dialog.confirmMeals', 'Acknowledge & Review Meals')
    : (_hasGearRow
      ? _atT('at.score.dialog.confirmGear', 'Acknowledge & Review Gear')
      : _atT('at.score.dialog.confirm', 'Acknowledge & Continue'));
  // …and its destination: MEALS FIRST, then the pack — the label's own promise.
  // Only ONE panel is opened (two in a row would be a tour, not a review): the
  // meal planner is the surface the label names, and the pack keeps its footer
  // pill / hero chip for the next press.
  function _openReviewPanel() {
    if (!_hasMealRow && !_hasGearRow) return;
    var _nextPanel = _hasMealRow ? 'hydration-and-nutrition' : 'gear-checklist';
    try {
      if (typeof window.globalShowPanel === 'function') {
        window.globalShowPanel(_nextPanel);
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel(_nextPanel);
      }
    } catch (_) { /* best-effort — the acknowledgement already landed */ }
  }
  // Starting is only an ACTION while the trip is pre-deploy.
  var _canStartNow = String(cs.tripState || 'pre-deploy') === 'pre-deploy';
  // ── Which action LEADS ────────────────────────────────────────────────
  // Both paths acknowledge on the way out (finishReview — the same write), so
  // the only question is which one is the primary: right-most, in the success
  // ramp, with the other riding beside it in neutral.
  //
  //   HIGH hazard + pre-deploy → going anyway IS the bold statement the reader
  //   came to make, so it leads (previous request: "the Start trip anyway
  //   should be green").
  //
  //   Caution-only (MED) list → there is nothing to go "anyway" past: the list
  //   is a caution and the reader's action is to read it and carry on. The
  //   accept button leads in green and "Start trip anyway" steps aside as the
  //   neutral extra (user request: "in this case, acknowledge and continue
  //   should be green").
  //
  // A started trip has nothing to start (the button would be a dead press), so
  // there the accept label is the only action and it keeps the amber default.
  var _startLeads = _canStartNow && _hasHigh;
  var _startOffered = _canStartNow;
  var _startLabel = _atT('at.score.dialog.startAnyway', 'Start trip anyway');
  // Acknowledge, then do what the label promised: take the reader to the
  // surface it names (meals first, then the pack — `_openReviewPanel`).
  function _acknowledgeAndReview() {
    finishReview();
    _openReviewPanel();
  }
  // Acknowledge, then run the ONE start transition, so every other gate still
  // applies (trip already active → nothing happens; pack still unconfirmed →
  // the soft gear caution still asks).
  function _acknowledgeAndStart() {
    finishReview();
    try {
      if (typeof window.globalDeployMission === 'function') window.globalDeployMission();
    } catch (_) { /* best-effort — the acknowledgement already landed */ }
  }

  var shown = atShowConfirmDialog({
    // Tone follows the WORST hazard actually listed, not a hard-coded
    // 'danger' (user request: a dialog whose every row was an amber MED chip
    // still rendered the red card and called its rows "serious"). The gear row
    // and the day headers carry NO severity, so they can never escalate the
    // tone on their own — only a real `high` advisory can. Scanned AFTER the
    // fallback + day-grouping blocks so it sees the list the dialog will show.
    title: _hasHigh
      ? _atT('at.score.dialog.title', 'Review serious hazards')
      : _atT('at.score.dialog.titleMild', 'Review hazards'),
    message: baseMsg,
    messageHtml: baseMsg + scoreHtml,
    items: items,
    // The dialog closes from its ✕ (top-right), not from a Cancel button in the
    // action row (user request): the row is the CHOICE, and "leave" is chrome.
    closeOnly: true,
    // The leading action (`_startLeads`, see above): green, right-most. The
    // accept label names the NEXT step — with the gear row in the list it reads
    // "Acknowledge & Review Gear", so it must acknowledge AND take the user to
    // the gear checklist (the route the footer Review gear pill and the hero
    // Gear chip use); without it the generic "Acknowledge & Continue" keeps the
    // plain acknowledge.
    confirmLabel: _startLeads ? _startLabel : _acceptLabel,
    confirmTone: _canStartNow ? 'positive' : null,
    extraLabel: _startOffered ? (_startLeads ? _acceptLabel : _startLabel) : null,
    extraTone: 'neutral',
    type: _hasHigh ? 'danger' : 'warning',
    onConfirm: _startLeads ? _acknowledgeAndStart : _acknowledgeAndReview,
    onExtra: _startLeads ? _acknowledgeAndReview : _acknowledgeAndStart
  });
  if (shown) return;
  if (typeof window.globalShowToast === 'function') {
    try {
      window.globalShowToast(_hasHigh
        ? _atT('at.score.dialog.toast', 'Review serious hazards before starting.')
        : _atT('at.score.dialog.toastMild', 'Review hazards before starting.'));
    } catch (_) {}
  }
}

// The hero owns the phase transition; Gear and Journal remain tool surfaces.
function globalPrimaryAction() {
  var cs = tdTripConfirmState || atLoadConfirmState();
  if (atHazardsNeedAcknowledgement(cs)) { atReviewHazards(); return; }
  // Zero hazards auto-satisfy the Brief step — skip straight to deploy.
  if (!atWeatherStepSatisfied(cs)) {
    if (typeof window.globalConfirmWeather === 'function') window.globalConfirmWeather();
    return;
  }
  if (typeof window.globalDeployMission === 'function') window.globalDeployMission();
}

// AT-191: globalOpenBriefing() — ported from mockup globalOpenBriefing(cardId)
function globalOpenBriefing(cardId) {
  // Redirect to globalOpenBriefingDetail with cardId, matching mockup flow
  if (typeof window.globalOpenBriefingDetail === 'function') {
    window.globalOpenBriefingDetail(cardId);
  }
}

// AT-192: globalOpenBriefingDetail() — ported from mockup globalOpenBriefingDetail(cardId)
function globalOpenBriefingDetail(cardId) {
  // AT implementation: open briefing panel via showPanel
  if (typeof window.globalShowPanel === 'function') {
    window.globalShowPanel(cardId);
  }
}

// AT-194: Supporting stub functions for mockup compatibility
// These functions are used by the mockup and provide behavior for AT

// Scroll to the Trip Insights & Warnings widget + flash it for a few
// seconds (user request: severity-colored pulsing ring — ORANGE for MED,
// RED for HIGH). The widget lives in #slot-insights-at (mounted widget
// card); #ov-insights-card is the legacy pre-widget fallback. Severity is
// derived from the live advisory counts when not passed explicitly.
function globalScrollToInsights(severity) {
  if (!severity) {
    try {
      var wc = atWeatherWarningCounts();
      severity = wc.high > 0 ? 'high' : 'med';
    } catch (_) { severity = 'med'; }
  }
  var slot = document.getElementById('slot-insights-at');
  var target = slot || document.getElementById('ov-insights-card');
  if (!target) return;
  if (typeof target.scrollIntoView === 'function') {
    try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
  }
  var card = (typeof target.querySelector === 'function' && target.querySelector('.widget'))
    ? target.querySelector('.widget') : target;
  if (card && card.classList && typeof card.classList.add === 'function') {
    card.classList.remove('at-insights-flash', 'at-insights-flash--high');
    card.classList.add('at-insights-flash');
    if (severity === 'high') card.classList.add('at-insights-flash--high');
    setTimeout(function () {
      if (card.classList) card.classList.remove('at-insights-flash', 'at-insights-flash--high');
    }, 2800);
  } else if (card && card.style) {
    // Legacy card fallback (no classList) — brief static severity ring.
    card.style.transition = 'box-shadow 0.3s ease';
    card.style.boxShadow = severity === 'high'
      ? '0 0 0 2px rgba(239, 68, 68, 0.55)'
      : '0 0 0 2px rgba(245, 158, 11, 0.55)';
    setTimeout(function () { card.style.boxShadow = ''; }, 2800);
  }
}

// Scroll to the Trip Score widget (Focus grid) + flash it. The widget lives
// in #slot-score-at (mounted div.widget card); #ov-score-card is the legacy
// pre-widget fallback when the slot is absent. The flash uses the
// .at-score-flash animation (green ring pulse, reduced-motion aware).
function globalScrollToScore() {
  var scoreSlot = document.getElementById('slot-score-at');
  var target = scoreSlot || document.getElementById('ov-score-card');
  if (!target) return;
  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  var card = (typeof target.querySelector === 'function' && target.querySelector('.widget'))
    ? target.querySelector('.widget') : target;
  if (card && card.classList) {
    card.classList.add('at-score-flash');
    setTimeout(function () {
      if (card.classList) card.classList.remove('at-score-flash');
    }, 1400);
  }
}

// Scroll to the Trip Route card + ring it (the hero's current-location band
// opens this on tap — the band is the status, the card's check-in row is the
// action; the standalone Waypoint Check-In card was merged into it, user
// request 2026-09). Mirrors globalScrollToScore's slot+flash pattern. Returns
// whether the card was actually found, so a caller on a surface that lacks it
// (the Trip Dialer's Check In CTA) can fall back to another target.
function globalScrollToCheckIn() {
  var target = (typeof document !== 'undefined') ? document.getElementById('slot-trip-route-at') : null;
  if (!target) return false;
  if (typeof target.scrollIntoView === 'function') {
    try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
  }
  var card = (typeof target.querySelector === 'function' && target.querySelector('.widget'))
    ? target.querySelector('.widget') : target;
  if (card && card.classList) {
    card.classList.add('at-checkin-flash');
    setTimeout(function () {
      if (card.classList) card.classList.remove('at-checkin-flash');
    }, 1400);
  }
  return true;
}

// Show a toast notification (same as globalShowToast for compatibility)
function globalShowToast(message, sub) {
  // Use the existing globalShowToast implementation
  if (typeof window.globalShowToast === 'function') {
    window.globalShowToast(message, sub);
  }
}

// AT-193: globalReopenMission() — matches mockup for "Reopen trip"
function globalReopenMission() {
  if (typeof window.globalDiscardActiveTrip === 'function') {
    // Show a toast for feedback (like mockup does)
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2699 Trip reset', 'Your trip has been discarded and you are back at the dashboard.'); } catch (_) {}
    }
    window.globalDiscardActiveTrip();
  }
}

// Acknowledge the weather forecast. Sets weatherConfirmed=true, persists,
// and updates the UI (badge, stepper, deploy button).
function globalConfirmWeather() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  if (atHazardsNeedAcknowledgement(tdTripConfirmState)) {
    atReviewHazards();
    return;
  }
  tdTripConfirmState.weatherConfirmed = true;
  atSaveConfirmState();
  // The confirm state advanced past the weather step — drop any session
  // stepper-click layout override so the Focus section follows the
  // canonical step machine again (gear is now the active step).
  tdStepFocusOverride = null;
  atSetTrailLaunched(false);
  // Update all UI components that depend on confirm state.
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    // Weather confirmed → the canonical step machine advances to the gear
    // step. Sync the shell rail + right inspector exactly like a chip click
    // on the gear step (user request: gear tab selected + panel open).
    try { atSyncStepChrome(atResolveActiveStep()); } catch (_) {}
    // Also show a toast for feedback. Generic wording: the briefing flow
    // runs even when the weather plugin / forecast is disabled, so the
    // message must not claim a forecast was confirmed (user request).
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2713 Conditions acknowledged', 'You can now proceed with gear and deployment.'); } catch (_) {}
    }
  }
}

// Finish packing all gear. Sets packedComplete=true, persists, updates UI.
//
// GEAR ONLY. The meal plan has its own confirmation (`globalConfirmMeals`)
// and its own flag, so no press on this path may answer for the plan — the
// pre-departure reviews are two questions and each has one writer.
function globalFinishPacking() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  tdTripConfirmState.packedComplete = true;
  atSaveConfirmState();  // Packing is an independent tool action; it must not move the phase
  // roadmap. Clear only a stale tool-layout override.
  tdStepFocusOverride = null;

  atSetTrailLaunched(false);
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    // Gear remains available as a tool; the phase roadmap stays unchanged.
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2713 Gear packed', 'All recommended gear is packed. You\u2019re ready to start!'); } catch (_) {}
    }
  }
  // Confirming gear is a "I am done with this" gesture, so it DISMISSES the gear
  // checklist panel (user request) — and it does so here, in the one action both
  // confirm buttons call, so the hero CTA and the panel's own "Update gear"
  // cannot disagree about whether the panel stays. After the repaint, because the
  // dismiss must be the last word: the repaint re-derives the chip state.
  atCloseGearToolPanel();
}


// Confirm the trip's meal + water plan — and NOTHING else (user request: "this
// should only confirm the Meals & Hidratation. but not the gear"). The
// Hydration & Nutrition panel's Meals-tab CTA calls this instead of the pack's
// confirm, because that press used to mark the gear ready too and silently
// cleared the pre-departure gear review.
//
// It records the plan SIZE it confirmed, so a later pick/removal/serving change
// re-opens the review on its own (see atMealPlanPending) and stocking the
// shopping list — the pantry map — never does.
function globalConfirmMeals() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  tdTripConfirmState.mealsConfirmedCount = atMealPlanPickedCount();
  atSaveConfirmState();
  // Repaint so the footer row, the checks chip and the panel strip all read the
  // new state from the one place that stores it. Not a phase change, so the
  // roadmap and the trail flag stay untouched.
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    try { window.globalUpdateTripUI(canvas); } catch (_) {}
  }
  if (typeof window.globalShowToast === 'function') {
    try { window.globalShowToast('\u2713 Meals confirmed', 'Your food and water plan is ready for this trip.'); } catch (_) {}
  }
  // Announce it on the store's own channel. `td:meals-changed` is what every
  // plan-reading surface re-reads on (the planner's body, the hydration cards,
  // the rail's plan badge), and the sidebar's Hydration & Nutrition tab now
  // derives its green ✓ from this same confirmation — so the press has to say
  // the plan changed, or the mark would wait for the next full badge refresh.
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      var mealsEvtCtor = (typeof window.CustomEvent === 'function') ? window.CustomEvent : window.Event;
      if (typeof mealsEvtCtor === 'function') window.dispatchEvent(new mealsEvtCtor('td:meals-changed'));
    }
  } catch (_) { /* no event target in this host */ }
}

// Production start transition. It never auto-confirms Gear or Forecast:
// Gear is a tool, while Forecast and serious hazards are explicit gates.
// The one gear exception (user request 2026-09): when a real pack exists
// and is still UNCONFIRMED, starting asks ONCE through the shared review
// dialog (which carries the gear row) — soft caution, never a hard gate.
// ── Sound + celebration for the trip's two big moments ────────────────
// ONE seam for both, so the choke points cannot invent their own sound names
// or forget that the confetti is a decorative burst. The sound vocabulary and
// the master toggle (`td_sound_enabled`) belong to `window.NotificationCenter`
// (the AudioContext owner); confetti belongs to SystemController's own
// `globalCreateConfetti`, which already honours prefers-reduced-motion. Both
// helpers are best-effort: a host without Web Audio, a user who muted the app,
// or a mid-flight teardown all end in silence — never in an error.
var _atOverdueSoundPlayed = false;
function atPlaySound(type) {
  try {
    if (typeof window !== 'undefined' && window.NotificationCenter &&
        typeof window.NotificationCenter.playSound === 'function') {
      return window.NotificationCenter.playSound(type);
    }
  } catch (_) { /* silent — a sound is never worth a broken UI update */ }
  return false;
}
function atCelebrateTrip() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalCreateConfetti === 'function') {
      window.globalCreateConfetti();
    }
  } catch (_) { /* decorative */ }
}

function globalDeployMission() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  if (tdTripConfirmState.tripState !== 'pre-deploy') return;
  if (atHazardsNeedAcknowledgement(tdTripConfirmState)) { atReviewHazards(); return; }
  // Zero hazards auto-satisfy the Brief step — no confirm required to start.
  if (!atWeatherStepSatisfied(tdTripConfirmState)) {
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('Confirm the conditions before starting.'); } catch (_) {}
    }
    return;
  }
  // The trip is starting: record the (possibly skipped) Brief step as
  // confirmed so the confirm state stays coherent going forward.
  if (!tdTripConfirmState.weatherConfirmed) {
    tdTripConfirmState.weatherConfirmed = true;
    atSaveConfirmState();
  }
  var _deployActive = function () {
    tdTripConfirmState.tripState = 'active';
    atSaveConfirmState();
    // The trip's FIRST big moment: fanfare + confetti. Fired here (not at the
    // button) because every START path runs through this one function.
    atPlaySound('fanfare');
    atCelebrateTrip();
    try {
      var deployStamp = String(Date.now());
      window.mission_deployed_at = deployStamp;
      window.localStorage.setItem('mission_deployed_at', deployStamp);
      (globalThis.TripLifecycle || window.TripLifecycle).lock();
    } catch (_) {}
    tdStepFocusOverride = null;
    atSetTrailLaunched(false);
    var canvas = document.getElementById('shell-canvas');
    if (canvas) {
      try { globalUpdateTripUI(canvas); } catch (_) {}
      try { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('activetrip'); } catch (_) {}
      if (typeof window.globalShowToast === 'function') {
        try { window.globalShowToast('🏁 Trip started', 'You are on trail. Gear and Journal remain available anytime.'); } catch (_) {}
      }
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {}
    }
  };
  // Gear-pack soft caution (user request): with the pack still unconfirmed
  // the start confirms once — the dialog's gear row makes the un-packed
  // state explicit, and accepting marks the pack confirmed + starts
  // (confirm-or-ignore in one step). Declined → nothing changes.
  var _gearCaution = atGearPackCautionText();
  if (_gearCaution && atShowConfirmDialog({
    title: 'Start with an unconfirmed gear pack?',
    message: _gearCaution.detail + '. You can review and confirm the pack from the gear checklist.',
    items: [{ name: 'Gear pack not confirmed — ' + _gearCaution.text, emoji: '🎒' }],
    confirmLabel: 'Start anyway',
    // Optional third action (user request): confirm the pack FIRST, then start.
    // "Start anyway" already records the confirmation in one step, but it does
    // so SILENTLY — it is the ignore-the-caution path. This button instead
    // takes the app's OWN confirm gesture (`globalFinishPacking` — the seam the
    // gear widgets' "Confirm Gear Packed" bar and the pre-deploy hero CTA both
    // call), so the pack is confirmed through the path that also acknowledges
    // it (✓ gear-packed toast, gear-checklist panel dismissal, repaint) and
    // THEN deploys, which is what "& Continue" promises. The shared dialog
    // renders it beside Confirm and fires `onExtra` (never `onConfirm`); when
    // only the legacy `globalShowDeleteConfirmModal` fallback is present the
    // extra button is simply not drawn, leaving the row to the other actions.
    extraLabel: 'Confirm Pack & Continue',
    // The extra button defaults to the destructive red ("Discard & import"),
    // which would advertise the SAFE path as the dangerous one — so this one
    // opts into the success palette.
    extraTone: 'positive',
    // The row is the CHOICE and leaving is chrome (user request: "in this case
    // remove the Cancel"). Same shape the hazards review already uses: the ✕
    // (and Esc / the overlay) dismisses, the two named actions decide. A third
    // dismissal button beside them made the safe path look like a third
    // equivalent option instead of the way out of a question.
    closeOnly: true,
    type: 'warning',
    onConfirm: function () {
      tdTripConfirmState.packedComplete = true;
      atSaveConfirmState();
      _deployActive();
    },
    onExtra: function () {
      if (typeof window.globalFinishPacking === 'function') {
        try { window.globalFinishPacking(); } catch (_) {}
      }
      // The write is repeated after the gesture so the button keeps its promise
      // even when the seam is absent or threw: confirming is idempotent, and
      // "Confirm Pack & Continue" must never continue with the pack
      // unconfirmed. (Same single write "Start anyway" uses.)
      tdTripConfirmState.packedComplete = true;
      atSaveConfirmState();
      _deployActive();
    }
  })) {
    return;
  }
  _deployActive();
}

// Compose the archive entry WITHOUT persisting — the SINGLE source for what
// a finished trip records. atArchiveCompletedTrip (below) writes this entry
// into the history stores; the shared finish-confirm preview composes the
// SAME entry from the SAME live sources before the trip completes, so what
// the user previews is exactly what Trip Details will show after finish (one
// builder, one shape — never a second summary assembly).
//
// Accepted forms (both funnel to the SAME persistence so the shell finish
// path and the legacy JournalView completion path can never diverge):
//   atComposeArchiveEntry(logEntry)          — pre-built rich entry (the
//     legacy JournalView path: title/desc/ratings/notes already assembled).
//   atComposeArchiveEntry(draft, result)     — shell finish path; builds
//     the standard entry (missionParams + timestamp + title + sort keys
//     completedAt/endTs/startTs the history widgets read) from the draft /
//     lastApiResult.
// When a pre-built entry is passed it is used VERBATIM (timestamp and any
// sort keys included); otherwise the standard entry is constructed.
// Local mirror of the Pitch widget's _computePitchScore formula (PitchWidget
// exposes window._computePitchScore when mounted; this fallback keeps the
// archive snapshot identical when the widget isn't loaded at finish time).
// Inputs: { temp, windSpeed, rain, moonIllum } — same shape the planner
// passes. Kept in lock-step with src/views/widgets/PitchWidget.mjs.
function atLocalPitchScore(d) {
  d = d || {};
  var score = 100;
  if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
  else if (d.windSpeed > 15) score -= 8;
  if (d.rain > 50) score -= 20;
  else if (d.rain > 30) score -= 10;
  else if (d.rain > 15) score -= 4;
  if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
  else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
  if (d.temp < 0) score -= 15;
  else if (d.temp < 5) score -= 8;
  if (d.temp > 36) score -= 22;
  else if (d.temp > 32) score -= 14;
  else if (d.temp > 28) score -= 7;
  return Math.max(15, Math.min(100, Math.round(score)));
}

// ── Pitch Guide "shown during this trip" marker ────────────────────────
// The PDF export only includes a Pitch & Camp Comfort page when the user
// actually OPENED the Pitch Guide during the trip (user report: the PDF
// always exported a fabricated pitch section). PitchFullWidget /
// PitchGuidePanel set the marker on mount; the archive consumes + clears it
// at finish so the flag never leaks across trips. Plain localStorage write
// (no window global) — documented owner: ActiveTripView archive + export.
var AT_PITCH_SHOWN_KEY = 'td_pitch_guide_shown';

function atMarkPitchGuideShown() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AT_PITCH_SHOWN_KEY, '1');
    }
  } catch (_) { /* best-effort */ }
}

function atPitchGuideShown() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(AT_PITCH_SHOWN_KEY) === '1';
    }
  } catch (_) {}
  return false;
}

function atClearPitchGuideShown() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(AT_PITCH_SHOWN_KEY);
    }
  } catch (_) {}
}

function atComposeArchiveEntry(draftOrEntry, result) {
  try {
    var logEntry = null;
    // C5: the user's LIVE name for this trip — typed on the designer's "Name
    // this trip" field (never the auto-generated placeholder). The journal
    // embed further down yields to it: the journal's own tripName is a
    // snapshot taken when the journal first hydrated (often auto-seeded from an
    // EARLIER draft), so letting it win renamed a trip the user had just named
    // — the archived title disagreed with the hero they were looking at.
    var _liveUserName = '';
    if (!(arguments.length < 2 && !!(draftOrEntry && draftOrEntry.missionParams)) &&
        draftOrEntry && typeof draftOrEntry === 'object' &&
        draftOrEntry.tripName && !draftOrEntry.tripNameAuto) {
      _liveUserName = String(draftOrEntry.tripName);
    }
    // A single object that already carries missionParams = pre-built
    // JournalView log entry → use it VERBATIM so the legacy rich fields
    // (title/desc/ratings/notes) and its timestamp survive. Two-arg calls
    // (draft, result) and bare drafts WITHOUT missionParams = shell finish
    // path → build the standard entry below.
    var isPrebuiltEntry = arguments.length < 2 && !!(draftOrEntry && draftOrEntry.missionParams);
    if (isPrebuiltEntry) {
      logEntry = draftOrEntry;
    }
    if (!logEntry) {
      var draft = draftOrEntry;
      if (!draft && !result) return null;
      var now = Date.now();
      var missionParams = result || draft || {};
      // Place label from the plan (named origin first, else 2-decimal
      // formatted coords — never raw 4-decimal coordinates). The title
      // prefers the ACTIVITY for coords-only trips ("Hike" reads as a trip
      // name; the formatted coords live in locationName below), matching
      // what Trip Details already shows.
      var _place = _atPlaceLabel(missionParams);
      var _placeLabel = _place.label;
      // Real finished-trip facts (user request: the debrief + summary cards
      // read the archive AFTER the live draft is torn down at finish).
      // missionParams prefers the server RESULT, which does not echo every
      // planner fact — copy the real distance/ascent/days from the draft
      // onto the entry top level so every archive consumer (Debrief card,
      // Trip Summary, Trip History/Details) can read them.
      var _facts = draft || missionParams || {};
      function _archFirst() {
        for (var _ai = 0; _ai < arguments.length; _ai++) {
          if (arguments[_ai] != null && arguments[_ai] !== '') return arguments[_ai];
        }
        return undefined;
      }
      var _archDist = _archFirst(_facts.distance, _facts.tripDistance, missionParams.distance, missionParams.tripDistance);
      var _archAsc = _archFirst(_facts.ascent, _facts.tripAscent, _facts.elevationGain, missionParams.ascent, missionParams.tripAscent, missionParams.elevationGain);
      var _archDays = _archFirst(_facts.durationDays, _facts.duration, _facts.tripDays, missionParams.durationDays, missionParams.duration, missionParams.tripDays);
      // The user's own trip name (draft.tripName — the designer's "Name
      // this trip" field) is authoritative for the archived title: a
      // coords-only / activity-less trip otherwise shows raw coordinates
      // in Trip History even though the user named it (user report). The
      // AUTO-GENERATED placeholder (tripNameAuto — e.g. "Leisurely Walk
      // Weekend") is NOT a user name: skip it so the archive (and the PDF
      // export) falls through to the place / activity instead of exporting
      // the made-up adjective phrase (user report).
      var _title = _archFirst(_facts.tripNameAuto ? undefined : _facts.tripName, _facts.name) || _placeLabel;
      if (_place.isCoords && missionParams.activity && !_facts.tripName) _title = String(missionParams.activity);
      if (!_title) _title = String(missionParams.activity || 'Trip');
      logEntry = {
        missionParams: missionParams,
        timestamp: now,
        completedAt: now,
        endTs: now,
        startTs: (missionParams.startDate ? new Date(missionParams.startDate).getTime() : now) || now,
        title: _title,
        locationName: _placeLabel,
        origin: missionParams.origin || missionParams.cityInput || '',
        activity: missionParams.activity || '',
        totalList: missionParams.totalList || [],
        weather: missionParams.weather || {},
        briefing: missionParams.briefing || {},
        ulTarget: missionParams.ulTarget,
        sleepMode: missionParams.sleepMode,
        dogComing: missionParams.dogComing,
        distance: _archDist,
        ascent: _archAsc,
        elevationGain: _archAsc,
        durationDays: _archDays,
      };
    }
    // THE PACKED BASE WEIGHT, from the pack itself (grams, carry only).
    //
    // Achievements and stats asked for a `baseWeight` the archive never wrote,
    // so `_extractBaseWeight` fell through to `missionParams.packWeight` — the kg
    // figure the user TYPED in the Trip Designer before the trip. `gear_minimalist`
    // (≤ 3.0 kg) and `ul_pioneer` (≤ 4.5 kg) were therefore awarded against a form
    // field rather than against what was carried. The number is already computed
    // once for the hero BPW chip and the "CONFIRM GEAR PACK (x KG)" label, so the
    // archive records that figure instead of deriving a fourth one.
    //
    // Read BEFORE the teardown: `atArchiveCompletedTrip` composes the entry while
    // the checklist and the live result still exist, and `atClearActiveTripState`
    // wipes both immediately after. A pre-built entry (the JournalView path) is
    // normally already past the trip, so `atComputeBpwG()` answers 0 there and the
    // field is simply absent — the readers' legacy chain then applies.
    try {
      var _archBpwG = atComputeBpwG();
      if (_archBpwG > 0) logEntry.baseWeightG = Math.round(_archBpwG);
    } catch (_) { /* no pack state left — omit the field rather than write 0 */ }
    // Embed the LIVE per-day journal (td_active_trip_journal — the
    // JournalService day-state the user wrote during the trip). The
    // canonical AT_JOURNAL_KEY is wiped by atClearActiveTripState right
    // after archiving, so this is the ONLY copy that survives into Trip
    // History / Trip Details / a future PDF export. Attach the day-state
    // object (days) and the raw state (journal) for both the pre-built and
    // standard entry shapes; enrich title/photo/desc when the journal
    // carries trip-level metadata and the entry doesn't.
    try {
      var rawJ = window.localStorage && window.localStorage.getItem(AT_JOURNAL_KEY);
      if (rawJ) {
        var jState = JSON.parse(rawJ);
        if (jState && typeof jState === 'object') {
          if (jState.days && typeof jState.days === 'object' && !Array.isArray(jState.days)) {
            logEntry.days = jState.days;
          }
          logEntry.journal = jState;
          // The journal's tripName is a FALLBACK, not an override (C5): it is
          // the name the journal was hydrated with, so it stands in for the
          // origin-derived placeholder — but a name the user has typed on the
          // live draft outranks it (see _liveUserName above).
          if (jState.tripName && !_liveUserName) { logEntry.title = jState.tripName; logEntry.name = jState.tripName; }
          if (jState.tripPhotoUrl && !logEntry.photoUrl && !logEntry.coverPhoto) logEntry.photoUrl = jState.tripPhotoUrl;
          if (jState.tripDesc && !logEntry.desc) logEntry.desc = jState.tripDesc;
        }
      }
    } catch (_) { /* journal embed is best-effort */ }
    // Quick notes (dedicated key) ride along too — they are wiped at
    // teardown right after this, so without this copy they'd vanish from
    // the archived trip (Trip History / Details / PDF export).
    try {
      var quickNotes = atReadJournalNotes();        if (Array.isArray(quickNotes) && quickNotes.length) {
          logEntry.quickNotes = quickNotes;
        }
      } catch (_) {}
    // Lunar phase snapshot (user request: the trip summary must show the
    // same plugin info the briefing showed). atComputeLunarPhase is
    // celestial-gated in the planner; recompute here from the plan's
    // startDate so every summary surface (Trip Details briefing tab, PDF,
    // finish preview) can render it from the SAME source. Never stored
    // before → it was absent from every summary.
    try {
      var _lunarSrc = (logEntry.missionParams && typeof logEntry.missionParams === 'object')
        ? logEntry.missionParams : logEntry;
      var _lunar = atComputeLunarPhase(_lunarSrc);
      if (_lunar && typeof _lunar === 'object') {
        logEntry.lunarPhase = {
          phaseName: _lunar.phaseName || _lunar.phase || '',
          illumination: (typeof _lunar.illumination === 'number') ? _lunar.illumination : null
        };
      }
    } catch (_) { /* lunar snapshot is best-effort */ }
    // Pitch Guide snapshot (user request): persist the campsite-quality
    // score + the contributing weather factors + the planner's recommended
    // departure, so Trip Details' Pitch Guide card renders for every
    // finished trip (the Pitch widget computes it live from live weather;
    // the archive needs its own copy before teardown). Uses the SAME
    // _computePitchScore seam the planner uses, with a local mirror of the
    // widget's formula as fallback when the widget isn't mounted at finish.
    // GATED on the user actually OPENING the Pitch Guide during the trip
    // (td_pitch_guide_shown — set by PitchFullWidget/PitchGuidePanel on
    // mount): a trip where the guide was never shown exports no fabricated
    // pitch page (user report: the PDF always included a pitch section).
    // The flag is per-trip: consumed (and cleared) here at archive time.
    try {
      var _pitchShown = false;
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          _pitchShown = window.localStorage.getItem('td_pitch_guide_shown') === '1';
        }
      } catch (_) {}
      if (atIsPluginEnabled('pitch') && _pitchShown) {
        var _pSrc = (logEntry.missionParams && typeof logEntry.missionParams === 'object')
          ? logEntry.missionParams : logEntry;
        var _pWx = (_pSrc.weather && (_pSrc.weather.current || _pSrc.weather)) || {};
        // Weather snapshot may not ride in missionParams — fall back to the
        // same live weather bridge the score + pitch surfaces read
        // (window.__tdWeatherService), so the pitch snapshot still forms.
        if (!('temp' in _pWx) && !('wind' in _pWx) && !('rain' in _pWx)) {
          try {
            if (typeof window !== 'undefined' && window.__tdWeatherService &&
                typeof window.__tdWeatherService.getWeatherData === 'function') {
              var _pLive = window.__tdWeatherService.getWeatherData(_pSrc.origin || 'Current Location', false, 'live');
              if (_pLive && _pLive.current && typeof _pLive.current === 'object') _pWx = _pLive.current;
            }
          } catch (_) { /* bridge unavailable — keep captured snapshot */ }
        }
        var _pTemp = (typeof _pWx.temp === 'number') ? _pWx.temp : null;
        var _pWind = (typeof _pWx.wind === 'number') ? _pWx.wind
          : ((typeof _pWx.windSpeed === 'number') ? _pWx.windSpeed : null);
        var _pRain = (typeof _pWx.rain === 'number') ? _pWx.rain
          : ((typeof _pWx.precip === 'number') ? _pWx.precip : null);
        var _pMoon = (logEntry.lunarPhase && typeof logEntry.lunarPhase.illumination === 'number')
          ? logEntry.lunarPhase.illumination : null;
        if (_pTemp != null || _pWind != null || _pRain != null || _pMoon != null) {
          var _pScore = null;
          if (typeof window !== 'undefined' && typeof window._computePitchScore === 'function') {
            try { _pScore = window._computePitchScore({ temp: _pTemp, windSpeed: _pWind, rain: _pRain, moonIllum: _pMoon }); } catch (_) {}
          }
          if (_pScore == null) _pScore = atLocalPitchScore({ temp: _pTemp, windSpeed: _pWind, rain: _pRain, moonIllum: _pMoon });
          var _pDepart = null;
          try {
            if (typeof window !== 'undefined' && typeof window.tdRecommendedStartInfo === 'function') {
              var _rec = window.tdRecommendedStartInfo(_pSrc);
              if (_rec && _rec.iso) _pDepart = _rec.iso;
            }
          } catch (_) { /* recommendation is best-effort */ }
          logEntry.pitch = {
            score: _pScore,
            temp: _pTemp, wind: _pWind, rain: _pRain, moonIllum: _pMoon,
            recommendedDeparture: _pDepart
          };
        }
      }
      // The per-trip marker is NOT consumed here: compose also runs for the
      // finish PREVIEW (atComposeFinishEntry), and eating the marker there
      // left the archived entry without a pitch snapshot — Trip Details'
      // Pitch card vanished for every trip finished through the preview.
      // atArchiveCompletedTrip consumes it after the entry is persisted.
    } catch (_) { /* pitch snapshot is best-effort */ }
    // Hazard/advisory snapshot (user request: the PDF must export the
    // trip's hazards). atBuildExportReport derives advisories for the LIVE
    // trip, but the finished-trip archive is the source for history
    // exports — capture the derived advisories + score deductions here so
    // they survive teardown (Trip Details + the composed PDF render them).
    try {
      if (!Array.isArray(logEntry.advisories) || !logEntry.advisories.length) {
        var _advDraft = draft || (logEntry.missionParams && typeof logEntry.missionParams === 'object' ? logEntry.missionParams : logEntry);
        var _adv = atDeriveAdvisories(_advDraft);
        if (Array.isArray(_adv) && _adv.length) logEntry.advisories = _adv;
      }
      if (!Array.isArray(logEntry.deductions) || !logEntry.deductions.length) {
        var _dedDraft = draft || (logEntry.missionParams && typeof logEntry.missionParams === 'object' ? logEntry.missionParams : logEntry);
        try {
          var _scoreRes = atComputeTripScore(_dedDraft);
          if (_scoreRes && Array.isArray(_scoreRes.deductions) && _scoreRes.deductions.length) {
            logEntry.deductions = _scoreRes.deductions.slice(0, 12);
          }
        } catch (_) {}
      }
    } catch (_) { /* advisory snapshot is best-effort */ }
    // Celestial Outlook snapshot (user request): persist the astro events
    // that fall inside the trip's window, read synchronously from the
    // canonical AppCache getAstroEventsData payload (the same cached data
    // the Celestial Outlook widget renders), so Trip Details' Celestial Outlook
    // card shows THIS trip's events. Best-effort: no cached payload for the
    // trip location → no snapshot (never fabricated).
    try {
      if (atIsPluginEnabled('celestial')) {
        var _cSrc = (logEntry.missionParams && typeof logEntry.missionParams === 'object')
          ? logEntry.missionParams : logEntry;
        var _cLat = (typeof _cSrc.originLat === 'number') ? _cSrc.originLat
          : (_cSrc.originObj && typeof _cSrc.originObj.lat === 'number' ? _cSrc.originObj.lat : null);
        var _cLon = (typeof _cSrc.originLon === 'number') ? _cSrc.originLon
          : (_cSrc.originObj && typeof _cSrc.originObj.lon === 'number' ? _cSrc.originObj.lon : null);
        if (_cLat != null && _cLon != null && typeof window !== 'undefined' &&
            window.AppCache && typeof window.AppCache.get === 'function') {
          var _astro = window.AppCache.get('getAstroEventsData', {
            lat: _cLat, lon: _cLon, name: _cSrc.origin || _cSrc.originName || ''
          });
          if (_astro && Array.isArray(_astro.events) && _astro.events.length) {
            var _tStart = logEntry.startTs || (logEntry.missionParams && new Date(logEntry.missionParams.startDate).getTime()) || 0;
            var _tEnd = logEntry.endTs || logEntry.completedAt || logEntry.timestamp || 0;
            var _cel = [];
            for (var _cei = 0; _cei < _astro.events.length; _cei++) {
              var _cev = _astro.events[_cei] || {};
              if (!_cev.name || !_cev.date) continue;
              var _ceDate = new Date(_cev.date);
              if (isNaN(_ceDate.getTime())) continue;
              if (_tStart && _ceDate.getTime() < _tStart) continue;
              if (_tEnd && _ceDate.getTime() > _tEnd) continue;
              var _cemoji = '✨';
              if (_cev.type === 'meteor') _cemoji = '🌠';
              else if (_cev.type === 'eclipse') _cemoji = '🌑';
              else if (_cev.type === 'neo') _cemoji = '☄️';
              else if (_cev.type === 'planet') _cemoji = '🪐';
              else if (_cev.type === 'moon') _cemoji = '🌙';
              else if (_cev.type === 'sun') _cemoji = '☀️';
              _cel.push({ name: _cev.name, date: _cev.date, type: _cev.type || '', icon: _cemoji });
            }
            if (_cel.length) logEntry.celestialEvents = _cel;
          }
        }
      }
    } catch (_) { /* celestial snapshot is best-effort */ }
    // Briefing extras: hazards/weather advisories the user was shown at
    // briefing time ride into the archive too (Trip Details briefing tab
    // reuses them; the live briefing object is torn down at finish).
    try {
      var _br = (logEntry.missionParams && logEntry.missionParams.briefing) || logEntry.briefing || {};
      if (_br && typeof _br === 'object') logEntry.briefing = _br;
    } catch (_) {}
    // Final trip score (user request: the finished page showed NO score —
    // SummaryFullWidget only renders the ring from a REAL persisted value,
    // and the live draft score is torn down at finish). Snapshot the SAME
    // canonical number the hero ring + score widget show (atComputeTripScore)
    // while the draft still exists, so the archived entry carries the score
    // the user actually saw. Only persisted when it is a real number — the
    // "no forecast" null state stays honest (never a fabricated ring).
    try {
      // ONE subject for the number and the rows (user report: the record stored
      // 100 next to itemized deductions summing to 23 — the trip scored 77). The
      // score was computed over the server RESULT while the deductions were
      // captured from the DRAFT; the engine reads pack, start time and season
      // from the draft, so scoring the result asked a different question and
      // answered 100. The draft is the subject the widget on screen scored.
      var _scoreDraft = draft || ((logEntry.missionParams && typeof logEntry.missionParams === 'object')
        ? logEntry.missionParams : logEntry);
      var _sc = atComputeTripScore(_scoreDraft);
      if (_sc && typeof _sc.score === 'number' && isFinite(_sc.score)) {
        logEntry.score = Math.max(0, Math.min(100, Math.round(_sc.score)));
      }
      // The rows ride with the number, from the SAME call, so a reader can
      // reproduce the total instead of trusting it (and `TripRecord` can tell a
      // stale total from a consistent one).
      if (_sc && Array.isArray(_sc.deductions) && _sc.deductions.length
          && (!Array.isArray(logEntry.deductions) || !logEntry.deductions.length)) {
        logEntry.deductions = _sc.deductions.slice(0, 12);
      }
    } catch (_) { /* score snapshot is best-effort */ }
    // Trip Insight snapshot (user request 2026-09: "trip insight is not
    // recorded"): persist the canonical severity-tagged advisory list the
    // user was shown at briefing time (atDeriveAdvisories — the same seam
    // the review-hazards dialog, hero counts and Quick Risks card read).
    // Trip Details' Trip Insight card renders the serious hazards from it;
    // the live derivation is torn down at finish, so without this snapshot
    // the section reads empty for every finished trip.
    try {
      var _advDraft = (logEntry.missionParams && typeof logEntry.missionParams === 'object')
        ? logEntry.missionParams : logEntry;
      var _advs = atDeriveAdvisories(_advDraft);
      if (Array.isArray(_advs) && _advs.length) {
        var _advOut = [];
        for (var _avi = 0; _avi < _advs.length; _avi++) {
          var _av = _advs[_avi] || {};
          if (!_av.title && !_av.label) continue;
          _advOut.push({
            title: _av.title || _av.label || '',
            icon: _av.icon || '\u26A0\uFE0F',
            severity: _av.severity || 'med'
          });
        }
        if (_advOut.length) logEntry.advisories = _advOut;
      }
    } catch (_) { /* advisory snapshot is best-effort */ }
      // PER-TRIP REVIEW RECORD: attached while the live per-trip stores still
      // describe THIS trip (the teardown runs after this compose), so the
      // archived entry — and therefore Trip History — can show the pack it
      // carried and the HNP plan/log it had. Skipped for a PRE-BUILT entry
      // (the legacy JournalView path), whose contract is "use it verbatim".
      if (!isPrebuiltEntry && logEntry && !logEntry.review) {
        try { logEntry.review = atBuildTripReviewSnapshot(); } catch (_) { /* best effort */ }
      }
      return logEntry;
    } catch (_) { /* compose is best-effort — a failed preview/archive falls back */ }
    return null;
  }

  // Persist a composed archive entry into BOTH history stores the UI reads:
  //  - `mission_history_logs` (legacy LocalJournalRepository / journalRepo —
  //    the Journal panel's canonical store)
  //  - `trip_dialed_pastLogs_cache` (shell history widgets:
  //    TripHistory, HistoryPanel, rail badge)
  //
  // Accepted forms mirror atComposeArchiveEntry (logEntry) / (draft, result).
  function atArchiveCompletedTrip(draftOrEntry, result) {
    // Preserve the caller's arity: a single pre-built entry (legacy
    // JournalView path) must reach atComposeArchiveEntry as ONE argument so
    // its isPrebuiltEntry branch applies; the shell path passes (draft,
    // result) as two.
    var logEntry = (arguments.length < 2)
      ? atComposeArchiveEntry(draftOrEntry)
      : atComposeArchiveEntry(draftOrEntry, result);
    if (!logEntry) return;
    try {
    // Legacy journal store (LocalJournalRepository — unshifts to top).
    // Single write path: write the key directly so the entry is never
    // double-appended (journalRepo.save reads the SAME key and would
    // unshift it again → duplicate history entries). Notify the repo shim
    // only when the direct path is unavailable (pre-load race, tests).
    var wroteLegacy = false;
    try {
      var raw = window.localStorage && window.localStorage.getItem('mission_history_logs');
      var logs = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(logs)) logs = [];
      logs.unshift(logEntry);
      window.localStorage.setItem('mission_history_logs', JSON.stringify(logs));
      wroteLegacy = true;
    } catch (_) {}
    if (!wroteLegacy && typeof window !== 'undefined' && window.journalRepo &&
        typeof window.journalRepo.save === 'function') {
      try { window.journalRepo.save(JSON.parse(JSON.stringify(logEntry))); } catch (_) {}
    }
    // Shell history-widget cache.
    try {
      var raw2 = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      var logs2 = raw2 ? JSON.parse(raw2) : [];
      if (!Array.isArray(logs2)) logs2 = [];
      logs2.unshift(logEntry);
      window.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify(logs2.slice(0, 100)));
    } catch (_) {}
    // Consume the per-trip pitch-shown marker NOW that the entry is actually
    // archived, so the NEXT trip starts fresh (never leaks across trips).
    // Consumption lives here rather than in atComposeArchiveEntry because
    // that composer also builds the finish PREVIEW, which must not eat the
    // marker before the archive writes its pitch snapshot (user report).
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('td_pitch_guide_shown');
      }
    } catch (_) {}
  } catch (_) { /* archival is best-effort — never block completion */ }
}

// ── The two doors out of a LOGGED trip (js/trip-record-edit.mjs) ───────────
//
// Everything above FREEZES a finished trip: atArchiveCompletedTrip writes the
// record, then the live stores move on to the next trip. That default is right
// — the journal, the dead-weight audit and the meal log ARE the record. But a
// record you cannot add the one sentence you remembered on the drive home to
// is a record the user stops trusting with the ones that matter, so a logged
// trip keeps exactly two doors, both explicit and both stamped.
//
// The RULES live in js/trip-record-edit.mjs (what may change, what may not —
// score / stats / journal / meal log never move, a note is append-only, an
// audit never invents a row). These helpers are the storage seam and the two
// dialogs; the wrap hub is only the surface.

function atRecordEditModule() {
  try {
    var M = (typeof window !== 'undefined') ? window.TripRecordEdit : null;
    return (M && typeof M.appendNote === 'function' && typeof M.setUnused === 'function') ? M : null;
  } catch (_) { return null; }
}

/** The archived entry this view is about: the newest one — the trip the
 *  wrap-up is showing (atArchiveCompletedTrip unshifts it at finish). */
function atCurrentRecordEntry() {
  try { return atReadLatestArchivedTrip(); } catch (_) { return null; }
}

/** Write an edited entry back over the one it came from, in BOTH history
 *  stores atArchiveCompletedTrip wrote — the journal panel reads
 *  `mission_history_logs`, the shell history widgets read
 *  `trip_dialed_pastLogs_cache`, and an edit that reached only one of them
 *  would show a corrected record in one surface and the old one in the other.
 *
 *  Identity is the record's own `timestamp`, set once at compose. Replacing IN
 *  PLACE — never unshifting — is the point: the trip keeps its position in
 *  history and cannot appear twice. When no entry matches, nothing is written;
 *  a blind append would duplicate the trip, which is worse than a failed edit.
 *  Returns how many stores were updated, so the caller can refuse to claim a
 *  save that did not land. */
function atUpdateArchivedTrip(next, prev) {
  if (!next || typeof next !== 'object') return 0;
  var key = (next.timestamp != null) ? next.timestamp
    : ((prev && prev.timestamp != null) ? prev.timestamp : null);
  var before = (prev && typeof prev === 'object') ? JSON.stringify(prev) : null;
  function swap(list) {
    if (!Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i++) {
      var cur = list[i];
      if (!cur || typeof cur !== 'object') continue;
      if (key != null && cur.timestamp === key) { list[i] = next; return true; }
      // A record written before the composer stamped its identity still matches
      // by content, so an old trip can be corrected instead of locked forever.
      if (key == null && before && JSON.stringify(cur) === before) { list[i] = next; return true; }
    }
    return false;
  }
  var wrote = 0;
  var keys = ['mission_history_logs', 'trip_dialed_pastLogs_cache'];
  for (var ki = 0; ki < keys.length; ki++) {
    try {
      var ls = window.localStorage;
      if (!ls) continue;
      var raw = ls.getItem(keys[ki]);
      if (!raw) continue;
      var list = JSON.parse(raw);
      if (!swap(list)) continue;
      ls.setItem(keys[ki], JSON.stringify(list));
      wrote++;
    } catch (_) { /* malformed store — leave it alone rather than rebuild it */ }
  }
  return wrote;
}

/** "Add a note" — append-only, timestamped, added AFTER the trip. It never
 *  joins the journal's day entries, so no count derived from them moves (see
 *  the module header for why that matters). */
function atOpenPostTripNoteDialog(entry, onSaved) {
  var M = atRecordEditModule();
  var rec = entry || atCurrentRecordEntry();
  if (!M || !rec) return false;
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;

  var body = '<div class="at-record-dialog">' +
    '<p class="at-record-lead">' +
      atFinishEsc(_atT('wrapHub.record.noteLead', 'Written after the trip, so it is added as a separate, timestamped note — your day-by-day log, the score and the stats stay exactly as recorded.')) +
    '</p>' +
    '<label class="at-record-lbl" for="at-record-note-input">' +
      atFinishEsc(_atT('wrapHub.record.noteLabel', 'Your note')) + '</label>' +
    '<textarea id="at-record-note-input" class="at-record-input" rows="4" maxlength="' + M.MAX_NOTE_CHARS + '"' +
      ' placeholder="' +
        atFinishEsc(_atT('wrapHub.record.notePlaceholder', 'The thing you remembered on the drive home…')) + '"></textarea>' +
    '<p class="at-record-err" id="at-record-note-err" role="alert" hidden></p>' +
    '<div class="at-record-foot">' +
      '<button type="button" class="at-record-btn is-ghost" id="at-record-note-cancel">' +
        atFinishEsc(_atT('wrapHub.record.cancel', 'Cancel')) + '</button>' +
      '<button type="button" class="at-record-btn is-primary" id="at-record-note-save">' +
        atFinishEsc(_atT('wrapHub.record.noteSave', 'Save note')) + '</button>' +
    '</div>' +
    '</div>';

  var overlay = window.globalShowSharedModal({
    id: 'at-record-note',
    icon: '\uD83D\uDCDD',
    title: _atT('wrapHub.record.noteTitle', 'Add a note to this trip'),
    bodyHtml: body
  });
  if (!overlay || typeof overlay.querySelector !== 'function') return false;

  var input = overlay.querySelector('#at-record-note-input');
  var err = overlay.querySelector('#at-record-note-err');
  var saveBtn = overlay.querySelector('#at-record-note-save');
  var cancelBtn = overlay.querySelector('#at-record-note-cancel');
  var saving = false;

  function close() {
    try {
      if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal('at-record-note');
    } catch (_) { /* already gone */ }
  }
  function fail(msg) {
    if (!err) return;
    err.textContent = String(msg || '');
    err.removeAttribute('hidden');
  }
  function submit() {
    if (saving) return;
    var body2 = input ? String(input.value || '') : '';
    var res = null;
    try { res = M.appendNote(rec, body2); } catch (_) { res = null; }
    if (!res) {
      // Both refusals are said out loud: an empty body, or a trip already at
      // the note cap. Never a silent no-op on a Save button.
      fail(M.notes(rec).length >= M.MAX_NOTES
        ? _atT('wrapHub.record.noteFull', 'This trip already has the maximum number of notes — nothing was added.')
        : _atT('wrapHub.record.noteEmpty', 'Write something first — an empty note is not saved.'));
      return;
    }
    var wrote = atUpdateArchivedTrip(res.entry, rec);
    if (!wrote) {
      fail(_atT('wrapHub.record.saveFailed', 'This trip could not be saved — its record was not found. Nothing was changed.'));
      return;
    }
    saving = true;
    close();
    try {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('\uD83D\uDCDD ' + _atT('wrapHub.record.noteSavedTitle', 'Note added'),
          _atT('wrapHub.record.noteSaved', 'Saved to this trip’s record and marked as written after the trip.'));
      }
    } catch (_) {}
    if (typeof onSaved === 'function') { try { onSaved(res.entry); } catch (_) {} }
  }

  if (saveBtn) saveBtn.addEventListener('click', submit);
  if (cancelBtn) cancelBtn.addEventListener('click', close);
  if (input) {
    input.addEventListener('keydown', function (ev) {
      // ⌘/Ctrl+Enter saves — a note is written in one breath and should not
      // require reaching for the mouse inside a dialog.
      if (ev && ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        submit();
      }
    });
    try { input.focus(); } catch (_) {}
  }
  return true;
}

/** "Reopen pack audit" — the deliberate door. It states what it unlocks and
 *  what it cannot touch BEFORE unlocking, because the price of the unlock is
 *  that the record is then stamped edited after the trip. */
function atReopenArchivedPackAudit(entry, onSaved) {
  var rec = entry || atCurrentRecordEntry();
  if (!rec) return false;
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  if (!atArchivedTripReview(rec)) return false;

  function line(txt) { return '<li>' + atFinishEsc(txt) + '</li>'; }
  var body = '<div class="at-record-dialog">' +
    '<p class="at-record-lead">' +
      atFinishEsc(_atT('wrapHub.record.reopenLead', 'Reopening makes the used / never-used answer editable for the items this trip carried, so the dead-weight total reflects what you know now.')) +
    '</p>' +
    '<ul class="at-record-list">' +
      line(_atT('wrapHub.record.reopenOk', 'The pack’s verdicts become editable.')) +
      line(_atT('wrapHub.record.reopenStamp', 'Every change stamps this trip as “edited after the trip”, and the wrap-up shows it.')) +
      line(_atT('wrapHub.record.reopenNoTouch', 'The score, the trip stats, the journal and the meal log stay exactly as recorded.')) +
    '</ul>' +
    '<div class="at-record-foot">' +
      '<button type="button" class="at-record-btn is-ghost" id="at-record-reopen-cancel">' +
        atFinishEsc(_atT('wrapHub.record.cancel', 'Cancel')) + '</button>' +
      '<button type="button" class="at-record-btn is-primary" id="at-record-reopen-go">' +
        atFinishEsc(_atT('wrapHub.record.reopenGo', 'Reopen audit')) + '</button>' +
    '</div>' +
    '</div>';

  var overlay = window.globalShowSharedModal({
    id: 'at-record-reopen',
    icon: '\uD83D\uDD13',
    title: _atT('wrapHub.record.reopenTitle', 'Reopen this trip’s pack audit?'),
    bodyHtml: body
  });
  if (!overlay || typeof overlay.querySelector !== 'function') return false;

  var cancelBtn = overlay.querySelector('#at-record-reopen-cancel');
  var goBtn = overlay.querySelector('#at-record-reopen-go');
  if (cancelBtn) cancelBtn.addEventListener('click', function () {
    try {
      if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal('at-record-reopen');
    } catch (_) { /* already gone */ }
  });
  if (goBtn) goBtn.addEventListener('click', function () {
    try {
      if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal('at-record-reopen');
    } catch (_) { /* already gone */ }
    atShowArchivedPackReview(rec, { editable: true, onSaved: onSaved });
  });
  return true;
}

/** The wrap hub's record doors. Shown only when there IS a record to edit — a
 *  trip finished before the archive wrote a review snapshot has nothing to
 *  stamp, so the doors stay hidden rather than offering a dead action. */
function atHydrateWrapRecord(canvas) {
  var hub = (canvas && typeof canvas.querySelector === 'function') ? canvas.querySelector('#at-wrap-hub') : null;
  var wrap = hub ? hub.querySelector('#at-wrap-record') : null;
  if (!wrap) return;
  var M = atRecordEditModule();
  var rec = M ? atCurrentRecordEntry() : null;
  if (!M || !rec || !atArchivedTripReview(rec)) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  var stamp = wrap.querySelector('#at-wrap-record-stamp');
  if (!stamp) return;
  var at = M.editedAt(rec);
  var notes = M.notes(rec);
  if (!at) {
    stamp.textContent = '';
    stamp.setAttribute('hidden', '');
    return;
  }
  var when = '';
  try {
    when = new Date(at).toLocaleString(undefined,
      { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (_) { when = ''; }
  // One line, three facts: it was edited, how many notes were added after the
  // fact, and when the last change landed. A number that changed must never be
  // silently different from what the user saw on the hill.
  var bits = [_atT('wrapHub.record.edited', 'Edited after the trip')];
  if (notes.length) {
    bits.push(notes.length + ' ' + (notes.length === 1
      ? _atT('wrapHub.record.oneNote', 'note added')
      : _atT('wrapHub.record.notesAdded', 'notes added')));
  }
  if (when) bits.push(when);
  stamp.textContent = '\u270E ' + bits.join(' \u00b7 ');
  stamp.removeAttribute('hidden');
}

// Remove every persisted key that makes up an in-flight trip (see
// AT_ACTIVE_TRIP_KEYS) and null the module + window trip state. Optional
// `keepConfirmState` preserves the confirm-state marker (used by finish so
// the UI still reads tripState='complete' for the summary view).
function atClearActiveTripState(keepConfirmState) {
  try {
    var keys = AT_ACTIVE_TRIP_KEYS.slice();
    if (keepConfirmState) {
      var i = keys.indexOf(AT_CONFIRM_STATE_KEY);
      if (i !== -1) keys.splice(i, 1);
    } else {
      tdTripConfirmState = null;
      (globalThis.TripLifecycle || window.TripLifecycle).clear();
    }
    for (var ki = 0; ki < keys.length; ki++) {
      try { window.localStorage.removeItem(keys[ki]); } catch (_) {}
    }
    // Per-trip Pitch Guide "shown" marker (td_pitch_guide_shown) is
    // consumed at archive time; teardown without archiving (discard /
    // pre-deploy cancel) clears it so it never leaks into the next trip.
    try { window.localStorage.removeItem(AT_PITCH_SHOWN_KEY); } catch (_) {}
    // Null the in-memory legacy cache so HydrationService / lastApiResult
    // consumers can't resurrect the previous trip after a teardown.
    try { (globalThis.ApiResults || window.ApiResults).clear(); } catch (_) {}
  } catch (_) {}
}

// Stamp the REAL completion time and carry the deploy timestamp forward in
// the confirm state (user request: the Trip Stats / debrief surfaces need
// the actual elapsed time between starting and finishing the trip). The
// canonical teardown clears mission_deployed_at / mission_completed_at from
// storage, so summary surfaces read the copies preserved in the confirm
// state (the key that survives the teardown).
function atStampMissionCompletion() {
  try {
    if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
    var deployedRaw = (typeof window !== 'undefined' && window.mission_deployed_at) ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')) ||
      tdTripConfirmState.mission_deployed_at ||
      '';
    if (deployedRaw) {
      // Canonicalize the copy to epoch ms (atParseDeployStamp) so the Trip
      // Stats timeline never mis-parses a legacy locale-string stamp — the
      // string form is locale-ambiguous and produced the "Started 30d 0h
      // 0m" symptom for completed trips too. Unparseable values are kept
      // verbatim (honest fallback, never fabricated).
      var deployedMs = atParseDeployStamp(deployedRaw);
      tdTripConfirmState.mission_deployed_at = String(deployedMs != null ? deployedMs : deployedRaw);
    }
    var completedStamp = String(Date.now());
    tdTripConfirmState.mission_completed_at = completedStamp;
    if (typeof window !== 'undefined') {
      window.mission_completed_at = completedStamp;
      try { window.localStorage.setItem('mission_completed_at', completedStamp); } catch (_) {}
    }
  } catch (_) {}
}

// Finish the active mission. Transitions active → complete.
// Archives the trip to history, marks the mission completed, and clears the
// active-trip state so a completed trip is NOT resumable (it lives on in
// History instead). The confirm-state marker is preserved with
// tripState='complete' so the summary/debrief UI still renders.
function globalFinishMission() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  // Stamp the real start/finish timestamps BEFORE the archive + teardown
  // so the summary/debrief can show the true elapsed duration.
  atStampMissionCompletion();
  // 1. Archive to history BEFORE clearing (the draft/result are the source).
  // The LENIENT draft reader is used here (not the strict atReadTripDraft
  // gate, which requires origin AND activity AND startDate): a trip can be
  // live and finishable with a partial draft (e.g. a coords-only origin
  // with empty activity — the deployed view renders via atReadRawTripDraft),
  // and such a trip must still land in Trip History (user report: finished
  // trip missing from history because the strict gate returned null and
  // the archive silently skipped). atArchiveCompletedTrip itself handles
  // missing facts (title falls back to activity/'Trip', stats are absent).
  atArchiveCompletedTrip(atReadRawTripDraft(), window.lastApiResult || null);
  var deadWeightAudit = atDeadWeightSnapshot();
  // The trip's REVIEW RECORD now travels ON the archived entry (attached by
  // atComposeArchiveEntry the line above), which is what lets Trip History show
  // each trip's own pack and HNP data — not just the last one.
  // 2. Set the complete marker, then clear active-trip state. ORDER MATTERS:
  //    atSaveConfirmState() below dispatches `at:confirm-state-changed`
  //    SYNCHRONOUSLY, and the dashboard dialer/briefing listeners re-derive
  //    trip state on that event (window.atDeriveTripState). If the draft is
  //    still present at dispatch time, atDeriveTripState's fresh-draft
  //    reset branch fires — it treats "draft + tripState=complete" as a
  //    NEW trip planned after completing a previous one and PERSISTS
  //    pre-deploy, so the just-finished trip lands back on the briefing /
  //    start-trip step instead of the wrap step (user report). Clearing the
  //    draft BEFORE the save means the reentrant derive sees no draft and
  //    returns 'complete'. (Previously the draft had empty activity, so the
  //    strict atReadTripDraft gate returned null and masked this race; the
  //    hike-default fix made drafts pass the gate and exposed it.)
  tdTripConfirmState.tripState = 'complete';
  atClearActiveTripState(true);
  try { window.localStorage.setItem('td_active_trip_dead_weight_audit', JSON.stringify(deadWeightAudit)); } catch (_) {}
  // MIGRATION: the record lives on the archived entry now. Drop the single-key
  // copy the previous build wrote so it can never be read as THIS trip's data.
  try { window.localStorage.removeItem('td_trip_review_snapshot'); } catch (_) {}
  atSaveConfirmState();
  // 3. Mark completed AFTER the teardown (is_mission_completed is part of
  //    AT_ACTIVE_TRIP_KEYS — set it last so it persists as the
  //    completed-trip signal for atDeriveTripState + the dashboard status UI).
  try {
    (globalThis.TripLifecycle || window.TripLifecycle).complete();
  } catch (_) {}
  // The trip's SECOND big moment: fanfare + confetti. Fired after the
  // completion stamp + teardown, so the celebration belongs to the finished
  // trip rather than to a half-cleared state.
  atPlaySound('fanfare');
  atCelebrateTrip();
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    // Wrap is the destination of the finish action. Journal remains an
    // available tool inside the completed-trip surfaces, but it should not
    // replace the summary/debrief panel as the primary post-finish view.
    if (typeof window.globalShowPanel === 'function') {
      try { window.globalShowPanel('summary'); } catch (_) {}
    }
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2705 Trip complete', 'Great adventure! Your trip summary is ready below.'); } catch (_) {}
    }
    if (typeof window.globalShowAchievementProgressionOverlay === 'function') {
      try { window.globalShowAchievementProgressionOverlay(); } catch (_) {}
    }
  }
}

/**
 * Discard the active trip and return to the dashboard.
 * Called by the confirm dialog from the hero more menu.
 * Clears all trip state, resets the confirm state machine,
 * and navigates back to the dashboard overview.
 */
function globalDiscardActiveTrip() {
  try {
    // Full canonical teardown: draft + confirm state + journal + legacy
    // mission flags + lastApiResult — so nothing from this trip can leak
    // into a freshly planned one.
    atClearActiveTripState(false);
    tdTripConfirmState = null;
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('Trip discarded');
    }
    if (typeof window.globalReturnToDashboard === 'function') {
      window.globalReturnToDashboard();
    } else if (typeof window.globalShellMode !== 'undefined' &&
               typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('dashboard');
    }
  } catch (_) {}
}

/**
 * Archive the active trip to mission history logs and return to the dashboard.
 * Cleans up active trip state so no state leaks into subsequent trips.
 */
function globalArchiveTrip() {
  try {
    // Lenient draft read (same rationale as globalFinishMission): a
    // partial draft that deploys must still archive to history.
    atArchiveCompletedTrip(atReadRawTripDraft(), (typeof window !== 'undefined' && window.lastApiResult) || null);
    atClearActiveTripState(false);
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast('Trip archived');
    }
    if (typeof window !== 'undefined' && typeof window.globalReturnToDashboard === 'function') {
      window.globalReturnToDashboard();
    } else if (typeof window !== 'undefined' && window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('dashboard');
    }
  } catch (_) {}
}

// Central UI sync — ported from mockup globalUpdateTripUI() :3246.
// Updates all state-dependent elements from tdTripConfirmState:
// - Deploy button text/class/icon
// - Mission stepper (step labels + done/active classes)
// - Hero warning bar visibility
// - Overview hero sub text
// - Timer / debrief card visibility
function globalUpdateTripUI(canvas) {
  if (!canvas) return;
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  var cs = tdTripConfirmState;
  var state = cs.tripState || 'pre-deploy';
  var wxConfirmed = cs.weatherConfirmed;
  var gearDone = cs.packedComplete;

  // Hero tools stay live when Gear or Journal changes.
  atHydrateHeroTools(canvas);
  atHydrateWrapHub(canvas);
  // Deploy button.
  atHydrateDeployBtn(canvas);

  // ← Trip Designer badge lock (user request): a started trip freezes the
  // designer — sync the badge's locked state on every UI sync so a
  // mid-session deploy (pre-deploy → active) closes the edit path without
  // waiting for a canvas re-mount. Idempotent.
  try { atSyncCanvasHeadLock(canvas); } catch (_) {}


  // Stepper.
  atHydrateStepper(canvas);

  // Step-aware Focus/Everything-Else split: re-apply whenever the confirm
  // state changes (weather confirmed → gear step, gear packed → depart
  // step). Slots are re-parented + arranged; mounted widget DOM travels
  // with its slot, so no re-mount is needed. Also re-runs once at mount
  // (after the mount-block call) — harmless, the parentNode guard makes
  // both passes idempotent.
  try { atApplyStepWidgetLayout(canvas); } catch (_) {}

  // Profile-change re-mount (user report: Today's plan + timer widgets did
  // NOT appear when the trip started mid-session — only after a restart).
  // mountProfile is profile-scoped: the at-pre-deploy profile excludes
  // Today/Timer, so those slots were CLEARED at mount. The layout pass
  // above re-parents slots but cannot mount a widget that was never
  // mounted. When the derived trip state crosses a profile boundary
  // (pre-deploy → active → complete) mid-session, re-run mountProfile so
  // the new profile's widgets mount into their slots right away — the same
  // effect a canvas re-mount (restart) had. Idempotent: no-op when the
  // profile is unchanged (the tracker matches).
  try {
    var derivedState = atDeriveTripState();
    var derivedProfile = 'at-' + derivedState;
    if (_atAppliedWidgetProfile !== derivedProfile) {
      var wrP = (typeof window !== 'undefined' && window.WidgetRegistry) || null;
      if (wrP && typeof wrP.mountProfile === 'function') {
        wrP.mountProfile(canvas, derivedProfile, {
          mode: 'summary',
          readOnly: true,
          activeTripSummary: true,
          showConfirm: false,
          compact: true,
        });
        _atAppliedWidgetProfile = derivedProfile;
      }
      // Profile re-mount can overwrite the journal slot with the compact
      // card — re-apply the FULL summary only on the finished summary step
      // so the recap shows the Trip Details summary, not jsc-card-root
      // (user request 2026-09). Guarded by the resolved step: an
      // unconditional summary layout would demote weather/gear Focus
      // widgets (Trip Prep etc.) on live steps.
      if (atResolveActiveStep() === 'summary') {
        try { atApplyStepWidgetLayout(canvas, 'summary'); } catch (_) {}
      }
    }
  } catch (_) { /* best-effort — never break a UI sync */ }

  // Gear Pack follows the step machine (user request): once packing is
  // confirmed the card becomes a read-only summary (the 3rd step's view).
  // The widget derives that from showConfirm + packedComplete, so re-mount
  // on every confirm-state sync to flip the mode (interactive on the gear
  // step, summary from depart onward). Re-mount is guarded — the widget may
  // not be mounted in every context, and the gearManager plugin gate must
  // be re-checked here: this direct mount bypasses WidgetRegistry's
  // _pluginUnavailable skip, so with the plugin disabled it would fill the
  // slot the arrange pass just hid (user request).
  try {
    var gpSlot = canvas.querySelector('#slot-gearpack-at');
    if (gpSlot && atIsPluginEnabled('gearManager') && typeof window.mountGearPackWidget === 'function') {
      // No progressHost (user request): the progress bar + Pack Summary /
      // Clear packed stay inside the widget card — the side panel only
      // carries the weight + category breakdown cards.
      window.mountGearPackWidget(gpSlot, { showConfirm: true });
    }
  } catch (_) {}

  // Elevation card follows the TRIP's route (user report: the card kept
  // drawing a route the trip was no longer on). It resolves through the shared
  // rule at MOUNT and had nothing to re-run it, so a trip whose route changed
  // under a live canvas — a chain edit, a new calculated route, an association
  // dropped — left the old profile on screen. The widget owns the refresh (so
  // the resolver call cannot be duplicated); this sync only asks for it, and
  // only when the resolved route actually differs, so an unrelated state sync
  // never rebuilds a card the user may be scrubbing.
  try {
    var epSlot = canvas.querySelector('[data-widget="ElevationProfile"]');
    if (epSlot && typeof window.refreshElevationProfileWidget === 'function') {
      window.refreshElevationProfileWidget(epSlot, { ifRouteChanged: true });
    }
  } catch (_) { /* best-effort — never break a UI sync */ }

  // Overview hero badge.
  var ovStateBadge = canvas.querySelector('[data-bind="at-ov-badge"]');
  if (ovStateBadge) {
    var badgeText = state === 'pre-deploy' ? 'Planning' : (state === 'active' ? 'Active' : 'Complete');
    var badgeCls = state === 'complete' ? 'success' : (state === 'active' ? 'success' : 'accent');
    ovStateBadge.textContent = badgeText;
    ovStateBadge.className = 'ov-badge ' + badgeCls;
  }

  // Trip state badge (header).
  var hdrBadge = canvas.querySelector('[data-bind="at-trip-state-badge"]');
  if (hdrBadge) {
    hdrBadge.textContent = badgeText;
    hdrBadge.className = 'at-trip-state-badge ' + state;
  }

  // Weather focus card: hydrate data + wire confirm/expand buttons.
  try { atHydrateWeatherFocusCard(canvas); } catch (_) {}
  try { atWireWeatherFocusCard(canvas); } catch (_) {}

  // Weather badge (focus card).
  var wxBadge = canvas.querySelector('#ov-weather-badge');
  if (wxBadge) {
    wxBadge.textContent = wxConfirmed ? 'Confirmed' : 'Unconfirmed';
    wxBadge.className = 'ov-badge ' + (wxConfirmed ? 'success' : 'warning');
  }

  // Weather acknowledge button - hide when confirmed (guard: style may be missing in test DOM).
  var ackBtn = canvas.querySelector('#ov-confirm-weather');
  if (ackBtn && ackBtn.style) ackBtn.style.display = wxConfirmed ? 'none' : '';

  // Timer card visibility (always show — countdown in pre-deploy, countup when active).
  var timerCard = canvas.querySelector('#ov-timer-card');
  if (timerCard && timerCard.style) timerCard.style.display = '';

  // Hero timer + state badge.
  atWireHeroTimer(canvas);

  // Hero timer interval: refresh every second when the trip is pre-deploy
  // (countdown) or active (countup). Stop on complete or unmount.
  // Also refresh the stale-trip banner so it appears dynamically for
  // deprecated pre-deploy and overdue active trips while the view is open.
  atClearHeroTimerInterval();
  // The "Now" capsules keep reading NOW for as long as the view is up —
  // pre-deploy, active AND complete (a finished trip still shows the
  // conditions it finished in, and the recap card must not freeze on a
  // reading from the moment it opened). Cleared on unmount.
  atStartNowRefreshInterval();
  if (state === 'pre-deploy' || state === 'active') {
    if (typeof setInterval === 'function') {
      atHeroTimerInterval = setInterval(function () {
        try {
          var c = document.getElementById('shell-canvas');
          if (c && c.contains(canvas)) {
            atHydrateHeroTimer(canvas);
            atUpdateDeprecatedBanner(canvas);
          } else {
            atClearHeroTimerInterval();
          }
        } catch (_) { atClearHeroTimerInterval(); }
      }, 1000);
    }
  }

  // Debrief card visibility (only show when complete).
  var debriefCard = canvas.querySelector('#ov-debrief-card');
  if (debriefCard && debriefCard.style) debriefCard.style.display = state === 'complete' ? '' : 'none';

  // Stale-trip banner (user request): shown for pre-deploy trips whose
  // planned start time has passed (atPreDeployDeprecated) and for active
  // trips whose planned window has ended (atActiveTripOverdue). Reuses
  // #at-ov-hero-deprecated with different copy per shape; wired by
  // atWireDeprecatedBanner (Update Trip for pre-deploy, Finish Trip for
  // active overdue).
  atUpdateDeprecatedBanner(canvas);
  // AT-37: Focus/Secondary grid empty states. A section's empty state is
  // only shown when NO slot in that grid has a visible widget card — it
  // must never sit alongside mounted widgets (user request). Re-evaluated
  // here (mount + confirm-state syncs) and from the arrange / filter paths
  // so a visibility change can never leave a stale empty state.
  try { atSyncSectionEmptyStates(canvas); } catch (_) {}
}


// ── AT-30: showPanel() registry ───────────────────────────────────────
// Ported from mockup showPanel() :3055. Manages panel visibility and
// rail icon active states. Registered panels via [data-panel-name] are
// discovered dynamically after setContent(). Uses live querySelector
// each call (not a cached panelRegistry) to stay robust across
// inspector re-mounts.
// ── AT side panel panel routing ──────────────────────────────────
// When the AT canvas inspector exists (#at-canvas-inspector), route
// registered panels (Briefing, Weather, Gear, etc.) into the side
// panel instead of the shell-level overlay. The side panel already
// has a .at-side-panel with .at-side-head (icon + title + badge) and
// #at-canvas-inspector as the content area.
var AT_SIDE_ICONS = {
  briefing: '📋', weather: '⛅', gear: '🎒', journal: '📝',
  map: '🌍', celestial: '🌌', today: '☀️', score: '🎯',
  timer: '⏱', hydration: '💧', insights: '🛡️', debrief: '📊',
  pitch: '⛺', advisory: '🚩', 'trip-history': '📜',
  'gear-checklist': '🎒',
  sponsor: '💎'
};

// Deployed rail tab IDs that route to a window mount function instead of a
// registered panel object. Maps tab ID to the mount function name on window.
var AT_RAIL_MOUNT_FNS = {
  'journal': 'mountJournalFull',
  'active': 'mountActiveTripFull',
  'activetrip': 'mountActiveTripFull',
  'depart': 'mountActiveTripFull',
  'summary': 'mountSummaryFull',
  'pitch': 'mountPitchFull',
  'sponsor': 'mountSponsorFull'
};

// AT side panel → owning plugin (user request): the panels opened from the
// deployed sidebar must also say at the bottom which plugin provides the
// widget — mirrors InspectorSlot._applyPluginAttribution on the rail-sheet
// Full widgets. Panels without a declared owner (base AT surfaces like
// activetrip / briefing / summary) render no footer. Keys mirror the rail
// tab ids (RailMounts._deployedTabPluginId) + the generic routed panels.
var AT_PANEL_PLUGIN_IDS = {
  'journal': 'journal',
  'gear-checklist': 'gearManager',
  'weather': 'weather',
  'map': 'map',
  'celestial': 'celestial',
  'pitch': 'pitch',
  'sponsor': 'sponsorslideshow',
  'trip-history': 'history',
  'insights': 'insights'
};

function _atPanelPluginId(panelName) {
  return AT_PANEL_PLUGIN_IDS[panelName] || null;
}

// Append a quiet "X plugin" footer under an AT side panel (user request),
// mirroring the rail-sheet credit: no declared owner → no footer. The
// credit is a SIBLING of the mount target (appended to the closest
// .at-side-panel) so async widget re-renders that replace the target's
// innerHTML don't wipe it.
function _atAppendPanelPluginCredit(target, panelName) {
  if (!target || !panelName || typeof document === 'undefined' ||
      typeof document.createElement !== 'function') return;
  var pluginId = _atPanelPluginId(panelName);
  if (!pluginId) return;
  var host = (target.closest && target.closest('.at-side-panel')) || target;
  var old = host.querySelector && host.querySelector('.sheet-plugin-credit');
  if (old && old.parentNode) old.parentNode.removeChild(old);
  var labels = (typeof window !== 'undefined' && window.__WIDGET_PLUGIN_LABELS) || {};
  var label = labels[pluginId] || pluginId.charAt(0).toUpperCase() + pluginId.slice(1);
  var credit = document.createElement('div');
  credit.className = 'sheet-plugin-credit';
  credit.setAttribute('data-sheet-plugin', pluginId);
  credit.textContent = label + ' plugin';
  host.appendChild(credit);
}

// Gear Pack Companion side-card collapse (user request): the Category
// Distribution + Hydration & Nutrition Planner cards collapse to their
// widget head (the title row stays as the collapsed header) via the
// top-right chevron. Mirrors the overview-section pattern
// (atWireOverviewToggles): toggles .collapsed on the card, keeps
// aria-expanded + aria-label in sync, persists under a namespaced key.
// Idempotent — safe on every panel reveal (restores persisted state,
// binds each chevron once). Native <button> = Enter/Space for free.
function atWireSideCardCollapse() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  var collapsed = { category: false, hydration: false, weight: false };
  try {
    if (window.localStorage) {
      var raw = window.localStorage.getItem(AT_SIDE_GEAR_COLLAPSE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          collapsed.category = !!parsed.category;
          collapsed.hydration = !!parsed.hydration;
          collapsed.weight = !!parsed.weight;
        }
      }
    }
  } catch (_) { /* best-effort */ }
  var cards = [
    { key: 'category', cardId: 'at-side-gear-category', label: 'Category Distribution' },
    { key: 'hydration', cardId: 'at-side-gear-hydration', label: 'Hydration & Nutrition Planner' },
    { key: 'weight', cardId: 'at-side-gear-weight', label: 'Weight Breakdown' }
  ];
  for (var i = 0; i < cards.length; i++) {
    var cfg = cards[i];
    var card = document.getElementById(cfg.cardId);
    var btn = card && typeof card.querySelector === 'function'
      ? card.querySelector('[data-at-collapse="' + cfg.key + '"]')
      : null;
    if (!card || !btn || typeof btn.setAttribute !== 'function') continue;
    if (collapsed[cfg.key]) {
      if (typeof card.classList.add === 'function') card.classList.add('collapsed');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'Expand ' + cfg.label);
    } else {
      if (typeof card.classList.remove === 'function') card.classList.remove('collapsed');
      btn.setAttribute('aria-expanded', 'true');
      btn.setAttribute('aria-label', 'Collapse ' + cfg.label);
    }
    if (btn.__tdSideCollapseWired) continue;
    btn.__tdSideCollapseWired = true;
    btn.addEventListener('click', function (cardRef, btnRef, keyRef, labelRef) {
      return function () {
        var wasCollapsed = typeof cardRef.classList.contains === 'function' && cardRef.classList.contains('collapsed');
        var nowCollapsed = !wasCollapsed;
        if (nowCollapsed) {
          if (typeof cardRef.classList.add === 'function') cardRef.classList.add('collapsed');
        } else {
          if (typeof cardRef.classList.remove === 'function') cardRef.classList.remove('collapsed');
        }
        btnRef.setAttribute('aria-expanded', nowCollapsed ? 'false' : 'true');
        btnRef.setAttribute('aria-label', (nowCollapsed ? 'Expand ' : 'Collapse ') + labelRef);
        collapsed[keyRef] = nowCollapsed;
        try {
          if (window.localStorage) {
            window.localStorage.setItem(AT_SIDE_GEAR_COLLAPSE_KEY, JSON.stringify(collapsed));
          }
        } catch (_) { /* best-effort */ }
      };
    }(card, btn, cfg.key, cfg.label));
  }
}

// Mount the gear weight/category widgets into the Gear Pack right panel
// (idempotent — safe to call on every reveal; skips already-populated
// slots so rapid tab-switching doesn't reset widget state). Extracted so
// both the AT mount (gearPackVisible) and the gear-checklist tab routing
// share it.
function atMountGearSideWidgets() {
  try { atWireSideCardCollapse(); } catch (_) {}
  try {
    var gwSlot = document.getElementById('at-side-weight-content');
    if (gwSlot && typeof window.mountGearWeightWidget === 'function') {
      window.mountGearWeightWidget(gwSlot);
    }
  } catch (_) {}
  try {
    var ghSlot = document.getElementById('at-side-hydration-content');
    if (ghSlot && typeof window.mountHydrationTrackerFull === 'function') {
      window.mountHydrationTrackerFull(ghSlot);
    }
    atWireHydrationHover();
  } catch (_) {}
}

// Hovering the Hydration & Nutrition side card highlights the Gear Pack's
// derived Water/Food/Electrolytes rows (the pack listens for td:hydration-hover
// and toggles its .gp-hyd-sync highlight). Hover is chosen over click so the
// user can scan the checklist while keeping the mouse on the card.
function atWireHydrationHover() {
  try {
    var card = document.getElementById('at-side-gear-hydration');
    if (!card) return;
    if (card.__tdHydHoverBound) return;
    card.__tdHydHoverBound = true;
    var emit = function (on) {
      try {
        if (typeof window.CustomEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('td:hydration-hover', { detail: { active: on } }));
        }
      } catch (_) { /* best-effort */ }
    };
    card.addEventListener('mouseenter', function () { emit(true); });
    card.addEventListener('mouseleave', function () { emit(false); });
  } catch (_) {}
}

// Closet-drift toasts (one-shot per AT mount): delegate to the Gear Pack
// widget's exported check + surface so the mount stays thin and the hook is
// unit-testable. No-op when the widget module hasn't loaded yet.
// `delayMs` defers the toasts past the mount transition (default 400ms;
// tests pass 0 for synchronous assertions). Returns the drift payload.
function atRunClosetDriftCheck(delayMs) {
  var delay = (typeof delayMs === 'number') ? delayMs : 400;
  try {
    if (typeof window.gearPackCheckClosetDrift !== 'function') return null;
    var _gpDrift = window.gearPackCheckClosetDrift();
    var surface = function () {
      try {
        if (typeof window.gearPackSurfaceDriftToasts === 'function') {
          window.gearPackSurfaceDriftToasts(_gpDrift);
        }
        // Ghost entries were cleared for items now in the closet: refresh
        // the weight widget so its "packed but not in closet yet" warning
        // drops the item instead of staying stale until the next refresh.
        if (_gpDrift && _gpDrift.ghosts && _gpDrift.ghosts.length) {
          var _wSlot = document.getElementById('at-side-weight-content');
          if (_wSlot && typeof window.mountGearWeightWidget === 'function') {
            _wSlot.innerHTML = '';
            window.mountGearWeightWidget(_wSlot);
          }
        }
      } catch (_) {}
    };
    if (delay > 0) { setTimeout(surface, delay); } else { surface(); }
    return _gpDrift;
  } catch (_) {}
  return null;
}

// A FINISHED TRIP IS A RECORD, NOT A WORKSPACE. `atDeriveTripState` is the
// canonical state machine (complete state is set by atCompleteTrip), so every
// guard that has to care about "the trip is over" reads it through this one
// seam instead of testing the `mission_completed_at` key itself.
function atTripIsFinished() {
  try { return atDeriveTripState() === 'complete'; } catch (_) { return false; }
}

// THE ARCHIVED DEAD-WEIGHT AUDIT (user request: "let the dead-weight audit work
// against an archived trip's pack, not just the live one").
//
// `atDeadWeightSnapshot` is captured at finish and persisted under
// `td_active_trip_dead_weight_audit` (see globalFinishMission) for exactly this
// reason: once the trip is closed the live checklist and the live used-state map
// belong to the NEXT trip, so re-deriving from them answered about a different
// pack. This reader is that document and nothing else — the names the audit
// recorded plus its kg total.
/* ── THE FINISHED TRIP'S REVIEW RECORD ────────────────────────────────────────
   WHY THE SUMMARY LOOKED "RESET" (user report: "when I open the hydration and
   nutrition everything seems reset … same with the gear checklist … we are
   losing some data that we are not able to reload in the summary").

   Nothing was actually deleted on purpose — the teardown was right: the pack
   checklist, the used/worn maps and the consumption log are PER-TRIP keys
   (`AT_ACTIVE_TRIP_KEYS`), because the next trip must start unpacked. What was
   missing is the OTHER half of a per-trip lifecycle: nothing wrote them into the
   finished trip's record. So after the finish the summary opened panels that
   read the LIVE keys — now empty — and the meal planner additionally resolved its
   bucket from a draft that no longer existed, landing on the next trip's key.

   This snapshot is that missing half. It is captured BEFORE the teardown (it
   reads the live stores) and written AFTER it (the write must not be removed by
   the clear), and it carries the two things the summary needs to review:
     · gear  — every PACKED row with its category, weight, used and worn flags,
               so the pack record is the real one, not a list of names;
     · hnp   — the trip's own meal picks (through the meal store's key reader,
               with the library's names/glyphs) and the day-keyed consumption
               log, so "what did I plan / what did I log" survives.
   One key, for the ONE trip the wrap-up is about. Trip History keeps its own
   archive for older trips; this is the summary's record, and a new finish
   overwrites it while a discard clears it. */
function atTripReviewFromEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  var rev = entry.review;
  return (rev && typeof rev === 'object') ? rev : null;
}

/** The category glyph the archived pack review falls back to when a row
 *  carries no `ico` of its own — the same family the checklist's group headers
 *  draw. Keyed by the category label the snapshot stores (GearTaxonomy.ORDER),
 *  lowercased so a spelling variant still matches. */
function atDwCategoryIcon(cat) {
  var key = String(cat || '').trim().toLowerCase();
  var map = {
    'backpack': '\uD83C\uDF92',
    'clothing': '\uD83E\uDDE5',
    'companion': '\uD83D\uDC15',
    'sleep': '\uD83D\uDECC',
    'shelter': '\u26FA',
    'cook & hydration': '\uD83C\uDF73',
    'cook and hydration': '\uD83C\uDF73',
    'essentials': '\uD83E\uDDED',
    'food': '\uD83C\uDF7D\uFE0F',
    'water': '\uD83D\uDCA7',
    'safety': '\uD83E\uDE79',
    'electronics': '\uD83D\uDD0C',
    'navigation': '\uD83E\uDDED',
    'hygiene': '\uD83E\uDDF4',
    'repair': '\uD83D\uDD27',
    'other': '\uD83D\uDCE6'
  };
  return map[key] || '\uD83D\uDCE6';
}

/** How many journal entries an ARCHIVED trip recorded.
 *
 *  The wrap hub's journal card read the LIVE journal (atJournalEntryCount),
 *  which the finish teardown clears — so a finished trip with notes said "No
 *  trail notes yet". Counts the record's own shapes: quick notes, each day's
 *  moments, and a day that carries a written note; `entry.journal` is the raw
 *  day-state the compose step embeds, `entry.days` the day map. */
function atArchivedJournalCount(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  var n = 0;
  try {
    if (Array.isArray(entry.quickNotes)) n += entry.quickNotes.length;
    var days = (entry.days && typeof entry.days === 'object' && !Array.isArray(entry.days)) ? entry.days
      : ((entry.journal && entry.journal.days) ? entry.journal.days : null);
    if (days) {
      for (var k in days) {
        if (!Object.prototype.hasOwnProperty.call(days, k)) continue;
        var d = days[k] || {};
        if (Array.isArray(d.moments)) n += d.moments.length;
        if (typeof d.notes === 'string' && d.notes.trim()) n += 1;
      }
    }
    if (!n && entry.journal && typeof entry.journal === 'object') {
      if (Array.isArray(entry.journal.quickNotes)) n += entry.journal.quickNotes.length;
      if (typeof entry.journal.notes === 'string' && entry.journal.notes.trim()) n = 1;
    }
  } catch (_) { return 0; }
  return n;
}

/** The review record for the trip a review surface is asking about.
 *
 *  RESOLUTION ORDER, and each step has a job:
 *   1. an explicit ENTRY — Trip History already holds the trip, so it passes it
 *      and cannot be answered about a different one;
 *   2. the NEWEST archived entry, which is what the wrap-up is about (the finish
 *      path composes the record onto that entry — see atComposeArchiveEntry);
 *   3. the single-key `td_trip_review_snapshot` the previous build wrote. This is
 *      a MIGRATION SOURCE, not a second store: nothing writes it any more, and
 *      the finish path deletes it, so it can only ever answer for a trip that was
 *      finished before the record moved onto the entry. Removal target: the next
 *      archive cleanup once no such trips remain. */
function atArchivedTripReview(entry) {
  var explicit = atTripReviewFromEntry(entry);
  if (explicit) return explicit;
  try {
    var ls = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
    var raw = ls ? (ls.getItem('mission_history_logs') || ls.getItem('trip_dialed_pastLogs_cache')) : null;
    if (raw) {
      var logs = JSON.parse(raw);
      if (Array.isArray(logs) && logs.length) {
        var newest = atTripReviewFromEntry(logs[0]);
        if (newest) return newest;
      }
    }
  } catch (_) {}
  try {
    var legacyRaw = window.localStorage && window.localStorage.getItem('td_trip_review_snapshot');
    if (!legacyRaw) return null;
    var doc = JSON.parse(legacyRaw);
    return (doc && typeof doc === 'object') ? doc : null;
  } catch (_) { return null; }
}

/** The checklist's category order, from GearTaxonomy (the one owner of the
 *  vocabulary) through its bridge, with the same literal fallback the Gear
 *  Performance card uses for a pre-boot render. */
function atGearCategoryOrder() {
  try {
    var tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
    if (tax && Array.isArray(tax.ORDER) && tax.ORDER.length) return tax.ORDER.slice();
  } catch (_) {}
  return ['Backpack', 'Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
}

/** The trip's HNP half of the review record. The PLAN is read through
 *  `MealLibrary.surfaceTripKey` — the store's own rule for "which bucket does
 *  this trip mean" — and the LOG through the consumption document, which is
 *  day-keyed and therefore already the per-day history the review needs. */
function atTripHnpSnapshot() {
  var out = { meals: [], servings: 0, days: [], consumed: 0 };
  // THE PLAN'S OWN NUMBERS travel with the record (user request: "make sure the
  // export PDF … exports the meals, and hydration and nutrition new data"). The
  // calculator is read HERE, while the trip's draft still exists: the printable
  // page needs a scenario, and after the teardown the only way to get one would
  // be to derive it from the NEXT trip.
  try {
    var calc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (calc && typeof calc.calculate === 'function' && typeof calc.tripDraftScenario === 'function') {
      var scen = calc.calculate(calc.tripDraftScenario(atReadRawTripDraft() || {}));
      if (scen && !scen.warning) out.scenario = scen;
    }
  } catch (_) { /* no planner on this host → the record carries meals only */ }
  try {
    var M = (typeof window !== 'undefined' && window.MealLibrary) ? window.MealLibrary : null;
    var key = (M && typeof M.surfaceTripKey === 'function') ? M.surfaceTripKey(atReadRawTripDraft() || {}) : null;
    var sel = (M && key && typeof M.getSelection === 'function') ? (M.getSelection(key) || {}) : {};
    var lib = (M && typeof M.listLibrary === 'function') ? (M.listLibrary() || []) : [];
    var byId = {};
    for (var i = 0; i < lib.length; i++) { if (lib[i] && lib[i].id) byId[lib[i].id] = lib[i]; }
    for (var id in sel) {
      if (!Object.prototype.hasOwnProperty.call(sel, id)) continue;
      var n = Number(sel[id]) || 0;
      if (n <= 0) continue;
      var meal = byId[id] || null;
      out.meals.push({
        name: String(meal ? ((meal.en && meal.en.name) || meal.name || id) : id),
        icon: String((meal && meal.icon) || '\uD83C\uDF7D\uFE0F'),
        servings: n,
        // The planner's own per-serving figures, so the printed page can state
        // the energy the picks cover instead of a bare serving count.
        kcal: Number(meal && meal.kcal) || 0,
        grams: Number(meal && meal.grams) || 0
      });
      out.servings += n;
    }
  } catch (_) {}
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_hnp_consumption_state');
    var doc = raw ? JSON.parse(raw) : null;
    if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
      var dates = Object.keys(doc).sort();
      for (var d = 0; d < dates.length; d++) {
        var day = doc[dates[d]];
        if (!day || typeof day !== 'object') continue;
        var items = [];
        for (var name in day) {
          if (Object.prototype.hasOwnProperty.call(day, name) && day[name] === true) items.push(String(name));
        }
        if (!items.length) continue;
        out.days.push({ date: String(dates[d]), items: items });
        out.consumed += items.length;
      }
    }
  } catch (_) {}
  return out;
}

/** The finished trip's gear half, from the same packed/unused/worn seams the
 *  live audit reads — captured while they still describe THIS trip. */
function atTripGearSnapshot() {
  var rows = [];
  try {
    var packed = _atPackedKeys();
    var unused = _atUnusedKeySet();
    var worn = _atWornKeys();
    /* THE CHECKLIST IS THE ROW SET, and the payload's item list only ENRICHES
       it (user report: an archived pack listed ONE item — a meal row — after a
       fully packed trip). This walked `lastApiResult.totalList` and kept the
       rows it happened to name, so gear the user ticked from the closet was
       never recorded: that list is the generator's output, and after an HNP
       sync it is reduced to the plan's meal rows. The checklist is cleared by
       the teardown seconds later, so the omission was permanent.

       The pack's own bridge answers with the rows the checklist paints — names
       in the user's spelling, real category, resolved weight and the
       used/worn states — so the record equals the pack the trip carried. It is
       a property on the already-allowlisted progress bridge (the convention
       for this inlined include, which cannot import the pack module). */
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (bridge && typeof bridge.snapshotRows === 'function') {
      var snap = bridge.snapshotRows();
      if (Array.isArray(snap)) {
        for (var s = 0; s < snap.length; s++) {
          var sr = snap[s] || {};
          var srName = sr.name || '';
          if (!srName || !_atPackedKeyHas(packed, srName)) continue;
          rows.push({
            name: String(srName),
            cat: String(sr.cat || 'Other'),
            g: Number(sr.g) || 0,
            unused: sr.unused === true || _atPackedKeyHas(unused, srName),
            // THE ROLE the pack's own row showed (user report: an archived pack
            // marked every row "Carried"). The record now states carry / worn /
            // consumable; `worn` stays as the boolean the older readers ask for.
            role: (sr.role === 'worn' || sr.role === 'consumable') ? sr.role
              : ((sr.worn === true || _atPackedKeyHas(worn, srName)) ? 'worn' : 'carry'),
            worn: sr.worn === true || _atPackedKeyHas(worn, srName),
            ico: String(sr.ico || '')
          });
        }
      }
    }
    if (rows.length) return rows;
    // No pack bridge (early boot, a host that has not mounted the pack): the
    // payload's list is the only row set available, so it is still the fallback.
    var list = (window.lastApiResult && Array.isArray(window.lastApiResult.totalList))
      ? window.lastApiResult.totalList : [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i] || {};
      var name = it.name || it.item || '';
      if (!name || !_atPackedKeyHas(packed, name)) continue;
      rows.push({
        name: String(name),
        cat: String(it.category || it.categoryType || 'Other'),
        g: _atRowWeight(it),
        unused: _atPackedKeyHas(unused, name),
        role: _atPackedKeyHas(worn, name) ? 'worn' : 'carry',
        worn: _atPackedKeyHas(worn, name),
        ico: String(it.icon || it.emoji || '')
      });
    }
  } catch (_) {}
  return rows;
}

function atBuildTripReviewSnapshot() {
  var gear = atTripGearSnapshot();
  var deadG = 0;
  for (var i = 0; i < gear.length; i++) if (gear[i].unused) deadG += Number(gear[i].g) || 0;
  // THE PLAN'S WEIGHT, in kg, captured while the pack still exists (user
  // request: "planned vs actual pack weights in the archived gear tab, in kg").
  // The plan is the checklist's own total, read through the pack's published
  // bridge; by the time this record is DISPLAYED the teardown has cleared the
  // pack, so a later read could only be a guess about the next trip.
  var planKg = 0;
  try {
    var pw = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (pw && typeof pw.packWeightKg === 'function') planKg = Number(pw.packWeightKg()) || 0;
  } catch (_) { planKg = 0; }
  return {
    finishedAt: Date.now(),
    gear: gear,
    deadWeightKg: deadG / 1000,
    packKg: planKg,
    hnp: atTripHnpSnapshot()
  };
}

/** THE PACK RECORD, read-only: every item carried, grouped in the checklist's
 *  own category order, each with its weight and whether it was ever used, plus
 *  the category's dead weight. Toggles are deliberately absent — the trip is
 *  logged, so "mark unused" here would edit history rather than a pack. */
/** `opts.editable` is the REOPENED audit (user decision: a logged trip stays
 *  read-only until the user deliberately unlocks the pack). Editable mode is
 *  the same renderer, with each row's verdict turned into a toggle — one view,
 *  so the totals and the stamp can never disagree with the rows they describe.
 *  Every toggle writes through js/trip-record-edit.mjs and re-renders this
 *  modal on the edited record. */
function atShowArchivedPackReview(entry, opts) {
  var options = (opts && typeof opts === 'object') ? opts : {};
  var review = atArchivedTripReview(entry);
  if (!review || !Array.isArray(review.gear) || !review.gear.length) return false;
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  var M = atRecordEditModule();
  // The entry the audit is ABOUT: the one handed in, else the newest archived
  // trip — the same fallback atArchivedTripReview uses, so the rows and the
  // document they are written back to are always the same record.
  var rec = entry || atCurrentRecordEntry();
  // Editable without the module (or without the entry to write back to) would
  // paint toggles that cannot save — fail closed to the read-only review.
  var editable = options.editable === true && !!M && !!rec;
  var order = atGearCategoryOrder();
  var byCat = {};
  for (var i = 0; i < review.gear.length; i++) {
    var r = review.gear[i] || {};
    var cat = String(r.cat || 'Other');
    if (!byCat[cat]) byCat[cat] = [];
    byCat[cat].push(r);
  }
  var keys = [];
  for (var o = 0; o < order.length; o++) if (byCat[order[o]]) keys.push(order[o]);
  var extra = [];
  for (var c in byCat) {
    if (Object.prototype.hasOwnProperty.call(byCat, c) && keys.indexOf(c) === -1) extra.push(c);
  }
  extra.sort(function (a, b) { return String(a).localeCompare(String(b)); });
  keys = keys.concat(extra);

  // THE SPLIT (user request: "split worn from carried in the archived pack audit
  // modal"). A worn layer is ON the body, so folding it into the packed total
  // overstates what the bag held — the same rule the Trip Details gear tab, the
  // pack's own chips and the live audit already follow. Consumables stay in
  // `carried`: food and water are in the bag.
  var rows = '', unusedG = 0, unusedN = 0, carriedG = 0, wornG = 0, wornN = 0;
  for (var k = 0; k < keys.length; k++) {
    var catKey = keys[k];
    var list = byCat[catKey] || [];
    // Unused first: this is a review of regret, and the answer should not be
    // buried alphabetically.
    list.sort(function (a, b) {
      if (!!b.unused !== !!a.unused) return b.unused ? 1 : -1;
      return String(a.name).localeCompare(String(b.name));
    });
    var catDead = 0;
    for (var q = 0; q < list.length; q++) if (list[q].unused) catDead += Number(list[q].g) || 0;
    rows += '<p class="at-dw-audit-cat">' +
      '<span class="at-dw-audit-cat-name">' + atFinishEsc(catKey) + '</span>' +
      '<span class="at-dw-audit-cat-meta">' + list.length +
        (catDead > 0 ? ' \u00b7 \u2696\uFE0F ' + atFinishEsc(atDwWeightLabel(catDead / 1000)) : '') +
      '</span></p>';
    for (var j = 0; j < list.length; j++) {
      var it = list[j];
      var rowG = Number(it.g) || 0;
      if (it.unused) { unusedG += rowG; unusedN++; }
      if (it.worn) { wornG += rowG; wornN++; } else carriedG += rowG;
      // The item's OWN glyph, with the category's as the fallback: a record
      // written before the pack recorded `ico` carries no glyph at all, and
      // the review listed bare names (user report: "missing the emojis of the
      // elements"). The category glyph is the same family the checklist's
      // group headers draw, so the fallback reads as a category, never a guess
      // at the item.
      var rowIco = String(it.ico || '') || atDwCategoryIcon(catKey);
      rows += '<li class="at-dw-audit-row is-neutral" data-pack-role="' + (it.worn ? 'worn' : 'carry') + '">' +
        '<span class="at-dw-audit-ico" aria-hidden="true">' + atFinishEsc(rowIco) + '</span>' +
        '<span class="at-dw-audit-name">' + atFinishEsc(it.name) + '</span>' +
        '<span class="at-dw-audit-tag is-wt">' + atFinishEsc(atDwWeightLabel(rowG / 1000)) + '</span>' +
        // The ROLE is its own fact and its own tag: a worn jacket can still be
        // "used" or "never used", and those answer different questions (was it
        // worth carrying / was it worth wearing). Blue, which is the worn colour
        // this app already uses in the pack's role badges. It sits BEFORE the
        // verdict — the used/unused answer is the row's last word and pins to
        // the right edge (user request: "the USED badge should be last and
        // justify right").
        (it.worn
          ? '<span class="at-dw-audit-tag is-worn">\uD83D\uDC55 ' + _atT('wrapHub.gear.packWorn', 'Worn') + '</span>'
          : '') +
        // The verdict is the row's last word and pins right. In the REOPENED
        // audit it is a toggle, because that is the one thing the unlock
        // exists for — and it stays the last word after the toggle too.
        (editable
          ? '<button type="button" class="at-dw-audit-toggle' +
              (it.unused ? ' is-bad' : ' is-ok') + '"' +
              ' data-at-pack-toggle="' + atFinishEsc(it.name) + '"' +
              ' data-at-pack-unused="' + (it.unused ? '1' : '0') + '"' +
              ' aria-pressed="' + (it.unused ? 'true' : 'false') + '"' +
              ' title="' +
                atFinishEsc(_atT('wrapHub.record.toggleTitle', 'Change the answer: used \u2194 never used')) + '">' +
              (it.unused
                ? '\u2696\uFE0F ' + _atT('wrapHub.gear.packUnused', 'Unused')
                : '\u2713 ' + _atT('wrapHub.gear.packUsed', 'Used')) +
            '</button>'
          : (it.unused
            ? '<span class="at-dw-audit-tag is-bad">\u2696\uFE0F ' + _atT('wrapHub.gear.packUnused', 'Unused') + '</span>'
            : '<span class="at-dw-audit-tag is-ok">\u2713 ' + _atT('wrapHub.gear.packUsed', 'Used') + '</span>')) +
        '</li>';
    }
  }
  var body = '<div class="at-dw-audit">' +
    '<p class="at-dw-audit-lead">' +
      '<b>' + review.gear.length + '</b> ' + _atT('wrapHub.gear.packItems', 'items in the pack') +
      ' \u00b7 <b>' + atFinishEsc(atDwWeightLabel(carriedG / 1000)) + '</b> ' + _atT('wrapHub.gear.packCarried', 'carried') +
      (wornN
        ? ' \u00b7 <b>' + atFinishEsc(atDwWeightLabel(wornG / 1000)) + '</b> ' + _atT('wrapHub.gear.packWornLbl', 'worn on body')
        : '') +
      ' \u00b7 <b>' + unusedN + '</b> ' + _atT('wrapHub.gear.packNeverUsed', 'never used') +
      (unusedG > 0 ? ' \u00b7 <b>' + atFinishEsc(atDwWeightLabel(unusedG / 1000)) + '</b>' : '') +
    '</p>' +
    '<p class="at-dw-audit-note">' +
      (editable
        // The unlocked audit says what it is: the answers are editable NOW,
        // every change is stamped, and nothing else in the record moves.
        ? atFinishEsc(_atT('wrapHub.record.auditOpenNote', 'Reopened — tap a verdict to change it. Every change is stamped as edited after the trip; the score, journal, meals and stats are not touched.'))
        : _atT('wrapHub.gear.packNote', 'Recorded when you finished this trip — the pack is closed, so this is the review, not a re-pack.')) +
    '</p>' +
    '<ul class="at-dw-audit-list">' + rows + '</ul>' +
    '</div>';
  var overlay = window.globalShowSharedModal({
    id: 'at-archived-pack',
    icon: '\uD83C\uDF92',
    title: _atT('wrapHub.gear.packTitle', 'Packed gear review'),
    bodyHtml: body
  });
  if (!editable || !overlay || typeof overlay.querySelectorAll !== 'function') return true;
  var toggles = overlay.querySelectorAll('[data-at-pack-toggle]');
  for (var ti = 0; ti < toggles.length; ti++) {
    (function (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (btn.disabled) return;
        btn.disabled = true;
        var name = btn.getAttribute('data-at-pack-toggle') || '';
        var wantUnused = btn.getAttribute('data-at-pack-unused') !== '1';
        var next = null;
        try { next = M.setUnused(rec, name, wantUnused); } catch (_) { next = null; }
        var wrote = next ? atUpdateArchivedTrip(next, rec) : 0;
        if (!next || !wrote) {
          // Fail closed and SAY SO: a toggle that silently flips back reads as
          // a broken button rather than as an unsaved record.
          btn.disabled = false;
          try {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('\u26A0\uFE0F ' + _atT('wrapHub.record.auditFailedTitle', 'Could not save'),
                _atT('wrapHub.record.auditFailed', 'This trip’s record was not found — nothing was changed.'));
            }
          } catch (_) {}
          return;
        }
        // Re-render on the EDITED entry: the totals, the never-used count and
        // the stamp all move together, because they are one document.
        try {
          if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal('at-archived-pack');
        } catch (_) { /* already gone */ }
        atShowArchivedPackReview(next, { editable: true, onSaved: options.onSaved });
        if (typeof options.onSaved === 'function') { try { options.onSaved(next); } catch (_) {} }
      });
    })(toggles[ti]);
  }
  return true;
}

/** THE HNP RECORD, read-only: the meals the trip planned and the day-by-day log
 *  of what was consumed. This is the surface that answers the "reset" report —
 *  the live planner has moved on to the next trip, but THIS trip's plan and log
 *  are in the record. */
function atShowArchivedHnpReview(entry) {
  var review = atArchivedTripReview(entry);
  var h = review && review.hnp;
  if (!h || typeof h !== 'object') return false;
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  var meals = '';
  var list = Array.isArray(h.meals) ? h.meals : [];
  for (var i = 0; i < list.length; i++) {
    var m = list[i] || {};
    meals += '<li class="at-dw-audit-row is-neutral">' +
      '<span class="at-dw-audit-ico" aria-hidden="true">' + atFinishEsc(m.icon || '\uD83C\uDF7D\uFE0F') + '</span>' +
      '<span class="at-dw-audit-name">' + atFinishEsc(m.name) + '</span>' +
      '<span class="at-dw-audit-tag is-wt">\u00d7' + (Number(m.servings) || 0) + '</span>' +
      '</li>';
  }
  var days = '';
  var dlist = Array.isArray(h.days) ? h.days : [];
  for (var d = 0; d < dlist.length; d++) {
    var day = dlist[d] || {};
    var items = Array.isArray(day.items) ? day.items : [];
    days += '<li class="at-dw-audit-row is-neutral">' +
      '<span class="at-dw-audit-name">' + atFinishEsc(day.date) + '</span>' +
      '<span class="at-dw-audit-tag is-ok">' + items.length + '</span></li>';
    if (items.length) {
      var safeItems = [];
      for (var si = 0; si < items.length; si++) safeItems.push(atFinishEsc(items[si]));
      days += '<li class="at-dw-audit-sub">' + safeItems.join(' \u00b7 ') + '</li>';
    }
  }
  var body = '<div class="at-dw-audit">' +
    '<p class="at-dw-audit-lead">' +
      '<b>' + (Number(h.servings) || 0) + '</b> ' + _atT('wrapHub.hnp.reviewPlanned', 'servings planned') +
      ' \u00b7 <b>' + (Number(h.consumed) || 0) + '</b> ' + _atT('wrapHub.hnp.reviewLogged', 'items logged') +
    '</p>' +
    '<p class="at-dw-audit-note">' +
      _atT('wrapHub.hnp.reviewNote', 'Recorded when you finished this trip — the live plan has moved on, so this is the trip\u2019s own data, not a reset.') +
    '</p>' +
    '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
      _atT('wrapHub.hnp.reviewMeals', 'Planned meals') + '</span></p>' +
    (meals ? '<ul class="at-dw-audit-list">' + meals + '</ul>'
      : '<p class="at-dw-audit-empty">' + _atT('wrapHub.hnp.reviewNoPlan', 'No meals were planned for this trip.') + '</p>') +
    '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
      _atT('wrapHub.hnp.reviewDays', 'What was logged') + '</span></p>' +
    (days ? '<ul class="at-dw-audit-list">' + days + '</ul>'
      : '<p class="at-dw-audit-empty">' + _atT('wrapHub.hnp.reviewNoLog', 'Nothing was logged during this trip.') + '</p>') +
    '</div>';
  window.globalShowSharedModal({
    id: 'at-archived-hnp',
    icon: '\uD83C\uDF7D\uFE0F',
    title: _atT('wrapHub.hnp.reviewTitle', 'Hydration & nutrition review'),
    bodyHtml: body
  });
  return true;
}

/** THE TRIP'S OWN JOURNAL, read-only, in a dialog (user request: the wrap
 *  card's "Open Journal →" opened the live editor, which is the NEXT trip's
 *  surface once the finish teardown has archived this one — so the card now
 *  AUDITS the record instead, the way the pack card audits its pack).
 *
 *  Reads the archived entry itself, not the review snapshot: quick notes and
 *  the per-day log (moments, written note) are journal-level facts the snapshot
 *  does not copy. Returns false when there is no archived entry to read, which
 *  is the caller's cue to fall back to the live journal surface. */
function atShowArchivedJournalReview(entry) {
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  var rec = (entry && typeof entry === 'object') ? entry : null;
  if (!rec) {
    try { rec = atReadLatestArchivedTrip(); } catch (_) { rec = null; }
  }
  if (!rec) return false;

  var journal = (rec.journal && typeof rec.journal === 'object' && !Array.isArray(rec.journal)) ? rec.journal : {};
  var notes = Array.isArray(rec.quickNotes) ? rec.quickNotes
    : (Array.isArray(journal.quickNotes) ? journal.quickNotes : []);
  var dayMap = (rec.days && typeof rec.days === 'object' && !Array.isArray(rec.days)) ? rec.days
    : ((journal.days && typeof journal.days === 'object' && !Array.isArray(journal.days)) ? journal.days : {});

  // A quick note may be a plain string (the canonical key stores a list) or the
  // `{ text, ts }` shape a later writer could have used — read both, never
  // print an object.
  function noteText(n) {
    if (n == null) return '';
    if (typeof n === 'string') return n;
    if (typeof n === 'object') return String(n.text || n.note || n.label || n.value || '');
    return String(n);
  }
  // Day keys are ISO dates; a readable label is nicer but the raw key is always
  // a truthful fallback (a malformed key must not blank the section).
  function dayLabel(key) {
    var raw = String(key || '');
    try {
      var dt = new Date(raw.length <= 10 ? raw + 'T12:00:00' : raw);
      if (!isNaN(dt.getTime())) {
        return dt.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short' });
      }
    } catch (_) { /* fall through to the key */ }
    return raw;
  }
  function row(ico, name, tag, tagCls) {
    return '<li class="at-dw-audit-row is-neutral">' +
      '<span class="at-dw-audit-ico" aria-hidden="true">' + ico + '</span>' +
      '<span class="at-dw-audit-name">' + atFinishEsc(name) + '</span>' +
      (tag ? '<span class="at-dw-audit-tag ' + (tagCls || 'is-wt') + '">' + atFinishEsc(tag) + '</span>' : '') +
      '</li>';
  }

  var total = 0;
  var noteRows = '';
  for (var i = 0; i < notes.length; i++) {
    var txt = String(noteText(notes[i]) || '').trim();
    if (!txt) continue;
    total++;
    noteRows += row('\uD83D\uDCDD', txt, '');
  }
  var dayRows = '';
  var keys = [];
  for (var k in dayMap) if (Object.prototype.hasOwnProperty.call(dayMap, k)) keys.push(k);
  keys.sort();
  for (var d = 0; d < keys.length; d++) {
    var day = dayMap[keys[d]] || {};
    var moments = Array.isArray(day.moments) ? day.moments : [];
    var dayNote = (typeof day.notes === 'string') ? day.notes.trim() : '';
    if (!moments.length && !dayNote) continue;
    var dayLis = '';
    for (var m = 0; m < moments.length; m++) {
      var mom = moments[m];
      var mText = (mom && typeof mom === 'object') ? String(mom.text || '') : String(mom || '');
      if (!mText.trim()) continue;
      total++;
      var mIco = (mom && typeof mom === 'object' && mom.icon) ? String(mom.icon) : '\uD83D\uDCCD';
      var mTime = (mom && typeof mom === 'object' && mom.time) ? String(mom.time) : '';
      dayLis += row(atFinishEsc(mIco), mText, mTime, 'is-wt');
    }
    if (dayNote) {
      total++;
      dayLis += row('\uD83D\uDCDD', dayNote, '');
    }
    dayRows += '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
      atFinishEsc(dayLabel(keys[d])) + '</span>' +
      (moments.length
        ? '<span class="at-dw-audit-cat-meta">' + moments.length + ' \u00b7 ' +
          atFinishEsc(_atT('wrapHub.journal.moments', 'moments')) + '</span>'
        : '') +
      '</p>' +
      '<ul class="at-dw-audit-list">' + dayLis + '</ul>';
  }

  // NOTES ADDED AFTER THE TRIP get their own section, deliberately outside the
  // count above: the count is what was logged ON the trail, and a note written
  // on the drive home must not inflate the record it was added to. They are
  // still part of this trip's log, so they are shown here rather than hidden
  // behind the wrap-up's stamp.
  var postNotes = '';
  var postCount = 0;
  try {
    var EditM = atRecordEditModule();
    if (EditM && rec) {
      var added = EditM.notes(rec);
      for (var pn = 0; pn < added.length; pn++) {
        postCount++;
        var when = '';
        try {
          when = added[pn].at
            ? new Date(added[pn].at).toLocaleString(undefined,
              { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
            : '';
        } catch (_) { when = ''; }
        postNotes += row('\uD83D\uDCDD', added[pn].text, when, 'is-wt');
      }
    }
  } catch (_) { postNotes = ''; postCount = 0; }

  var body = '<div class="at-dw-audit">' +
    '<p class="at-dw-audit-lead">' +
      '<b>' + total + '</b> ' + _atT('wrapHub.journal.reviewCount', 'entries recorded with this trip') +
    '</p>' +
    '<p class="at-dw-audit-note">' +
      _atT('wrapHub.journal.reviewNote', 'Recorded when you finished this trip — the live journal has moved on, so this is the trip\u2019s own log.') +
    '</p>' +
    (noteRows
      ? '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
        _atT('wrapHub.journal.reviewNotes', 'Quick notes') + '</span></p>' +
        '<ul class="at-dw-audit-list">' + noteRows + '</ul>'
      : '') +
    (dayRows
      ? '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
        _atT('wrapHub.journal.reviewDays', 'Day by day') + '</span></p>' + dayRows
      : '') +
    (postNotes
      ? '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
        _atT('wrapHub.journal.afterNotes', 'Added after the trip') + '</span>' +
        '<span class="at-dw-audit-cat-meta">' + postCount + '</span></p>' +
        '<ul class="at-dw-audit-list">' + postNotes + '</ul>'
      : '') +
    ((noteRows || dayRows || postNotes) ? ''
      : '<p class="at-dw-audit-empty">' + _atT('wrapHub.journal.reviewEmpty', 'No journal entries were recorded for this trip.') + '</p>') +
    // THE NOTE DOOR LIVES HERE NOW (user request: the wrap hub's own strip was
    // removed, and the note it carried had nowhere else to go). A note written
    // after the trip is journal-level, and this review IS the archived journal —
    // so the action sits where its result is listed, in the "Added after the
    // trip" section directly above it.
    '<div class="at-dw-audit-actions">' +
      '<button type="button" class="at-record-btn is-primary" id="at-archived-journal-note">' +
        '\uD83D\uDCDD ' + atFinishEsc(_atT('wrapHub.record.noteCta', 'Add a note')) + '</button>' +
    '</div>' +
    '</div>';
  var overlay = window.globalShowSharedModal({
    id: 'at-archived-journal',
    icon: '\uD83D\uDCD3',
    title: _atT('wrapHub.journal.reviewTitle', 'Trail journal review'),
    bodyHtml: body
  });
  if (overlay && typeof overlay.querySelector === 'function') {
    var noteBtn = overlay.querySelector('#at-archived-journal-note');
    if (noteBtn && typeof noteBtn.addEventListener === 'function') {
      noteBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal('at-archived-journal');
        } catch (_) { /* already gone */ }
        // The dialog writes through the SAME append-only seam the strip used
        // (js/trip-record-edit.mjs), so a note cannot move a trail count, a
        // score or a stat — and it re-opens this review on save, because the
        // note it just wrote is listed right here.
        try {
          atOpenPostTripNoteDialog(rec, function () {
            var canvasEl = (typeof document !== 'undefined' && typeof document.getElementById === 'function')
              ? document.getElementById('shell-canvas') : null;
            if (canvasEl) atHydrateWrapHub(canvasEl);
            atShowArchivedJournalReview(rec);
          });
        } catch (_) { /* no modal surface — the press has already closed this one */ }
      });
    }
  }
  return true;
}

/**
 * THE EXPORT DIALOG (user request: "Export Pack → should show the export pack
 * in a dialog" — it used to expand a popover inside the card).
 *
 * One row per export the trip can actually produce, decided WHEN IT OPENS:
 * PDF and the social card always, GPX only with a route, Recorded Track only
 * with a breadcrumb. That is the whole capability rule — a row that exists is a
 * row that works, so the dialog never lists an export with nothing in it.
 *
 * `actions` is the caller's handler map (the wrap hub passes its four
 * builders). Each row closes the dialog first and then runs its builder, so the
 * print dialog / download is not racing a modal teardown.
 *
 * Returns false when no modal surface exists, which is the caller's cue to fall
 * back to the primary export instead of silently doing nothing.
 */
function atOpenWrapExportDialog(actions) {
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  var handlers = (actions && typeof actions === 'object') ? actions : {};
  function row(kind, ico, titleKey, titleFallback, subKey, subFallback) {
    var title = _atT(titleKey, titleFallback);
    return '<button type="button" class="at-wrap-export-item" data-at-wrap-export="' + kind + '"' +
      ' aria-label="' + atFinishEsc(title) + '">' +
      '<span class="at-wrap-export-ico" aria-hidden="true">' + ico + '</span>' +
      '<span class="at-export-dialog-txt">' +
        '<span class="at-wrap-export-txt">' + atFinishEsc(title) + '</span>' +
        '<em class="at-wrap-export-sub">' + atFinishEsc(_atT(subKey, subFallback)) + '</em>' +
      '</span>' +
      '<span class="at-export-dialog-go" aria-hidden="true">\u203A</span>' +
      '</button>';
  }
  var rows = '' +
    row('pdf', '\uD83D\uDCC4', 'wrapHub.export.pdf', 'PDF Report',
      'wrapHub.export.pdfSub', 'Full summary · Print → Save as PDF') +
    (atWrapHasRoute()
      ? row('gpx', '\uD83D\uDCCD', 'wrapHub.export.gpx', 'GPX Track',
        'wrapHub.export.gpxSub', 'Route waypoints for GPS / navigation')
      : '') +
    (atRecordedTrailCount() > 0
      ? row('trail', '\uD83E\uDD7E', 'wrapHub.export.trail', 'Recorded Track',
        'wrapHub.export.trailSub', 'Your recorded GPS breadcrumb as GPX')
      : '') +
    row('card', '\uD83D\uDDBC\uFE0F', 'wrapHub.export.card', 'Social Card',
      'wrapHub.export.cardSub', 'Shareable trip summary image');
  var body = '<div class="at-export-dialog">' +
    '<p class="at-export-dialog-lead">' +
      atFinishEsc(_atT('wrapHub.export.dialogLead', 'Everything here exports the trip shown above — one file each.')) +
    '</p>' +
    '<div class="at-export-dialog-list" role="group" aria-label="' +
      atFinishEsc(_atT('wrapHub.export.dialogListAria', 'Export formats')) + '">' + rows + '</div>' +
    '<p class="at-export-dialog-note">' +
      atFinishEsc(_atT('wrapHub.export.dialogNote', 'PDF opens your browser\u2019s print dialog — choose “Save as PDF”.')) +
    '</p>' +
    '</div>';
  var overlay = window.globalShowSharedModal({
    id: 'at-export-dialog',
    icon: '\uD83D\uDCE4',
    title: _atT('wrapHub.export.dialogTitle', 'Export this trip'),
    bodyHtml: body
  });
  if (overlay && typeof overlay.querySelectorAll === 'function') {
    var btns = overlay.querySelectorAll('[data-at-wrap-export]');
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var kind = btn.getAttribute('data-at-wrap-export');
          try {
            if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal('at-export-dialog');
          } catch (_) { /* already gone */ }
          var fn = handlers[kind];
          if (typeof fn === 'function') { try { fn(ev); } catch (_) {} }
        });
      })(btns[i]);
    }
  }
  return true;
}

/* ── GEAR CARE (js/gear-care.mjs) ────────────────────────────────────────
 *
 * The rules live in that module (pure, tested); this view only answers the two
 * questions it cannot: which gear names this trip recorded, and whether the
 * trip was WET. Everything else — which materials need which care — is the
 * module's, so the wrap card's count and the dialog's list are one answer.
 *
 * It writes nothing. Care happens at home, after the record was closed, and an
 * aftercare step is not a correction to that record.
 */
function atCareGearNames() {
  var names = [];
  // THE RECORD FIRST: on a finished trip the live checklist belongs to the next
  // trip, so the names that matter are the ones the archive kept.
  try {
    var rec = atReadLatestArchivedTrip();
    var review = rec ? atArchivedTripReview(rec) : null;
    if (review && Array.isArray(review.gear)) {
      for (var i = 0; i < review.gear.length; i++) {
        var g = review.gear[i];
        if (g && g.name) names.push(String(g.name));
      }
    }
  } catch (_) { /* no record yet — the live audit answers below */ }
  if (names.length) return names;
  try {
    if (typeof atGetDeadWeightAuditItems === 'function') {
      var items = atGetDeadWeightAuditItems() || [];
      for (var j = 0; j < items.length; j++) {
        if (items[j] && items[j].name) names.push(String(items[j].name));
      }
    }
  } catch (_) { /* best-effort */ }
  return names;
}

/** Did this trip get rained on? Read from the draft's own weather fields — a
 *  shell in the pack list already asks for membrane care, so a miss here costs
 *  one step, never a wrong one. */
function atCareTripWasWet(draft) {
  var d = draft || {};
  if (d.rain === true || d.wet === true) return true;
  var pct = Number(d.rainPercent);
  if (isFinite(pct) && pct >= 40) return true;
  var w = String(d.weather || d.forecast || '').toLowerCase();
  return /rain|shower|storm|downpour|lluvia|tormenta/.test(w);
}

/** The plan for the trip this surface is about. Empty is a real answer. */
function atCarePlan() {
  var GC = (typeof window !== 'undefined') ? window.GearCare : null;
  if (!GC || typeof GC.factsFromTrip !== 'function' || typeof GC.plan !== 'function') return [];
  var draft = null;
  try { draft = atReadTripDraft(); } catch (_) { draft = null; }
  if (!draft) { try { draft = atResolveTripSummaryDraft(); } catch (_) { draft = null; } }
  var facts;
  try {
    facts = GC.factsFromTrip({ draft: draft || {}, gearNames: atCareGearNames(), wet: atCareTripWasWet(draft) });
  } catch (_) { return []; }
  try { return GC.plan(facts) || []; } catch (_) { return []; }
}

/* The trip key the care ticks are filed under. js/gear-care.mjs owns the shape
 * (`tripKeyOf`), so the wrap hub, its dialog and the Trip Summary's care tab
 * can never file the same trip under two names. */
function atCareTripKey() {
  var GC = (typeof window !== 'undefined') ? window.GearCare : null;
  if (!GC || typeof GC.tripKeyOf !== 'function') return 'current';
  var rec = null;
  try { rec = atReadLatestArchivedTrip(); } catch (_) { rec = null; }
  if (rec) { try { return GC.tripKeyOf(rec); } catch (_) { /* fall through */ } }
  var draft = null;
  try { draft = atReadTripDraft(); } catch (_) { draft = null; }
  try { return GC.tripKeyOf(draft || {}); } catch (_) { return 'current'; }
}

/** The dialog's BODY: progress, then the tickable steps. ONE builder — every
 *  tick repaints it in place, so the count above the list and the ticks inside
 *  it are always written by the same pass. */
function atCareBodyHtml(items, tripKey) {
  var GC = (typeof window !== 'undefined') ? window.GearCare : null;
  var done = {};
  if (GC && typeof GC.doneMap === 'function') {
    try { done = GC.doneMap(tripKey) || {}; } catch (_) { done = {}; }
  }
  var prog = { done: 0, total: 0, pct: 0 };
  if (GC && typeof GC.progressOf === 'function') {
    try { prog = GC.progressOf(items, tripKey) || prog; } catch (_) { /* counts stay at zero */ }
  }
  var html = '<p class="at-dw-audit-note">' +
    atFinishEsc(_atT('wrapHub.care.lead', 'What the kit you used needs before it goes back in the closet. Nothing here changes the trip’s record.')) +
  '</p>';
  if (!items.length) {
    return html + '<p class="at-dw-audit-empty">' +
      atFinishEsc(_atT('wrapHub.care.empty', 'No gear on this trip needs special care — air it, check it, put it away.')) +
    '</p>';
  }
  html += '<div class="at-care-progress">' +
    '<div class="at-care-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + prog.pct +
      '" aria-label="' + atFinishEsc(_atT('wrapHub.care.progressAria', 'Care plan progress')) + '">' +
      '<span class="at-care-bar-fill" style="width:' + prog.pct + '%"></span>' +
    '</div>' +
    '<span class="at-care-progress-txt" aria-live="polite">' +
      atFinishEsc(_atT('wrapHub.care.progress', '{done} of {total} steps done', { done: prog.done, total: prog.total })) +
    '</span>' +
    (prog.done > 0
      ? '<button type="button" class="at-care-reset" data-at-care-reset="1">' +
          atFinishEsc(_atT('wrapHub.care.reset', 'Reset')) + '</button>'
      : '') +
  '</div>';
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var steps = Array.isArray(it.steps) ? it.steps : [];
    var itemProg = { done: 0, total: steps.length };
    if (GC && typeof GC.itemProgress === 'function') {
      try { itemProg = GC.itemProgress(it, done) || itemProg; } catch (_) { /* header keeps its total */ }
    }
    var lis = '';
    for (var s = 0; s < steps.length; s++) {
      var id = (GC && typeof GC.stepId === 'function') ? GC.stepId(it.id, s) : (String(it.id) + ':' + s);
      var on = !!done[id];
      lis += '<li><button type="button" class="at-care-step' + (on ? ' is-done' : '') + '"' +
        ' data-at-care-step="' + atFinishEsc(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="at-care-box" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
        '<span class="at-care-txt">' + atFinishEsc(_atT(steps[s].key, steps[s].text)) + '</span>' +
      '</button></li>';
    }
    html += '<section class="at-care-item">' +
      '<p class="at-dw-audit-cat"><span class="at-dw-audit-cat-name">' +
        atFinishEsc(String(it.icon || '') + ' ' + _atT(it.titleKey, it.title)) +
      '</span>' +
      (steps.length
        ? '<span class="at-care-item-pct">' + itemProg.done + ' / ' + itemProg.total + '</span>'
        : '') +
      '</p>' +
      '<p class="at-dw-audit-note">' + atFinishEsc(_atT(it.whyKey, it.why)) + '</p>' +
      (lis ? '<ol class="at-care-steps">' + lis + '</ol>' : '') +
    '</section>';
  }
  return html;
}

/* The tick handler. Delegated from the DOCUMENT, not bound per row: the dialog
 * repaints its body on every press, and a listener per row would come back one
 * copy heavier each time. Installed once per document, like the pitch card's
 * fallback, so a dialog that is opened a dozen times still has one handler. The
 * parent document is included because the shared modal mounts there when the app
 * runs inside the same-origin frame. */
var _atCareCanvas = null;

function atHandleCareClick(ev) {
  var t = ev && ev.target;
  if (!t || typeof t.closest !== 'function') return;
  var host = t.closest('[data-at-care-plan]');
  if (!host) return;
  var GC = (typeof window !== 'undefined') ? window.GearCare : null;
  if (!GC || typeof GC.setDone !== 'function') return;
  var reset = t.closest('[data-at-care-reset]');
  var step = reset ? null : t.closest('[data-at-care-step]');
  if (!reset && !step) return;
  var tripKey = host.getAttribute('data-at-care-plan') || 'current';
  if (ev.preventDefault) ev.preventDefault();
  try {
    if (reset) GC.clearDone(tripKey);
    else {
      GC.setDone(tripKey, step.getAttribute('data-at-care-step') || '',
        step.getAttribute('aria-pressed') !== 'true');
    }
  } catch (_) { return; /* a store that refused leaves the plan as it was */ }
  try { host.innerHTML = atCareBodyHtml(atCarePlan(), tripKey); } catch (_) { /* repaint is best-effort */ }
  // The wrap card states the same progress the dialog now shows.
  try {
    var canvas = _atCareCanvas || document.getElementById('at-wrap-hub')
      || document.getElementById('td-active-trip') || document.body;
    atHydrateWrapHub(canvas);
  } catch (_) { /* the card keeps its last paint */ }
}

function atWireGearCareModal() {
  if (typeof document === 'undefined') return;
  var docs = [document];
  try {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window && window.parent.document) {
      docs.push(window.parent.document);
    }
  } catch (_) { /* cross-origin parent — the local document still covers us */ }
  for (var i = 0; i < docs.length; i++) {
    var d = docs[i];
    if (!d || d.__atCareWired || typeof d.addEventListener !== 'function') continue;
    d.__atCareWired = true;
    d.addEventListener('click', atHandleCareClick);
  }
}

/** The aftercare dialog: this trip's steps, grouped by the item they are about,
 *  and tickable. A tick is kept per trip by js/gear-care.mjs — closing the
 *  dialog, or the app, does not untick the bag you already aired. */
function atShowGearCareModal(canvas) {
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  var items = atCarePlan();
  var tripKey = atCareTripKey();
  if (canvas) _atCareCanvas = canvas;
  atWireGearCareModal();
  window.globalShowSharedModal({
    id: 'at-gear-care',
    icon: '\uD83E\uDDFC',
    title: _atT('wrapHub.care.title', 'Gear care after this trip'),
    bodyHtml: '<div class="at-dw-audit at-care-plan" data-at-care-plan="' + atFinishEsc(tripKey) + '">' +
      atCareBodyHtml(items, tripKey) + '</div>'
  });
  // The card states the same number the dialog lists; re-hydrating here keeps
  // them in step when the record arrived after the hub painted.
  try { if (canvas) atHydrateWrapHub(canvas); } catch (_) {}
  return true;
}

function atArchivedDeadWeightAudit() {
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_active_trip_dead_weight_audit');
    if (!raw) return null;
    var doc = JSON.parse(raw);
    if (!doc || typeof doc !== 'object') return null;
    var items = [];
    if (Array.isArray(doc.items)) {
      for (var i = 0; i < doc.items.length; i++) {
        if (doc.items[i] != null && String(doc.items[i]) !== '') items.push(String(doc.items[i]));
      }
    }
    // Both spellings are accepted on read and only the unit-suffixed one is
    // written (same rule as atDeadWeightSnapshot): documents left by the
    // previous build hold `deadWeight`.
    var kg = Number(doc.deadWeightKg != null ? doc.deadWeightKg : doc.deadWeight);
    return { items: items, deadWeightKg: isFinite(kg) ? kg : 0 };
  } catch (_) { return null; }
}

/** Grams under a kilo, kilos above it — the same two-step every weight surface
 *  here reads, stated once because the audit prints it in one line. */
function atDwWeightLabel(kg) {
  var g = Math.round((Number(kg) || 0) * 1000);
  if (g >= 1000) {
    // Trailing zeros are trimmed, so 1800 g reads "1.8 kg" and 2000 g "2 kg"
    // rather than "1.80 kg" / "2.00 kg".
    var s = (g / 1000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s + ' kg';
  }
  return g + ' g';
}

/** The READ-ONLY audit of a finished trip's pack, as a full modal.
 *
 * Read-only is the honest shape: the trip is logged, so marking an item
 * used/unused now would edit a record rather than a pack. What the review owes
 * is the question it asked during the trip — "what did I carry and never use?" —
 * and that is answerable from the snapshot alone. Both the names and the total
 * are the snapshot's, so this cannot disagree with the wrap card that links here. */
function atShowArchivedDeadWeightAudit() {
  var audit = atArchivedDeadWeightAudit();
  if (!audit) return false;
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  var rows = '';
  for (var i = 0; i < audit.items.length; i++) {
    rows += '<li class="at-dw-audit-row">' +
      '<span class="at-dw-audit-ico" aria-hidden="true">\u2696\uFE0F</span>' +
      '<span class="at-dw-audit-name">' + atFinishEsc(audit.items[i]) + '</span></li>';
  }
  var body = '<div class="at-dw-audit">' +
    '<p class="at-dw-audit-lead">' +
      '<b>' + audit.items.length + '</b> ' + _atT('wrapHub.gear.auditItems', 'items carried and never used') +
      ' \u00b7 <b>' + atDwWeightLabel(audit.deadWeightKg) + '</b>' +
    '</p>' +
    '<p class="at-dw-audit-note">' +
      _atT('wrapHub.gear.auditNote', 'Recorded when you finished this trip — the pack is closed, so this is the review, not a re-pack.') +
    '</p>' +
    (rows
      ? '<ul class="at-dw-audit-list">' + rows + '</ul>'
      : '<p class="at-dw-audit-empty">' + _atT('wrapHub.gear.auditEmpty', 'Nothing was marked unused on this trip.') + '</p>') +
    '</div>';
  window.globalShowSharedModal({
    id: 'at-archived-dead-weight',
    icon: '\u2696\uFE0F',
    title: _atT('wrapHub.gear.auditTitle', 'Dead weight audit'),
    bodyHtml: body
  });
  return true;
}

function atRoutePanelToSideInspector(panelName, options) {
  if (typeof window === 'undefined') return false;
  var gearPanel = document.getElementById('at-side-gear-panel');
  var briefPanel = document.querySelector('.at-side-briefing');
  var journalPanel = document.getElementById('at-side-journal-panel');
  var mapCard = document.getElementById('td-canvas-map-card');

  // Only the mandatory journey tabs participate in phase navigation. Gear
  // and Journal are optional tools and must not mutate the roadmap/layout
  // when opened from the sidebar.
  var TAB_TO_STEP = { 'briefing': 'weather', 'active': 'ontrail', 'summary': 'summary' };
  // Sidebar parity with the stepper back-lock (user request): clicking the
  // Conditions (briefing) or Gear Pack (gear-checklist) sidebar button when
  // that step is DONE or SKIPPED must not navigate back — show the step's
  // full-panel modal view instead (same surface as tapping the locked
  // stepper chip). Programmatic opens always target the current step, so
  // only user clicks on passed steps land here.
  var sideStep = TAB_TO_STEP[panelName];
  // A FINISHED TRIP HAS NO EARLIER PHASE TO GO BACK TO (user request: "if trip
  // is finished, don't allow to go back to Briefing or Active"). Before this,
  // tapping those two rail tabs on a completed trip opened the locked-step
  // modal (Conditions Briefing / Active Trip) and re-pointed the step machine at
  // a phase whose CTAs are meaningless once the trip is logged. The guard sits
  // BEFORE the back-lock below so a completed trip gets the explanation instead
  // of a modal. `tool` opens (the step's own panel, e.g. the forecast opened
  // from the hero footer) and `noModal` mount-time routing still pass, because
  // neither navigates the roadmap.
  if (sideStep && sideStep !== 'summary'
      && !(options && (options.noModal || options.tool || options.allowAfterFinish))
      && atTripIsFinished()) {
    try {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(
          '\uD83C\uDFC1 ' + _atT('at.step.tripFinishedTitle', 'Trip finished'),
          _atT('at.step.tripFinishedBody',
            'This trip is logged. Briefing and Active are read-only history now — review them in the wrap-up.'));
      }
    } catch (_) {}
    return true;
  }
  // The mount-time default panel routes with { noModal: true } so opening
  // the Active Trip never pops a full-screen modal (same contract as the
  // gear-checklist/journal noModal rules). Only USER-initiated opens (rail
  // tab clicks) on passed steps show the locked-step modal.
  if (sideStep && !(options && options.noModal) && atIsStepBackLocked(sideStep)) {
    try { if (atOpenLockedStepModal(sideStep)) return true; } catch (_) {}
    // No modal surface available — fall through to the normal routing so
    // the button never dead-ends.
  }
  if (TAB_TO_STEP[panelName] && !(options && options.tool)) {
    tdStepFocusOverride = TAB_TO_STEP[panelName];
    if (typeof document !== 'undefined') {
      var canvasEl = document.getElementById('shell-canvas');
      if (canvasEl) {
        try { atApplyStepWidgetLayout(canvasEl, tdStepFocusOverride); } catch (_) {}
        // Re-sync the deploy row so the weather-confirm CTA follows the
        // step the rail tab selected (briefing → weather step).
        try { atHydrateDeployBtn(canvasEl); } catch (_) {}
      }
    }
  }

  var activeTripPanel = document.getElementById('at-side-activetrip-panel');

  // Active Trip / Depart tab → dedicated Active Trip side panel (mockup-matched)
  if (panelName === 'activetrip' || panelName === 'active-trip' || panelName === 'active' || panelName === 'depart') {
    if (activeTripPanel && activeTripPanel.style) activeTripPanel.style.display = '';
    if (briefPanel && briefPanel.style) briefPanel.style.display = 'none';
    if (journalPanel && journalPanel.style) journalPanel.style.display = 'none';
    if (gearPanel && gearPanel.style) gearPanel.style.display = 'none';
    if (mapCard && mapCard.style) mapCard.style.display = 'none';
    var activeTripTarget = document.getElementById('at-canvas-inspector-activetrip');
    if (activeTripTarget) {
      activeTripTarget.innerHTML = '';
      try {
        if (typeof window.mountActiveTripFull === 'function') {
          window.mountActiveTripFull(activeTripTarget, {});
        } else if (typeof window.mountActiveTripFullWidget === 'function') {
          window.mountActiveTripFullWidget(activeTripTarget, {});
        }
      } catch (_) {}
    }
    // Base AT surface — no owning plugin, so no credit footer is appended
    // (the Active Trip panel IS the trip, not a plugin-provided widget).
    return true;
  }

  // Journal tool → full-screen Edit Journal modal (mirrors the Gear Pack
  // edit modal): the interactive journal editor in the main canvas, the
  // Trip Journal Companion to the right. User-initiated opens (rail tab,
  // journal rail tab, summary Edit) use the modal; the MOUNT-time default
  // journal panel (trail-launched reload) passes { noModal: true } and
  // stays on the side companion panel — no modal on restart (same contract
  // as the gear-checklist noModal rule).
  if (panelName === 'journal') {
    var journalTarget = document.getElementById('at-canvas-inspector-journal');
    if (!(options && options.noModal) && journalTarget && typeof window.journalOpenEditModal === 'function') {
      try {
        // The modal forces edit mode for its main canvas; the props it
        // receives are the PRE-MODAL state used for the close re-mount
        // (the side companion), exactly like the Gear Pack modal contract.
        var jeRestoreProps = Object.assign({}, options || {});
        delete jeRestoreProps.noModal;
        if (window.journalOpenEditModal(journalTarget, jeRestoreProps)) return true;
      } catch (_) {}
    }
    // Early boot fallback / noModal mount default: the dedicated journal
    // side panel (mockup-matched header with day-nav). Hide briefing +
    // gear + activetrip, show journal, mount into its own inspector slot
    // so the generic at-side-head does not render.
    if (journalPanel && journalPanel.style) journalPanel.style.display = '';
    if (activeTripPanel && activeTripPanel.style) activeTripPanel.style.display = 'none';
    if (briefPanel && briefPanel.style) briefPanel.style.display = 'none';
    if (gearPanel && gearPanel.style) gearPanel.style.display = 'none';
    if (mapCard && mapCard.style) mapCard.style.display = '';
    if (journalTarget) {
      journalTarget.innerHTML = '';
      try {
        var journalProps = Object.assign({}, options || {});
        if (typeof window.mountJournalFull === 'function') {
          window.mountJournalFull(journalTarget, journalProps);
        } else if (typeof window.mountJournalFullWidget === 'function') {
          window.mountJournalFullWidget(journalTarget, journalProps);
        }
      } catch (_) {}
      _atAppendPanelPluginCredit(journalTarget, 'journal');
    }
    return true;
  }

  // Gear Pack tab → the wrapped gear right panel (weight + category +
  // legend). Not a routed inspector panel: it has its own chrome in the
  // side column, so reveal it here and hide the briefing panel while it's
  // active. Any other panel name hides it again (handled below).
  if (panelName === 'map') {
    if (briefPanel && briefPanel.style) briefPanel.style.display = '';
    if (activeTripPanel && activeTripPanel.style) activeTripPanel.style.display = 'none';
    if (journalPanel && journalPanel.style) journalPanel.style.display = 'none';
    if (gearPanel && gearPanel.style) gearPanel.style.display = 'none';
    if (mapCard && mapCard.style) mapCard.style.display = 'none';
    var briefCopy = document.getElementById('at-side-briefing-content');
    if (briefCopy) briefCopy.style.display = 'none';
  } else if (panelName === 'gear-checklist') {
    // The sidebar Gear Pack action opens the same existing full edit surface
    // as the summary card: checklist on the left, Gear Pack companion on the
    // right. It is deliberately not a roadmap navigation action.
    var gearSlot = document.getElementById('slot-gearpack-at');
    // User-initiated Gear Pack opens (rail tab, stepper chip, Edit Pack
    // button) use the full-screen edit surface. The MOUNT-time default
    // panel for the gear step must NOT pop that modal (user report: the
    // Edit Pack dialog appeared on app restart / when opening the active
    // trip) — with { noModal: true } it falls through to the side
    // companion panel below.
    if (!(options && options.noModal) && gearSlot && typeof window.gearPackOpenEditModal === 'function') {
      try {
        if (window.gearPackOpenEditModal(gearSlot, Object.assign({
          mode: 'summary', readOnly: true, activeTripSummary: true,
          showConfirm: false, compact: true
        }, options && options.opener ? { opener: options.opener } : {}))) return true;
      } catch (_) {}
    }
    // Early boot fallback: retain the existing companion panel if the full
    // Gear Pack widget has not loaded yet; it will be replaced on the next
    // normal mount/reveal. The mount-time noModal default lands here too.
    if (gearPanel && gearPanel.style) {
      gearPanel.style.display = '';
      if (activeTripPanel && activeTripPanel.style) activeTripPanel.style.display = 'none';
      if (briefPanel && briefPanel.style) briefPanel.style.display = 'none';
      if (journalPanel && journalPanel.style) journalPanel.style.display = 'none';
      if (mapCard && mapCard.style) mapCard.style.display = 'none';
      atMountGearSideWidgets();
      _atAppendPanelPluginCredit(gearPanel, 'gear-checklist');
      return true;
    }
  }
  // Pitch Guide tool tab → FULL simulator modal (user request — same
  // pattern as the Gear Pack edit modal): clicking the sidebar ⛺ Pitch
  // Guide tab opens the full Campsite Simulator panel (PitchGuidePanel)
  // directly in a full-screen overlay, not the compact drawer. MOUNT-time
  // defaults pass { noModal: true } and fall through to the side-panel
  // drawer below; 'pitch-guide' is the same surface (the dashboard Full
  // Guide CTA + AT widget button route here too).
  if (panelName === 'pitch' || panelName === 'pitch-guide') {
    if (!(options && options.noModal) && typeof window.pitchGuideOpenFullPanel === 'function') {
      try {
        var pitchSlot = document.getElementById('slot-pitch-at');
        if (window.pitchGuideOpenFullPanel(pitchSlot, Object.assign(
          {}, options && options.opener ? { opener: options.opener } : {}))) return true;
      } catch (_) {}
    }
    // Early boot / noModal fallback: fall through to the generic path,
    // which mounts the registered 'pitch' panel (PitchFullWidget drawer)
    // into the AT side panel.
  }
  // Travel Helper tool → FULL shared-modal panel (user request — same pattern
  // as the Gear Pack / Journal / Pitch Guide full surfaces).
  //
  // `advice` used to fall through to the generic branch below, which mounts
  // the registered TravelHelperPanel INLINE into #at-canvas-inspector — so clicking
  // 💡 Travel Helper painted `class="tvh-wrap"` inside the side panel
  // instead of opening a panel. The shell's canonical panel-as-modal path
  // (InspectorSlot's `globalShowPanel` → `panel.getContent(props)` →
  // `globalShowSharedModal`) already renders exactly this surface, so this
  // router DECLINES to intercept the id and returns false; `globalShowPanel`
  // then opens the full-screen modal as it does for every other registered
  // sidecar panel.
  //
  // { noModal: true } still falls through to the inline side-panel mount — the
  // same escape hatch the gear-checklist / journal / pitch branches use for
  // mount-time defaults and early boot.
  if (panelName === 'travelHelper' && !(options && options.noModal)) return false;

  // Any non-gear, non-journal, non-activetrip, non-map panel: restore the briefing panel, hide the
  // gear + journal + activetrip panels, and bring the Trip Map Preview card back.
  if (activeTripPanel && activeTripPanel.style) activeTripPanel.style.display = 'none';
  if (gearPanel && gearPanel.style) gearPanel.style.display = 'none';
  if (briefPanel && briefPanel.style) briefPanel.style.display = '';
  if (journalPanel && journalPanel.style) journalPanel.style.display = 'none';
  if (mapCard && mapCard.style) {
    mapCard.style.display = '';
    var briefCopyRestore = document.getElementById('at-side-briefing-content');
    if (briefCopyRestore) briefCopyRestore.style.display = '';
    // The Leaflet host may have initialized (or re-sized) while the card
    // was display:none — tiles render 0×0 until the map is told its real
    // size again. Wake it once the card is visible (mirrors the
    // SetLocationPicker/MapPanel invalidateSize pattern). No-op when the
    // map was never created or Leaflet isn't loaded.
    var leafHost = (typeof mapCard.querySelector === 'function')
      ? mapCard.querySelector('#td-canvas-leaflet-host') : null;
    if (leafHost && leafHost._tdLeafletMap &&
        typeof leafHost._tdLeafletMap.invalidateSize === 'function') {
      try { leafHost._tdLeafletMap.invalidateSize(); } catch (_) {}
    }
  }

  var target = document.getElementById('at-canvas-inspector');
  if (!target) return false;

  // Find the panel definition — try __atInspector first, then globalRightInspector, then window.
  var panel = null;
  if (window.__atInspector && typeof window.__atInspector.getPanel === 'function') {
    panel = window.__atInspector.getPanel(panelName);
  }
  if (!panel && window.globalRightInspector && typeof window.globalRightInspector.getPanel === 'function') {
    panel = window.globalRightInspector.getPanel(panelName);
  }
  if (!panel) {
    // Try global window variable (e.g. window.BriefingPanel)
    var capName = panelName.charAt(0).toUpperCase() + panelName.slice(1) + 'Panel';
    if (typeof window[capName] === 'object' && window[capName] && typeof window[capName].mount === 'function') {
      panel = window[capName];
    }
  }
  // Fallback: handle known AT rail tab IDs that don't have a registered panel object
  // but expose a mount function on window (e.g. gear-checklist → mountGearChecklistFull).
  if (!panel) {
    var mountFnName = AT_RAIL_MOUNT_FNS[panelName];
    if (mountFnName && typeof window[mountFnName] === 'function') {
      panel = {
        mount: function (el) {
          // Real data (user request): the summary panel gets the trip's
          // actual draft — for a COMPLETED trip the draft key is cleared at
          // finish, so fall back to the archived history entry's params.
          var summaryDraft = (mountFnName === 'mountSummaryFull')
            ? atResolveTripSummaryDraft() : null;
          window[mountFnName](el, summaryDraft ? { draft: summaryDraft } : {});
        }
      };
    }
  }
  if (!panel) return false;

  // Update side panel header (no status badge — user request: the
  // hardcoded "Active" badge is gone; the panel state reads from content).
  var sidePanel = target.closest('.at-side-panel');
  if (sidePanel) {
    var iconEl = sidePanel.querySelector('.at-side-title .emoji');
    var titleEl = sidePanel.querySelector('.at-side-title');
    var ico = AT_SIDE_ICONS[panelName] || '📋';
    if (iconEl) iconEl.textContent = ico;
    if (titleEl) {
      // Replace emoji + text: keep emoji span, update text after it.
      var titleText = titleEl.childNodes[1];
      if (titleText) titleText.textContent = ' ' + panelName.charAt(0).toUpperCase() + panelName.slice(1).replace(/-/g, ' ');
    }
  }
  // …and the COLLAPSED sidebar's tab says the same thing (user request: "if the
  // side head says Summary, the tab should say Summary"). It is the only
  // affordance visible while the column is down, so it was telling a reader who
  // had just opened the Summary that reopening would show them the Briefing.
  try {
    var atSideCanvas = (typeof target.closest === 'function' && target.closest('#at-canvas-grid'))
      || (typeof document !== 'undefined' ? document : null);
    atSetSideTabLabel(atSideCanvas, panelName);
  } catch (_) { /* cosmetic label — never break a panel mount */ }

  // Mount panel content into target with enter animation.
  target.innerHTML = '';
  // Trigger enter animation on the side panel and its content.
  var _animSide = target.closest('.at-side-panel');
  if (_animSide) _animSide.classList.add('animate');
  target.classList.add('animate');
  try {
    // Prefer mount() over getContent() — mount() includes inline styles
    // that many panels (e.g. BriefingPanel) inject only during mount.
    if (typeof panel.mount === 'function') {
      panel.mount(target);
    } else if (typeof panel.getContent === 'function') {
      target.innerHTML = panel.getContent();
    }
  } catch (_) {
    target.innerHTML = '<div style="padding:12px;color:#64748b;font-size:12px;">' + _atT('at.panel.loadFailed', 'Failed to load panel.') + '</div>';
  }
  // Plugin credit (user request): sidebar-opened panels say at the bottom
  // which plugin provides the widget (mirrors the rail-sheet Full widgets).
  _atAppendPanelPluginCredit(target, panelName);
  // Clean up the animation class after the animation completes
  // so re-opening the same panel re-triggers the animation.
  setTimeout(function () {
    if (_animSide) _animSide.classList.remove('animate');
    target.classList.remove('animate');
  }, 500);
  return true;
}

// Forward-geocode ONE name-only trip stop through the shared
// LocationCoordinator (geocode RPC, Nominatim backend). Resolves to
// {lat,lon,name} or null — a failed / absent geocode (offline, service
// unavailable) is silently skipped instead of blocking the map.
function _resolveTripStopName(name) {
  try {
    if (typeof window === 'undefined' || typeof name !== 'string' || !name.trim()) return Promise.resolve(null);
    var resolveFn = null;
    if (window.LocationCoordinator && typeof window.LocationCoordinator.resolve === 'function') {
      resolveFn = window.LocationCoordinator.resolve.bind(window.LocationCoordinator);
    } else if (window.API && typeof window.API.rpc === 'function') {
      resolveFn = function (n) {
        return window.API.rpc('geocode', n).then(function (res) {
          return (res && typeof res.lat === 'number' && typeof res.lon === 'number')
            ? { lat: res.lat, lon: res.lon, name: res.name || n } : null;
        });
      };
    }
    if (!resolveFn) return Promise.resolve(null);
    return Promise.resolve(resolveFn(name.trim())).then(function (res) {
      if (!res || typeof res.lat !== 'number' || typeof res.lon !== 'number'
        || !isFinite(res.lat) || !isFinite(res.lon)) return null;
      return { lat: res.lat, lon: res.lon, name: res.name || name.trim() };
    }).catch(function () { return null; });
  } catch (_) { return Promise.resolve(null); }
}

// ── Shared trip-route assembler ─────────────────────────────────
// Single source of truth for the ACTIVE TRIP's route data, consumed by
// the MAP button (globalOpenActiveTripMap) AND the Trip Route widget
// (src/views/widgets/TripRouteWidget.mjs). Resolution order:
//   • Trip created from a saved route (draft.routeId): the route's full
//     waypoint polyline + geometry + stats load (routeFeature included).
//   • No associated route: the trip's own start → waypoints → destination
//     chosen at creation. Origin + destination mark immediately; name-only
//     intermediate stops (the draft stores them without coordinates) are
//     returned in `pendingNames` so callers can forward-geocode them in
//     the background and insert them before the destination as they
//     resolve (the map opener does this today).
// Returns { routeId, routeName, routeFeature, transportMode, waypoints,
//           pendingNames } — waypoints only carry coordinate stops.
//
// RT-2: the route algorithm profile follows the trip's own activity when no
// saved route (or a saved route with no recorded transportMode) is present.
// Before this, a cycling/riding trip with no associated route always came
// back as 'walk' — the Trip Route widget advertised 🚶 Foot-hiking and the
// MAP button seeded the routing panel on the foot profile, so a re-route
// would be priced at walking pace. Both the saved-route ids
// (hiking/walking/running/cycling) and the designer ids (walk/hike/cycle / run)
// resolve through the shared RouteUiHelpers mapping (RT-2 alias entries).
function atTransportForActivity(act) {
  var key = (act == null) ? '' : String(act).toLowerCase();
  try {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && typeof RH.transportForActivity === 'function') {
      var mapped = RH.transportForActivity(key);
      if (mapped) return mapped;
    }
  } catch (_) { /* fall through to the local table */ }
  // Local mirror of RouteUiHelpers.ACTIVITY_TRANSPORT (kept minimal so a
  // partial bootstrap still resolves the profile rather than walking).
  return AT_ACTIVITY_TRANSPORT[key] || 'walk';
}

function globalGetActiveTripRoute() {
  var draft = {};
  try { draft = atReadRawTripDraft() || {}; } catch (_) { /* best-effort */ }
  // The resolution rule (inline geometry → saved route → trip itinerary) is
  // owned by RouteUiHelpers.resolveActiveRoute (js/route-ui-helpers.mjs,
  // loaded before this view by index-shell.html) so the MAP button, the Trip
  // Route widget and the AT Route Map inspector can never disagree about
  // which route the trip is on. `coordsOnly` + `synthesize` reproduce this
  // surface's contract (coordinate stops + a name-only geocode queue).
  try {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && typeof RH.resolveActiveRoute === 'function') {
      var resolved = RH.resolveActiveRoute(draft, { synthesize: true, coordsOnly: true });
      return {
        routeId: resolved.routeId, routeName: resolved.routeName,
        routeFeature: resolved.routeFeature, transportMode: resolved.transportMode,
        waypoints: resolved.waypoints, pendingNames: resolved.pendingNames
      };
    }
  } catch (_) { /* best-effort — fall through to the pre-boot shape */ }
  // Pre-boot / bridge-less fallback: the trip's own activity profile, no route
  // geometry (the shared bridge is always present in the built app).
  return { routeId: null, routeName: '', routeFeature: null,
    transportMode: atTransportForActivity(draft && draft.activity),
    waypoints: [], pendingNames: [] };
}

// The trip's stops with positional ROUTE ROLES (⛳ first / 🏁 last / 📍 middle)
// and any resolved name-only stops spliced in just BEFORE the destination, so
// route order and the endpoint markers stay correct. The caller knows this IS
// a route; a map viewer cannot derive that from the points alone (a list of
// favourite places is not an origin → destination chain).
function _atTripRouteWaypoints(waypoints, resolvedStops) {
  var out = [];
  var list = Array.isArray(waypoints) ? waypoints : [];
  for (var i = 0; i < list.length; i++) {
    var wp = list[i];
    if (!wp) continue;
    out.push(Object.assign({}, wp, {
      type: i === 0 ? 'origin' : (i === list.length - 1 ? 'dest' : 'waypt')
    }));
  }
  var extra = Array.isArray(resolvedStops) ? resolvedStops : [];
  for (var e = 0; e < extra.length; e++) {
    if (!extra[e]) continue;
    var stop = Object.assign({}, extra[e], { type: 'waypt' });
    if (out.length > 1) out.splice(out.length - 1, 0, stop);
    else out.push(stop);
  }
  return out;
}

// Mount the trip's route on the canonical map as a VIEWER (read-only). One
// place owns the props so the opener below stays a sequencing decision.
function _mountActiveTripRouteViewer(data, resolvedStops) {
  if (typeof window === 'undefined' || !data) return;
  if (!window.globalRightInspector
      || typeof window.globalRightInspector.mountPanel !== 'function') {
    // No inspector — degrade to the generic panel routing.
    if (typeof window.globalShowPanel === 'function') { try { window.globalShowPanel('map'); } catch (_) {} }
    return;
  }
  var props = {
    waypoints: _atTripRouteWaypoints(data.waypoints, resolvedStops),
    // VIEW-ONLY (user request): on trail the map is something to READ — where
    // the route goes, what is next, what the profile looks like. An editable
    // canvas invites accidental route edits mid-trip, and the trip's own route
    // record is not a draft. readOnly gives the viewer the whole reading half
    // (basemap picker, ⋮ export / take-offline / plan-a-trip, the Stops list
    // and Details & Elevation) and none of the editing surface.
    readOnly: true,
    transportMode: data.transportMode,
    routeFeature: data.routeFeature
  };
  if (data.routeId) { props.routeId = data.routeId; props.routeName = data.routeName; }
  try {
    window.globalRightInspector.mountPanel('map', props, { push: true, fullscreen: true });
  } catch (_) { /* best-effort */ }
}

// How long the MAP button waits for the geocoder before opening the viewer
// with the stops it already has (ms).
var AT_MAP_RESOLVE_WAIT_MS = 4000;

// Global opener for the Active Trip's Route Map — backs the MAP sidebar
// button (user request). Opens the trip's route on the canonical map in
// VIEW-ONLY mode (see _mountActiveTripRouteViewer for why). Route assembly is
// shared with the Trip Route widget via globalGetActiveTripRoute above.
//
// A read-only panel takes its waypoints at MOUNT time (MapPanel.insertWaypoint
// is a documented no-op in a viewer), so the trip's coordinate-less stops are
// geocoded FIRST and merged into the list the panel is handed — resolved ones
// ride just before the destination, exactly where the editable path used to
// insert them. Whichever settles first wins: a slow or failed geocode must
// never leave the MAP button dead.
// Designer edit opener for the Trip Route widget's empty-state CTA — keeps
// the __tdEditActivePending flag + mode flip inside this module so the
// widget never writes shell globals itself (window-namespace gate). Same
// flow as the canvas-head ← Trip Designer badge, minus the custom toast
// (the badge's live-trip lock lives in atWireCanvasHead).
function globalOpenTripDesignerEdit() {
  if (typeof window === 'undefined') return;
  try { window.__tdEditActivePending = true; } catch (_) { /* non-fatal */ }
  try {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
    }
  } catch (_) { /* best-effort */ }
}

function globalOpenActiveTripMap() {
  if (typeof window === 'undefined') return;
  var data = globalGetActiveTripRoute();
  var pending = Array.isArray(data.pendingNames) ? data.pendingNames : [];
  if (!pending.length) { _mountActiveTripRouteViewer(data, []); return; }

  var resolved = [];
  var opened = false;
  var openOnce = function () {
    if (opened) return;
    opened = true;
    _mountActiveTripRouteViewer(data, resolved);
  };
  var timer = null;
  if (typeof setTimeout === 'function') timer = setTimeout(openOnce, AT_MAP_RESOLVE_WAIT_MS);
  Promise.all(pending.map(function (n) { return _resolveTripStopName(n); }))
    .then(function (list) {
      for (var i = 0; i < list.length; i++) { if (list[i]) resolved.push(list[i]); }
      if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
      openOnce();
    })
    .catch(function () {
      if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
      openOnce();
    });
}


// ─── Window-attach + bi-directional R5 binding (preserved) ──────────────────

if (typeof window !== 'undefined') {
  // Template constants + draft key — exposed for tests via vm.runInContext.
  window.AT_HERO_TEMPLATE = AT_HERO_TEMPLATE;
  window.AT_HEADER_TEMPLATE = ''; // Legacy — hero replaces the old card header

  window.AT_CANVAS_TEMPLATE = AT_CANVAS_TEMPLATE;
  window.AT_FILTERS_BAR_TEMPLATE = AT_FILTERS_BAR_TEMPLATE;
  window.AT_DRAFT_KEY = AT_DRAFT_KEY;
  window.AT_INSPECTOR_TEMPLATE = AT_INSPECTOR_TEMPLATE;
  window.AT_SECONDARY_GRID_TEMPLATE = AT_SECONDARY_GRID_TEMPLATE;
  window.AT_JOURNAL_KEY = AT_JOURNAL_KEY;
  if (window.__tdDesignerDraftKey) {
    if (window.__tdDesignerDraftKey !== AT_DRAFT_KEY) {
      if (window.console && window.console.warn) {
        window.console.warn('[ActiveTripView] Draft key drift detected: TripDesigner="' + window.__tdDesignerDraftKey + '", ActiveTrip="' + AT_DRAFT_KEY + '". Adopting TripDesigner\'s value.');
      }
      AT_DRAFT_KEY = window.__tdDesignerDraftKey;
    }
    window.AT_DRAFT_KEY = AT_DRAFT_KEY;
  } else {
    if (window.console && window.console.warn) {
      window.console.warn('[ActiveTripView] TripDesigner did not pin __tdDesignerDraftKey before our init. Local fallback to AT_DRAFT_KEY="' + AT_DRAFT_KEY + '" may drift silently — load TripDesignerView first.');
    }
  }
  // D17 (audit PR-SEP-11): this file USED to assign `window.globalShowPanel`
  // to its own local copy of that function. Because index-shell.html includes
  // InspectorSlot.mjs at :1562 and this file at :1918, that assignment ran LAST
  // and silently replaced the shell's implementation for the rest of the
  // session — and the two are not interchangeable:
  //
  //   * the AT copy had no WidgetRegistry FullWidget bridge, so ids only the
  //     bridge can open (`pitch`, `journal` — which the rail dispatches through
  //     globalShowPanel at RailMounts.mjs:399) could not resolve; and
  //   * when an id matched nothing it substituted the FIRST inline panel it
  //     could find (`if (!panelEls[panelName] && keys.length > 0)
  //     panelName = keys[0]`), so a miss opened an UNRELATED panel instead of
  //     reporting a miss.
  //
  // So the AT routing now lives as an explicit branch inside the shell's single
  // `globalShowPanel`, and this file only EXPORTS its router for that branch to
  // call. Both halves of the defect were silent: nothing warned, and the rail
  // highlight still moved, so the click looked like it had done something.
  //
  // The router is registered explicitly rather than relied on as an implicit
  // top-level global, and it is an owner + removal target in
  // scripts/window-namespace-repo-baseline.json like every other global here.
  window.atRoutePanelToSideInspector = atRoutePanelToSideInspector;
  window.globalOpenActiveTripMap = globalOpenActiveTripMap;
  // Shared trip-route assembler (map opener + Trip Route widget).
  window.globalGetActiveTripRoute = globalGetActiveTripRoute;
  // Designer edit opener for the Trip Route widget empty-state CTA.
  window.globalOpenTripDesignerEdit = globalOpenTripDesignerEdit;
  window.atWeatherStepSatisfied = atWeatherStepSatisfied;
  window.globalConfirmWeather = globalConfirmWeather;
  window.globalFinishPacking = globalFinishPacking;
  // The PLAN's own confirmation — the Hydration & Nutrition panel's Meals CTA
  // calls this instead of the pack's confirm (meals-only, see the function).
  window.globalConfirmMeals = globalConfirmMeals;
  window.globalDeployMission = globalDeployMission;
  window.globalFinishMission = globalFinishMission;
  window.globalDiscardActiveTrip = globalDiscardActiveTrip;
  window.globalArchiveTrip = globalArchiveTrip;
  window.globalPrimaryAction = globalPrimaryAction;
  window.globalOpenBriefing = globalOpenBriefing;
  window.globalOpenBriefingDetail = globalOpenBriefingDetail;
  window.globalReopenMission = globalReopenMission;
  window.atClearActiveTripState = atClearActiveTripState;
  window.atArchiveCompletedTrip = atArchiveCompletedTrip;
  window.AT_ACTIVE_TRIP_KEYS = AT_ACTIVE_TRIP_KEYS;
  // Published for the surfaces that show an ARCHIVED trip (the journal summary
  // in Inspector/History) — user request: a finished trip's journal must be
  // editable, not only appendable. This is the ONLY write-back into history:
  // it replaces the entry in both history stores in place, keyed by the record's
  // own `timestamp`, and returns how many stores it reached so the caller can
  // refuse to report a save that landed nowhere. Publishing it here keeps the
  // write in the module that owns the archive rather than teaching the journal
  // widget a second history format.
  window.atUpdateArchivedTrip = atUpdateArchivedTrip;
  window.globalUpdateTripUI = globalUpdateTripUI;
  window.globalMountActiveTripView = globalMountActiveTripView;
  window.globalUnmountActiveTripView = globalUnmountActiveTripView;
  window.globalActiveTripOnModeChange = globalActiveTripOnModeChange;
  window.atHydrateHeaderFromDraft = atHydrateHeaderFromDraft;
  window.atHydrateOverview = atHydrateOverview;
  window.atHydrateHeroWeather = atHydrateHeroWeather;
  window.atWxService = atWxService;
  window.atRehydrateWeatherHeroes = atRehydrateWeatherHeroes;
  window.atWxKeyStatusUnknown = atWxKeyStatusUnknown;
  window.atInit = atInit;
  window.atFormatDate = atFormatDate;
  window.atFormatLocation = atFormatLocation;
  window.atHeroStartParts = atHeroStartParts;
  window.atHydrateBriefingCards = atHydrateBriefingCards;
  window.atHydrateBriefingNotes = atHydrateBriefingNotes;
  window.atRenderBriefingNotesInto = atRenderBriefingNotesInto;
  window.atHydrateHeroStat = atHydrateHeroStat;
  // Hero distance chip label (whole km) — the dashboard hero's mirror of the
  // same badge reads it through window.*, so both state one number the same way.
  window.atHeroDistanceLabel = atHeroDistanceLabel;
  // Trip weather envelope chip helper — exported for tests.
  window.atTripEnvelopeChipText = atTripEnvelopeChipText;
  // Current-location band (user request) — exported for tests: the canonical
  // check-in pointer + its hero hydration.
  window.atCurrentLocation = atCurrentLocation;
  window.atResolveRouteWaypoints = atResolveRouteWaypoints;
  window.atHydrateCurrentLoc = atHydrateCurrentLoc;
  window.atFooterReviewPending = atFooterReviewPending;
  // The live-footer weather window (pure seam + its copy), exported so the
  // suite can drive it with a fixture instead of the live weather service.
  window.atLiveWeatherWindowFrom = atLiveWeatherWindowFrom;
  window.atLiveWeatherWindow = atLiveWeatherWindow;
  window.atLiveWeatherHintText = atLiveWeatherHintText;
  window.atSyncCurrentLocChip = atSyncCurrentLocChip;
  window.globalScrollToCheckIn = globalScrollToCheckIn;
  window.atSyncChipPairs = atSyncChipPairs;
  window.atHydrateHeroGearPacked = atHydrateHeroGearPacked;
  window.atHydrateHeroHydration = atHydrateHeroHydration;
  window.atHydrateHeroSos = atHydrateHeroSos;
  window.atWireHeroSosChip = atWireHeroSosChip;
  window.atWireCanvasHead = atWireCanvasHead;
  window.atSyncCanvasHeadLock = atSyncCanvasHeadLock;
  window.atWireOverviewToggles = atWireOverviewToggles;
  window.atWireSideCardCollapse = atWireSideCardCollapse;
  window.atWireHeaderMore = atWireHeaderMore;
  window.AT_OV_COLLAPSE_KEY = AT_OV_COLLAPSE_KEY;
  window.globalArrangeActiveTripWidgets = globalArrangeActiveTripWidgets;
  window.atApplyStepWidgetLayout = atApplyStepWidgetLayout;
  window.atStepFocusSlots = atStepFocusSlots;
  window.atAllMovableSlots = atAllMovableSlots;
  window.atUpdateCanvasTools = atUpdateCanvasTools;
  window.atSyncSectionEmptyStates = atSyncSectionEmptyStates;
  window.atParseHM = atParseHM;
  window.atFormatSunHM = atFormatSunHM;
  // P4.4 — exports for advisory/trends/pitches hydrators.
  window.atDeriveAdvisories = atDeriveAdvisories;
  // Weather-only advisory seam (insights-off path) — exported for tests.
  window.atDeriveWeatherOnlyAdvisories = atDeriveWeatherOnlyAdvisories;
  // Hero BPW chip (mockup v2) — exported for tests.
  window.atHydrateHeroBpw = atHydrateHeroBpw;
  window.atHydrateHeroTools = atHydrateHeroTools;
  window.atGearPackedRatio = atGearPackedRatio;
  // ⋯ menu → calendar (js/trip-calendar.mjs owns the event shape) — exported
  // for tests.
  window.atAddTripToCalendar = atAddTripToCalendar;

  // Build a rich export report for the PDF/download path. The raw draft
  // alone is thin — this enriches it with computed score + sub-scores,
  // weather, hazards, confirm/timeline state, journal, and live gear
  // used/unused state so the exported PDF reflects what the user actually
  // sees in the active trip view.
  window.atBuildExportReport = function () {
    var draft = atReadTripDraft() || atReadRawTripDraft() || {};
    var report = JSON.parse(JSON.stringify(draft));
    try {
      var scoreResult = atComputeTripScore(draft);
      report.score = typeof scoreResult.score === 'number' ? Math.round(scoreResult.score) : null;
      report.deductions = Array.isArray(scoreResult.deductions) ? scoreResult.deductions.slice(0, 12) : [];
      report.pitchBlend = scoreResult.pitchBlend || null;
    } catch (_) {}
    try {
      var ws = atWxService();
      if (ws && typeof ws.getWeatherData === 'function') {
        var _rOrigin = draft.origin || '';
        var _rWx = ws.getWeatherData(_rOrigin || '', false, draft.forecastSource || 'live');
        // Verify payload covers the trip's origin.
        if (_rWx && !_atWeatherCoversOrigin(_rWx, _rOrigin)) _rWx = null;
        report.weather = _rWx;
      }
    } catch (_) {}
    try { report.advisories = atDeriveAdvisories(draft); } catch (_) {}
    try {
      var cs = atLoadConfirmState();
      if (cs) {
        report.confirmState = cs;
        if (cs.confirmedAt) report.confirmedAt = cs.confirmedAt;
        if (cs.deployedAt) report.deployedAt = cs.deployedAt;
        if (cs.completedAt) report.completedAt = cs.completedAt;
      }
    } catch (_) {}
    // C7: the report's journal is the FULL structured journal, not just the
    // quick-notes list. This report is the plain-report fallback — the branch
    // that runs when the composed trip-pack bridge is missing — and it used to
    // carry only the Latest Note entries, so a multi-day trip exported a PDF
    // with none of its day moments, ratings or reflections. The payload is the
    // ONE the composed pack itself builds (`_jfJournalPdfPayload`, exposed as a
    // bridge by the journal widget), so the fallback pages and the composed
    // pages can never disagree about the journal. The quick notes are the
    // user's own words and ride along under their own key, never dropped.
    try {
      var _jState = null;
      if (typeof window !== 'undefined' && window.JournalService &&
          typeof window.JournalService.readJournalState === 'function') {
        _jState = window.JournalService.readJournalState();
      } else if (typeof window !== 'undefined' && window.localStorage) {
        var _jRaw = window.localStorage.getItem(AT_JOURNAL_KEY);
        if (_jRaw) _jState = JSON.parse(_jRaw);
      }
      if (_jState && typeof _jState === 'object' && !Array.isArray(_jState) &&
          typeof window._jfJournalPdfPayload === 'function') {
        var _jPayload = window._jfJournalPdfPayload(_jState, draft);
        if (_jPayload && typeof _jPayload === 'object') {
          _jPayload.quickNotes = atReadJournalNotes();
          report.journal = _jPayload;
        } else {
          report.journal = atReadJournalNotes();
        }
      } else {
        report.journal = atReadJournalNotes();
      }
    } catch (_) {
      try { report.journal = atReadJournalNotes(); } catch (_) {}
    }
    try {
      if (window.appDataStore && typeof window.appDataStore.getGearList === 'function') {
        var rawGear = window.appDataStore.getGearList();
        if (Array.isArray(rawGear)) {
          var usedState = {};
          try {
            var usRaw = window.localStorage.getItem('td_gear_used_state');
            if (usRaw) usedState = JSON.parse(usRaw);
          } catch (_) {}
          report.gear = rawGear.map(function (it) {
            var uid = String(it.id || it.itemId || it.name || '');
            // `false` is a DECISION (carried, not used) and it is the only one
            // that matters to this report — the truthiness test turned it into
            // `null`, i.e. "never classified", so the exported report lost
            // every dead-weight flag the user had set.
            var st = null;
            if (uid && Object.prototype.hasOwnProperty.call(usedState, uid)) st = usedState[uid];
            return Object.assign({}, it, { usedState: st });
          });
        }
      }
    } catch (_) {}
    // Pitch snapshot for the composed PDF.
    try {
      var pitchSnap = null;
      if (draft && draft.pitch && typeof draft.pitch === 'object') {
        pitchSnap = draft.pitch;
      } else if (typeof window !== 'undefined' && window.Storage && window.Storage.mission && typeof window.Storage.mission.getPitchSnapshot === 'function') {
        pitchSnap = window.Storage.mission.getPitchSnapshot();
      }
      // Gate the pitch snapshot on the guide actually being OPENED during
      // this trip (same td_pitch_guide_shown flag the archive consumes): a
      // trip that never showed the Pitch Guide exports no pitch block
      // (user report: the PDF always included one). The draft clone may
      // carry a pitch object already — drop it when the guide was never
      // shown so a stale/borrowed snapshot can't leak into the export.
      if (pitchSnap && atPitchGuideShown()) report.pitch = pitchSnap;
      else delete report.pitch;
    } catch (_) {}
    try {
      var routeWps = null;
      if (draft && draft.route && Array.isArray(draft.route.waypoints) && draft.route.waypoints.length) {
        routeWps = draft.route.waypoints;
      } else if (draft && draft.routeId && Array.isArray(draft.waypoints) && draft.waypoints.length) {
        routeWps = draft.waypoints;
      }
      if (routeWps) report.waypoints = routeWps;
    } catch (_) {}
    return report;
  };

  // Helper: access to tdTripConfirmState for button binding
  // AT uses tdTripConfirmState for the pre-deploy button logic
  // The hero mockup button (deploy-mission-btn) calls globalPrimaryAction()
  // so we keep that mapping.
  window.globalPrimaryAction = globalPrimaryAction;

  // Add audit/testing hooks for mockup → AT alignment
  // This allows the template’s mockup testing to run against the real AT.
  window.globalPrimaryAction = globalPrimaryAction;
  window.globalOpenBriefing = globalOpenBriefing;
  window.globalOpenBriefingDetail = globalOpenBriefingDetail;
  window.globalReopenMission = globalReopenMission;
  window.atDerivePitches = atDerivePitches;
  window.atSetBind = atSetBind;
  window.atReadTripDraft = atReadTripDraft;
  window.atReadRawTripDraft = atReadRawTripDraft;
  window.atResolveTripSummaryDraft = atResolveTripSummaryDraft;
  window.atDeriveTripState = atDeriveTripState;
  // The shell's ONE finished-trip predicate (user report: the Hydration &
  // Nutrition rail tab still showed after the trip ended). RailMounts.mjs and
  // GearPackWidget both ask `window.atTripIsFinished()` — and nothing ever
  // PUBLISHED it, so the shell fell through to the pack bridge, which is gone
  // once the summary teardown unmounts the pack: every finished-trip hide rule
  // read "not finished". `atDeriveTripState()` is the canonical state machine,
  // so this is the same answer the view uses on its own surfaces.
  window.atTripIsFinished = atTripIsFinished;
  window.atDeriveTripOverdue = atDeriveTripOverdue;
  window.atTripWindowEndInfo = atTripWindowEndInfo;
  window.atFormatOverdueLabel = atFormatOverdueLabel;
  window.atLoadConfirmState = atLoadConfirmState;
  // Deploy-stamp parsing (epoch ms + legacy en-GB day-first) — exported as
  // THE seam for every surface outside this view that reads a deploy stamp,
  // so none of them re-parses the legacy "DD/MM/YYYY HH:MM" shape with raw
  // Date.parse, which reads it US-style (user report: the Trip Dialer
  // companion card showed "On trail 2136h 0m" — "07/10/2026" read as July 10
  // instead of 7 October — while the hero timer beside it, which parses
  // through this function, read the truth).
  window.atParseDeployStamp = atParseDeployStamp;
  window.atLoadTrailLaunched = atLoadTrailLaunched;
  window.atSetTrailLaunched = atSetTrailLaunched;
  window.atResolveActiveStep = atResolveActiveStep;
  window.atStepOrderKeys = atStepOrderKeys;
  window.atIsStepBackLocked = atIsStepBackLocked;
  window.atOpenLockedStepModal = atOpenLockedStepModal;
  // NEXT/confirm deploy button — hydrate + wire are exported so tests can
  // drive the state machine (REVIEW N WARNINGS → CONTINUE → START TRIP).
  window.atHydrateDeployBtn = atHydrateDeployBtn;
  window.atHydrateHeroTimer = atHydrateHeroTimer;
  window.atFormatHeroTimer = atFormatHeroTimer;
  window.atHydrateStepper = atHydrateStepper;
  window.atWireStepper = atWireStepper;
  window.atWireDeployBtn = atWireDeployBtn;
  window.atWireScoreRing = atWireScoreRing;
  window.atWireFooterWarnBtn = atWireFooterWarnBtn;
  window.atWireFooterHydrationBtn = atWireFooterHydrationBtn;
  window.atWirePredepChecksChip = atWirePredepChecksChip;
  window.atPredepChecksSetOpen = atPredepChecksSetOpen;
  window.atPredepChecksPrefOpen = atPredepChecksPrefOpen;
  window.atHydrateWrapHub = atHydrateWrapHub;
  window.atWireWrapHub = atWireWrapHub;
  // The wrap hub's Share & Export dialog: the card's ONE door to PDF / GPX /
  // Recorded Track / Social Card. Exposed so the surface is drivable in tests
  // (and so a future entry point opens the SAME list instead of a copy).
  window.atOpenWrapExportDialog = atOpenWrapExportDialog;
  // Finished-trip "Trip Details" opener (user request): the wrap-up View
  // Full Summary CTA + the Active Trip panel's Open Trip Summary shortcut.
  window.atOpenWrapSummaryDetails = atOpenWrapSummaryDetails;
  window.atReadLatestArchivedTrip = atReadLatestArchivedTrip;
  // Pitch-guide-shown marker (PDF pitch-page gating): exposed so the pitch
  // surfaces (PitchFullWidget / PitchGuidePanel) mark the trip on mount.
  window.atMarkPitchGuideShown = atMarkPitchGuideShown;
  window.atPitchGuideShown = atPitchGuideShown;
  window.atClearPitchGuideShown = atClearPitchGuideShown;
  // Stale-trip warnings (user request): deprecated pre-deploy + overdue active.
  window.atPreDeployDeprecated = atPreDeployDeprecated;
  window.atActiveTripOverdue = atActiveTripOverdue;
  window.atUpdateDeprecatedBanner = atUpdateDeprecatedBanner;
  window.atWireDeprecatedBanner = atWireDeprecatedBanner;
  // Closet-drift toasts — exposed for tests + the AT mount hook.
  window.atRunClosetDriftCheck = atRunClosetDriftCheck;
  window.atComputeWeatherScore = atComputeWeatherScore;
  // The trip's SHAPE, as ONE answer: does this trip CAMP? `ScoreFullWidget` needs
  // it to decide whether a campsite/pitch score describes anything this trip
  // does, and a length test in that file would be a second answer to a question
  // the designer answers in a non-obvious way — an overnight plan is stored as a
  // FRACTIONAL `durationDays` (the distance to the next sunrise), so "longer than
  // a day?" is false for exactly the trips that camp. Published rather than
  // re-derived, for the same reason `atComputeWeatherScore` is.
  //
  // It is `_atIsOvernightTrip` and NOT `atIsOvernightPlan` beside it: the latter
  // answers a narrower question (is this an overnight *PLAN*, i.e. the fractional
  // sunrise shape) and returns false for a plain 3-day trip, which camps every
  // night. Two predicates with one name-ish and different meanings is the trap
  // this seam exists to close, so the shape predicate is the one published.
  window.atIsOvernightTrip = _atIsOvernightTrip;
  window.atComputeTripScore = atComputeTripScore;
  // Severity band / colour / verdict — shared by the hero ring and every
  // other score surface (Trip Dialer dial) so one score never reads two ways.
  window.atTripScoreBand = atTripScoreBand;
  window.atTripScoreColor = atTripScoreColor;
  window.atTripScoreVerdict = atTripScoreVerdict;
  window.atComputeRoutePenalty = atComputeRoutePenalty;
  // The trip-day divisor the penalty uses. Published so a surface that
  // PRINTS the rate (ScoreFullWidget's "your route averages … km/day") uses
  // the same arithmetic instead of re-deriving it from the raw fractional
  // `durationDays` — a private copy of that rule is how the score and its own
  // reason line came to print 100.0 km/day for a 10 km day walk.
  window.atRoutePacingDays = atRoutePacingDays;
  window.atComputeSafetyPenalty = atComputeSafetyPenalty;
  window.atComputeHydrationPenalty = atComputeHydrationPenalty;
  window.atComputeSeasonPenalty = atComputeSeasonPenalty;
  window.atAggregateWeather = atAggregateWeather;
  window.atWarmestWeatherTemp = atWarmestWeatherTemp;
  window.atTripWindowDays = atTripWindowDays;
  window.atTripRangeLabel = atTripRangeLabel;
  window.atColdPenalty = atColdPenalty;
  window.atHeatPenalty = atHeatPenalty;
  window.atDeployWarningReasons = atDeployWarningReasons;
  window.atHasRedHazards = atHasRedHazards;
  // Published so a test (and any surface reasoning about a stale
  // acknowledgement) can ask what the CURRENT window is asking the user to
  // acknowledge, rather than inferring it from the rendered rows.
  window.atHazardFingerprint = atHazardFingerprint;
  window.atHazardsNeedAcknowledgement = atHazardsNeedAcknowledgement;
  // The two readiness questions the Trip Dialer had been re-deriving badly
  // (user report: the dialer read 100% Ready / "no blockers" while the user
  // still had weather warnings to review and an unconfirmed gear pack).
  // Exposed here so the dialer READS the canonical rules instead of
  // approximating them — the same pattern as atHasRedHazards above.
  window.atWeatherStepSatisfied = atWeatherStepSatisfied;
  window.atGearPackPending = atGearPackPending;
  window.atReviewHazards = atReviewHazards;
  window.atGetDraftMonth = atGetDraftMonth;
  window.atComputeLunarPhase = atComputeLunarPhase;
  // The local tdParseFeel helper was consolidated into the canonical feel
  // parser (active-trip/calculations.mjs → window.parseFeel). The old
  // window.tdParseFeel export referenced a deleted function and crashed
  // module load — no source surface reads tdParseFeel anymore, so the
  // stale export is dropped rather than revived.
  window.AT_LUNAR_PHASE_NAMES = AT_LUNAR_PHASE_NAMES;
  // P4.5 — journal persistence + sticky CTA helpers.
  window.AT_JOURNAL_KEY = AT_JOURNAL_KEY;
  window.atReadJournalNotes = atReadJournalNotes;
  window.atWriteJournalNotes = atWriteJournalNotes;
  window.atFormatJournalTime = atFormatJournalTime;
  window.atRenderLatestNote = atRenderLatestNote;
  // window.atHydrateInspectorPanels removed — hydration moved to *FullWidget mount functions.
  // AT-35: Toast + quick-add exposure
  window.globalQuickAddNote = globalQuickAddNote;
  window.atIsPluginEnabled = atIsPluginEnabled;
  window.atSlotPluginHidden = atSlotPluginHidden;
  window.atWeatherWarningCounts = atWeatherWarningCounts;
  window.atWeatherWarningTitles = atWeatherWarningTitles;
  window.atWeatherStepSatisfied = atWeatherStepSatisfied;
  // Shared finish-trip preview (user request): one confirmation for every
  // surface that ends a trip. atShowFinishPreview opens the full trip-summary
  // modal; atCompleteActiveTrip is the dashboard dialer's finish seam.
  window.atShowFinishPreview = atShowFinishPreview;
  window.atCompleteActiveTrip = atCompleteActiveTrip;
  window.atDefaultFinishMission = atDefaultFinishMission;
  // Single archive-entry builder (compose without persisting) — exported for
  // tests asserting the finish preview equals the archived summary.
  window.atComposeArchiveEntry = atComposeArchiveEntry;
  window.atComposeFinishEntry = atComposeFinishEntry;
  atInit();
}
