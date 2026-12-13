# Active Trip On-Trail Timeline — Audit & Proposal

**Status:** Design audit / proposal (no implementation in this doc)
**Revised:** 2026-11-15 (revision 11 audits the doc again and records the first implementation slice; see §10 for all revisions)
**Scope:** Trip Designer, Trip Dialer, Trip Route widget, Weather Timeline, Hydration & Nutrition, Active Trip on-trail surfaces
**Goal:** Evaluate whether a unified "trip progress timeline" is useful and define widget responsibilities so timeline, route, pacing, check-ins, resupply, camps, meals/hydration, breaks, and ETA/sunset can work together without duplicating ownership.

---

## 1. Executive summary

Today the app has strong but **fragmented** on-trail surfaces:

- **Trip Route widget** (`src/views/widgets/TripRouteWidget.mjs`, `TripRouteFullWidget.mjs`) is the closest thing to a live route-progress surface: route and waypoint pills, current waypoint, check-in action, resupply/camp marking, break logging, and real pace feedback (`WaypointCheckins.paceSummary`, which wraps `PaceEngine.checkInPace`).
- **Weather Timeline widget** (`src/views/widgets/WeatherTimelineWidget.mjs`) is a **weather/event timeline** (hourly conditions, hazards, depart/camp/return windows, sun cues), not a trip-progress timeline.
- **Trip Dialer** (`src/views/widgets/TripDialerWidget.mjs`, plus `trip-dialer-facts.mjs` and the shared on-trail card `src/components/TripDialerCompanionCard.mjs`) is an **adaptive readiness/suggestion** surface across idle/prep/active/wrap; it nudges actions and, on trail, states clock / progress / next stop / recommended pace, but it does not own route chronology.
- **Hydration & Nutrition** surfaces track intake and planning; their logs are timestamped (`src/services/JournalService.mjs` → `appendIntake`) but are not presented on a single trip chronology.
- **Active Trip view** (`src/views/ActiveTripView.mjs`) orchestrates state, deploy/start, stepper/layout, widgets, and progress semantics. It **reads** lifecycle state; it does not own it (see §2.2). Its **hero footer** is a surface in its own right: it already prints a current-location band (derived from the first *unchecked* waypoint, plus the waypoint after it), the checks chip and the one CTA (§2.8).
- **Break (pause)** is one store read across four surfaces — mission clock, roadmap strip, compact dialer, Trip Route widget — plus the hero's hint row when that row is free; the always-visible companion card shows nothing, and two surfaces offer the control (§2.9).
- **Trip lifecycle store** (`src/stores/tripLifecycle.mjs`, exposed to classic-pipeline code as the `TripLifecycle` bridge) is the ONE owner of the trip's locked/completed state and its two storage keys. `mission_deployed_at` is the deployment timestamp written by the deploy flow and read by the timer, the companion card, diagnostics and the Active Trip ticker.

**Recommendation:** Yes, a unified on-trail timeline is a good idea — but it must be a **projection/composition surface**, not a new source of truth, and it must not be a new plugin in its first phase. The timeline reads canonical events/state from existing owners (route/check-ins/breaks/camp marks, intake logs, weather/sun windows, lifecycle stamps) and presents them chronologically with ETAs and context. **Trip Route** remains the operational route/check-in control, **Trip Dialer** remains the proactive advisor, and the timeline **presents and delegates** — its actions call the owning store, it never writes a fact itself.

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

### 2.8 Active hero and footer (`ActiveTripView.mjs`, `#at-hero-footer`)
**Primary role:** chrome — which phase the trip is in, the one CTA, the pre-departure checks, safety copy, and (since 2026-09) a current-location band.

**Responsibilities (observed):**
- Phase/step chrome and the morphing CTA (`#at-deploy-btn`, then the confirm/log/finish CTAs), the checks chip and its inline list (warnings / meals & water / gear), and the hazard/advisory hint row.
- `#at-hero-current-loc`: a tappable band naming `atCurrentLocation(draft).current` — the **check-in pointer, i.e. the first waypoint without a check-in** — with `index + 1 / total` and an optional `next: <waypoint after it>` span. It yields the slot to safety copy or an owed review, and hides when `info.complete`.
- Row-2 chips read the same helper, so the band and the location chip cannot drift from each other.

**Observed duplication (one screen, one trip):** the hero states the *next* stop and the stop after it, the companion card states the next stop with an ETA and a check-in, and the route tab states the next stop with an ETA. And the band's "current location" is not a location: it is where the user is *going*. When every stop is checked the band disappears, so "where am I" vanishes exactly when the answer is "finished" — which is how the card came to offer a check-in on a completed route (§3.4).

**Should own:** phase, CTA, checks, safety copy, and ONE "where I am" line (last recorded arrival + `n / total`) that doubles as the door to the route panel.
**Should not own:** the next stop or its ETA, progress/pace, sunset, or a pause control (§3.6, §3.7).

### 2.9 Break (pause) state across surfaces
`WaypointCheckins` owns the record (`activeTripBreak`, `toggleTripBreak`, `endTripBreak`, `loadBreaks`) and every surface reads that one seam. Presentation is not consolidated: the state is rendered by the mission clock (`TimerWidget`), the Active Trip roadmap strip (`ActiveTripFullWidget`), the compact dialer (`TripDialerWidget` — suggestion *and* toggle), and the Trip Route widget's break row (read *and* toggle). The companion card — the one card that is always visible on trail — shows nothing at all.

`PaceEngine.checkInPace` divides distance by **elapsed** time (`last.timestamp - first.timestamp`), so a logged or open break inflates the denominator: every pause makes the trip read slower, with no way to tell why (§3.7).

### 2.10 Two mini "Trip Dialer" renderers
`TripDialerWidget` (dashboard compact) implements its own active state — "Live Waypoint Stepper": clock, next stop, check-in, break suggestion. `TripDialerCompanionCard` is what the briefing panel and the Active Trip column mount. They answer the same question with different markup and different rules: the card applies the one-progress rule and has no pause state; the stepper has a pause toggle and its own counting. Two renderers, one question (§6.5).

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

**Pace is relevant, but only when the number it is compared against uses the same activity, the same terrain and the same clock.** Today those three are not aligned.

| Number | Owner | Activity-aware? | Terrain-aware? | Clock | Shown on |
|---|---|---|---|---|---|
| Base speed per activity | `RouteUiHelpers.baseKphForActivity` (`ACTIVITY_BASE_KPH`: hike 4.5, walk 5, run 9, cycle 15, aliases included) | yes | no | — | plan duration, route-importer duration, the card's **recommended** pace |
| Planned pace / ETA | `PaceEngine.etaForProfile` / `timeAtDistance` | only if the caller passes `baseKph` | yes, via `elevPts` | moving time | plan, ETA rows |
| Actual pace | `PaceEngine.checkInPace` | **only if `opts.baseKph` is passed — it defaults to 5 km/h** | yes, via `elevPts` | **elapsed** (breaks included) | card, Trip Route widget, compact dialer |
| Ahead / behind so far | `checkInPace.minutesAhead` | same caveat | same caveat | elapsed vs moving | card only — the widget states the plan, never the delta (§3.9) |

Observed call sites: the Trip Route widget passes `{ totalKm }` and the compact dialer passes `{}` — neither passes the activity base or the elevation profile. So a hike at 4.5 km/h is measured against 5 km/h (permanently "behind"), a 15 km/h ride against 5 km/h (absurdly "ahead"), a run against 5 — while the card's **recommended** pace cell does use the activity table. Two numbers derived from two different bases can therefore appear in one card.

**What "realistic" needs, in order:**
1. **Activity** — always pass `baseKphForActivity(draft.activity)` into `checkInPace` / `etaForProfile`. The table already exists; not passing it is a bug, not a design choice.
2. **Terrain** — pass the route's elevation profile so grade adjusts the planned pace (the engine supports it; several callers do not supply it).
3. **Load** — the draft carries `packWeight` and `GearPackCore` knows the packed weight, but `PaceEngine` has no weight input: a daypack and a 15 kg expedition pack get the same base. A load factor belongs in `PaceEngine` as an option (Phase C), never a widget constant.
4. **Intensity / custom activity** — `effortGradeOf` already grades the trip and the pace engine does not read it; a custom activity has no base at all and falls back to the walker. For those, the plan's distance ÷ hours is the honest answer, labelled "from your plan".
5. **Planned break allowance** — the plan is moving time only, so *any* break makes the trip "behind" by construction (§3.10).
6. **Moving vs elapsed** — `checkInPace` divides by elapsed; a break counts as walking (§3.7). Compare moving against moving, or label which clock is in the number.

**Labels are part of the number.** A pace is "planned", "actual so far" or "projected"; an ETA is an estimate until two located check-ins exist; a return is "projected" when it includes remaining legs plus break allowance (§3.9). No surface prints an unlabelled figure.

**Ownership:** `PaceEngine` owns the arithmetic; the projection owns the composed fields (`remainingMovingMin`, `projectedReturn`, `returnDelta`); surfaces format only.

**When pace is not relevant:** very short trips, no route/waypoints, or fewer than two valid check-ins — show the plan's schedule/ETA only, never a pace number.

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

Every one of these reads `WaypointCheckins`; no two agree. The causes are derivations, not data:

1. **Each surface counts its own waypoints.** The widget counts its waypoint list (`2/2`); the companion card (`_trailProgress`) resolves the current pointer and derives `pos / total`, and a finished route has no current pointer — so it reads `0%` and invents a "next" stop with a check-in action.
2. **Unknown distance renders as zero.** A hand-built chain carries no distance or elevation, so the widget prints `0,0 km` and three `--` cells; the Active Trip route tab already says "distance unknown" instead.
3. **The round trip is modelled as a second waypoint.** `Return to X` is the origin carrying the return *role*; counting it inflates the denominator (`2/2`), produces "Route complete" on a trip that never moved, and prints a start time as its own planned return.

**Rule (added to §5):** `progress`, `complete`, `current stop`, `distance-known` and the offered action come from **ONE projection** — Phase 0's `TrailProgress`/`TrailTimeline` — and every surface only formats it. No surface counts its own list, and no surface infers "done" from the absence of a pointer.

**Minimum fixtures for that projection:** one-point round trip fully checked; one-point round trip part-checked; one-way fully and part-checked; one-way with unknown distance; loop whose final stop is the start; an early finish; route with real distances; route with unknown distances; nothing checked; everything checked; a stop marked camp or resupply. Shapes are enumerated in §3.8 — every fixture names its shape, because "done" means something different in each.

### 3.5 Round trips and one-point routes: the return is a role, not a waypoint

- `WaypointCheckins` already models a return role (`RETURN_WP_ID`) alongside the destination, so a one-point round trip can be checked out and back without a second place. A one-way trip has no such role and must not be given one (§3.8).
- The UI currently materializes both as rows ("Planned start / check-in: X", "Return to X") with identical timestamps and identical names.
- Keep the role; never present it as a second **waypoint**: no second pill, no `+1` in the count, no second row in the chronology — one arrival plus one return, labelled by role.
- `planned return == start` is a plan with no duration, not a return at the departure minute. State "planned return: not set" instead of printing the same timestamp twice (the companion card already refuses to invent unknown values).
- Progress for a one-point round trip is 0% before departure, 50% after the outbound check-in, 100% after the return — never `0% / 1 of 1` with a check-in offered for a completed route.

### 3.6 Where "where am I" and "where next" live

Two questions, two fields, two homes. Today one helper answers both and the hero prints both, one row above a card that prints one of them again.

