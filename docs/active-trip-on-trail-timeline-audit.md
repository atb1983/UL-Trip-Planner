# Active Trip On-Trail Timeline — Audit & Proposal

**Status:** Design audit / proposal (no implementation in this doc)  
**Scope:** Trip Designer, Trip Dialer, Trip Route widget, Weather Timeline, Hydration & Nutrition, Active Trip on-trail surfaces  
**Goal:** Evaluate whether a unified "trip progress timeline" is useful and define widget responsibilities so timeline, route, pacing, check-ins, resupply, meals/hydration, breaks, and ETA/sunset can work together without duplicating ownership.

---

## 1. Executive summary

Today the app has strong but **fragmented** on-trail surfaces:

- **Trip Route widget** (`src/views/widgets/TripRouteWidget.mjs`) is the closest thing to a live route-progress surface: it shows the trip route, waypoint pills, current waypoint, check-in action, resupply-stop tagging, break logging, and real pace feedback (`WaypointCheckins.paceSummary` / pace-related copy).
- **Weather Timeline widget** (`src/views/widgets/WeatherTimelineWidget.mjs`) is a **weather/event timeline** (hourly conditions, hazards, depart/camp/return windows, sun-related planning cues), not a trip-progress timeline.
- **Trip Dialer** (`src/views/widgets/TripDialerWidget.mjs`, companion/facts modules) is an **adaptive readiness/suggestion** surface across idle/prep/active/wrap states; it nudges actions but does not own route chronology.
- **Hydration & Nutrition** surfaces track intake/planning/logging, but they are not currently presented as events on a single trip chronology.
- **Active Trip view** (`src/views/ActiveTripView.mjs`) orchestrates state, deploy/start, stepper/layout, widgets, and progress semantics; it is the natural owner of trip lifecycle and cross-surface coordination.

**Recommendation:** Yes, a unified on-trail timeline is a good idea — but it should be a **projection/composition surface**, not a new source of truth. The timeline should read canonical events/state from existing owners (route/check-ins/breaks, intake logs, weather/sun windows, trip draft/schedule) and present them chronologically with ETAs and context. The **Timeline plugin/widget** (or a dedicated "Trail Timeline" card/panel) is a good place to show it (especially in sidebar/inspector), while **Trip Route** remains the operational route/check-in control and **Trip Dialer** remains the proactive suggestion engine.

---

## 2. Current responsibilities (as implemented)

### 2.1 Trip Designer
**Primary role:** planning and authoring the trip draft/route before deployment.

**Responsibilities (observed):**
- Owns/produces the trip draft, route association, waypoints, schedule inputs, and planning-time decisions (`src/views/TripDesignerView*`, `js/views/trip-designer/*`, route helpers like `RouteUiHelpers.buildTripRoute`).
- Provides route/distance/elevation context used by downstream surfaces.
- Hands off to Active Trip/deploy flow; not responsible for live on-trail event logging.

**Should not own:** live check-ins, break state, actual pace from timestamps, or real-time progress chronology (those are runtime concerns).

### 2.2 Active Trip view (`src/views/ActiveTripView.mjs`)
**Primary role:** workspace/orchestrator for pre-deploy, active/on-trail, and wrap-up states.

**Responsibilities (observed):**
- Resolves trip state (`pre-deploy` / active / complete), stepper/layout, and step-specific visibility (`atResolveActiveStep`, `atApplyStepWidgetLayout`, `atSyncSummaryStepAsideCards`).
- Mounts/hydrates Active Trip widgets and route/trip data (`globalGetActiveTripRoute` seam used by route surfaces).
- Owns lifecycle transitions and confirmation/readiness semantics (deploy/start, review/ack flows, completion/wrap-up).
- Coordinates shared context (draft, weather, plugin gating) across cards.

**Should own (for timeline):** canonical trip lifecycle timestamps/state transitions exposed to readers (e.g. started/deployed time, active state, finish time), and a single place to derive "now" context for timeline consumers. It should **not** duplicate check-in/break/intake storage.

### 2.3 Trip Route widget (`src/views/widgets/TripRouteWidget.mjs`, `TripRouteFullWidget.mjs`)
**Primary role:** route visualization + on-trail route operations.

