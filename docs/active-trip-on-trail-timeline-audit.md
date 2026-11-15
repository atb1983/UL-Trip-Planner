# Active Trip On-Trail Timeline — Audit & Proposal

**Status:** Design audit / proposal (no implementation in this doc)
**Revised:** 2026-11-15 (revision 2 adds the Trip Route dashboard widget and the one-progress-projection prerequisite; see §10 for both revisions)
**Scope:** Trip Designer, Trip Dialer, Trip Route widget, Weather Timeline, Hydration & Nutrition, Active Trip on-trail surfaces
**Goal:** Evaluate whether a unified "trip progress timeline" is useful and define widget responsibilities so timeline, route, pacing, check-ins, resupply, camps, meals/hydration, breaks, and ETA/sunset can work together without duplicating ownership.

---

## 1. Executive summary

Today the app has strong but **fragmented** on-trail surfaces:

- **Trip Route widget** (`src/views/widgets/TripRouteWidget.mjs`, `TripRouteFullWidget.mjs`) is the closest thing to a live route-progress surface: route and waypoint pills, current waypoint, check-in action, resupply/camp marking, break logging, and real pace feedback (`WaypointCheckins.paceSummary`, which wraps `PaceEngine.checkInPace`).
- **Weather Timeline widget** (`src/views/widgets/WeatherTimelineWidget.mjs`) is a **weather/event timeline** (hourly conditions, hazards, depart/camp/return windows, sun cues), not a trip-progress timeline.
- **Trip Dialer** (`src/views/widgets/TripDialerWidget.mjs`, plus `trip-dialer-facts.mjs` and the shared on-trail card `src/components/TripDialerCompanionCard.mjs`) is an **adaptive readiness/suggestion** surface across idle/prep/active/wrap; it nudges actions and, on trail, states clock / progress / next stop / recommended pace, but it does not own route chronology.
- **Hydration & Nutrition** surfaces track intake and planning; their logs are timestamped (`src/services/JournalService.mjs` → `appendIntake`) but are not presented on a single trip chronology.
- **Active Trip view** (`src/views/ActiveTripView.mjs`) orchestrates state, deploy/start, stepper/layout, widgets, and progress semantics. It **reads** lifecycle state; it does not own it (see §2.2).
- **Trip lifecycle store** (`src/stores/tripLifecycle.mjs`, exposed to classic-pipeline code as the `TripLifecycle` bridge) is the ONE owner of the trip's locked/completed state and its two storage keys. `mission_deployed_at` is the deployment timestamp written by the deploy flow and read by the timer, the companion card, diagnostics and the Active Trip ticker.

**Recommendation:** Yes, a unified on-trail timeline is a good idea — but it must be a **projection/composition surface**, not a new source of truth, and it must not be a new plugin in its first phase. The timeline reads canonical events/state from existing owners (route/check-ins/breaks/camp marks, intake logs, weather/sun windows, lifecycle stamps) and presents them chronologically with ETAs and context. **Trip Route** remains the operational route/check-in control, **Trip Dialer** remains the proactive advisor, and the timeline **presents**.

**Phase 0 is not optional.** Today the existing surfaces already disagree about progress: on one screen the dashboard Trip Route widget reads "Route complete — every waypoint is checked in" (`2/2`) while the companion card reads `1 / 1 stops`, `0%` and offers a **Check in** for the same trip, and the route pane offers `Check In Return` with both rows already ticked. A timeline built on top of that would be a fourth opinion. One progress projection must land first (§3.4); the dashboard widget keeps its map and stats and loses its duplicated completion/break/waypoint controls (§6.4).

**Phase A therefore ships as the Active Trip "Trail" tab's chronology (replacing today's route-tab content), plus a full-panel view** — no new plugin id, no new storage, and no fourth status card in the briefing column. Promoting it to its own plugin is a Phase D decision with a real cost (§6.3).

---

## 2. Current responsibilities (as implemented)

### 2.1 Trip Designer
**Primary role:** planning and authoring the trip draft/route before deployment.

**Responsibilities (observed):**
- Owns/produces the trip draft, route association, waypoints, schedule inputs, and planning-time decisions (`src/views/TripDesignerView*`, `js/views/trip-designer/*`, `RouteUiHelpers.buildTripRoute`).
- Provides route/distance/elevation context used by downstream surfaces.
- Hands off to the Active Trip/deploy flow; not responsible for live on-trail event logging.

**Should not own:** live check-ins, break state, actual pace from timestamps, or real-time progress chronology (those are runtime concerns).

### 2.2 Active Trip view + trip lifecycle store
**Primary role (view):** workspace/orchestrator for pre-deploy, active/on-trail, and wrap-up states.