| Question | Home | Source | Not here |
|---|---|---|---|
| Where am I right now? | Hero footer band | last recorded arrival + `n / total`; `Started at <origin>` before the first check-in; `Finished at <last> · n / n` after the return | the card (its next row looks forward); the dashboard widget (a dot on the preview map only) |
| What is next, and when? | Companion card | projection's `next` + composed ETA | the hero — the `next:` span is removed, it repeats the card one row below |
| What happened, in order? | Trail chronology | projection events | the hero |
| Where is that on the ground? | Trip Route full panel | map centred on the last arrival, next leg emphasised | the card; the Conditions card |

**Consequence for the source:** `atCurrentLocation`'s first-unchecked pointer *is* the next stop, so it cannot supply "where I am". The projection exposes both — `lastArrival` (last check-in, else the origin) and `next` — and the hero reads `lastArrival` only. Completion is a **state of the band**, not a reason to hide it; a finished trip says so in the place that always answered "where am I".

**Anything else for the hero?** No. Phase, CTA, checks and safety copy are already its own; progress %, pace, ETA, sunset and the pause control all have an owner one row below or one tab away. The hero's job is to be true at a glance, not to be a second dashboard.

### 3.7 What break (pause) mode changes

- **One state, one writer.** `WaypointCheckins.activeTripBreak` is the only read; `toggleTripBreak` / `endTripBreak` the only writes. Surfaces render it and never keep a copy.
- **Where the control lives:** the companion card (always visible) and the chronology's NOW row — the same rule as check-in, one action with several entry points, never two in one view. The dashboard widget's break row goes (§6.4); the compact dialer's suggestion goes when the two renderers merge (§6.5). The hero may state `On break · 22 min` in the hint row **only** when no safety copy or owed review owns that row.
- **Pause freezes moving time, not progress.** A break does not complete a stop, does not move the pointer, and must not advance `%`.
- **The ETA freezes at pause start** and is labelled `paused`; a countdown that keeps ticking while the walker sits still is a false claim. On resume it recomputes from moving time.
- **Pace is labelled by its denominator.** `checkInPace` is elapsed-time today, so the card says "elapsed" until `PaceEngine` gains a moving-time variant (Phase C). Never subtract break minutes inside a widget.
- **A check-in closes an open break** at the check-in timestamp (the walk resumed), one write per fact; an explicit **End break** remains for stopping without arriving anywhere.
- **Long pauses state the cost once, not a nag:** if the frozen ETA plus the pause crosses the daylight buffer, the card's advisory line says so, and nothing blocks or re-confirms.

### 3.8 Trip shapes — one-way, round trip, loop, minimal route

§3.5 settles the return *role*; it does not say which terminal state "done" means. Each shape needs one, and every surface reads it from the same place.

| Shape | Plan | Checkpoints (`n / total`) | 100% at | Card's timing line | Chronology's last row |
|---|---|---|---|---|---|
| **One-way A→B** | N stops, no return role | N | destination checked in | `Planned finish 12:30` | `Arrive B · 12:30` |
| **Round trip A→A** | N outbound stops + return role | N + 1 | return checked in | `Back by 15:10` | `Returned to A · 15:04` |
| **Loop** (A→…→A as a real final place) | N stops, last one is A | N | last stop checked in | `Back by 15:10` | `Arrive A · 15:04` |
| **Minimal route** | 1 waypoint (out-and-back) or 2 (A→B) | 2 either way | as above | `Back by …` / `Planned finish …` | `Returned …` / `Arrive B …` |

**One progress formula for all shapes:** `%` = completed leg distance ÷ planned leg distance, where the return role counts as the final leg — a one-point round trip is 50% outbound and 100% back, and a multi-stop round trip is not complete when the last outbound stop is reached. Where distance is unknown, the same formula runs on legs (completed ÷ planned, return counted as a leg). `complete` is therefore defined by the plan's **terminal checkpoint being recorded**, never by "no unchecked pointer remains" — that inference is the bug in §3.4.

**One-way trips have no return, so nothing may invent one:** no `Back by`, no `planned return: <start>`, no return row in the chronology, no `Check In Return`, and the hero's finished state names the destination (`Finished at Refugio · 4 / 4`). The dashboard widget's timing line follows the same rule.

**A one-way trip's `total` excludes a return checkpoint**, so hero `n / total`, the card's `x / N stops` and the chronology's count all agree without a `+1` (§3.4, cause 3).

**Finishing early is a fact, not 100%:** a trip ended before its terminal checkpoint keeps the `%` it actually reached, is stamped `finished early`, and says so in the chronology and on the card. The lifecycle records the decision; the projection does not round it up, and no surface may back-fill check-ins to make the number look planned.

**Out of scope:** multi-day through-hikes stitched from several plans, and a return leg that differs from the outbound (lollipop with a different descent). The formula above supports them only when the plan models them as stops; this doc introduces no new plan model.

### 3.9 Ahead or behind the estimated return

`checkInPace.minutesAhead` answers "how am I doing at the last check-in" — it compares elapsed time so far against the planned time for that distance, and stops there. It does **not** answer "will I be back when I said". The projection does:

1. `remainingMovingMin` — `PaceEngine.etaForProfile` over the remaining legs with the activity base and the elevation profile; adjusted by the actual trend only when a real sample exists (≥2 located check-ins).
2. `breakAllowanceMin` — the planned breaks still ahead (§3.10), not the ones already taken.
3. `projectedReturn` (or `projectedFinish` for a one-way, §3.8) = now + `remainingMovingMin` + `breakAllowanceMin`.
4. `returnDelta` = projected − planned. Positive = late, negative = early.

**Presentation rules:**
- **Under 5 minutes is "on plan"**, not "3 min ahead" — schedule noise is not news.
- **One statement per surface.** The card puts it on its timing line: `Back by 15:10 · proj. 15:34 (+24)`. The chronology puts it on the AHEAD row: `Projected return 15:34 · +24 min`. No banner, no badge repeated in three places.
- **The dashboard widget does not show the delta.** It is a read-only summary (§6.4) and already shows the plan.
- **Fewer than two located check-ins → `On plan (est.)`**, never "ahead": without a sample the only honest statement is the plan's own estimate.
- **Late is measured against the daylight buffer, not against zero.** `+24 min` with 4 h of light is information; the same delta at dusk is an advisory, and it is the advisory that changes colour.
- **Paused:** the projection freezes (§3.7); on resume the paused minutes enter the projection once, not the pace.
- **Multi-day:** the buffer in the previous bullet is the **day's** buffer (§3.11). A five-day trip has five deadlines; one sunset for the whole plan is not a deadline.

### 3.10 Suggested breaks in the chronology

Breaks are recorded by hand today and suggested by nobody — the store exists (`WaypointCheckins`), no cadence helper does. The chronology should **suggest**, never invent:

| Input | Source | Effect |
|---|---|---|
| Activity cadence | activity + a small cadence table (hike 45–60 min, run 20–30, ride ~90 as **starting defaults to validate**, not physiology) | sets the interval |
| Intensity | `effortGradeOf` | high effort shortens the interval |
| Terrain | elevation profile | a sustained climb earns the break at the top, not mid-slope |
| Intake plan | hydration/nutrition plan | water or meal due → the break doubles as the intake moment |
| Daylight | weather/sun | never suggest something that pushes the projected return past sunset |

**Rules:**
- Suggestions are **estimated events** (`estimated: true`, `kind: 'break-suggested'`) in the AHEAD section, visually distinct from a logged break, with one action: **Start break** (the existing store write).
- **One at a time.** The next appears after the previous is taken or the cadence moves on. No countdown, no repeated nudge.
- **Never persisted, never auto-started**, never a check-in, never a mark.
- **Suppressed** while a break is open, on the last leg, and when the projection is already late enough that the honest advice is to keep moving — in that case the advisory says so instead of offering a break.
- **Dismissal is per trip**; a suggestion ignored twice stops being offered for that trip. A hint nobody accepts is noise. Keep that memory session-scoped (trip id → dismissed kinds): writing it onto the draft would bump the saved plan for a UI preference.
- **A break with no allowance moves the return.** If the plan has no `breakAllowanceMin`, accepting a suggestion must state that the projection grew by that much — otherwise the return time slips silently.

### 3.11 Overnight: camp, sleep, and breaking camp

Camp exists today as a **plan mark** (`td_camp_stops` through `WaypointCheckins`, drawn by the shared classifier). Nothing records that the night *happened*: a multi-day trip has no "camped here", no "broke camp", and no day boundary in its execution record. That is not cosmetic — the pace math would treat the night as walking. Two check-ins either side of a 12-hour night produce a pace of a few hundred metres per hour and a return projection days late.

**Three facts, three homes:**

| Fact | Kind | Where |
|---|---|---|
| "There is a camp at Refugio (night 1)" | plan mark | `td_camp_stops` — exists today, per stop, editable |
| "We are camped at Refugio for the night" | execution, `camp-in` | check-in record, new `kind` |
| "We broke camp at 07:05" | execution, `camp-out` | check-in record, new `kind` |

**Record shape** — the schema change §3.1 already defers: `{ wpId, routeKey, timestamp, lat?, lon?, kind: 'arrive' | 'depart' | 'camp-in' | 'camp-out', dayIndex }`. Migration: existing records become `kind: 'arrive'`. `camp-out` never moves the pointer, and **`camp-in` does not move it either** — only an `arrive` at a checkpoint advances progress, so pitching a tent off-plan cannot tick a stop. `depart` stays in the enum, unwritten: nothing creates one until the "I'm on the trail" shortcut §3.1 defers is built.

**Rules:**
- **A camp mark is a plan; `camp-in` is the fact.** Marking a camp must not imply arrival (§7.5), and a `camp-in` somewhere unmarked is allowed — the plan is editable, the night is not negotiable.
- **The overnight is not a break.** Breaks are pauses inside a walking day; a night is a day boundary. Never log the night as a break, never let the break store hold it, never show it in the card's pause state.
- **A day is a segment, not a date.** `dayIndex` runs from one `camp-out` (and the trip start) to the next, so a trip started at 22:00 and camped at 23:30 is still day 1, and a nap before midnight is not a new day.
- **Pace never spans a night.** `paceSummary` / `checkInPace` segment at `camp-out`, and at any `dayIndex` change: actual pace is the **day's** moving pace, and the projection adds the next day's plan. A two-day trip is compared against each day's plan, not one elapsed window.
- **The clock states both.** Total elapsed keeps running (`⏱ 1 d 04:12`), and the day is stated once: `Day 2 · 01:23 moving`; while camped, `At camp · 12 h 25 m`.
- **Projected return across days** uses the plan's day boundaries: `Back by 15:10 (day 3)`; ahead/behind compares today's projected finish first, the whole trip second.
- **Sunset is per day.** The buffer that matters is tonight's (camp before dark) and tomorrow's (finish before dark) — one sunset number for a multi-day trip is wrong.
- **Suggested breaks reset at `camp-out`**, and none are offered while camped; the first after departure follows the morning cadence (§3.10).
- **Late arrival or late departure is normal:** camp-in after dark is an advisory (headlamp, shelter), not a failure; a late `camp-out` shifts the day's projection, never the recorded plan.
- **Chronology:** two rows and one band — `18:40 Arrived camp · Refugio (night 1)`, `Overnight · 12 h 25 m` (non-interactive, collapsed, not a blank gap and not a break row), `07:05 Broke camp · day 2`.
- **Completion** is still the plan's terminal checkpoint (§3.8); breaking camp on the last morning is not arriving anywhere.

