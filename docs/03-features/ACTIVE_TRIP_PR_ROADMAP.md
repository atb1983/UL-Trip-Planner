# Active Trip Feature Architecture & Implementation Roadmap

**Target Module:** `src/views/ActiveTripView.mjs`  
**Associated Files:** `src/views/widgets/*`, `src/shell/chrome/RailMounts.mjs`, `src/shell/chrome/ChromeMounts.mjs`  
**Date:** 2026-08-14

---

## 1. Widget Inventory & Placement Per Step

> **Authority note (2026-10, PR-16):** the tables below are the ORIGINAL 2026-08 inventory. The live layout is owned by `AT_STEP_FOCUS_SLOTS` / `AT_STEP_SECONDARY_SLOTS` / `AT_STEP_HIDDEN_SLOTS` in `src/views/ActiveTripView.mjs`, which have moved on where a later user request said so (e.g. Trip Prep leads every Focus list; Water Radar joins the pre-launch Focus grid; Gear Pack is an Everything-Else card on the pre-deploy/live steps). Where a row here and the code disagree, **the code tables win** — they are what ships, and `src/views/ActiveTripView.tests.js` Group 33-E/33-F pin both their membership and their per-phase ORDER. Also note `atResolveActiveStep` exposes only four reachable phases — `weather` (briefing), `ontrail`, `trail`, `summary`: the **`gear` step is retired** (gear is a tool, not a roadmap phase, so the `gear` key lays out the `weather` order) and the pre-launch **`start` key is an alias for `ontrail`**. Treat Step 2/Step 3 below as design intent for those cards, not as separate layouts that render.

In Trip Dialed, the Active Trip workspace uses dynamic slot re-parenting:
- **`🎯 Focus Section` (`#ov-focus-grid`)**: The primary 2-column grid showing widgets actionable *right now* for the current step.
- **`📋 Everything Else Section` (`#ov-secondary-grid`)**: The collapsible secondary grid below Focus holding all remaining context widgets.

---

### Step 1: 🌤️ Weather Check (`weather`)

> **User Focus:** Inspect forecast, verify storm/wind/UV risks, check daylight hours, and confirm the weather Go/No-Go score.

#### 🎯 Focus Section (Ordered)
1. **`slot-weather-at` (Weather Forecast)** — 24h & multi-day curve, precipitation chance, temperature & wind gusts.
2. **`slot-insights-at` (Insights & Advisories)** — Highlighted storm, heat, or freeze advisories.
3. **`slot-score-at` (Mission Weather Score)** — Weather readiness score (0–100) + score breakdown.

#### 📋 Everything Else Section (Ordered)
1. **`slot-celestial-at` (Celestial Outlook)** — Sun/moon rise, golden hour, twilight.
2. **`slot-lunar-at` (Lunar Phase)** — Moon phase & night trail illumination %.
3. **`slot-today-at` (Today Conditions)** — Current snapshot.
4. **`slot-advice-at` (Smart Advice)** — Layering, hydration, and pacing recommendations.
5. **`slot-mission-tips-at` (Mission Tips)** — Route-specific terrain tips.
6. **`slot-trends-at` (Weather Trends)** — 3-day trend comparison.
7. **`slot-gearpack-at` (Gear Pack)** — *(Collapsed/Secondary)*.
8. **`slot-pitch-at` (Emergency Pitch)**.
9. **`slot-hydration-at` (Hydration Target)**.

---

### Step 2: 🎒 Gear Packing (`gear`)

> **User Focus:** Verify and pack items in the gear checklist, monitor base weight vs target, and balance category weight distribution.

#### 🎯 Focus Section (Ordered)
1. **`slot-gearpack-at` (Gear Pack Checklist)** *(Span 2 Columns)* — Interactive checklist with category groupings (Shelter, Sleep, Kitchen, Clothing, Electronics, Consumables), pack toggles, worn vs pack weight, and category filter chips.

#### 📋 Everything Else Section (Ordered)
1. **`slot-insights-at` (Gear Insights)** — Gear recommendations based on forecast.
2. **`slot-score-at` (Mission Score)** — Pack weight penalty & gear readiness score.
3. **`slot-weather-at` (Weather Forecast)**.
4. **`slot-advice-at` (Gear Advice)**.
5. **`slot-hydration-at` (Hydration Plan)**.
6. **`slot-pitch-at` (Emergency Pitch)**.
7. **`slot-mission-tips-at` (Mission Tips)**.
8. **`slot-today-at` (Today)**.
9. **`slot-lunar-at` (Lunar Phase)**.
10. **`slot-celestial-at` (Celestial)**.
11. **`slot-trends-at` (Trends)**.