**Responsibilities (observed):**
- Resolves trip state (`pre-deploy` / active / complete), stepper/layout, step-specific visibility (`atResolveActiveStep`, `atApplyStepWidgetLayout`, `atSyncSummaryStepAsideCards`).
- Mounts/hydrates Active Trip widgets and route/trip data (`globalGetActiveTripRoute` seam used by route surfaces).
- Runs lifecycle transitions, confirmation/readiness flows and wrap-up, and coordinates shared context (draft, weather, plugin gating).
- Owns the "now" used by its own cards today (ticker, companion refresh).

**Lifecycle ownership belongs to the store, not the view.** `src/stores/tripLifecycle.mjs` exists precisely because six files used to hand-write `window.isMissionLocked` / `isMissionCompleted` plus their storage keys. Its vocabulary is `lock() / unlock() / complete() / clear()` and it keeps flag and key in step. It deliberately does **not** own the surrounding cleanup (`mission_deployed_at`, `journal_draft`, `mission_completed_at`), so:

**Open gap:** `mission_deployed_at` is still written at deploy call sites rather than by the store. For a timeline that needs ONE trustworthy "started" timestamp, this is the fact to consolidate — in the store or in one helper it exposes — before any ETA/elapsed projection is built on top of it.

**Should own (for timeline):** nothing new. It reads the `TripLifecycle` bridge + `mission_deployed_at` and passes them in.

### 2.3 Trip Route widget (`TripRouteWidget.mjs`, `TripRouteFullWidget.mjs`)
**Primary role:** route visualization + route operations.

**Two surfaces, one job each:** `TripRouteWidget` is the dashboard widget (mini preview, read-only map, stats, timing — and today also completion, break and waypoint controls); `TripRouteFullWidget` is the full panel. Only the full panel and the Active Trip route pane perform operations; the dashboard widget should not (§6.4).

**Responsibilities (observed):**
- Renders the current trip route (saved route or draft-derived start/destination/waypoints), stats, waypoint pills, and mini map via shared route/map helpers.
- Shows route progress from the **canonical waypoint check-in store** (the `WaypointCheckins` bridge to `js/waypoint-checkins.mjs`, `td_wp_checkins`, route-scoped bucket): current waypoint, passed/completed state, check-in action.
- Supports **break logging** through the same store seam (`toggleTripBreak` / `endTripBreak` / `loadBreaks`, its own `BREAK_KEY`), deliberately separate from progress-moving check-ins.
- Supports **resupply and camp marking** — `td_resupply_stops` and `td_camp_stops`, route-scoped by the canonical waypoint id — and reflects the marks as chips on the timeline and on the next-stop card.
- Classifies a stop's chips in ONE place (`_atfWaypointFlags` in `ActiveTripFullWidget.mjs`): camp / resupply / water source / viewpoint, from the waypoint's own type AND the user's stored marks. Every surface that draws a stop reads that classifier.
- Displays pace feedback from real check-in data (`WaypointCheckins.paceSummary` → `PaceEngine.checkInPace`) when at least two located, timestamped check-ins exist; otherwise shows nothing rather than a fabricated pace.
- Derives "you are here / heading to" and route-complete states from shared check-in pointer logic.

**Should continue to own:** route-specific operational controls (check in, mark/clear camp or resupply, log break/resume) and route-local visualization.
**Should not own:** global trip chronology aggregation across weather, meals, hydration, and non-route events (it can feed it).

### 2.4 Weather Timeline widget (`WeatherTimelineWidget.mjs`, `WeatherTimelineFullWidget.mjs`)
**Primary role:** weather and conditions timeline for the trip window (hourly/periodic forecast, hazards, sun/trek windows).

**Responsibilities (observed):**
- Renders a 24h/multi-day **weather event timeline** (temperature/rain/wind/hazards, depart/camp/return planning markers) from weather data.
- Uses day-plan/weather helpers (`/js/trip-day-plan.mjs`, hazard threshold logic) to explain conditions and recommended windows.
- Answers "sunset/rain/wind/heat", not "where am I on the route" or "what did I log".

**Should continue to own:** weather/sun/hazard timing visualization and condition advisories.
**Should not own:** trip progress events (check-ins, breaks, intake logs) except as contextual overlays if explicitly composed.

### 2.5 Trip Dialer (`TripDialerWidget.mjs`, `TripDialerFullWidget.mjs`, `trip-dialer-facts.mjs`, companion card)
**Primary role:** adaptive mission guide / readiness navigator and suggestion engine.

**Responsibilities (observed):**
- State-driven guidance across idle/prep/active/wrap.
- Plugin- and data-gated suggestions/actions, with dismiss/restore centralized in `src/views/widgets/trip-dialer-facts.mjs` (shared owner, so surfaces cannot drift).
- On trail, the companion card (`src/components/TripDialerCompanionCard.mjs`) states the running clock, planned return, ONE progress statement, the next stop with its check-in action, and a recommended-pace cell. It is a **presentation** surface: the check-in runs the route tab's canonical handler; it does not persist anything itself.
- Provides prompts and shortcuts (review, log, adjust) but not the canonical progress record.