### 3.12 Abort, and returning home

"Finish" is the only exit today: the lifecycle vocabulary is `lock / unlock / complete / clear`, and the finish CTA runs `atCompleteTrip` → `globalFinishMission` → summary + debrief. There is no way to say "I am stopping here" without pretending the trip was completed, and no way to say "I am walking back to the car" at all.

**Three intents, three states:**

| Intent | Meaning | Lifecycle | Progress | Terminal? |
|---|---|---|---|---|
| Finish | the plan's terminal checkpoint is recorded | `complete()` | 100% (or the shape's terminal, §3.8) | yes |
| **Abort** | the user stops where they are | `abort()` | the `%` actually reached, frozen | yes, early |
| **Return home** | the user walks back to the origin/trailhead | unchanged (still active) | unchanged — the home leg is off-plan | no, until they arrive and finish |

**Abort rules:**
- `abort()` is a lifecycle transition, not a delete: every check-in, break and mark survives, nothing is rolled back, and the trip is stamped `finished early` (§3.8) with `abortedAt`.
- **Never inferred.** Overdue, sunset, a hazard, lost GPS — all may advise; none may abort. It is a two-step user action behind the shared confirm dialog, never a primary CTA and never on the card's first row.
- The card's aborted state states facts and no promise: `Aborted 14:12 · 2 / 4 stops · 6.2 km`. No percentage is rounded up, no return is projected, no check-in is offered.
- The chronology ends with `14:12 Trip aborted · Collado Alto` and keeps every earlier row.
- **Reversible:** `reopen()` returns the trip to active with the same records; the wrap view offers it while the trip is the latest one. Aborting must not be the end of the data.
- A reason is optional and never required to leave (`weather / injury / time / other`); no free-text field on the abort path.

**Return-home rules:**
- It adds an **execution-only leg** from the last recorded position to the plan's origin. The plan is not rewritten, no waypoint is appended to the draft, and `%` does not move because the leg is off-plan.
- The leg uses the same geometry helpers as the plan and is labelled `off-plan` wherever it appears. A straight-line estimate is allowed only when there is no route geometry, and it says "straight line".
- Card: `Next Trailhead · back home · ETA 16:20 (off-plan)` replaces the planned next stop; the projected return becomes the projected arrival at the trailhead.
- Chronology: `14:30 Returning to Trailhead · off-plan · ETA 16:20` in NOW, with the planned AHEAD rows still visible but visibly superseded.
- On arrival the card offers **Finish** (early) and **Abort** — reaching the trailhead is not a completion record by itself. A one-way trip can return home the same way; its origin is simply not on the route.
- Return-home is not offered with no recorded position (there is nothing to measure from); it starts from the last check-in, else the origin.
- **Offline:** both transitions are local and must work with no network; the outbox carries trip state, not a new entity type.

### 3.13 Undoing a check-in (and correcting a time)

Today the check-in store is append-only: `recordCheckin` concatenates and trims to `MAX`, the API exposes `loadCheckins`/`saveCheckins` but no remove, and the pointer, `%`, pace and ETA all read from whatever is there. A mis-tap on the wrong stop is permanent until storage is cleared — and it changes the answer on every surface at once.

**Owner operations (in `WaypointCheckins`, nowhere else):**
- `removeCheckin(list, { wpId, routeKey, timestamp })` → a new list, announcing the same event so every reader recomputes.
- `updateCheckin(list, { wpId, routeKey, timestamp }, patch)` → for a corrected timestamp (clock drift, a check-in logged from the car park).
- `removeBreak(list, id)` — the break store gets the same treatment; ending a break is not a correction for a break that never happened.
- Idempotent: removing a record that is not there is a no-op, not an error.

**Interaction rules:**
- **The last check-in undoes instantly**, with an undo toast (`Checked in at Fuente del Prado · Undo`, ~10 s) and the same action on the chronology row. No confirm for the newest record — it is the common mistake and the cheapest to reverse.
- **Older records ask.** Undoing anything but the latest changes the whole history, so the shared confirm names the cost: "Removes this check-in. Progress and pace will be recalculated."
- **Nothing is silently rewritten.** Every removal or update announces `td:waypoint-checkin`; the projection, the card, the hero band, the widget and the chronology all re-read. No surface caches progress across the event.
- **Pace falls back honestly:** removing down to one located check-in returns `{ ok: false }` and the card goes back to "Check in twice to track your pace" — never to the previous insight.
- **Undoing the return check-in** un-finishes the trip: the lifecycle returns to active through `reopen()` (not by leaving `complete` set with a missing record), and the card stops claiming completion.
- **Corrections are not deletions:** a wrong time is fixed with `updateCheckin`, keeping the record's identity, so the chronology does not show a gap where a real arrival happened.
- **`camp-in` / `camp-out` undo re-segments the day (§3.11):** removing a `camp-out` merges the days and the pace window grows; removing a `camp-in` leaves a day with no night, and the card says so rather than inventing one.
- **Never** `localStorage.clear()` or a whole-store rewrite as an undo path; `resetOwned()` stays a nuclear flow.
- Accessibility: the toast is keyboard-reachable and announced politely, and never the only route — every past row in the chronology exposes its own undo.

### 3.14 Abort help: what it may offer, and what it must not promise

The instinct is right — an abort is a moment, and a moment needs a next step. But "nearest town / bus stop / taxi / Uber" is not one feature: it is five tiers — one offline card and four that depend on signal — with different data, different connectivity and different honesty. Shipping them as one row of buttons would manufacture help that does not exist.

**What already exists (verified):**
- `td_user_profile.emergencyName` / `emergencyPhone`, edited in Profile → Emergency Contact, is surfaced by the active-trip SOS dialog with a sanitized `tel:` link and coordinates through `CoordFormatter`.
- `fetchNearbyLocations` (server RPC) answers nearby POIs from OpenTripMap, falling back to OSM Overpass and then Wikipedia geosearch — a **degraded** answer the Discovery panel already labels. It needs network.
- `navigator.share` is already used for one-off shares elsewhere; nothing runs in the background.

**What is not true today, and must not be implied:** the app does **not transmit anything to anyone**. Current copy says "SOS channel armed" and "The app SOS button sends your location + trip details"; it builds a dialog with a phone number and coordinates. Either the transmission exists or the copy says "call your contact". A safety promise the code cannot keep is the worst defect this document can record.

**Tiers, in the order a person actually needs them:**

| Tier | Offer | Needs | Failure state |
|---|---|---|---|
| 0 | **Safety card** — trip name, last check-in + time, coordinates (DD and DMS, copy button), planned return, emergency contact, "copy as message" and an `sms:` compose with the text prefilled | nothing: generated at deploy, cached | always available, battery-cheap |
| 1 | **Call emergency contact** — one tap, `tel:` from the profile | a saved number | "No contact set" → Profile · Emergency |
| 2 | **Emergency services** — explicit, labelled with the number, never auto-dialled | — | always shown, and the number is not guessed silently |
| 3 | **Reach people** — nearest settlement, nearest road, nearest public transport | network + POI data | "Offline — no nearby places", with the last cached answer and its age |
| 4 | **Commercial transport** — a taxi number if the data has one; a ride-hail link only with coordinates and network | network + availability | "No service found here" — never a dead button implying a car |

**Rules:**
- **Tier 0 is the product.** It works on one bar, with no account and no permission prompt, and it is the only part that must never degrade. Generate it at deploy (refresh on each check-in), keep it in memory, render from cache offline.
- **Never auto-dial, auto-SMS or auto-share.** Every tier is a tap: no countdown, no auto-scroll, no modal that traps.
- **One-off sharing only.** Coordinates leave the device when the user taps share/copy/SMS — never in the background, never in a URL built for analytics, never in a log line.
- **Do not invent availability.** Ride-hailing does not exist in most places an abort happens; a link that opens an app to "no cars nearby" is worse than a sentence saying there is no service. Nearest town and bus stop also need a transport category the discovery taxonomy does not have (§7.38).
- **Label degraded data.** If the POI answer came from Wikipedia geosearch rather than OpenTripMap/Overpass, say so, with distance and the age of the answer. "3.2 km, from OSM, 4 h old" beats a confident pin.
- **Emergency numbers are not guessed.** The plan's country is not a reliable proxy for where the phone is; show "112 (EU) / 911 (US)" as labelled choices, or the number the user's own region implies. Never a silent wrong number.
- **Satellite SOS is a handoff.** If the device has it (iPhone/Android satellite SOS, a paired inReach), link to the platform feature and say the app cannot place it.
- **Help is not behind abort.** The SOS entry point stays on the active card and panel; abort offers the same sheet, it does not own it — nobody should have to end a trip to ask for help.
- **Abort is not a prerequisite for help, and help does not end the trip.** Abort stays a separate, reversible action (§3.12).
- **Battery and glare:** no live map on the sheet (tiles are the expensive part), a static cached thumbnail at most, high-contrast text, 44 px targets, no timed UI.
- **No medical advice** beyond pointing at the first-aid guidance already in Travel Helper; no response-time promises, no "help is on the way".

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
| Suggested break (estimated) | activity cadence + intake + terrain + daylight (§3.10) | "Break suggested 10:45 · 20 min" — one action, never recorded until taken |
| Projected return / finish | projection (`remainingMovingMin` + `breakAllowanceMin`) | "Projected return 15:34 · +24 min vs plan" |
| Camp-in (night) | check-in store, `kind: 'camp-in'` | "Camped at Refugio 18:40 · night 1" |
| Camp-out | check-in store, `kind: 'camp-out'` | "Broke camp 07:05 · day 2" |
| Overnight | derived from `camp-in` / `camp-out` | one collapsed band — never a break row |
| Abort | lifecycle `abort()` (`finished early`) | "Trip aborted 14:12 · 2 / 4 stops" |
| Return home | execution-only off-plan leg | "Returning to Trailhead · ETA 16:20" |
| Check-in undone | store removal + `td:waypoint-checkin` | the row disappears; progress, pace and projection recompute |
| Abort help opened | local sheet, no store | the safety card tiers, with no timeline row of its own (§3.14) |
| Remaining to destination | Route remaining + composed ETA (PaceEngine) | "To destination: 6 km · ETA 16:20" |
| Environmental constraint | Weather/sun data | "Sunset 19:42 · buffer 3 h 22 m" |
| Completion / return | `tripLifecycle.complete()` + `mission_completed_at` | "Finished 18:10" |

**UX notes:**
- Show **past (actual)**, **now**, and **upcoming (estimated)** with a clear visual distinction.
- Actions are contextual and delegated ("Check in", "Log water", "Start/end break"); the timeline calls the canonical owner and never persists its own copy.
- Live updates come from the stores' own events (`td:waypoint-checkin`, break/resupply/camp events, intake writes, lifecycle transitions). Recompute the projection on those, not on a timer.
- Announce at most meaningful changes (`aria-live="polite"` on the "next" line), never every clock tick.
- Escape every user-sourced label (place names, notes) at the output boundary.

### 4.1 Worked example — one trip, every surface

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
~10:45 Suggested break · 20 min (est)                 ☕
~11:20 Refugio                                        ⛺ Camp
15:10  Planned return · Trailhead
15:34  Projected return · +24 min vs plan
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
  Projected return 15:34 (+24 min) · inside the daylight buffer
Log
  [ 💧 Water ]  [ 🍎 Meal ]  [ ☕ Start break ]