**Responsibilities (observed):**
- Renders current trip route (saved route or draft-derived start/destination/waypoints), stats, waypoint pills, and mini map via shared route/map helpers.
- Shows route progress using the **canonical waypoint check-in store** (`window.WaypointCheckins`, `td_wp_checkins`, route-scoped bucket): current waypoint, passed/completed state, check-in action.
- Supports **break logging** via the same on-trail store seam (`loadBreaks`/toggle/end break behavior in widget/store integration), separate from progress-moving check-ins.
- Supports **resupply-stop tagging** (`td_resupply_stops`, same route scope / waypoint id conventions) and reflects tags in UI.
- Displays pace feedback from real check-in data (`WaypointCheckins.paceSummary` / pace copy) when enough timestamped/located records exist; otherwise shows neutral guidance (not fabricated pace).
- Derives "you are here / heading to" and route-complete states from shared check-in pointer logic.

**Should continue to own:** route-specific operational controls (check in, tag/untag resupply stop, log break/resume on route context), and route-local visualization.  
**Should not own:** global trip chronology aggregation across weather, meals, hydration, and non-route events (it can feed it).

### 2.4 Weather Timeline widget (`src/views/widgets/WeatherTimelineWidget.mjs`, `WeatherTimelineFullWidget.mjs`)
**Primary role:** weather and conditions timeline for the trip window (hourly/periodic forecast, hazards, sun/trek windows).

**Responsibilities (observed):**
- Renders a 24h/multi-day **weather event timeline** (temperature/rain/wind/hazards, depart/camp/return planning markers) from weather data.
- Uses day-plan/weather helpers (`/js/trip-day-plan.mjs`, `WeatherHazards`/threshold logic patterns) to explain conditions and recommended windows.
- Useful for "sunset/rain/wind/heat" context, not for "where am I on the route" or "what did I log".

**Should continue to own:** weather/sun/hazard timing visualization and condition advisories.  
**Should not own:** trip progress events (check-ins, breaks, intake logs) except as contextual overlays if explicitly composed.

### 2.5 Trip Dialer (`src/views/widgets/TripDialerWidget.mjs`, `TripDialerFullWidget.mjs`, `js/widgets/trip-dialer-facts.mjs`, companion card)
**Primary role:** adaptive mission guide / readiness navigator and suggestion engine.

**Responsibilities (observed):**
- State-driven guidance across idle/prep/active/wrap (per widget contract/docs patterns).
- Plugin-gated and data-gated suggestions/actions; dismiss/restore behavior and advisor actions are centralized in `trip-dialer-facts.mjs` (shared owner to avoid surface drift).
- In active/on-trail context, provides prompts and shortcuts (e.g. review, log, adjust) but not the canonical progress record.

**Should continue to own:** proactive recommendations, readiness nudges, and 1-tap actions that call canonical seams.  
**Should not own:** timeline data model or pace/check-in persistence.

### 2.6 Hydration & Nutrition surfaces
**Primary role:** planning and logging consumables/intake.

**Responsibilities (observed, high-level):**
- Panels/widgets/services manage hydration/nutrition targets, plans, and logs (e.g. intake/journal seams such as `appendIntake`/`readIntake` in `js/services/JournalService.mjs`, meal-plan brief/helpers referenced by Trip Dialer facts).
- Can answer "how much logged / remaining / suggested", but not "where on route/time this happened" unless events are timestamped and exposed to timeline consumers.

**Should continue to own:** intake/meal state and logging APIs.  
**Timeline role:** consume timestamped intake events (or summarized checkpoints) for "log meal and hydration" entries.

### 2.7 Pace and waypoint state primitives
- **`js/pace-engine.mjs`**: gradient-adjusted walking pace math (Naismith/Tobler-style factors), segment/time helpers — **pure calculation**, no storage/UI.
- **`js/waypoint-checkins.mjs`**: canonical route-scoped check-in records, break records, resupply-stop tags, waypoint id derivation, pace summary bridge inputs/events (`td:waypoint-checkin`).
- **`js/route-ui-helpers.mjs`** and related route helpers: route assembly/stats/geometry semantics shared across surfaces.

These are the right foundations for timeline/progress derivation; a unified timeline should read them, not reimplement them.

---

## 3. Key questions

### 3.1 Auto-check-in origin when the user starts a trip?
**Recommendation: opt-in/default-on with clear semantics, not a silent hidden mutation.**

- **Why it helps:** establishes a concrete "Departed origin" anchor for elapsed time, pace, ETA, and "time since last progress/check-in" without forcing an extra tap at the exact start moment.
- **Risks:** users may press "Start trip" before physically departing, or start from a different point than planned; automatic check-in can create false progress.
- **Proposed behavior:**
  - On trip start/deploy-to-active transition, **offer** (or default) to record a departure/start event at the route origin/first waypoint with timestamp = trip start time (or now), clearly labeled ("Departed / Started at origin").
  - Allow undo/edit (or "not departed yet") so planning/start confirmation and physical departure can differ.
  - If no route/waypoints exist, record a trip-level start event only (no waypoint check-in fabrication).