**Should continue to own:** proactive recommendations, readiness nudges, and 1-tap actions that call canonical seams.
**Should not own:** timeline data model or pace/check-in persistence.

### 2.6 Hydration & Nutrition surfaces
**Primary role:** planning and logging consumables/intake.

**Responsibilities (observed, high-level):**
- Panels/widgets/services manage hydration/nutrition targets, plans and logs (`src/services/JournalService.mjs` → `appendIntake` / intake readers; the hydration planner's scenarios and the panel that owns the stepped pack-water figure).
- Can answer "how much logged / remaining / suggested", but not "where on route/time this happened" unless the events are timestamped and exposed to timeline consumers. Intake entries carry a time; meals/hydration checkpoints may not.

**Should continue to own:** intake/meal state and logging APIs.
**Timeline role:** consume timestamped intake events (or summarized checkpoints) for "logged meal / water" entries.

### 2.7 Pace and waypoint state primitives
- **`js/pace-engine.mjs`** — the ONE home of slope-aware walking pace math (grade-adjusted factor, 0.5 km/h floor), exposed as the `PaceEngine` global: `paceForGrade`, `timeAtDistance`, `etaForProfile`, `checkInPace`. Pure calculation, no storage, no UI.
- **`js/waypoint-checkins.mjs`** — canonical route-scoped records: check-ins (`td_wp_checkins`), breaks (`BREAK_KEY`), resupply marks (`td_resupply_stops`), camp marks (`td_camp_stops`), canonical waypoint ids (`waypointId`), and the pace bridge (`paceSummary`). Announces every write (`td:waypoint-checkin`, break/resupply/camp events) so readers re-read instead of caching.
- **`js/route-ui-helpers.mjs`** and related helpers — route assembly/stats/geometry semantics shared across surfaces.

These are the right foundations. A unified timeline must **read** them and never reimplement a number.

**Two rules that follow (both enforced by this doc's model):**
1. **One writer per fact type** — check-in/break/resupply/camp in the waypoint store, intake in the intake/journal store, lifecycle in `tripLifecycle`, plan in the draft/route.
2. **One classifier per presentation** — a stop's chips (camp / resupply / water / viewpoint) come from the existing shared classifier. A timeline that re-derives flags will eventually show "resupply" where the route tab shows "camp".

---

## 3. Key questions

### 3.1 Should the app auto-check-in the origin when the trip starts?
**No. Not in this design, and not without a record schema change.**

The departure anchor already exists: `mission_deployed_at`, written at deploy and read by the timer, the companion card, diagnostics and the ticker. The timeline therefore reads the deploy stamp as "started" and needs no synthetic check-in.

Why an auto check-in is not a harmless convenience:

- **The record cannot express "this was automatic".** `WaypointCheckins` records are `{ wpId, routeKey, timestamp, lat?, lon? }`. A departure written through `recordCheckin` is indistinguishable from an arrival.
- **It advances progress.** `currentWaypoint`/`isComplete` and the stop counts read the same store, so pressing Start would mark the origin as *visited* before anyone walked.
- **It becomes a pace sample.** `PaceEngine.checkInPace` needs only two located, timestamped records; a synthetic first record makes "actual pace" and "N minutes ahead/behind" measure the time since someone pressed Start.
- **"Start" is not "departed".** Users frequently deploy a trip at home, at a trailhead car park, or the night before.

**Recommended behaviour instead:**
- Timeline treats `mission_deployed_at` (via the lifecycle store's transition) as **Trip started** — attributed to the lifecycle, not to a waypoint.
- An origin arrival stays an explicit **Check in** press (route tab or companion card), timestamped when the user says they are there.
- If the product later wants a one-press "I'm on the trail" shortcut, it needs: `kind: 'depart' | 'arrive'` (+ optional `source: 'auto'`), a migration for existing records, and filtering in `paceSummary`, `currentWaypoint` and route progress so a departure never counts as an arrival. That is a schema change with tests, not a label in the UI.

### 3.2 How should pace be calculated? Is pace relevant?
**Pace is relevant, but must be labelled by source and never fabricated.** The seams already enforce most of this:

- **Planned / gradient-adjusted pace and ETA:** `PaceEngine.etaForProfile` / `timeAtDistance` over the route's elevation profile, with base pace from `RouteUiHelpers.baseKphForActivity(activity)`. Label as an estimate.
- **Actual pace:** `WaypointCheckins.paceSummary` → `PaceEngine.checkInPace`, which requires ≥2 check-ins with coordinates and timestamps and returns `{ ok: false }` otherwise. Label as actual, "so far".
- **Adjusted ETA:** blend remaining planned segment time with the actual trend only when the actual sample exists; otherwise fall back to planned and say so.
- **Break-aware time:** breaks live in `WaypointCheckins` today, but **`checkInPace` does not subtract break time** — actual pace is therefore elapsed-time pace. That is honest as long as it is labelled; adding moving-time pace belongs in `PaceEngine` (a break-aware variant), not in each surface.
- **Sunset/constraints:** state ETA beside the daylight/sunset window so "speed up / adjust plan" suggestions are grounded.

**Ownership:** `PaceEngine` owns the arithmetic; a single timeline projection owns the *composed* ETA field; every surface only formats it.

**When pace is not relevant:** very short trips, no route/waypoints, or fewer than two valid check-ins — show schedule/ETA from the plan only, never a pace number.

### 3.3 Do we need a unified timeline surface?
**Yes** — a single chronological view answers "what has happened, what's next, and am I on track?" better than jumping between route, weather, meals and dialer prompts. It makes dependencies visible (depart → next waypoint/resupply/camp → meal/hydration → breaks → ETA vs sunset) and gives pace/ETA context one home.

**Constraint:** it is a **read model/view**. It owns presentation state (filters, collapsed groups) and nothing else. It does not write, and it does not re-derive flags or pace.

### 3.4 One progress projection — the existing surfaces already disagree

The timeline cannot be the first honest answer; the surfaces it would sit beside are already inconsistent. Observed on one screen, same moment, same trip:

| Surface | What it stated |
|---|---|
| Dashboard **Trip Route widget** mini preview | `0,0 km · 2 Waypoints · 2/2` |
| Dashboard **Trip Route widget** stats | Distance `0,0 km`; Ascent / Descent / Duration `--` |
| Dashboard **Trip Route widget** state line | `✓ Route complete — Every waypoint is checked in` |
| Active Trip **companion card** | `1 / 1 stops`, `0%`, `Next ciudad real, es`, and a **Check in** button |
| Active Trip **route pane** | both rows ticked (`Planned start / check-in` ✓ and `Return to ciudad real, es` ✓) **and** `Check In Return` still offered |
| Timing (both surfaces) | `Start: 16 Nov, 08:00` and `planned return: 16 Nov, 08:00` |

All four read `WaypointCheckins`; no two agree. The causes are derivations, not data:

1. **Each surface counts its own waypoints.** The widget counts its waypoint list (`2/2`); the companion card (`_trailProgress`) resolves the current pointer and derives `pos / total`, and a finished route has no current pointer — so it reads `0%` and invents a "next" stop with a check-in action.
2. **Unknown distance renders as zero.** A hand-built chain carries no distance or elevation, so the widget prints `0,0 km` and three `--` cells; the Active Trip route tab already says "distance unknown" instead.
3. **The round trip is modelled as a second waypoint.** `Return to X` is the origin carrying the return *role*; counting it inflates the denominator (`2/2`), produces "Route complete" on a trip that never moved, and prints a start time as its own planned return.

**Rule (added to §5):** `progress`, `complete`, `current stop`, `distance-known` and the offered action come from **ONE projection** — Phase 0's `TrailProgress`/`TrailTimeline` — and every surface only formats it. No surface counts its own list, and no surface infers "done" from the absence of a pointer.

**Minimum fixtures for that projection:** one-point round trip fully checked; one-point round trip part-checked; route with real distances; route with unknown distances; nothing checked; everything checked; a stop marked camp or resupply.

### 3.5 Round trips and one-point routes: the return is a role, not a waypoint

- `WaypointCheckins` already models a return role (`RETURN_WP_ID`) alongside the destination, so a one-point round trip can be checked out and back without a second place.
- The UI currently materializes both as rows ("Planned start / check-in: X", "Return to X") with identical timestamps and identical names.
- Keep the role; never present it as a second **waypoint**: no second pill, no `+1` in the count, no second row in the chronology — one arrival plus one return, labelled by role.
- `planned return == start` is a plan with no duration, not a return at the departure minute. State "planned return: not set" instead of printing the same timestamp twice (the companion card already refuses to invent unknown values).
- Progress for a one-point round trip is 0% before departure, 50% after the outbound check-in, 100% after the return — never `0% / 1 of 1` with a check-in offered for a completed route.

---

## 4. Proposed unified "Trail Timeline" (concept)

A chronological feed for the active trip (optionally previewable pre-deploy), composed from canonical sources:

| Time / Event | Source of truth | Example content |
|---|---|---|
| Planned departure | Trip draft/schedule (`startDate`, route origin) | "Depart Origin A at 12:00" |
| Trip started | `tripLifecycle` transition + `mission_deployed_at` | "Started 12:07 (7 min late)" |
| Check-in (arrival) | `td_wp_checkins` | "Arrived Waypoint B 14:32" |
| Leg to next stop | Route geometry/stats + user marks (`td_resupply_stops`, `td_camp_stops`) | "Resupply · 10 km · Est. arrival 14:40" |
| Stop chips | Shared classifier (`_atfWaypointFlags`) | "Camp", "Resupply", "Water source", "Viewpoint" |
| Pace snapshot | `WaypointCheckins.paceSummary` + `PaceEngine` plan | "4.6 km/h actual vs 4.2 km/h plan" |
| Meal / hydration log | `JournalService` intake | "Logged 500 ml water 13:05" |
| Break start/end | `WaypointCheckins` break store | "Break 15 min (14:35–14:50)" |
| Remaining to destination | Route remaining + composed ETA (PaceEngine) | "To destination: 6 km · ETA 16:20" |
| Environmental constraint | Weather/sun data | "Sunset 19:42 · buffer 3 h 22 m" |
| Completion / return | `tripLifecycle.complete()` + `mission_completed_at` | "Finished 18:10" |

**UX notes:**
- Show **past (actual)**, **now**, and **upcoming (estimated)** with a clear visual distinction.
- Actions are contextual and delegated ("Check in", "Log water", "Start/end break"); the timeline calls the canonical owner and never persists its own copy.
- Live updates come from the stores' own events (`td:waypoint-checkin`, break/resupply/camp events, intake writes, lifecycle transitions). Recompute the projection on those, not on a timer.
- Announce at most meaningful changes (`aria-live="polite"` on the "next" line), never every clock tick.
- Escape every user-sourced label (place names, notes) at the output boundary.

### 4.1 Worked example — one trip, four surfaces

One trip, used consistently below: **Sierra Loop** (hike), 18.4 km, +780 m / −780 m, four stops plus the return role. Planned departure 07:30, planned return 15:10, deployed 07:44, sunset 19:42. Checked in at the trailhead 07:44 and at Fuente del Prado 08:58; 500 ml water logged 09:05; a 7-minute break 08:58–09:05. Collado Alto is still ahead.

#### A. Trail chronology — the new surface (Active Trip "Trail" tab; full panel from its header)

```
TRAIL — Sierra Loop                                        [⛶]
─────────────── PAST ───────────────
07:30  Planned departure · Trailhead                  (plan)
07:44  Trip started                                  14 min late
08:58  Arrived Fuente del Prado                  💧 Water source
08:58  Break 7 min · ended 09:05
09:05  Logged 500 ml water
─────────────── NOW 09:07 ──────────
NEXT   Collado Alto · 5.7 km · +310 m · 👀 Viewpoint
       ETA 10:30 (est) · 4.1 km/h actual vs 4.4 plan
       [ Check in ]   [ ⛺ Camp ]   [ 🛒 Resupply ]
─────────────── AHEAD ──────────────
~11:20 Refugio                                        ⛺ Camp
15:10  Planned return · Trailhead
19:42  Sunset · 4 h 32 m after the planned return
```

#### B. Trip Route widget — dashboard, simplified (read-only summary + door)

```
🗺️  Trip Route        Sierra Loop · hike            [⛶] [⋯]
┌────────────────── mini map ──────────────────┐
│   ● Trailhead ── ● Fuente del Prado ── ● …    │
└───────────────────────────────────────────────┘
18.4 km      +780 m      −780 m       4 h 10 m
Progress     6.2 / 18.4 km · 34%     ▓▓▓▓░░░░░░
Next         Collado Alto · ETA 10:30
Planned return  15:10
[ Open route → ]
```

No check-in, no break button, no waypoint pills, no "Route complete" line: those live in the operational surfaces (§6.4).

#### C. Trip Dialer — full panel, on-trail mode

```
TRIP DIALER · ON TRAIL 01:23                              [×]
Next stop
  Collado Alto · 5.7 km · +310 m
  ETA 10:30 (est) · 4.1 km/h actual vs 4.4 plan
  [ Check in ]   ⛺ Mark camp   🛒 Mark resupply
Advisory
  6 min behind plan — 4 h 32 m before sunset, no action needed
Daylight
  Sunset 19:42 · planned return 15:10
Log
  [ 💧 Water ]  [ 🍎 Meal ]  [ ☕ Start break ]
Open  [ Trail chronology ]  [ Conditions ]
```

Readiness pillars, the departure gate and the blocker-repair flow are pre-trip only; on trail the panel is the operator: next stop, check-in, marks, log actions, advisories.

#### D. Trip Dialer — mini widget, on trail (the same component as the Active Trip briefing card)

```
[🧭] Trip Dialer                              [⛶] [▾]
⏱ 01:23                             Back by 15:10
6.2 / 18.4 km · 34%                 ▓▓▓▓░░░░░░
Next Collado Alto · ETA 10:30                [Check in]
Pace  4.1 km/h actual · 4.4 plan
All stops →
```

#### Why the chronology is a tab and not a fourth card

The briefing column's single status surface is the mini Trip Dialer card. A chronology card beside it would restore exactly the two-status-surfaces problem this doc removes (and the one revision 1 fixed). So the chronology **replaces today's Route-tab content** (next-stop card + stop timeline) and extends it with intake and break events. The tab is relabelled "Trail" — same slot, same contract — leaving one question per tab: Briefing = state now, Trail = what has happened / what is next, Gear = the pack.

#### What states what (one visible answer per view)

| Fact | Owner | Where it is stated |
|---|---|---|
| Clock / elapsed | `mission_deployed_at` + `TripLifecycle` | mini widget; full-panel header |
| Progress %, distance, completion | `TrailProgress` projection | mini, full, chronology, dashboard widget |
| Next stop + ETA | projection (`PaceEngine` math) | mini (Briefing tab) **or** chronology NEXT row (Trail tab) **or** full panel — never two in one view |
| Check-in action | `WaypointCheckins` (one handler) | mini card, chronology NOW row, full panel — one action, three entry points |
| Stop chips (camp / resupply / water / viewpoint) | shared classifier | chronology rows; full panel |
| Break state | break store | chronology event; full-panel action |
| Intake events | intake service | chronology row; full-panel log action |
| Sunset / buffer | weather/sun data → projection | chronology; full panel |
| Planned return | draft schedule | mini ("Back by"), chronology, dashboard widget |

**Tab exclusivity is the duplication guard:** Briefing (mini card) and Trail (chronology) are never visible together, and the dashboard widget is a different context. Within one view, each fact appears exactly once.

---

## 5. Responsibility split (recommended)

| Surface | Owns | Reads | Timeline responsibility |
|---|---|---|---|
| **Trip Designer** | Draft, route plan, waypoints, schedule inputs | Weather/route helpers | No live timeline; provides planned baseline |
| **Trip lifecycle store** (`src/stores/tripLifecycle.mjs`) | Locked/completed state + its two keys; transition vocabulary | — | The ONE owner of "trip started / finished" state |
| **Deploy flow** | `mission_deployed_at`, `mission_completed_at` stamps | Draft | Provides the start/finish timestamps (consolidation gap, §2.2) |
| **Active Trip view** | Orchestration, step layout, widget mounting, "now" for its own cards | `TripLifecycle`, `mission_deployed_at`, all stores | Hosts the Phase A timeline card; passes state in |
| **Trip Route full panel** (`TripRouteFullWidget`) | Route rendering, check-in/break/camp/resupply actions, stop chips via the shared classifier | `WaypointCheckins`, route helpers, `TrailProgress` | **Operational surface**; states progress, never invents it |
| **Trip Route dashboard widget** (`TripRouteWidget`) | Map + route stats + one progress line + door (read-only) | `TrailProgress`, route stats | A **summary**, not a second operator (§6.4) |
| **Progress projection** (Phase 0) | Completion, current stop, `%`, distance-known, next action | Check-ins, breaks, route stats | **The only source of progress** for every surface above |
| **Weather Timeline widget** | Weather/hazard/sun event timeline | Weather/day-plan data | **Environmental timeline**; feeds sunset/hazard windows |
| **Trip Dialer** | Suggestions, readiness nudges, action dispatch | Facts/services from all domains | **Advisor layer** on timeline insight, not the log |
| **Hydration & Nutrition** | Intake/meal plans and logs | Journal/intake services | **Event source** for meal/hydration entries |
| **Trail Timeline (Phase A card + full view; plugin only in Phase D)** | Presentation model + view state (filters, collapsed groups) | Lifecycle stamps, check-ins/breaks/marks, intake events, weather/sun, `PaceEngine` ETAs | **Unified chronology UI** — composes, never persists domain facts |

**Key rules:** one writer per fact type; one classifier per presentation; one owner for composed ETA (`PaceEngine` math + the timeline projection). Timeline aggregates read-only projections.

---

## 6. Where the timeline lives

### 6.1 Phase A placement
- **Active Trip "Trail" tab:** the chronology replaces today's Route-tab content (next-stop card + stop timeline), extended with intake and break events. It is **not** a fourth card in the briefing column — that column's single status card is the mini Trip Dialer, and a chronology card beside it would restore the two-status-surfaces problem this doc removes (§4.1).
- **Full view:** the same chronology in the existing full-panel pattern, opened from the tab header.

### 6.2 Where not to put it
- **Not the inspector.** The inspector is a single-panel slot with a focus-trap/teardown contract (AGENTS §4.4); a continuously updating timeline there competes with whatever panel the user just opened, and a timeline that steals the inspector is a timeline users stop opening.
- **Not inside Trip Route.** Route already owns operations; adding chronology there is how the route pane became the place everything was crammed.

### 6.3 Naming, and the cost of a new plugin
The existing **Weather Timeline** keeps the "timeline" word for weather. If the trip chronology becomes a user-facing surface name, use **Trail Timeline** (never "Timeline" alone).

A new plugin surface is **not** free: `fixtures/plugin-surfaces.json5` entry, catalogue regeneration (`npm run build:plugins`), the plugin gates, `window` namespace accounting, EN+ES strings and a slot contract. Phase A deliberately avoids all of it by shipping the chronology in the existing Trail-tab slot plus a full view. Promote to a plugin only after the projection has proven useful.

### 6.4 Keep, simplify or redo the Trip Route dashboard widget?

The widget is worth keeping — the map is the only place a dashboard reader sees the route's shape — but most of its *state* duplicates the Active Trip card and its *controls* duplicate the route pane. Verdict: **keep the map, drop the duplicate state and controls.**

| Part | Keep? | Change |
|---|---|---|
| Mini preview (name + sub) | Name yes | The sub must read `TrailProgress`; never `0,0 km · 2 Waypoints · 2/2` when the route has no measurement or the "waypoint" is the synthetic return. |
| Map, click-to-open | Yes | Unchanged; it is the widget's reason to exist on the dashboard. |
| Stats grid (distance / ascent / descent / duration) | When measured | One honest "not measured" state instead of `0,0 km` plus three `--` cells. |
| Timing line | Yes | "planned return: not set" when it equals the start by construction (§3.5). |
| `tr-here` completion line | No | Completion is stated once, by the card/chronology, from the projection. |
| Break row + button | No | Breaks stay an action of the operational surface (full panel / route pane); the chronology states the result. |
| Waypoint pills | Read-only, or no | They duplicate the chronology and currently list the synthetic return. |
| Check-in / mark controls | Never | The dashboard widget is read-only plus a door. One operator per context. |

**One operator per context:** the Active Trip route pane operates on trail; the Trip Route full panel operates from the dashboard; the dashboard widget never mutates. That is the simplification that makes the timeline safe to add — otherwise a reader can complete the trip in three places and see three different answers.

---

## 7. Gaps and implementation considerations

1. **Canonical event shape (read model):** `{ at, estimated, kind, source, refId?, label, metrics? }`, produced by one pure projection. No storage.
2. **Start timestamp ownership:** consolidate `mission_deployed_at` behind the lifecycle store (or one helper it exposes) before building elapsed/ETA on it. A timeline must not guess "started" from a page load.
3. **ETA ownership:** `PaceEngine` gains the composed remaining-time call (planned profile + actual trend + break minutes); the projection owns the composed value; surfaces format only. Do not grow a fourth ETA formula in the timeline.
4. **Break-aware pace:** `checkInPace` is elapsed-time today. Either label it honestly or add a moving-time variant in `PaceEngine` — never subtract breaks inside a widget.
5. **Camp marks and stop chips:** read `campStopIds`/`resupplyStopIds` and the shared classifier. Resupply/camp are plan facts; an actual arrival is an execution fact — render them differently.
6. **Hydration/meal timestamps:** confirm intake entries carry a usable time and can be attributed to the trip/day; otherwise the timeline may only show checkpoints, and should say so.
7. **Plugin/data gating:** no weather → no sunset/hazard rows; no route → schedule-only; fewer than two check-ins → planned ETA only.
8. **Offline/local-first:** stores are local; `js/offline-outbox.mjs` replays `trip.save`/`mission.save`. The timeline must render from local state and must never imply server sync it cannot verify.
9. **i18n/a11y/escaping:** localized labels and units, escaped user labels, keyboard-readable chronology, a live region only on the "next" line, reduced-motion-safe transitions.
10. **No duplicated persistence:** no "timeline log" store. If a cache ever exists it is derived, invalidated by the stores' events, and must not be read as a fact source.
11. **Testing/gates:** unit tests on the pure projection (ordering, missing seams, break awareness, marker vs arrival); one contract test that the projection reads only the canonical stores (no direct `localStorage`); `npm run lint`, `audit:i18n-dict-parse`, mirror-pair/freshness checks when a card/MJS mirror is added; no new global bridge.
12. **Progress projection before timeline (Phase 0):** build `TrailProgress` and migrate the three current readers (dashboard widget sub/stats/here line, companion card, Active Trip route pane) onto it. Without this the timeline is a fourth opinion (§3.4). Tests: the fixtures in §3.4 plus one assertion that a completed route never offers a check-in.
13. **Round-trip roles (§3.5):** counts and chronology must exclude the synthetic return waypoint; `planned return` must not echo the start by construction. This is a plan-model change and a prerequisite for an honest chronology.
14. **No fourth status card (§4.1, §6.1):** the chronology is the Trail tab, not another briefing card. Tab exclusivity is the guard; adding a card beside the mini Trip Dialer re-creates §3.4's two-answers problem.

---

## 8. Suggested phased rollout

0. **Phase 0 — One progress truth (no new UI).** Build the projection (§3.4) and switch the existing readers onto it: the dashboard Trip Route widget's sub/stats/completion line, the companion card, and the Active Trip route pane. Fix the unknown-distance and round-trip semantics (§3.5) and remove the widget's duplicate controls (§6.4). Gate: a fixture where all three surfaces state the same progress, and a completed route offers no check-in.
1. **Phase A — Read-only unified timeline (MVP).** One pure projection (`src/services/TrailTimeline.mjs`) + the Active Trip Trail tab (replacing the route tab's current content) + a full view. Composes planned schedule, lifecycle start stamp, check-ins/breaks/marks, intake, basic ETA, sunset marker (§4.1 shows the result). No new storage, no new plugin id, no fourth card.
2. **Phase B — Start accuracy.** Consolidate `mission_deployed_at` behind the lifecycle store/helper; keep the origin check-in **explicit** (no auto-check-in). Add the "not departed yet" affordance only as a UI correction, never a second record kind.
3. **Phase C — Domain event integration.** Timestamped intake/meal events on the chronology; actual-vs-planned pace labelled by source; break-aware moving time in `PaceEngine`; Trip Dialer insights tied to timeline state.
4. **Phase D — UX refinement and, only if earned, a plugin.** Expanded chronology, filters (route/weather/nutrition/system), reminders; a dedicated plugin surface with its fixtures/gates/namespace cost paid deliberately.

---

## 9. Bottom line

- **Good idea:** a unified on-trail timeline materially improves situational awareness.
- **Correct architecture:** **Timeline (view) presents**, **WaypointCheckins + Trip Route operate route progress and marks**, **Hydration/Nutrition log intake**, **Weather Timeline explains conditions**, **Trip Dialer advises**, **tripLifecycle + deploy stamps own start/finish**, **PaceEngine owns pace/ETA math**.
- **Start:** the deploy stamp is the anchor. No automatic origin check-in — a check-in means "I am here", and the record cannot yet say otherwise.
- **Pace:** relevant when labelled (planned from `PaceEngine`, actual from `paceSummary` with ≥2 located check-ins), break-aware once `PaceEngine` supports it, sunset-aware always.
- **Ship small:** Phase A is a card + full view composed from reads. A plugin is a later decision with a price.

---

## 10. Revision notes (2026-11-15)

This revision corrected five issues in the first draft, each of which would have reintroduced the duplication the doc exists to prevent:

1. **Start-time ownership.** The draft attributed lifecycle state to the Active Trip view. The owner is `src/stores/tripLifecycle.mjs` (the `TripLifecycle` bridge); the view orchestrates and reads. `mission_deployed_at` remains a deploy-flow stamp and is named as the consolidation gap.
2. **No automatic origin check-in.** The draft recommended an opt-in/default-on auto check-in. The record schema has no `kind`/`source`, so a synthetic departure would advance progress and become the first sample of `checkInPace`; the deploy stamp already supplies the anchor. Auto-marking now requires a schema change, migration and filtering, and is explicitly out of scope.
3. **Camp marks.** The draft listed resupply tagging only. `WaypointCheckins` also owns camp marks (`td_camp_stops`), and one classifier (`_atfWaypointFlags`) renders camp/resupply/water/viewpoint chips. Added the camp source and the "one classifier per presentation" rule.
4. **ETA ownership.** The draft left "ETA engine composition" unassigned. `PaceEngine` owns the math; one projection owns the composed ETA; surfaces format only.
5. **No new plugin in Phase A.** The draft proposed a Timeline plugin as the primary Phase A surface. `fixtures/plugin-surfaces.json5` has no timeline surface, and adding one costs a fixture entry, catalogue regeneration, gates, namespace accounting and i18n. Phase A ships a briefing-column card + full view under existing surfaces; plugin promotion moved to Phase D.

Also corrected: file paths (`src/views/widgets/trip-dialer-facts.mjs`, `src/services/JournalService.mjs`), placement (briefing column, not the single-panel inspector), break-store naming, and added offline, escaping, live-region and test/gate requirements.

### Revision 2 (2026-11-15) — the Trip Route dashboard widget

Folded the dashboard widget into the design after reviewing it beside the Active Trip card, which exposed a contradiction the doc could not ignore:

1. **The surfaces disagree today (§3.4).** The widget reported "Route complete — every waypoint is checked in" (`2/2`) while the companion card reported `0% / 1 of 1 stops` and offered a check-in, and the route pane offered a return check-in with both rows ticked. Root causes: per-surface counting, unknown distance rendered as `0,0 km`, and the synthetic return waypoint. Added the one-projection rule and its fixture list.
2. **Round trips are roles, not waypoints (§3.5).** The return role stays; the second waypoint row, the `+1` count and "planned return == start" do not.
3. **The widget is simplified, not deleted (§6.4).** Keep the map and honest stats; drop the completion line, break controls, waypoint pills and any check-in/mark control; one operator per context.
4. **Phase 0 added (§8).** Migrate the existing surfaces onto the projection *before* the timeline ships, so the new surface inherits one answer instead of creating a fourth.

### Revision 3 (2026-11-15) — worked examples, and where the chronology lives

Added §4.1: one trip rendered on all four surfaces (Trail chronology, simplified Trip Route widget, Trip Dialer full panel on trail, Trip Dialer mini widget on trail), plus the "what states what" table and the tab-exclusivity rule.

Writing the examples forced one correction: the chronology is **not** a new briefing-column card. The column already holds the mini Trip Dialer, and a second card beside it would undo the merge that removed the duplicate status band. The chronology therefore replaces the Route tab's current content and is relabelled "Trail"; Phase A and §6.1 now say so, and §7.14 makes it a rule.