Open  [ Trail chronology ]  [ Conditions ]
```

Readiness pillars, the departure gate and the blocker-repair flow are pre-trip only; on trail the panel is the operator: next stop, check-in, marks, log actions, advisories.

#### D. Trip Dialer — compact dashboard widget, on trail (today a separate renderer; §6.5 merges it)

```
[🧭] Trip Dialer                              [⛶] [▾]
⏱ 01:23                             Back by 15:10 · proj. 15:34 (+24)
6.2 / 18.4 km · 34%                 ▓▓▓▓░░░░░░
Next Collado Alto · ETA 10:30                [Check in]
Pace  4.1 km/h actual · 4.4 plan
All stops →
```

#### E. Active hero footer — one "where I am" line

```
┌ hero footer (on trail) ──────────────────────────────────────────┐
│ 📍 At Fuente del Prado · 2 / 4                            ›       │
│                                  [ LOG MY TRIP IN JOURNAL ]      │
└──────────────────────────────────────────────────────────────────┘
```

No `next:` span, no progress, no pace: the card directly below answers those. Before the first check-in the same band reads `Started at Trailhead · 0 / 4`; on a finished trip `Finished at Trailhead · 4 / 4` instead of hiding.

#### F. Trip Route full panel — the ONE interactive map

```
TRIP ROUTE — Sierra Loop                            [×] [⛶]
┌───────────────────── map ─────────────────────────────┐
│  ● Trailhead ── ● Fuente ── ◉ you ── ○ Collado Alto … │
└───────────────────────────────────────────────────────┘
◉ Fuente del Prado   💧 Water source      Arrived 08:58
2 / 4 stops · 6.2 / 18.4 km · next Collado Alto (5.7 km)
[ Check in at Collado Alto ]    ⛺ camp    🛒 resupply
```

Centred on the last arrival, next leg emphasised. This is the only surface that pans, zooms or edits; the dashboard widget keeps a static preview of the same map (§6.6).

#### G. The same card, paused

```
[🧭] Trip Dialer                              [⛶] [▾]
⏱ 01:40 · paused 17 min                     Back by 15:10 · proj. 15:34 (frozen)
6.2 / 18.4 km · 34%                 ▓▓▓▓░░░░░░
On break since 09:05 · 17 min            [End break]
Next Collado Alto · ETA 10:30 (paused)
All stops →
```

and the chronology's NOW row in the same moment:

```
─────────────── NOW 09:22 · PAUSED ───────
09:05  Break started · 17 min so far
       [ End break ]
NEXT   Collado Alto · 5.7 km · ETA 10:30 (frozen)
```

Progress stays at 34%; the clock keeps running; the ETA does not.

#### H. The same route as a ONE-WAY trip (finish at Refugio)

The shape changes what the surfaces are allowed to promise, not their layout:

```
[🧭] Trip Dialer                              [⛶] [▾]
⏱ 01:23                     Planned finish 12:30 · proj. 12:54 (+24)
6.2 / 18.4 km · 34%                 ▓▓▓▓░░░░░░
Next Collado Alto · ETA 10:30                [Check in]
Pace  4.1 km/h actual · 4.4 plan
All stops →
```

```
TRAIL — Sierra Loop (one-way)                        [⛶]
…
─────────────── AHEAD ──────────────
~11:20 Refugio                                   ⛺ Camp
12:30  Planned finish · Refugio
19:42  Sunset · 7 h 12 m after the planned finish
```

Hero: `📍 At Fuente del Prado · 2 / 4` (four checkpoints, no return added). Widget: `Planned finish 12:30` in place of `Planned return`. At the end: `Finished at Refugio · 4 / 4` and 100% when the destination is checked in. Nothing anywhere offers a return.

#### I. Overnight at Refugio (day 1 → day 2)

```
[🧭] Trip Dialer                              [⛶] [▾]
⏱ 1 d 04:12 · Day 2 · 01:23 moving   Back by day 3, 15:10
6.2 / 18.4 km · 34%                 ▓▓▓▓░░░░░░
Next Collado Alto · ETA 10:30                [Check in]
Pace  4.1 km/h actual (day 2) · 4.4 plan
All stops →
```

```
TRAIL — Sierra Loop                                  [⛶]
…
18:40  Arrived camp · Refugio                    ⛺ night 1
       Overnight · 12 h 25 m
07:05  Broke camp · day 2
──────────── NOW · day 2, 09:07 ────────
…
```

While actually camped the card replaces the next/check-in row with `At camp · night 1 · leave by 07:00`, drops the pause control (the night is not a break, §3.7), and keeps the day's progress untouched. Pace on the morning after is the **day's** pace, never the average over the night (§3.11).

#### J. Aborted at the col — and the undo that is missing today

```
[🧭] Trip Dialer                              [⛶] [▾]
⏱ 06:12 · aborted 14:12            2 / 4 stops · 6.2 km
No return projected — the trip ended here
[ Reopen trip ]                      [ View wrap → ]
```

```
TRAIL — Sierra Loop                                  [⛶]
…
14:12  Trip aborted · Collado Alto                    ⛔
       (nothing after this row)
```

And the mistake that currently has no answer: a check-in recorded at the wrong stop survives every attempt to fix it — the row stays ticked, `%` stays wrong, and the pace sample includes a place the user never reached. §3.13 is that answer; without it the app demands precision it gives nobody a way to repair.

And the help the abort is actually for — offline first, one tap per tier:

```
┌ Need help? ──────────────────────────────────────────────┐
│ 📍 Collado Alto · 10.8 km · 38.9123, -3.9876      [copy] │
│ 🕐 Last check-in 08:58 · Fuente del Prado                │
│ 🏁 Planned return 15:10 · 2 / 4 stops reached            │
│ [ Copy as message ]             [ SMS my contact ]       │
│ 📞 Call Maria · +34 600 123 456                          │
│ ☎️ Emergency services — 112 (EU) / 911 (US)              │
│ 🏘 Nearest town — 6.4 km · OSM, 4 h old   (needs signal) │
│ 🚕 Taxi — none found here                                │
└──────────────────────────────────────────────────────────┘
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
| Planned return / finish | draft schedule + trip shape | mini ("Back by" vs "Planned finish"), chronology, dashboard widget |
| Trip shape + terminal state | plan (return role present?) → projection | card's timing line, hero's finished state, chronology's last row (§3.8) |
| Current location | last check-in + projection | hero band; full-panel map pin |
| Pause state + control | break store (one writer) | card; chronology NOW row; hero hint **only** when the row is free |
| Overnight / day boundary | check-in store (`camp-in` / `camp-out`) | chronology band + card day line; never the break state |
| Map | route geometry + Leaflet helpers | Trip Route full panel (interactive); dashboard widget (static preview) |

**Tab exclusivity is the duplication guard:** Briefing (mini card) and Trail (chronology) are never visible together, and the dashboard widget is a different context. Within one view, each fact appears exactly once.

---

## 5. Responsibility split (recommended)

| Surface | Owns | Reads | Timeline responsibility |
|---|---|---|---|
| **Trip Designer** | Draft, route plan, waypoints, schedule inputs | Weather/route helpers | No live timeline; provides planned baseline |
| **Trip lifecycle store** (`src/stores/tripLifecycle.mjs`) | Locked/completed state + its two keys; transition vocabulary (`lock / unlock / complete / clear` + `abort / reopen`, §3.12) | — | The ONE owner of "trip started / finished / aborted" state |
| **Check-in corrections** (`WaypointCheckins`) | `removeCheckin` / `updateCheckin` / `removeBreak`, one announcing event (§3.13) | — | The only writer of a correction; every surface recomputes |
| **Deploy flow** | `mission_deployed_at`, `mission_completed_at` stamps | Draft | Provides the start/finish timestamps (consolidation gap, §2.2) |
| **Active Trip view** | Orchestration, step layout, widget mounting, "now" for its own cards | `TripLifecycle`, `mission_deployed_at`, all stores | Hosts the Trail-tab chronology; passes state in |
| **Active hero + footer** | Phase, CTA, pre-departure checks, safety copy, and ONE "where I am" line (last arrival + `n / total`) as a door | `lastArrival` from the projection, checks predicates | **Orientation only** — no next stop, ETA, progress or pause control (§3.6) |
| **Trip Route full panel** (`TripRouteFullWidget`) | Route rendering, check-in/break/camp/resupply actions, stop chips via the shared classifier | `WaypointCheckins`, route helpers, `TrailProgress` | **Operational surface**; states progress, never invents it |
| **Trip Route dashboard widget** (`TripRouteWidget`) | Map + route stats + one progress line + door (read-only) | `TrailProgress`, route stats | A **summary**, not a second operator (§6.4) |
| **Progress projection** (Phase 0) | Completion, current stop, `%`, distance-known, trip shape/terminal state, `remainingMovingMin`, `breakAllowanceMin`, `projectedReturn`, `returnDelta`, next action | Check-ins, breaks, route stats, plan shape, `PaceEngine` | **The only source of progress and projected return** for every surface above |
| **Weather Timeline widget** | Weather/hazard/sun event timeline | Weather/day-plan data | **Environmental timeline**; feeds sunset/hazard windows |
| **Trip Dialer** | Suggestions, readiness nudges, action dispatch | Facts/services from all domains | **Advisor layer** on timeline insight, not the log |
| **Compact dialer card** (dashboard `TripDialerWidget` active state + `TripDialerCompanionCard`) | ONE renderer for clock / progress / next / check-in / pace / pause, hosted by both contexts (§6.5) | Projection, break store | States the "now" answer once per view |
| **Hydration & Nutrition** | Intake/meal plans and logs | Journal/intake services | **Event source** for meal/hydration entries |
| **Trail Timeline (Phase A tab + full view; plugin only in Phase D)** | Presentation model + view state (filters, collapsed groups) | Lifecycle stamps, check-ins/breaks/marks, intake events, weather/sun, `PaceEngine` ETAs | **Unified chronology UI** — composes, never persists domain facts |
| **Camp execution** (`camp-in` / `camp-out`) | One record kind in `WaypointCheckins`, plus the day boundary the pace math needs | Camp plan marks, check-ins | Supplies the overnight band and day segmentation (§3.11) |
| **Abort help / safety card** (§3.14) | Tier 0 offline card + prefilled SMS, tier 1 `tel:` link, tier 2 emergency numbers, tier 3–4 network-bound places | Profile contact, coordinates, trip state, POI service | **Never transmits on its own**; one tap per tier, degraded data labelled |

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
| Break row + button | No | The card and the chronology NOW row own the control (§3.7); a read-only widget neither states nor toggles a pause. |
| Waypoint pills | No | They duplicate the chronology, list the synthetic return and inflate the count; the mini map already shows the shape. |
| Check-in / mark controls | Never | The dashboard widget is read-only plus a door. One operator per context. |

**One operator per context:** the Active Trip route pane operates on trail; the Trip Route full panel operates from the dashboard; the dashboard widget never mutates. That is the simplification that makes the timeline safe to add — otherwise a reader can complete the trip in three places and see three different answers.

### 6.5 Two compact renderers, one card

`TripDialerWidget`'s active state and `TripDialerCompanionCard` are two implementations of one question. Keeping both means every decision in this doc has to be made twice, and they have already diverged: the card applies the one-progress rule and has no pause state; the stepper has a pause toggle, its own counting and its own next-stop markup.