---

### Step 3: 🚀 Depart / Pre-Flight Clearance (`start`)

> **User Focus:** Final Go/No-Go verification at the trailhead, water carry confirmation, emergency contact review, and departure timer arming.

#### 🎯 Focus Section (Ordered)
1. **`slot-today-at` (Today / Trailhead Status)** — Trailhead coordinates, current start time, crew attendance.
2. **`slot-pitch-at` (Emergency & Pitch Plan)** — Emergency contacts, bail-out waypoints, check-in intervals.
3. **`slot-hydration-at` (Hydration Calculation)** — Initial water carry calculation based on expected temperature & distance to first water source.
4. **`slot-score-at` (Final Mission Score)** — Consolidated trip readiness score (Weather + Gear + Team).

#### 📋 Everything Else Section (Ordered)
1. **`slot-weather-at` (Weather Forecast)**.
2. **`slot-gearpack-at` (Gear Checklist)** *(Locked / Packed status)*.
3. **`slot-insights-at` (Insights)**.
4. **`slot-map-at` (Route Map)**.
5. **`slot-celestial-at` (Sun/Moon Times)**.
6. **`slot-lunar-at` (Lunar)**.
7. **`slot-advice-at` (Advice)**.
8. **`slot-mission-tips-at` (Tips)**.
9. **`slot-trends-at` (Trends)**.

---

### Step 4: 🥾 On Trail / Active Trip (`trail`)

> **User Focus:** Real-time trail navigation, elapsed stopwatch, remaining daylight countdown, water sip logger, and elevation profile.

#### 🎯 Focus Section (Ordered)
1. **`slot-timer-at` (Trail Timer & Daylight Countdown)** — Live elapsed stopwatch, pace tracker, and time remaining until sunset.
2. **`slot-elevation-at` (Elevation Profile & Waypoints)** *(New Slot Integration)* — Interactive elevation gain/loss chart, current altitude, distance to next summit/camp.
3. **`slot-hydration-at` (Hydration Tracker)** — Quick +/- sip logger, electrolyte reminders, and water source distance.
4. **`slot-today-at` (Live Trail Weather & Heat Index)** — Real-time temp, humidity, and heat/chill index.

#### 📋 Everything Else Section (Ordered)
1. **`slot-map-at` (Interactive Route Map)**.
2. **`slot-celestial-at` (Sun & Star Position)**.
3. **`slot-score-at` (Score)**.
4. **`slot-gearpack-at` (Gear Pack)**.
5. **`slot-weather-at` (Weather Forecast)**.
6. **`slot-pitch-at` (Emergency Contacts)**.
7. **`slot-insights-at` (Insights)**.
8. **`slot-lunar-at` (Lunar)**.
9. **`slot-advice-at` (Advice)**.

---

### Step 5: 📊 Summary & Debrief (`summary`)

> **User Focus:** Post-trip debrief, planned vs actual timing & weight analysis, gear ratings (used vs unused deadweight), and archiving.

#### 🎯 Focus Section (Ordered)
1. **`slot-debrief-at` (Mission Debrief)** *(Span 2 Columns)* — Planned vs actual time, pack weight accuracy rating, gear feedback (flag deadweight items to purge from closet), and condition recap.
2. **`slot-score-at` (Final Trip Performance Score)** — Completed mission score with badge rewards.
3. **`slot-today-at` (Trip Highlights & Stats)** — Total distance covered, vertical gain, active moving time.

#### 📋 Everything Else Section (Ordered)
1. **`slot-timer-at` (Total Duration Record)**.
2. **`slot-gearpack-at` (Packed Gear Inventory)**.
3. **`slot-weather-at` (Trip Weather Summary)**.
4. **`slot-map-at` (Completed Route)**.
5. **`slot-insights-at` (Post-Trip Insights)**.
6. **`slot-hydration-at` (Total Hydration Logged)**.
7. **`slot-trends-at` (Historical Comparison)**.

---

## 2. New / Missing Widgets Analysis

| Widget Name | Current Status in Codebase | Required Action |
|---|---|---|
| **Elevation Profile Widget (`slot-elevation-at`)** | Exists in `src/views/widgets/ElevationProfileWidget.mjs`, but is missing a slot in `ActiveTripView.mjs` template. | **Add Slot**: Add `<div id="slot-elevation-at" data-widget="ElevationProfile" data-widget-cat="trips"></div>` to the canvas template and mount it via `WidgetRegistry`. Essential for Step 4 (Trail). |
| **Emergency / Bail-Out Route Widget** | Partial in `PitchWidget` and `InsightsWidget`. | **Enhance**: Ensure `PitchWidget` displays emergency contact quick-dials and bail-out trail markers in Step 3/4. |
| **Offline / PWA Sync Indicator** | Handled in footer, not in Active Trip head. | **Enhance**: Add offline/cached route status chip in the Hero chip row (`ha-row2`). |