- **Implementation note:** this must write through the canonical check-in/event seam (`WaypointCheckins` / Active Trip lifecycle state) so Trip Route, hero, and timeline agree.

### 3.2 How should pace be calculated? Is pace relevant?
**Pace is relevant, but must be labeled by confidence/source and never fabricated.**

- **Current direction (good):** use **real timestamped check-ins** (`WaypointCheckins.paceSummary`) for actual pace/progress deltas; use **`PaceEngine`** for planned/gradient-adjusted estimates (route profile/elevation-aware) rather than flat speed when geometry/elevation is available.
- **Recommended model:**
  - **Planned pace/ETA:** from route distance + elevation profile + activity/base pace (`PaceEngine`, route stats). Show as estimate ("Est.").
  - **Actual pace:** from >=2 valid check-in timestamps (and distance/leg context) — real measurement; show as "Actual / so far".
  - **Adjusted ETA:** blend remaining planned segment time with actual pace trend when confidence is sufficient; otherwise fall back to planned ETA and explain.
  - **Break-aware time:** distinguish moving time vs elapsed time; open breaks should pause/annotate moving-time assumptions and surface "on break since …".
- **When not relevant:** very short trips, no route/waypoints, or insufficient check-ins — show schedule/ETA from plan only, not a misleading pace number.
- **Sunset/constraints:** ETA should be shown alongside daylight/sunset (from Weather Timeline/sun data) so "speed up / adjust plan" suggestions are grounded.

### 3.3 Do we need a unified timeline surface?
**Yes.** A single chronological view answers "what has happened, what's next, and am I on track?" better than jumping between route, weather, meals, and dialer suggestions.

**Value:** reduces cognitive load on trail, makes dependencies visible (depart → next waypoint/resupply → meal/hydration → breaks → ETA vs sunset), and creates a natural home for pace/ETA context.

**Constraint:** it must be a **read model/view**, not a second data owner.

---

## 4. Proposed unified "Trail Timeline" (concept)

A chronological feed for the active (and optionally pre-deploy preview) trip, composed from canonical sources:

| Time / Event | Source of truth | Example content |
|---|---|---|
| Planned departure | Trip draft/schedule (`startDate/time`, route origin) | "Depart Origin A at 12:00" |
| Trip started / actual departure | Active Trip lifecycle + (optional) origin check-in | "Started 12:07 (7 min late)" |
| Leg to next waypoint/resupply | Route geometry/stats + resupply tags | "Resupply/Waypoint B · 10 km · Est. arrival 14:40" |
| Pace snapshot | `WaypointCheckins` pace summary + `PaceEngine` plan | "Pace 4.6 km/h (actual) vs 4.2 km/h (plan)" |
| Check-in | `td_wp_checkins` | "Arrived Waypoint B 14:32" |
| Meal / hydration log | Intake/journal services | "Logged meal / 500 ml water" |
| Break start/end | Break records in waypoint/check-in store seam | "Break 15 min (14:35–14:50)" |
| In-progress to destination | Route remaining + pace/ETA calc | "To destination: 6 km · ETA 16:20" |
| Environmental constraint | Weather/sun timeline data | "Sunset 19:42 · buffer 3h 22m" |
| Completion / return | Active Trip completion state | "Returned/finished 18:10" |

**UX notes:**
- Show **past (actual)**, **now**, and **upcoming (estimated)** with clear visual distinction.
- Keep actions contextual (e.g. "Check in", "Log water/meal", "Start/end break") but execute via canonical owners; timeline can host buttons only as delegated actions.
- Prefer sidebar/inspector placement for continuous visibility without overwhelming the main active-trip canvas; allow expansion to full panel for detail.

---

## 5. Responsibility split (recommended)