**Verdict: one renderer, two hosts.** The dashboard slot and the Active Trip briefing column mount the same card component; `TripDialerWidget` keeps idle/prep/wrap and the suggestion engine. If a phased compromise is needed, the stepper's duplicate clock/next/break block goes first and the card is mounted in its place — a door is better than a second opinion.

### 6.6 Where the route map and the current location live

- **One interactive map:** the Trip Route full panel (`TripRouteFullWidget`) — centred on the last arrival, next leg emphasised; the only surface that pans, zooms or edits.
- **One static preview:** the dashboard Trip Route widget's mini map (route shape + a current-location dot, click to open the panel).
- **Not on the companion card.** An always-visible map competes with the card's one job (what now) and drags Leaflet into a card that must stay cheap to re-render.
- **Not in the Conditions card.** Weather surfaces explain conditions; they do not own geometry.
- **The hero band is the door, not a map.** Tapping `At Fuente del Prado` opens the place details and the route panel at that stop; it never embeds a second map.
- **At completion** the pin stays on the last stop with a `Finished` state; no "route complete" banner anywhere except the card/chronology completion row (§6.4).

---

## 7. Gaps and implementation considerations

1. **Canonical event shape (read model):** `{ at, estimated, kind, source, refId?, label, metrics? }`, produced by one pure projection. No storage.
2. **Start timestamp ownership:** consolidate `mission_deployed_at` behind the lifecycle store (or one helper it exposes) before building elapsed/ETA on it. A timeline must not guess "started" from a page load.
3. **ETA ownership, split precisely:** `PaceEngine` returns **remaining moving minutes** (planned profile, adjusted by the actual trend when a sample exists); the projection adds `breakAllowanceMin` and the now/resume anchor and owns `projectedReturn` + `returnDelta`; surfaces format only. Do not grow a fourth ETA formula in the timeline.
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
15. **Hero current-location source (§3.6):** the band now reads `lastArrival` with a REACHED count, keeps `Finished at X · n / n` instead of hiding, and no longer prints the next stop. Before revision 12 it named the first-unchecked pointer ("where you are going") and counted its 1-based index as progress.
16. **Break consolidation (§3.7):** remove the Trip Route widget's break row and the compact dialer's break suggestion; render the state from `activeTripBreak` in the card and chronology and offer the control there. Two writers already share one store — the duplication is in presentation, which is cheaper to fix.
17. **Paused ETA and moving time (§3.7):** the projection needs `pausedSince` / `breakMinutes` / `movingMinutes`; `PaceEngine` needs the moving-time variant. Until then every pace number is elapsed-time and must say so.
18. **One compact renderer (§6.5):** merging the stepper onto the companion card is a refactor, not a redesign — do it before the card grows a pause state, or the pause gets implemented twice.
19. **Map ownership (§6.6):** one interactive map (route full panel), one preview (dashboard widget), no map in the card or the Conditions card. The hero band opens the panel; it does not embed a map.
20. **Shape is a plan field, not a guess (§3.8):** the projection must be told whether the plan has a return role; "no unchecked waypoint left" is not completion for a round trip and must never invent a return for a one-way.
21. **Early finish (§3.8):** the lifecycle needs the `finished early` stamp and the card/chronology need the copy for it. Without it the only honest options are a misleading 100% or a trip that never ends.
22. **Timing-line copy per shape (§3.8):** `Back by` and `Planned finish` are different claims. Today's "planned return" is printed even for plans that have no return, which is how a start time ends up shown as its own return (§3.4).
23. **Activity base in every pace call (§3.2):** the compact dialer now passes `baseKphForActivity`; the Trip Route widget still supplies no base and no elevation profile, so its ahead/behind line remains a 5 km/h artefact until it does.
24. **Load and intensity are not in `PaceEngine` (§3.2):** `packWeight` and `effortGradeOf` exist; the engine ignores both. Until the load factor lands, the pace is activity + grade only, and the label must not imply otherwise.
25. **Projected return does not exist yet (§3.9):** `minutesAhead` is about the last check-in, not the return. The projection needs `remainingMovingMin + breakAllowanceMin`, and every surface needs the `on plan` threshold so noise is not reported as progress.
26. **No break allowance in the plan (§3.2, §3.10):** with moving-only plan time, the first break guarantees a late return. Either the plan carries an allowance or the projection must add the breaks already taken — otherwise "behind" is a measurement artefact.
27. **No break cadence helper (§3.10):** suggestions need one pure source (activity + intensity + terrain + intake + daylight) with a per-trip dismissal memory that is not a new persistence key if it can live on the draft.
28. **Overnight is unrecorded (§3.11):** camp marks are plan-only. Without `camp-in` / `camp-out` a multi-day trip has no day boundary, and a pace spanning the night is meaningless. The record `kind` + `dayIndex` is the one schema change §3.1 defers — make it once, for departure and for camp.
29. **Pace segmentation (§3.11):** `checkInPace` must segment at `camp-out`; otherwise every overnight trip reads as catastrophically slow and the projected return is nonsense.
30. **Sunset per day (§3.11):** surfaces carry one sunset today. A multi-day plan needs tonight's and tomorrow's, and the buffer that drives advisories must be the day's.
31. **Camp copy and i18n (§3.11):** "camped", "broke camp", "night N", "leave by" are new user-facing strings in EN + ES; the overnight band must be non-interactive (not a button, not focusable).
32. **Abort state (§3.12):** `abort()` / `reopen()` exist in the lifecycle store with an `aborted` state and stamp, without touching the check-in records, and the Trail chronology now calls them: `Stop trip` sits at the foot of the rows behind the shared confirmation dialog, an aborted trip ends its chronology with `Trip aborted · finished early`, offers no check-in and no projected return, and carries `Reopen trip` with the same records. Still unbuilt: the wrap/debrief view does not yet offer the reopen while the trip is the latest one, and the companion card has no aborted state.
33. **Return-home leg (§3.12):** the plan must not be rewritten to model walking home. The projection needs an execution-only off-plan leg with its own projected arrival, measured from the last recorded position.
34. **Correct/remove API (§3.13):** `removeCheckin` / `updateCheckin` / `removeBreak` exist in the store (idempotent, selector-scoped, announced on save), and the Trail chronology's own rows now call two of them: each arrival and break row carries its undo, the newest record undoes on one press, an older one arms and names the cost, undoing the return record reopens a finished trip. Still unbuilt: `updateCheckin` has no surface (a wrong time can only be removed and re-recorded), and the toast is a statement rather than an undo button.
35. **Undoing a completion (§3.13):** removing the return check-in has to move the lifecycle out of `completed` through `reopen()`, not leave a finished trip with a missing record.
36. **Undo affordance and a11y (§3.13):** a toast is not enough as the only path. The chronology row carries undo, the toast is keyboard-reachable and politely announced, and older-record undo explains its cost before it happens.
37. **Offline transitions (§3.12):** abort, reopen and check-in corrections must work with no network and never block on a sync attempt.
38. **No transport categories in discovery (§3.14):** `fetchNearbyLocations` answers nature/landmark kinds; "nearest bus stop / town / taxi" needs a transport query with its own radius and an offline cache with an age.
39. **SOS copy overclaimed (§3.14):** "SOS channel armed" and "sends your location + trip details" described transmission that does not exist. Fixed in revision 13: the readiness row says "call them from the SOS button" and the Travel Helper copy says the button calls the contact and sends nothing automatically.
40. **The safety card does not exist (§3.14):** the offline artefact (trip, last check-in, coordinates, planned return, contact, prefilled SMS) is missing, so tier 0 is absent and every other tier assumes connectivity.
41. **Emergency-number policy (§3.14):** the country → short-code mapping and its fallback need an explicit source; the app must not guess from coordinates.
42. **No auto-dial / share consent tests (§3.14):** assert that mount performs no navigation and no `tel:`/`sms:`/share call, and that coordinates never enter logs or analytics.
43. **Ride-hail honesty (§3.14):** do not ship a provider link until availability can be stated; otherwise the honest empty state is the feature.
44. **Help i18n and a11y (§3.14):** tiers, failure states, "no service here", coordinate formats and the safety message need EN + ES, and the sheet needs focus management without a trap.

---

## 8. Suggested phased rollout