---

## 3. PR Roadmap to Complete the Active Trip Feature

Below is the concrete sequence of scoped PRs to complete and polish the entire Active Trip feature according to repository engineering standards.

```
┌────────────────────────────────────────────────────────────────────────────────┐
│ PR-AT.1: Stepper Widget Layout & Elevation Slot Integration                     │
│ ├─ Add slot-elevation-at to AT_CANVAS_TEMPLATE and AT_FOCUS_TEMPLATE_ORDER     │
│ ├─ Define full 5-step AT_STEP_FOCUS_SLOTS mapping in ActiveTripView.mjs        │
│ └─ Add unit tests in ActiveTripView.tests.js                                   │
└──────────────────────────────────────┬─────────────────────────────────────────┘
                                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│ PR-AT.2: Sidebar Rail ↔ Stepper Bidirectional Synchronization                  │
│ ├─ Auto-highlight rail tab when stepper step changes                           │
│ ├─ Update stepper active step when rail tab clicked (briefing, gear, journal)  │
│ └─ Ensure right inspector routes cleanly on step clicks                        │
└──────────────────────────────────────┬─────────────────────────────────────────┘
                                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│ PR-AT.3: In-Mission Active Trail Tracking Seam (Step 4 Polish)                 │
│ ├─ Wire Trail Timer elapsed clock to localStorage persistence (survives reload)│
│ ├─ Connect HydrationTrackerWidget quick-log to ActiveTripView live state       │
│ └─ Wire ElevationProfileWidget with active GPS/waypoint elevation cursor       │
└──────────────────────────────────────┬─────────────────────────────────────────┘
                                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│ PR-AT.4: Debrief & Archive Pipeline (Step 5 Polish)                            │
│ ├─ Wire DebriefWidget gear-rating (flag unused items) back to GearCloset stats │
│ ├─ Finalize Trip Archive CTA: persist trip to mission_history_logs             │
│ └─ Cleanly reset in-flight state via AT_ACTIVE_TRIP_KEYS teardown helper       │
└──────────────────────────────────────┬─────────────────────────────────────────┘
                                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│ PR-AT.5: Accessibility, Responsive Polish & Export (PDF/GPX)                   │
│ ├─ Mobile/tablet responsive column reflow for side inspector & focus grid      │
│ ├─ Keyboard navigation (arrow keys across stepper & filter pills)              │
│ └─ Wire "Export PDF" and "Share Trip" actions in the hero ⋯ menu              │
└────────────────────────────────────────────────────────────────────────────────┘
```

---

### Detailed PR Scope Breakdown

#### 🔹 PR-AT.1: Stepper Widget Layout & Elevation Slot Integration
- **Files Modified:**
  - `src/views/ActiveTripView.mjs`
  - `src/views/ActiveTripView.tests.js`
- **Changes:**
  1. Add `#slot-elevation-at` slot to `AT_FOCUS_GRID_TEMPLATE`.
  2. Update `AT_FOCUS_TEMPLATE_ORDER` and `AT_STEP_FOCUS_SLOTS` with all 5 steps (`weather`, `gear`, `start`, `trail`, `summary`).
  3. Ensure `atApplyStepWidgetLayout` properly repositions and un-hides slots for `trail` and `summary`.
- **Validation:** `npm test -- src/views/ActiveTripView.tests.js`

#### 🔹 PR-AT.2: Sidebar Rail ↔ Stepper Bidirectional Sync
- **Files Modified:**
  - `src/views/ActiveTripView.mjs`
  - `src/shell/chrome/RailMounts.mjs`
- **Changes:**
  1. In `atWireStepper`, when a user clicks a step (or advances via Deploy CTA), automatically update `#shell-rail .rail-tab[aria-selected="true"]`.
  2. In `atRoutePanelToSideInspector`, when user selects a rail tab (e.g. `journal`, `gear-checklist`, `summary`), set `tdStepFocusOverride` and refresh focus layout.
- **Validation:** Verify clicking rail tabs adjusts the focus grid and vice versa.

#### 🔹 PR-AT.3: In-Mission Active Trail Tracking (Step 4)
- **Files Modified:**
  - `src/views/widgets/TimerWidget.mjs`
  - `src/views/widgets/HydrationTrackerWidget.mjs`
  - `src/views/widgets/ElevationProfileWidget.mjs`
  - `src/views/ActiveTripView.mjs`