| Surface | Owns | Reads | Timeline responsibility |
|---|---|---|---|
| **Trip Designer** | Draft, route plan, waypoints, schedule inputs | Weather/route helpers | No live timeline; provides planned baseline |
| **Active Trip view** | Lifecycle state, start/finish, orchestration, "now" context | All relevant stores/services | Provides canonical trip timing/state; may host timeline slot |
| **Trip Route widget** | Route rendering, check-in/break/resupply actions & route progress UI | `WaypointCheckins`, route helpers, `PaceEngine` summaries | **Primary operational source + compact route-progress view** (not full cross-domain chronology) |
| **Weather Timeline widget** | Weather/hazard/sun event timeline | Weather/day-plan data | **Environmental timeline**; feed sunset/hazard windows into unified timeline |
| **Trip Dialer** | Suggestions, readiness nudges, action dispatch | Facts/services from all domains | **Advisor layer** on timeline insights (e.g. "behind pace vs sunset, log break/meal"), not the log |
| **Hydration & Nutrition** | Intake/meal plans and logs | Journal/intake services | **Event source** for meal/hydration entries |
| **Timeline plugin/widget (proposed)** | Timeline presentation model/view state (filters, collapsed groups) only | Active Trip state, route/check-ins/breaks, resupply tags, intake events, weather/sun, pace/ETA derivations | **Unified chronology UI** (sidebar/full) — composes, does not persist domain facts |

**Key rule:** one writer per fact type (check-in/break/resupply in waypoint store, intake in intake/journal store, lifecycle in Active Trip/trip state, plan in draft/route). Timeline aggregates read-only projections.

---

## 6. Should the Timeline plugin show this in the sidebar?

**Yes, as the primary unified presentation — with the right scope.**

- **Sidebar/inspector card:** ideal for "at a glance" progress (now/next, ETA, last check-in, sunset buffer) while on trail.
- **Expanded/full view:** chronological detail, historical events, and leg-by-leg breakdown.
- **Important distinction:** the existing **Weather Timeline** should remain the weather/hazard timeline; the unified trip-progress timeline should be either a **separate "Trail/Trip Timeline" surface** or a clearly composed mode that merges domains without confusing weather-only semantics. Naming matters to avoid UX ambiguity.
- **Mobile/small screens:** keep compact summary in sidebar/step surfaces; full chronology in panel/fullscreen.

---

## 7. Gaps and implementation considerations

1. **Canonical event schema (read model):** define a normalized timeline event shape (timestamp/estimated flag, type, source, waypoint/ref ids, labels, metrics) assembled from existing stores.
2. **Start/depart semantics:** explicit trip-start timestamp and optional origin auto-check-in policy (with undo) so "departed A at 12:00" is trustworthy.
3. **ETA engine composition:** combine `PaceEngine` (planned/gradient), actual pace from `WaypointCheckins`, remaining route distance/legs, break durations, and daylight/sunset constraints.
4. **Hydration/meal event timestamps:** ensure logs are timestamped and queryable for timeline insertion (and attributable to route/time context where possible).
5. **Resupply as plan + execution:** tagged resupply stops (plan) vs reached/logged events (execution) should both appear distinctly.
6. **Plugin/data gating:** timeline entries must degrade gracefully (no weather → no sunset/hazard rows; no route → schedule-only; no check-ins → planned ETAs only).
7. **i18n/a11y/performance:** localized labels/units, keyboard/screen-reader friendly chronology, and incremental refresh on `td:waypoint-checkin`/intake/state events (no heavy recompute on every render).
8. **No duplicated persistence:** do not create a parallel "timeline log" store unless it is strictly a derived cache with clear invalidation; prefer on-demand projection from canonical stores.

---

## 8. Suggested phased rollout

1. **Phase A — Read-only unified timeline (MVP):** compose planned schedule + check-ins/breaks/resupply tags + basic ETAs + sunset marker into one sidebar card/panel. No new writers.
2. **Phase B — Start/depart accuracy:** trip-start event semantics + optional origin auto-check-in flow and undo/edit.
3. **Phase C — Domain event integration:** timestamped hydration/meal events, richer pace (actual vs planned vs adjusted), and proactive Trip Dialer insights tied to timeline state.
4. **Phase D — UX refinement:** expanded chronology view, filters (route/weather/nutrition/system), notifications/reminders, and offline/resume correctness.

---

## 9. Bottom line

- **Good idea:** a unified on-trail timeline would significantly improve situational awareness.
- **Correct architecture:** **Timeline (plugin/view) presents**, **Route/Waypoint store operates route progress**, **Hydration/Nutrition log intake**, **Weather Timeline explains conditions**, **Trip Dialer advises**, and **Active Trip orchestrates lifecycle**.
- **Pace:** relevant when measured/estimated transparently (actual from check-ins, planned/adjusted via `PaceEngine`, break-aware, sunset-aware).
- **Auto check-in origin:** useful if implemented as an explicit, editable departure event rather than silent inference.

This split preserves single-source-of-truth ownership while delivering the "one place to understand the trip" experience the user is asking for.