0. **Phase 0 — One progress truth (no new surface).** Build the projection (§3.4) and switch the existing readers onto it: the dashboard Trip Route widget's sub/stats/completion line, the companion card, the Active Trip route pane and the hero band's `lastArrival` (§3.6). Fix the unknown-distance and round-trip semantics (§3.5), remove the widget's duplicate controls (§6.4) and its break row (§3.7), and merge the two compact renderers (§6.5) so the card is the only "now" surface. Items 1–2 are the gate; the rest is dedupe and can land in any order. Add the correction primitives (`removeCheckin` / `updateCheckin` / `removeBreak`, §3.13) so the projection is never built on records that cannot be repaired, and pass the activity base and elevation profile into every pace call (§3.2) — the same route must compare against its own activity, not the 5 km/h default. Gate: a fixture per shape (§3.8) where every surface that states progress agrees, a completed round trip and a completed one-way both offer no check-in, a one-way shows no return anywhere, no surface toggles a pause except the card/chronology, and a hike and a ride each compare against their own base.
1. **Phase A — Read-only unified timeline (MVP).** One pure projection (`src/services/TrailTimeline.mjs`) + the Active Trip Trail tab (replacing the route tab's current content) + a full view. Composes planned schedule, lifecycle start stamp, check-ins/breaks/marks, intake, basic ETA, sunset marker (§4.1 shows the result), and carries `projectedReturn` / `returnDelta` / `breakAllowanceMin` so the card and the AHEAD row can state ahead/behind (§3.9). Also `abort()` / `reopen()` with the last-check-in undo (§3.12, §3.13), and the tier-0 safety card plus the one-tap call to the emergency contact behind abort (§3.14) — an early end and a mis-tap are both ordinary events, neither should require faking a completion, and help must work with one bar. The abort state reuses the lifecycle store (two keys there, no new store), no new plugin id, no fourth card.
2. **Phase B — Start accuracy.** Consolidate `mission_deployed_at` behind the lifecycle store/helper; keep the origin check-in **explicit** (no auto-check-in). Add the "not departed yet" affordance only as a UI correction, never a second record kind.
3. **Phase C — Domain event integration.** Timestamped intake/meal events on the chronology; actual-vs-planned pace labelled by source; break-aware moving time and the pack-load factor in `PaceEngine` (§3.2); break cadence suggestions (§3.10); multi-day execution — `camp-in` / `camp-out`, day-segmented pace, per-day sunset and the overnight band (§3.11); the return-home off-plan leg (§3.12); abort-help tiers 3–4 — nearby places and transport with degraded-data labelling (§3.14); Trip Dialer insights tied to timeline state.
4. **Phase D — UX refinement and, only if earned, a plugin.** Expanded chronology, filters (route/weather/nutrition/system), reminders; a dedicated plugin surface with its fixtures/gates/namespace cost paid deliberately.

---

## 9. Bottom line

- **Good idea:** a unified on-trail timeline materially improves situational awareness.
- **Correct architecture:** **Timeline (view) presents**, **WaypointCheckins + Trip Route operate route progress and marks**, **Hydration/Nutrition log intake**, **Weather Timeline explains conditions**, **Trip Dialer advises**, **tripLifecycle + deploy stamps own start/finish**, **PaceEngine owns pace/ETA math**.
- **Start:** the deploy stamp is the anchor. No automatic origin check-in — a check-in means "I am here", and the record cannot yet say otherwise.
- **Orientation:** the hero states where you *are* (last arrival, `n / total`); the card states what is *next*. The hero's `next:` line and the widget's break row are the two things that make one trip read three ways.
- **Pause:** a break is a state with one writer and one control. It pauses moving time, not progress; the ETA freezes and says so, and the pace label says which denominator it used.
- **Shapes:** one-way, round trip, loop and the minimal 1–2 waypoint route each have an explicit terminal state (§3.8). A one-way trip may not grow a return; a round trip is not finished at its last outbound stop; an early finish is reported as such, not rounded to 100%.
- **Pace realism:** the activity table exists (`hike 4.5 · walk 5 · run 9 · cycle 15`), but the comparison base is not passed at the call sites that render "ahead/behind", so a hike is currently judged against 5 km/h and a ride against it too. Pass the base and the elevation profile; load and intensity come later, labelled until they do.
- **Return, not last check-in:** "ahead/behind" means projected return vs planned return, with the break allowance included and a 5-minute dead band. The projected number lives in the projection, is stated once per surface, and is judged against daylight rather than zero.
- **Breaks are suggested, not invented:** the chronology may offer an estimated break from activity, intensity, terrain, intake and daylight; accepting it is a normal store write, ignoring it twice silences it for the trip.
- **Overnight is a day boundary, not a pause:** `camp-in` / `camp-out` are execution records; the night never enters the break store, pace never spans it, and the chronology shows one non-interactive band between the two rows.
- **Two more exits, and neither is a lie:** **abort** stops the trip where it is (lifecycle transition, records kept, `finished early`, reopenable) and **return home** adds an execution-only off-plan leg to the trailhead without rewriting the plan or moving `%`. Neither is ever inferred from lateness, darkness or a hazard.
- **Every check-in is repairable:** the last one undoes with a toast, older ones behind a confirm that names the cost, times are correctable without deleting the record, and every correction announces the same event so no surface keeps a stale progress number.
- **Help is tiered, and tier 0 is offline:** a safety card generated at deploy (trip, last check-in, coordinates, planned return, contact, prefilled SMS) that works on one bar; the phone call is one tap; nearest town, transport and ride-hail are network-bound, labelled with source and age, and never promised when they cannot be verified. The app must stop claiming it transmits anything it does not send.
- **Pace:** relevant when labelled (planned from `PaceEngine`, actual from `paceSummary` with ≥2 located check-ins), break-aware once `PaceEngine` supports it, sunset-aware always.
- **Ship small:** Phase A is the Trail tab + a full view composed from reads. A plugin is a later decision with a price.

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

### Revision 4 (2026-11-15) — the hero, pause mode, and a surface-by-surface audit

Audited the Active hero footer against the surfaces already covered, and extended the design to break mode and map placement:

1. **The hero already states the next stop — twice (§2.8, §3.6).** `#at-hero-current-loc` is fed by `atCurrentLocation`, which resolves the *first unchecked* waypoint, so the band's "current location" is really "where you are going", and its `next:` span names the stop after it. One row above the card that states next + ETA + check-in. Verdict: hero owns **where you are** (last arrival + `n / total`), the card owns **what is next**; the `next:` span goes, and a finished trip keeps the band in a `Finished` state instead of hiding it.
2. **Break mode had no owner (§2.9, §3.7).** Five surfaces read the break store, two of them offer the toggle, and the one always-visible card shows nothing. Breaks now render on the card and the chronology NOW row, pause moving time rather than progress, freeze the ETA, close on check-in, and carry a labelled denominator (elapsed until Phase C).
3. **Two compact dialer renderers (§2.10, §6.5).** `TripDialerWidget`'s active state and the companion card answer one question in two implementations that have already drifted (pause, progress rules, markup). Verdict: one renderer, two hosts.
4. **Map and current location (§6.6).** One interactive map (Trip Route full panel), one static preview (dashboard widget), a pin at the last arrival, and no map on the card or the Conditions card. The hero band is the door.
5. **Phase 0 widened (§8).** The projection now migrates the hero band and removes the widget's break row, and the compact renderers merge in the same phase — dedupe before the card grows a pause state that would otherwise be built twice.

### Revision 5 (2026-11-15) — trip shapes

Round trips were covered (§3.5: the return is a role) but **one-way trips were only implied**, and the doc never stated which terminal state counts as done — so `Back by`, `planned return`, `n / total`, `%` and the hero's finished state all assumed a return.

1. **§3.8 enumerates the shapes** (one-way, round trip, loop, minimal 1–2 waypoint) with checkpoints, the 100% condition, the card's timing line and the chronology's last row for each.
2. **One progress formula** replaces per-shape arithmetic: `%` = completed leg distance ÷ planned leg distance, return role included as the last leg; legs when distance is unknown. Completion is the plan's terminal checkpoint being recorded, never "no unchecked pointer left".
3. **One-way trips cannot invent a return** — no `Back by`, no return row, no `Check In Return`, `n / total` without a `+1`; the widget switches to `Planned finish`, the hero ends at the destination.
4. **Early finish is a state** (`finished early`, actual `%`), not 100% and not extra check-ins.
5. **Fixtures and Phase 0 gate name the shape** per case (§3.4, §8), and §4.1 gains a one-way rendering of the worked example (H).

### Revision 6 (2026-11-15) — activity-aware pace, projected return, suggested breaks

1. **Activity is only half-wired (§3.2).** `ACTIVITY_BASE_KPH` (hike 4.5 / walk 5 / run 9 / cycle 15) feeds route duration, the importer and the card's recommended pace — but `checkInPace` falls back to 5 km/h, and the two surfaces that print "ahead/behind" pass no `baseKph` and no elevation profile. A hike is judged against a walker's default; a ride against it too. Added the table, the call-site finding and the realism order (activity → terrain → load → intensity → break allowance → moving time).
2. **"Ahead/behind" now means the return (§3.9).** `minutesAhead` only describes the last check-in. The projection gains `remainingMovingMin`, `breakAllowanceMin`, `projectedReturn` and `returnDelta`, with a 5-minute dead band, one statement per surface, no delta on the read-only dashboard widget, and late judged against the daylight buffer.
3. **Suggested breaks (§3.10).** The chronology gains estimated `break-suggested` rows derived from activity cadence, intensity, terrain, intake and daylight — one at a time, one action, never persisted, suppressed while on a break or when keeping moving is the honest advice, dismissed per trip.
4. **Examples and gaps updated.** §4.1 now shows the suggested break and the projected return on the AHEAD row and the card's timing line; §7.23–27 name the missing base, load factor, projection, break allowance and cadence helper.

### Revision 7 (2026-11-15) — overnight and breaking camp

Camp was covered as a **plan mark** only. Nothing recorded the night, so a multi-day trip had no day boundary — and `checkInPace` divides by the whole elapsed window, so two check-ins either side of a night would report a few hundred metres per hour and a return projection days late.

1. **Three facts, three homes (§3.11):** the camp mark stays a plan fact (`td_camp_stops`); `camp-in` and `camp-out` become execution records with a `kind` + `dayIndex`, extending the schema change §3.1 already defers (existing records migrate to `arrive`).
2. **The night is not a break:** breaks stay pauses inside a walking day; the overnight is a day boundary, never in the break store, never in the card's pause state, shown as one non-interactive band between two chronology rows.
3. **Pace and projection segment by day:** actual pace is the day's moving pace (never spanning `camp-out`), the card states total elapsed *and* the day (`Day 2 · 01:23 moving` / `At camp · 12 h 25 m`), the projected return names its day, and sunset becomes per-day.
4. **Surfaces and copy:** card in-camp state (`At camp · night 1 · leave by 07:00`, no pause control), chronology rows `Arrived camp` / `Broke camp`, and new EN+ES strings for both (§7.31). §4.1 gains an overnight example (I).

### Revision 8 (2026-11-15) — abort, return home, and undo

1. **There was only one exit (§3.12).** `lock / unlock / complete / clear` cannot express "I stopped" without claiming completion, and nothing could express "I am walking back to the car". Added `abort()` (records kept, actual `%`, `finished early`, reopenable) and **return home** as an execution-only off-plan leg that does not rewrite the plan or move progress.
2. **The app asked for precision it would not let anyone repair (§3.13).** `recordCheckin` only appends and no remove exists, so a mis-tap permanently moved the pointer, `%`, the pace sample and the ETA. Added `removeCheckin` / `updateCheckin` / `removeBreak` as the store's own operations, a last-check-in undo toast, an older-record confirm that names the cost, honest pace fallback and the `reopen()` path when the return check-in is undone.
3. **Neither is automatic.** Abort and return-home are two-step user decisions behind the shared confirm; lateness, sunset, hazards and lost GPS may advise and never act.
4. **Examples and gaps:** §4.1 gains the aborted card and chronology ending (J); §7.32–37 name the missing lifecycle states, the off-plan leg, the correction API, completion undo, the affordance and offline behaviour.

### Revision 9 (2026-11-15) — soundness pass

Reviewing the whole document rather than one section surfaced six defects the earlier revisions introduced or left:

1. **The example's AHEAD order was wrong.** §4.1 listed the Refugio stop (~11:20) above the 10:45 break suggestion, which is not chronological in a chronology.
2. **Counts contradicted themselves.** §1 said breaks are read on "five surfaces" and listed four; §3.4 said "all four" over six rows and three surfaces; the Phase 0 gate said "all four surfaces" when there are now five. Each is now a count the text actually supports.
3. **`camp-in` could tick a stop.** §3.11 said it counts as an arrival "at its own stop", which is exactly the off-plan pitch that must not advance progress. Only an `arrive` at a checkpoint moves the pointer; `depart` is documented as an unwritten enum value rather than a live one.
4. **"Day" was undefined.** `dayIndex` is now a segment between `camp-out`s, not a calendar date, so a 22:00 start with a 23:30 camp is one day.
5. **ETA ownership was stated twice, differently (§7.3 vs §3.9).** Split explicitly: `PaceEngine` returns remaining moving minutes; the projection adds the allowance and the anchor and owns the guaranteed number.
6. **Fabricated cadence and an ambiguous widget row.** The break intervals are labelled as starting defaults to validate, not physiology; the cadence-dismissal memory is kept off the draft; the widget is stated once as read-only (no delta, no pills, no separate "read-only, or no").

Also tightened: the timeline "presents **and delegates**" (it has actions), the multi-day daylight buffer is the day's, and Phase 0 promises no new **surface** rather than no new UI — merging two renderers is a UI change by definition.

### Revision 10 (2026-11-15) — abort help, and the promise it must not make

"Should abort offer help — emergency contact, nearest town, bus stop, taxi, Uber?" Yes in spirit, no as one row of buttons. The answer became five tiers, with the offline card as tier 0:

1. **Tier 0 is a safety card, not a network call (§3.14).** Generated at deploy and refreshed on check-in, it carries the trip, the last check-in, coordinates in two formats, the planned return and the contact, with a copy action and a prefilled `sms:` compose. It works on one bar; every other tier degrades.
2. **Tier 1 is the contact that already exists.** Profile → Emergency Contact feeds the active-trip SOS dialog with a sanitized `tel:` link today; abort links the same seam instead of inventing a second contact store.
3. **Tiers 3–4 are honest about the network.** `fetchNearbyLocations` can answer nearby places (OpenTripMap → Overpass → Wikipedia, degraded and labelled), but the taxonomy has no transport kinds, and ride-hailing cannot be verified where most aborts happen — so the empty state, not a dead button, is the feature.
4. **A safety overclaim is now recorded as a defect.** The UI says "SOS channel armed" and the Travel Helper copy says the SOS button "sends your location + trip details"; nothing is transmitted. §7.39 requires the copy to say "call" until sending is real, and §3.14 forbids auto-dial, auto-SMS and background sharing outright.
5. **Help is not behind abort.** The SOS entry point stays on the card and panel; abort opens the same sheet, so asking for help never requires ending the trip first.

§4.1 (J) gains the sheet, §5 its owner row, §7.38–44 the missing pieces.

### Revision 11 (2026-11-15) — audit, and the first implementation slice

The audit found two internal defects and three stale status claims, all fixed above: the tier table had five rows while the prose said "four"; Phase A still promised "no new storage" although abort necessarily adds two keys to the lifecycle store; and §7.23/32/34 described as missing what this change now implements.

**Implemented with tests (data layer, no surface rewiring yet):**
- `src/services/TrailProgress.mjs` — the one projection: shape (one-way / round trip / minimal), distance-weighted or count-fallback progress, `lastArrival`, `next`, `terminalReached`, `complete`, early-finish passthrough, and a return role that never inflates `total`.
- `js/waypoint-checkins.mjs` — `removeCheckin`, `updateCheckin`, `removeBreak` (selector-scoped, idempotent, invalid patches refused).
- `src/stores/tripLifecycle.mjs` — `abort(at)` / `reopen()` and the `aborted` state, with `complete()`/`clear()` clearing the stamp.
- `js/pace-engine.mjs` — `remainingMinutes`, `projectReturn` (5-minute dead band, `ahead/on-plan/behind/unknown`) and `breakMinutesBetween`.
- `src/services/SafetyCard.mjs` — the offline tier-0 card: DD + DMS, last check-in, planned return, contact, copyable SMS text, no transmission.
- `TripDialerWidget` now compares check-in pace against the trip's activity base instead of the 5 km/h default.

**Still to build:** wiring the projection into the widget/card/route pane/hero, the Trail chronology, the abort and undo UI, the safety-card sheet, and the Trip Route widget's pace base. Sketching icons for those with stroke SVGs (`ul-ico-svg`, 24×24, `stroke="currentColor"`) keeps them consistent with the existing primitives.

### Revision 12 (2026-11-15) — audit fixes on the hero band and the finished card

Auditing the Active Trip surfaces against §3.4/§3.6 found the two contradictions the doc predicted, both fixed with tests:

1. **The hero band answered "where next", not "where am I".** `atCurrentLocation` resolves the first unchecked pointer, so mid-route with the start checked in the band read `Ridge · 2/3` — one stop ahead of the walker, with the index of the stop ahead printed as progress. It now exposes `lastArrival`, `arrivedCount` and the origin from the same records; the band reads `Start · 1/3`, says `Started at …` before the first check-in, says `Finished at … · n/n` instead of hiding, and the `next:` span is gone. The row-2 location chip follows the same anchor so the two cannot drift.
2. **A finished route read `0%` with a next stop and a check-in.** The companion card derived `pos` from the pointer, which is null on completion, so `pos` fell to 0. It now uses `arrivedCount`, reports 100% when complete, drops the next/check-in row, takes covered distance from the last arrival instead of the next stop, and never prints `n+1` stops past the total.

### Revision 13 (2026-11-15) — honest SOS copy, and the Active Trip harness

1. **The app no longer claims to transmit.** `radarSosDescReady` (EN + ES), its widget fallback and both Travel Helper strings now say the SOS button CALLS the emergency contact and that nothing is sent automatically. `navigator.share` remains the only explicit, user-driven share.
2. **The harness supplies the shell's `globalT` seam.** Groups that do not stub i18n crashed on `window.globalT is not a function` — a seam the browser always has, whose contract returns the key when the dictionary has no entry. The suite now defaults it so those groups measure behaviour.
3. **Trip Route widget pace follows the trip's activity** whenever the assembled route carries one, instead of always comparing against the 5 km/h walker default.

### Revision 14 (2026-11-18) — a night is not a drinking hour, and a day is walked after it starts

Two rows contradicted the plan they were drawn from, both reported from one overnight trip (15:37 start, camp 18:13, window end 08:24 next morning):

1. **Hydration advice ran through the night.** The recommended drink times stepped from trip start in fixed hourly blocks, so a plan that camps at 18:13 still asked for water at 22:19, 01:41 and 05:02 — the hours the same log says are spent in a tent. `atTimelineQuietWindows(d, startMs, tripDays)` now derives the sleep windows from the Pitch rows' own inputs (`TripTimeAdvisor.recommendedCamp` → `recommendedDepart`, falling back to `itinerarySchedule.overnightCamps`' `plannedArriveBy`/`plannedDepartAt`, then 21:00 local / +10h), one window per night, empty for a day trip. Drink and meal rows inside a window are skipped, so the awake hours keep their advice and the night keeps none.
2. **The homecoming printed above the camp-out it depends on.** The window is planned without the night, so its end (08:24) fell before the advisor's recommended departure (09:50); the fallback arrival at the window end therefore sorted above "Leave camp". The invented arrival is now dropped when the log already states a `bestReturn` later than that departure — a real advice row beats a fabricated minute. Where no return advice exists the homecoming stays (user report 2026-11-17: no homecoming row at all), even if the window it borrows is the stale one.