- **Changes:**
  1. Save timer start timestamp on departure (`mission_deployed_at`); `TimerWidget` calculates real elapsed time even after browser close/refresh.
  2. Wire `HydrationTrackerWidget` quick sip buttons to persist hydration intake per day.
  3. Sync `ElevationProfileWidget` with route coordinates from `td_shell_designer_draft.routeId`.
- **Validation:** `npm test` across widget unit tests.

#### 🔹 PR-AT.4: Debrief & Archive Pipeline (Step 5)
- **Files Modified:**
  - `src/views/widgets/DebriefWidget.mjs`
  - `src/views/widgets/SummaryFullWidget.mjs`
  - `src/views/ActiveTripView.mjs`
- **Changes:**
  1. In `DebriefWidget`, allow rating packed gear (Used / Unused / Essential / Deadweight).
  2. Implement `globalArchiveTrip()`: writes completed trip record to `mission_history_logs` and `trip_dialed_pastLogs_cache`, then runs `AT_ACTIVE_TRIP_KEYS` cleanup and redirects to Dashboard.
- **Validation:** Assert no stale trip state leaks into subsequent trips (ghost-resume bug prevention).

#### 🔹 PR-AT.5: Responsive Polish, A11y & PDF/Share Menu
- **Files Modified:**
  - `src/views/ActiveTripView.html` (CSS tokens and responsive media queries)
  - `src/views/ActiveTripView.mjs`
- **Changes:**
  1. Hero ⋯ menu wire-up: "Export PDF" opens print-optimized briefing view; "Share" generates shareable trip summary.
  2. Responsive collapse: on viewports `< 900px`, stack right inspector below main canvas smoothly.
  3. Ensure `aria-expanded`, focus trap, and keyboard shortcuts (`ArrowLeft` / `ArrowRight` on stepper) work seamlessly.
- **Validation:** Run UI-kit and accessibility audits (`npm run audit:uikit`).

---

## Stale-trip handling (baked into existing PRs)

### Pre-deploy: start time passed (`atPreDeployDeprecated`)
A trip still in pre-deploy whose planned `startDate` is in the past is "deprecated". The hero banner (`#at-ov-hero-deprecated`) surfaces a warning with an **Update Trip** CTA that reopens the Trip Designer so the user can shift the start date (weather/gear logic recomputes). The hero timer sublabel reads "Start time passed" instead of a meaningless countdown. When the planned END has passed too (`atPreDeployWindowPassed`, which sizes the window from `durationDays` or the `durationHours` a restored draft was authored in), the same banner states **Trip window passed** / "The planned start and end are both in the past" and offers **Update dates**, and the deploy-confirm reason asks for a reschedule: a trip whose whole window is gone cannot be started late. Implemented in `ActiveTripView.mjs` (`atPreDeployDeprecated`, `atPreDeployWindowPassed`, `atUpdateDeprecatedBanner`).

### Active: planned window ended (`atActiveTripOverdue` → `atDeriveTripOverdue`)
A trip whose state is `active` but whose planned window (`startDate + durationDays`) has already passed **plus a fixed 60-minute grace** is "overdue". Forecast, trip insights, and score were computed for a window that is gone — for offline users the cached data is also stale. The same hero banner surfaces with different copy and a **Finish Trip** CTA (the designer is locked for active trips, so editing is not offered). Clicking the banner opens a confirmation dialog: "Finish the trip now to archive it and view your summary?" or "Continue on Trail". The hero timer sublabel reads "Past planned end · 1h 20m" (informational only — the count-up keeps running, nothing is blocked or auto-completed).

**Single source of truth:** `atDeriveTripOverdue()` in `ActiveTripView.mjs` owns the planned-end math + 60-min grace and returns `{ plannedEndMs, overdueAtMs, minsPast, label }` (null when not overdue). `atActiveTripOverdue()` is the boolean consumer surface (banner + every widget) and simply delegates to it — widgets must never hand-roll the window math (Pitch/PitchFull were refactored off their inline copies). The existing `atTripWindowDays`/`atAggregateWeather` `outOfRange` seam already prevents today's weather from masquerading as the trip's weather when the window is behind us. Implemented in `ActiveTripView.mjs` around lines 2781–2830 (derive) and 3079+ (boolean + banner).

**Design rule:** duration is never auto-extended and the trip is never auto-completed. The trip's planned scope is a persisted data field and must not be silently mutated; the user must explicitly finish the trip. We only inform — we do not block or lie about data the user may not have offline.