3. **The window was the stale half, so it now follows the plan.** Every camp departure is derived FROM the window (`deriveItinerarySchedule` leaves at `end − travel` and clamps to the end), which makes a stated departure LATER than the window the plan disagreeing with the window — and the window is the one that was sized before the night. `tdTripEndDate` now clamps its end to `tdPlanStatedCampDeparture(state)` (the latest `itinerarySchedule.overnightCamps[].plannedDepartAt`). The clamp only moves an end OUT: a schedule arrival earlier than the window never pulls the trip in, and no schedule leaves every shape exactly as it was. Because a clamped window ends at the departure itself, the log treats "arrive at the minute you leave" as the same false claim and drops it too.

Both log rules are asserted in `ActiveTripView.tests.js`: an overnight fixture proves no `intakeAdvice` row lands inside the camp-to-departure window while the day still carries advice, and proves the departure survives while no homecoming is restated at the stale window end — or at the camp-out minute. The clamp itself is asserted in `js/views/trip-designer/when-window.tests.js` (later departure moves out, latest night wins, stale schedule never pulls in, day trips untouched, malformed schedule ignored).

### Revision 15 (2026-11-18) — the whole log, audited row by row

Scope: every row the trip log can state, from `atBuildTripTimelineRows`
(`src/views/ActiveTripView.mjs:8050–8926`) through the renderer
(`atRenderBriefingTimeline`, `:9840`), its CSS (`src/views/ActiveTripView.html:8910–9420`),
and its three consumers — the live log, `TripSummaryWidget` (`:727`) and the
printed report (`js/print-export.mjs:542` via `atTimelineSummaryRows`).
Verified against `ActiveTripView.tests.js`, `ActiveTripView.3phase.tests.js`,
`audit:i18n-parity` (9754/9754 keys) and `audit:doc-inventory`.

#### 15.1 Row inventory

| Row | Cat | Reads (one owner per fact) | States | Cap |
|---|---|---|---|---|
| `created` | plan | `draft.createdAt` | done ✓ | 1 |
| `plannedStart` | plan | `draft.startDate` / schedule start stop | pending, done, `is-late` (+ waiting copy), `is-next` | 1 |
| `started` | live | confirm state `startedAt` | done ✓ | 1 |
| `camp` | plan | `itinerarySchedule.overnightCamps[].plannedArriveBy`, clock via `TripTimeAdvisor.recommendedCamp` | pending, past, done | 1/night |
| `campOut` | plan | the same camp's `plannedDepartAt` | pending, past | 1/night |
| `eta` | plan | schedule stops' `plannedArrivalAt` (future only) | pending, past | uncapped |
| `destination` | plan | schedule destination stop; else midpoint (round trip) or window end | pending, past | 1 |
| `return` | plan | schedule return stop; else the window end | pending, past | 1 |
| `plannedReturn` | plan | window end when the plan names no destination | pending, past | 1 |
| `bestStart` / `bestCamp` / `bestReturn` | advice | `TripTimeAdvisor.recommendedDepart` / `recommendedCamp` / `recommendedReturn` | dropped once started and in the past | 2–3 |
| `pitchCamp` / `pitchBreak` | pitch | `TripTimeAdvisor` per night | pending, past | ≤6/night set |
| `intakeAdvice` | intake | `HydrationScenarioCalculator` + `MealLibrary` picks, spread over the awake window | pending | ≤8 drinks, ≤4 meals |
| ↳ its `vars` | | the plan's own amount per row: `amountMl` (drink, the animals' water), `grams` (the animals' food share, `petFoodKg` × 1000), `n`/`left`/`total` (tabs), `waterL`/`foodKg` (resupply) | — | — |
| `intake` | intake | journal day `intake[]` entries (timed only) | past | ≤60/day |
| `checkin` | live | `WaypointCheckins.loadCheckins` since trip start | past | uncapped |
| `break` | live | `WaypointCheckins.loadBreaks` | past | uncapped |
| `pace` | live | `WaypointCheckins.paceSummary` (needs ≥2 located check-ins) | past | 1 |
| `note` | notes | `td_notes` since start | past | ≤40 |
| `journal` | notes | `td_active_trip_journal` moments (timed only) | past | ≤40/day |
| `hazard` | weather | `atTimelineDayHazards` (each day's own peaks from `days[].hourly`, thresholds from `WeatherHazards.HAZARD_THRESHOLDS`); `atDeriveWeatherOnlyAdvisories` only for the metrics it does not state | pending, past | ≤30 |
| `sunrise` / `sunset` | sun | `window.__tdLastWeatherData` payload | pending, past | ≤2/day, ≤4 extra days |
| `dusk` | sun | `TripTimeAdvisor.civilTwilightWindow`, first day | pending, past | 1 |
| `check-*` | plan (structure) | `atBuildTripChecks` — the same predicates the deploy gate reads | pending, done, na, `is-next`, door (gear) | 3 |

Row vocabulary: `is-done` (✓, struck), `is-pending` (empty pill), `is-past` (dimmed),
`is-late` (amber, planned start passed), `is-next` (accent wash, exactly one at a time),
`is-na` (muted italic — "nothing to review" is not work done).

#### 15.2 Findings

| # | Sev | Finding | Evidence |
|---|---|---|---|
| F1 | med | Timestamps are English-only and 24-hour. `atTimelineWhen`/`_atTlDayLabel` carry a hardcoded `['Jan','Feb',…]`; the day separator beside them uses `toLocaleDateString`, so the two disagree in ES and every clock ignores the locale's 12/24-hour choice. | `atTimelineWhen`, `_atTlDayLabel`, separator in `atRenderBriefingTimeline` |
| F2 | med | The trip-window band's `aria-label` is built as `'Trip range: …'` in English — the one remaining un-keyed string on this surface. | `atTimelineTripWindowHtml`; no `at.timeline.tripRangeAria` key |
| F3 | med | Every row repeats the full date ("Nov 18 · 16:37") although the day rule above already states the day, and the stamp lives in a fixed `92px` column that a longer localized stamp would not fit. | row CSS `.at-tl-row`; `atTimelineWhen` |
| F4 | low | The Earlier disclosure is spliced through a text sentinel: `html += '__AT_TL_EARLIER__'`, then `split/join` at the end. A note or journal line containing that literal is replaced by the button markup and the body loses its toggle. | `atRenderBriefingTimeline` (`__AT_TL_EARLIER__` + its `split/join`) |
| F5 | med | Hazard rows carry only threshold crossings with a real instant, so the log can be silent while the Conditions card lists the same day's lower advisories — nothing states "see conditions" or "no timed hazards". The per-day pass (Revision 16) removed the *missing* rows; the quiet-day gap remains. | the hazard block in `atBuildTripTimelineRows` |
| F6 | low | Sun rows read only the weather payload, while Pitch, advice and the quiet windows read `TripTimeAdvisor`. With no payload the Sun category vanishes even though the same advisor could state the day's light. Two owners for one fact. | the sun block vs `atTimelinePitchNights` / `atTimelineQuietWindows` |
| F7 | low | The caps are asymmetrical: notes, journal, intake, hazards and advice are capped, but check-ins, breaks and schedule stops are unbounded — and those are exactly what a 40-stop or multi-day trip produces most of. | builder caps above |
| F8 | low | `atRenderBriefingTimeline` catches everything and returns `false` with no diagnostic, so a builder throw leaves the previous HTML (or nothing) and the panel has only "empty" and "all hidden" states — no error state, no retry. | the outer `try/catch` of `atRenderBriefingTimeline` |
| F9 | low | Rows are `div`s with no list semantics (`role="list"`/`listitem`), and the day separators sit among them as peers. Done/pending is class + ✓ (a non-colour cue exists), but the structure is not announced. | the `at-tl-row` markup and `at-tl-day` separator in `atRenderBriefingTimeline` |
| F10 | low | ~~Category filters are per-session only. A reader who hides Weather on every trip re-hides it after each reload.~~ **Resolved 2026-11-20:** the choice persists as the deviation (`{ hidden: [...] }` under `td_timeline_filters` via `TripDialedStorage`, an application preference that survives an account reset), is normalized on read so a stale id leaves no ghost switch, and a switch is offered only once its category has a row. | `atTimelineFiltersPersist` / `atTimelineFiltersRead` |
| F11 | low | One stable sort by `at` means same-minute rows keep builder order, so `Camp · night 1` and `Best camp` stack in the order they were pushed, not by importance. (`Pitch · best camp` no longer joins them: Revision 16 stopped the Pitch pass restating a night the plan's camp row already states.) | the final `out.sort` of `atBuildTripTimelineRows` |
| F12 | low | Drink advice is one per hour whatever the distance, elevation or heat; the plan supplies the total, the spacing is a rule of thumb that the row does not admit. | the `intakeAdvice` drink loop in `atBuildTripTimelineRows` |

Verified deliberate (not findings): the pre-start log hides the live cursor and the pace
row; checks are not log rows; there is no scroll-to-now; the Earlier fold never hides a
record (check-in, break, note, journal, intake, pace); day rules never appear inside the
Earlier body; advice is dropped after a start; a camp earlier than the trip is dropped;
the window is now plan-aware (Revision 14).

#### 15.3 Suggestions, in value order

1. **Localize the stamp and stop repeating the date (F1, F3).** Format through `toLocaleString` with explicit month/day/time options, and let a row under a day rule print clock-only. Why: two rows of the same day currently spend 92px each on a date the rule above already states, and ES users get English months beside a Spanish day rule. Where: `atTimelineWhen`/`_atTlDayLabel` + the row renderer. Test: an ES-locale render asserts no `Jan`–`Dec` literal and one localized time format; a same-day stream asserts the clock-only form.
2. **Key the trip-window aria label (F2).** Add `at.timeline.tripRangeAria` (EN + ES) and pass the already-computed parts as variables. Test: i18n parity plus an assertion that the ES render has no `Trip range:`.
3. **One owner for the day's light (F6).** When `__tdLastWeatherData` is absent, fall back to `TripTimeAdvisor.computeSunTimes` for the trip's own days — the same seam Pitch and the quiet windows already use. Test: a sandbox with the advisor but no payload still renders `sunrise`/`sunset` for the window's days.
4. **State hazard silence honestly (F5).** Either drop the severity floor and render `low` rows muted, or add one quiet row when advisories were filtered: "Trip conditions · N advisories". Test: a fixture with only a low advisory states something rather than nothing, and does not claim a hazard time the advisory lacks.
5. **Kill the sentinel (F4).** Replace `__AT_TL_EARLIER__` with an index into a pending-parts array (or a token row text is escaped against). Test: a note whose text is exactly `__AT_TL_EARLIER__` renders as text and the disclosure still toggles.
6. **Give the log an error state (F8).** Record the failure through the existing browser log seam and render a muted "Log unavailable — retry" row with a retry control instead of silently keeping stale HTML. Test: force the builder to throw and assert the retry row plus one logged line.
7. **Cap and summarise the growing sources (F7).** Above N rows, fold the oldest check-ins/breaks into the Earlier body with a count (the panel grows now, so this is about a 40-stop trip, not a misplaced row). Test: 60 check-ins produce ≤N visible rows plus a counted remainder.
8. **Announce the structure (F9).** `role="list"` on the stream, `role="listitem"` per row, separators as `role="presentation"` (the day's name stays in the visible rule and its `aria-label`). Test: ARIA assertions on a rendered stream.
9. **Rank same-minute rows (F11).** Give kinds a documented rank (`camp` before `bestCamp`, `pitchCamp` where no camp row exists) and sort by `(at, rank)`; assert the order in a fixture where both land at one minute.
10. **Make the drink cadence honest (F12).** Derive spacing from the route's own remaining minutes when the pace seam has them, and label the row "about every hour" when it does not. Test: two trips with different distances produce different cadences, and the unmeasured one says "about".

Not proposed: persisting the filter state (F10) — a reading preference that outlives the
session needs its own key, owner and migration, which is more than the convenience is worth
today.

### Revision 16 (2026-11-18) — the log states the timeline's hazards, and a night is stated once

Both reports came from the same overnight trip (start 2026-11-18 15:37, camp
18:13, window end 08:24 next morning) and both were rows that disagreed with a
surface beside them.

1. **The Weather Timeline showed more hazards than the log.**
   `atDeriveWeatherOnlyAdvisories` aggregates ONE advisory per metric across the
   whole window — the window's maximum — so the trip's two rainy days collapsed
   into the single row "Rain likely — pack the shell" at Nov 19 01:00. The
   timeline, read off `buildEvents` (`src/views/widgets/WeatherTimelineWidget.mjs`,
   `WT_HAZ`), showed D1 "Heavy rain up to 88% around 22:00" *and* D2 "1.3 mm ·
   100% @01:00". `atTimelineDayHazards(d)` now derives the same per-day hazards
   from the same payload: per day it takes the peaks (rain %, gust km/h, coldest,
   hottest) from `days[].hourly` — reading the hour's clock from `slot.dt`, the
   `{ dt, slot }` wrapper, or `WeatherHazards.resolveSlotWhen`, in that order —
   and emits one row per crossing, timed at that day's own peak. Thresholds come
   from their single owner `WeatherHazards.HAZARD_THRESHOLDS` (literals only as a
   fallback when the module is not loaded), the payload passes the same
   `_atWeatherCoversOrigin` check as the advisories, and a row is kept only when
   its instant falls inside the trip's own hours.
   Because the per-day pass now speaks for rain, gusts, freeze and heat, the
   aggregated advisory for those metrics is skipped when it has
   (`perDayIcons`), so one fact is not stated twice with the window's clock
   instead of the day's. Copy is six new plain-text keys (`at.timeline.hazRain`,
   `hazRainMm`, `hazWind`, `hazFreeze`, `hazHot`, `hazHeatwave`, EN + ES): the
   timeline's `weatherTimeline.haz.*` strings carry `<b>`, which a log row would
   escape and print literally, and the clock belongs to the row's own time cell.
2. **`Camp · night 1 · Ermita` and `Pitch · best camp · Ermita` printed at the
   same 18:13.** Not a sort accident (F11) but a duplicate: the plan's `camp`
   row is dated at `TripTimeAdvisor.recommendedCamp` — the advisor's own time,
   Revision 14's rule — and carries the night's place, so the Pitch pass was
   restating the identical fact in a second category. The Pitch block now skips
   `pitchCamp` when the log already has a `camp` row at that minute;
   `pitchBreak` is untouched (it is the morning's advice, at its own hour).

Tests in `ActiveTripView.tests.js`: a two-day payload (88% @22:00, then 100% +
1.3 mm @01:00) produces exactly two `hazard` rows at those hours with those
amounts — the old single window-maximum row is gone — and a camped night renders
one evening row, of kind `camp`, with `pitchBreak` still present. Verified with
`audit:i18n-parity` (9760 + 9760 keys, both locales covering the new six),
`npm run sync:esm`, `npm run build` and `check:public-freshness`.
`en`/`es` of the new copy: "Heavy rain up to {n}%" / "Lluvia intensa de hasta {n}%".

### Revision 17 (2026-11-18) — route feasibility, and the arrival it moves

The score's Route row compared km/day against one capacity number per activity
(`ROUTE_CAPACITY_KM_DAY`), which can tell a long day from a short one but not a
long day from a day with three usable hours — and it charged nothing for
breaks, nor for the night a multi-day plan spends in a tent. User request:
grade the route from the plan itself, with no new question for the user.

`atRouteFeasibility(draft)` is now the one derivation:

- **Pace bands, not a capacity table.** `walk` is city/paved (4.0–5.0 km/h) and
  `hike` is offroad (3.0–4.5); run 8–12, cycle 15–25. The activity is the
  terrain assumption, so nothing is asked; `ROUTE_CAPACITY_KM_DAY` survives
  only as the fallback band for a custom/legacy activity.
- **The plan's own clock.** A normal trail day is 10 usable hours, and the
  window must still hold the nights: 8 h sleep and 45 min of pitching per night
  are subtracted before anything is compared. A day trip has no night; the camps
  the plan states (`itinerarySchedule.overnightCamps`) win over the day count.
- **Breaks are paid for before the comparison** (10 min per moving hour), and
  the plan's own `ascent` costs Naismith minutes (1 per 10 m) — read from keys
  the designer already writes (`ascent`, `ascentM`, saved-route stats), never
  from a new input.
- **Two tiers.** `tight` above 85 % of the usable time (amber, `sev: 'med'`,
  1–8 points) and `infeasible` above 100 % (severe, `sev: 'high'`, 18–28,
  capped at `ROUTE_PENALTY_CAP`). Missing distance or duration is still
  unscorable — no row, `n/a`, no fabricated 100/100.

The verdict is read, not re-derived, by every surface: the hero row and the
full score card (number, tier and the `why` sentence with its arithmetic), the
trip log's **pace hazard** (`at.timeline.hazPaceTight` / `…Severe`, EN + ES,
raised at the instant the day's usable walking runs out, `med`/`high`), and the
**arrival extension** — a *derived* `destination`/`plannedReturn` is moved by
exactly `overrunMin`, never further, while a stop that carries its own planned
time is the user's and is never touched.

Tests (`ActiveTripView.tests.js`): 50 km in one day is infeasible/severe with
breaks counted and arithmetic in the reason line; 30 km over three days fits
and pays for its two nights; a day trip has no night; a stated 600 m ascent adds
60 min; the city band is faster than the offroad one; and a 50 km day-trip draft
raises one severe pace hazard in the log and extends its derived arrival past
the window end. `ScoreFullWidget` and the three-phase suite stay green;
`audit:i18n-parity`, `npm run sync:esm`, `npm run build` and
`check:public-freshness` pass.
