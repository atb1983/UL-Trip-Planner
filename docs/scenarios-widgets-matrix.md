# Scenario Widget & Panel Distribution Matrix

This document defines the complete UI state and widget distribution across all major application scenarios when **all widgets and plugins are available and enabled**.

---

## 1. Dashboard Scenarios

### 1a. Dashboard — No Trips Logged (First-time / Empty State)
* **User Profile / Context**: `at-dashboard-welcome` (0 trips completed, no active trip in progress).
* **Hero Banner**: Time-of-day greeting (e.g. `"Good Morning, Scout"`), empty stats chips, `"Plan New Trip"` / `"Explore"` CTAs.
* **🎯 Focus Section (`#dw-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-forecast` — **Weather Window** (Priority 1: Multi-day forecast & temperature trends for home base)
  2. `slot-near-events` — **Near Events** (Priority 2: Upcoming celestial events, sun times & seasonal markers)
  3. `slot-tips` — **Travel Tips** (Priority 3: Tactical advice & onboarding checklists)
* **📂 Everything Else Section (`#dw-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-saved-routes` — **Routes** (Priority 1: Explore starter routes & import GPX)
  2. `slot-skyline` — **Skyline & Sun Curve** (Priority 2: Solar daylight schedule)
  3. `slot-last-adventure` — **Last Adventure** *(Empty state card)*
  4. `slot-stats` — **Lifetime Stats** *(Zero baseline card)*
  5. `slot-inspiration` — **Inspiration Card**
  6. `slot-history` — **Trip History** *(Empty history card)*
  7. `slot-journal` — **Trip Journal**
  8. `slot-lunar-phase` — **Lunar Phase**
  9. `slot-gear-closet` — **Gear Closet**
  10. `slot-pack-weight` — **Pack Weight Summary**
  11. `slot-gearpack` — **Gear Pack**
  12. `slot-elevation` — **Elevation Profile**
  13. `slot-hydration` — **Hydration & Nutrition**
  14. `slot-insights` — **Trip Insights & Warnings**
  15. `slot-score` — **Trip Score**
  16. `slot-mission-tips` — **Trail Tips**
  17. `slot-support` — **Support the App** *(Exempt from mini: expanded)*
  18. `slot-sponsor` — **Sponsored Gear** *(Exempt from mini: expanded)*
  19. `slot-achievements` — **Achievements**
  20. `slot-map` — **Dashboard Map**
  21. `slot-pitch` — **Pitch Guide**
* **🚫 Not Shown / Hidden**:
  - `slot-trip-prep` *(Hidden when 0 trips and no active draft)*
  - Active-Trip view specific slots (`slot-debrief-at`, `slot-timer-at`, `slot-today-at`).
* **📋 Right Inspector Panel**:
  - **Default**: Closed (`globalRightInspector.close()`).
  - **Available on Demand**: Rail triggers for `widgets`, `preferences`, `gear-closet`, `routes`, `history`, `stats`.

---

### 1b. Dashboard — Trip Active in Progress
* **User Profile / Context**: `at-dashboard-active` (Active trip draft or in-flight mission).
* **Hero Banner**: Active Trip context (e.g. `"ACTIVE TRIP · SIERRA HIGH ROUTE"`, departure countdown / daylight remaining), `"Resume Trip"` CTA.
* **🎯 Focus Section (`#dw-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-trip-prep` — **Trip Prep & Active Mission** (Priority 1: Hero mission card with step progress & instant `"Resume"` button)
  2. `slot-forecast` — **Weather Window** (Priority 2: Active trail destination multi-day forecast)
  3. `slot-insights` — **Trip Insights & Warnings** (Priority 3: Tactical hazard & severe weather advisories)
  4. `slot-score` — **Trip Score** (Priority 4: Current trip readiness score)
  5. `slot-gearpack` — **Gear Pack** (Priority 5: Required clothing layers & weather-matched gear)
  6. `slot-gear-checklist` — **Gear Checklist** (Packing status)
  7. `slot-gear-closet` — **Gear Closet**
  8. `slot-pack-weight` — **Pack Weight Summary** (Base weight breakdown)
  9. `slot-pitch` — **Pitch Guide** (Wind-optimized tent placement)
  10. `slot-map` — **Dashboard Map** (Planned route preview)
  11. `slot-skyline` — **Skyline & Sun Curve**
  12. `slot-near-events` — **Near Events**
* **📂 Everything Else Section (`#dw-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-saved-routes` — **Routes** (Priority 1: Saved route list)
  2. `slot-last-adventure` — **Last Adventure** (Priority 2: Most recent past trip)
  3. `slot-stats` — **Lifetime Stats**
  4. `slot-inspiration` — **Inspiration Card**
  5. `slot-tips` — **Travel Tips**
  6. `slot-history` — **Trip History**
  7. `slot-journal` — **Trip Journal**
  8. `slot-lunar-phase` — **Lunar Phase**
  9. `slot-elevation` — **Elevation Profile**
  10. `slot-hydration` — **Hydration Tracker**
  11. `slot-mission-tips` — **Trail Tips**
  12. `slot-support` — **Support the App**
  13. `slot-sponsor` — **Sponsored Gear**
  14. `slot-achievements` — **Achievements**
* **🚫 Not Shown / Hidden**:
  - Active-Trip view specific slots (`slot-debrief-at`, `slot-timer-at`, `slot-today-at`).
* **📋 Right Inspector Panel**:
  - **Default**: Closed.
  - **Affordance**: Clicking `"Resume Trip"` navigates directly into the Active Trip workspace (`shellMode.set('deployed')`).

---

### 1c. Dashboard — Past Trips Logged, No Active Trip (Returning User)
* **User Profile / Context**: `at-dashboard-returning` (>0 completed trips in history, no active trip currently in progress).
* **Hero Banner**: Time-of-day greeting + lifetime stats counter (e.g. `"Welcome back, Scout"`, `3 trips · 124 km · 4.2k elev`), `"Plan New Trip"` / `"Saved Routes"` CTAs.
* **🎯 Focus Section (`#dw-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-last-adventure` — **Last Adventure** (Priority 1: Rich recap card of the most recent completed outing with distance, elevation gain, packed weight & inspect link)
  2. `slot-forecast` — **Weather Window** (Priority 2: Home / favorite location multi-day weather)
  3. `slot-stats` — **Lifetime Stats** (Priority 3: Cumulative totals: trips count, total distance, elevation & pack weight trends)
  4. `slot-inspiration` — **Inspiration Card** (Priority 4: Curated trail recommendations & seasonal picks)
  5. `slot-gearpack` — **Gear Pack** (Priority 5: Layering & gear suggestions)
  6. `slot-insights` — **Trip Insights & Warnings** (Priority 6: Seasonal alerts)
  7. `slot-near-events` — **Near Events** (Priority 7: Astronomical markers & sun curve)
* **📂 Everything Else Section (`#dw-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-history` — **Trip History** (Priority 1: Chronological past logs timeline)
  2. `slot-saved-routes` — **Routes** (Priority 2: Saved route library)
  3. `slot-gear-closet` — **Gear Closet** (Priority 3: Gear inventory management)
  4. `slot-achievements` — **Achievements** (Priority 4: Milestone badges earned)
  5. `slot-journal` — **Trip Journal**
  6. `slot-lunar-phase` — **Lunar Phase**
  7. `slot-pack-weight` — **Pack Weight Summary**
  8. `slot-elevation` — **Elevation Profile**
  9. `slot-hydration` — **Hydration & Nutrition Tracker**
  10. `slot-score` — **Trip Score**
  11. `slot-mission-tips` — **Trail Tips**
  12. `slot-tips` — **Travel Tips**
  13. `slot-support` — **Support the App** *(Expanded)*
  14. `slot-sponsor` — **Sponsored Gear** *(Expanded)*
  15. `slot-map` — **Dashboard Map**
  16. `slot-pitch` — **Pitch Guide**
  17. `slot-skyline` — **Skyline & Sun Curve**
* **🚫 Not Shown / Hidden**:
  - `slot-trip-prep` *(Hidden when no active mission is underway)*
  - Active-Trip view specific slots (`slot-debrief-at`, `slot-timer-at`, `slot-today-at`).
* **📋 Right Inspector Panel**:
  - **Default**: Closed (`globalRightInspector.close()`).
  - **Available on Demand**: Rail triggers for `history` (Full trip history log), `stats` (Detailed analytics & charts), `gear-closet`, `routes`, `preferences`, `widgets`.

---

## 2. Active Trip Workspace Scenarios

In the Active Trip workspace (`#at-canvas`), the mission stepper controls step transitions across the 5 phases: **Weather → Gear → Depart → Trail → Summary**.

* **Collapsed/Expanded Rule**: Focus section slots (`#ov-focus-grid`) are **expanded** by default; Everything Else slots (`#ov-secondary-grid`) are **collapsed (mini mode)** by default on every step transition.
* **Side Column Card**: The standalone **Trip Map Preview card** (`#td-canvas-map-card`) is embedded in the right column of the workspace layout.

---

### 2a. Active Trip — Weather Step (`weather`)
* **Mission Stepper**: Step 1 (`#rm-step-weather`) active.
* **Deploy Button**: Positioned under column 5 (DEPART step). Displays `⚠️ START TRIP` (review state) if gear or weather unconfirmed.
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-weather-at` — **Weather Forecast Widget** (Priority 1: High/low temps, hourly window, precipitation probability & wind speed)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-insights-at` — **Trip Insights & Warnings** (Priority 1: Severe weather advisories & alerts)
  2. `slot-score-at` — **Trip Score** (Priority 2: Readiness deduction from wind/temp)
  3. `slot-trends-at` — **Weather Trends** (Priority 3: Multi-day trend curve)
  4. `slot-celestial-at` — **Celestial Outlook** (Priority 4: Sunrise/sunset & daylight window)
  5. `slot-mission-tips-at` — **Trail Tips**
  6. `slot-gearpack-at` — **Gear Pack**
  7. `slot-pitch-at` — **Pitch Guide**
  8. `slot-hydration-at` — **Hydration Tracker**
  9. `slot-today-at` — **Today's Plan**
  10. `slot-elevation-at` — **Elevation Profile**
  11. `slot-map-at` — **Map Widget**
  12. `slot-timer-at` — **Mission Timer**
  13. `slot-journal-at` — **Trip Journal**
  14. `slot-advice-at` — **Travel Advice**
  15. `slot-lunar-at` — **Lunar Phase**
  16. `slot-debrief-at` — **Mission Debrief**
* **🚫 Not Shown / Hidden**:
  - Dashboard-only widgets (`slot-last-adventure`, `slot-inspiration`, `slot-support`, `slot-sponsor`, `slot-achievements`).
* **📋 Right Inspector Panel**:
  - **Default**: **`briefing`** (Weather & Tactical Briefing Panel opened automatically with weather summary and safety hazards).

---

### 2b. Active Trip — Gear Step (`gear`)
* **Mission Stepper**: Step 2 (`#rm-step-gear`) active.
* **Deploy Button**: Positioned under column 5 (DEPART step). Displays `⚠️ START TRIP` until all items packed.
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-gearpack-at` — **Gear Pack Widget** (Priority 1: Weather-driven clothing layers, packed status, MUST/AUTO tags & weight calculation)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-weather-at` — **Weather Forecast** (Priority 1: Weather reference for clothing layers)
  2. `slot-insights-at` — **Trip Insights & Warnings** (Priority 2: Gear-related tactical alerts)
  3. `slot-score-at` — **Trip Score** (Priority 3: Readiness score impact)
  4. `slot-hydration-at` — **Hydration Tracker** (Priority 4: Water capacity check)
  5. `slot-pitch-at` — **Pitch Guide** (Shelter requirements)
  6. `slot-elevation-at` — **Elevation Profile** (Climbing gear needs)
  7. `slot-today-at` — **Today's Plan**
  8. `slot-timer-at` — **Mission Timer**
  9. `slot-map-at` — **Map Widget**
  10. `slot-celestial-at` — **Celestial Outlook**
  11. `slot-mission-tips-at` — **Trail Tips**
  12. `slot-journal-at` — **Trip Journal**
  13. `slot-trends-at` — **Weather Trends**
  14. `slot-lunar-at` — **Lunar Phase**
  15. `slot-advice-at` — **Travel Advice**
  16. `slot-debrief-at` — **Mission Debrief**
* **🚫 Not Shown / Hidden**:
  - Dashboard-only widgets.
* **📋 Right Inspector Panel**:
  - **Default**: **`gear-checklist`** (🎒 Gear Pack right panel with weight breakdown, category list, and check/uncheck checklist).

---

### 2c. Active Trip — Depart / Start Step (`start`)
* **Mission Stepper**: Step 3 (`#rm-step-start`) active.
* **Deploy Button**: Under column 5 (`grid-column: 5`).
  - If prep complete: `🚀 START TRIP` (ready state).
  - If incomplete: `⚠️ START TRIP` (clicking opens confirmation modal with missing steps).
  - Once started: Transitioned to `active` state (cannot restart trip multiple times).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-today-at` — **Today's Plan** (Priority 1: Immediate departure schedule, distance target, elevation gain & route waypoints)
  2. `slot-score-at` — **Trip Readiness & Safety Score** (Priority 2: Pre-flight green/amber safety validation before departure)
  3. `slot-hydration-at` — **Hydration & Nutrition Tracker** (Priority 3: Water bottle capacity & electrolyte target for day 1)
  4. `slot-pitch-at` — **Pitch Guide** (Priority 4: Night campsite quality & wind orientation)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-weather-at` — **Weather Forecast** (Priority 1: Reference conditions at departure time)
  2. `slot-insights-at` — **Trip Insights & Warnings** (Priority 2: Tactical hazard alerts)
  3. `slot-gearpack-at` — **Gear Pack** (Priority 3: Packed gear summary)
  4. `slot-elevation-at` — **Elevation Profile** (Priority 4: Route profile preview)
  5. `slot-timer-at` — **Mission Timer** (Priority 5: Armed for start)
  6. `slot-map-at` — **Map Widget**
  7. `slot-celestial-at` — **Celestial Outlook** (Sun times & daylight remaining)
  8. `slot-journal-at` — **Trip Journal**
  9. `slot-trends-at` — **Weather Trends**
  10. `slot-lunar-at` — **Lunar Phase**
  11. `slot-mission-tips-at` — **Trail Tips**
  12. `slot-advice-at` — **Travel Advice**
  13. `slot-debrief-at` — **Mission Debrief**
* **🚫 Not Shown / Hidden**:
  - Dashboard-only widgets (`slot-last-adventure`, `slot-inspiration`, `slot-support`, `slot-sponsor`, `slot-achievements`).
* **📋 Right Inspector Panel**:
  - **Default**: Closed (keeps screen clear for pre-departure check).

---

### 2d. Active Trip — Trail Step (`trail`)
* **Mission Stepper**: Step 4 (`#rm-step-trail`) active (Trip state is `active`).
* **Deploy Button**: Positioned under column 7 (TRAIL step). Displays `🏁 FINISH TRIP` (clicking confirms and completes mission).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-journal-at` — **Trip Journal & Field Log** (Priority 1: Quick field note entry, mood selection, waypoint tagging, and timestamped log)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-today-at` — **Today's Plan** (Priority 1: Current trail segment, distance & remaining waypoints)
  2. `slot-timer-at` — **Mission Timer** (Priority 2: Live elapsed time & pace tracking)
  3. `slot-elevation-at` — **Elevation Profile** (Priority 3: Live GPS elevation & remaining ascent)
  4. `slot-hydration-at` — **Hydration Tracker** (Priority 4: Real-time water intake & replenishment tracking)
  5. `slot-pitch-at` — **Pitch Guide** (Priority 5: Night campsite selection & wind conditions)
  6. `slot-weather-at` — **Weather Forecast** (Live atmospheric updates)
  7. `slot-insights-at` — **Trip Insights & Warnings** (En-route alerts)
  8. `slot-score-at` — **Trip Score**
  9. `slot-map-at` — **Map Widget**
  10. `slot-celestial-at` — **Celestial Outlook** (Hours of daylight remaining before sunset)
  11. `slot-gearpack-at` — **Gear Pack**
  12. `slot-trends-at` — **Weather Trends**
  13. `slot-mission-tips-at` — **Trail Tips**
  14. `slot-lunar-at` — **Lunar Phase**
  15. `slot-advice-at` — **Travel Advice**
  16. `slot-debrief-at` — **Mission Debrief**
* **🚫 Not Shown / Hidden**:
  - Dashboard-only widgets.
* **📋 Right Inspector Panel**:
  - **Default**: **Closed** (Explicit rule: clicking Trail step does **not** open the Trip Map Preview panel, leaving workspace focused on journal/field notes).

---

### 2e. Active Trip — Summary Step (`summary`)
* **Mission Stepper**: Step 5 (`#rm-step-summary`) active (Trip state is `complete`).
* **Deploy Button**: Positioned under column 9 (SUMMARY step). Displays `🏠 BACK TO DASHBOARD` (clicking navigates back to Dashboard view).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded by default)*:
  1. `slot-debrief-at` — **Mission Debrief & Stats** (Priority 1: Total distance, duration, elevation, pack weight & mission grade)
  2. `slot-score-at` — **Final Trip Score** (Priority 2: Total execution score & performance breakdown)
  3. `slot-today-at` — **Final Route Plan & Waypoints Recap** (Priority 3: Final itinerary & milestone log)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode by default)*:
  1. `slot-journal-at` — **Trip Journal & Completed Notes** (Priority 1: Review full field timeline & recorded moods)
  2. `slot-elevation-at` — **Completed Elevation Profile** (Priority 2: Total elevation gain & profile curve)
  3. `slot-gearpack-at` — **Packed Gear Recap** (Priority 3: Final gear weight used on trail)
  4. `slot-hydration-at` — **Total Hydration & Calories** (Priority 4: Total nutrition stats)
  5. `slot-weather-at` — **Weather Forecast & Conditions History** (Recorded trail weather)
  6. `slot-insights-at` — **Trip Insights & Logged Advisories**
  7. `slot-timer-at` — **Final Elapsed Time**
  8. `slot-pitch-at` — **Pitch Guide**
  9. `slot-map-at` — **Map Summary**
  10. `slot-celestial-at` — **Celestial Timeline**
  11. `slot-lunar-at` — **Lunar Phase**
  12. `slot-trends-at` — **Weather Trends**
  13. `slot-advice-at` — **Travel Advice**
  14. `slot-mission-tips-at` — **Trail Tips**
* **🚫 Not Shown / Hidden**:
  - Dashboard-only widgets.
* **📋 Right Inspector Panel**:
  - **Default**: **`summary`** (Debrief & Trip Log Summary Right Inspector Panel is automatically opened; Summary rail tab is activated).

---

## 3. Summary Reference Table

| Scenario | Focus Section Widgets (Expanded) | Everything Else Section Widgets (Mini Mode) | Right Inspector Panel | CTA / Deploy Button |
| :--- | :--- | :--- | :--- | :--- |
| **1a. Dashboard (No trips)** | Forecast, Near Events, Tips | Saved Routes, Skyline, Last Adventure, Lifetime Stats, Inspiration, History, Journal, Lunar Phase, Gear Closet, Pack Weight, Gear Pack, Elevation, Hydration, Insights, Score, Trail Tips, Support *(exp)*, Sponsor *(exp)*, Achievements, Map, Pitch | Closed *(Rail open on demand)* | "Plan New Trip" (Hero) |
| **1b. Dashboard (Trip active)** | Trip Prep, Forecast, Insights, Score, Gear Pack, Gear Checklist, Gear Closet, Pack Weight, Pitch, Map, Skyline, Near Events | Saved Routes, Last Adventure, Lifetime Stats, Inspiration, Tips, History, Journal, Lunar Phase, Elevation, Hydration, Trail Tips, Support, Sponsor, Achievements | Closed | "Resume Trip" (Hero) |
| **1c. Dashboard (Trips logged, no active trip)** | Forecast, Last Adventure, Lifetime Stats, Inspiration, Gear Pack, Insights, Near Events | Saved Routes, History, Journal, Lunar Phase, Gear Closet, Pack Weight, Elevation, Hydration, Score, Trail Tips, Tips, Support *(exp)*, Sponsor *(exp)*, Achievements, Map, Pitch, Skyline | Closed *(Rail open on demand)* | "Plan New Trip" (Hero) |
| **2a. Active Trip — Weather** | Forecast (`slot-weather-at`) | All 16 other Active Trip slots | **`briefing`** (Weather Briefing Panel) | `⚠️ START TRIP` (Col 5) |
| **2b. Active Trip — Gear** | Gear Pack (`slot-gearpack-at`) | All 16 other Active Trip slots | **`gear-checklist`** (Gear Pack & Weight) | `⚠️ START TRIP` (Col 5) |
| **2c. Active Trip — Depart** | Today's Plan, Pitch Guide, Hydration Tracker, Trip Score | All 13 other Active Trip slots | Closed | `🚀 START TRIP` (Col 5) |
| **2d. Active Trip — Trail** | Trip Journal (`slot-journal-at`) | All 16 other Active Trip slots | Closed *(Map panel suppressed)* | `🏁 FINISH TRIP` (Col 7) |
| **2e. Active Trip — Summary** | Mission Debrief, Trip Score, Today's Plan | All 14 other Active Trip slots | **`summary`** (Debrief & History Log) | `🏠 BACK TO DASHBOARD` (Col 9) |

---

## 4. Recommended Widget & Panel Curation by Scenario

This section outlines the optimal UX recommendations for each scenario to eliminate visual noise, improve cognitive focus, and ensure widgets only appear when they are contextually relevant and actionable.

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             CURATION PHILOSOPHY                                  │
│  1. Dashboard is a high-level command center: avoid active field tools (Journal). │
│  2. Active Trip is a phased mission stepper: show only what matters in that step. │
│  3. Right Inspector is an in-depth drawer: auto-open only when deep edit is key. │
└──────────────────────────────────────────────────────────────────────────────────┘
```

---

### 4.1. Dashboard Recommendations

#### Scenario 1a: Dashboard — No Trips Logged (Welcome State)
* **Goal**: Welcoming, lightweight, inspiring. Focus on exploration and discovery rather than historical data.
* **Recommended Focus Widgets**:
  - `slot-forecast` (Weather Window for home location)
  - `slot-inspiration` (Featured adventure & trail ideas — ideal to inspire the first outing)
  - `slot-tips` (Onboarding advice & safety checklist)
* **Recommended Secondary Widgets**:
  - `slot-gear-closet` (Encourage adding first gear items)
  - `slot-saved-routes` (Browse or import GPX)
  - `slot-near-events` (Seasonal astronomy / sky highlights)
  - `slot-support` & `slot-sponsor` (Kept expanded)
* **Recommended to HIDE**:
  - ❌ `slot-journal` — **Hide entirely from Dashboard**: Without an active trip or past trip selected, the Journal card either sits empty or feels misplaced. Live journaling belongs strictly in the Active Trip workspace; completed entries belong in Trip History details.
  - ❌ `slot-trip-prep` — Hide until a draft is initiated in Trip Designer.
  - ❌ `slot-pitch` — Hide (campsite pitch guidance is useless without a specific campsite / route selected).
  - ❌ `slot-elevation` — Hide (no elevation profile exists without a route).
  - ❌ `slot-gearpack` — Hide (weather-driven layering recommendations require an active destination and trip dates).
  - ❌ `slot-last-adventure` & `slot-history` — Hide or keep minimized (no trips to show yet).

#### Scenario 1b: Dashboard — Trip Active in Progress
* **Goal**: Immediate mission status awareness with zero friction to resume.
* **Recommended Focus Widgets**:
  - `slot-trip-prep` (Hero-level active mission card with countdown, completed steps progress, and prominent `"Resume Mission"` button)
  - `slot-forecast` (Destination forecast)
  - `slot-insights` (Active advisories / wind & storm warnings)
  - `slot-score` (Readiness score)
* **Recommended Secondary Widgets**:
  - `slot-gearpack` (Review packed layers)
  - `slot-pack-weight` (Current pack weight breakdown)
  - `slot-pitch` (Campsite conditions)
  - `slot-map` (Route overview)
* **Recommended to HIDE**:
  - ❌ `slot-journal` — **Hide from Dashboard**: Live entry creation and field logging should happen inside the dedicated Active Trip view (`shellMode: deployed`), not squeezed into a dashboard widget.
  - ❌ `slot-last-adventure` & `slot-history` — Hide or minimize: User is actively executing a trip; past trips are secondary.
  - ❌ `slot-inspiration` — Hide: User is already committed to a trip.

#### Scenario 1c: Dashboard — Past Trips Logged, No Active Trip (Returning User)
* **Goal**: Celebrate past achievements, surface recent trail memories, and inspire the next expedition.
* **Recommended Focus Widgets**:
  - `slot-last-adventure` (Rich, engaging card of the most recent completed outing: distance, elevation gain, packed weight & click to inspect full details)
  - `slot-forecast` (Home location weather window)
  - `slot-inspiration` (Fresh trail recommendations based on user activity style)
  - `slot-stats` (Lifetime achievement summary: total km, trips, and milestones)
* **Recommended Secondary Widgets**:
  - `slot-history` (Chronological adventure log with quick inspect)
  - `slot-gear-closet` (Manage and audit gear inventory)
  - `slot-saved-routes` (Quick launcher for saved & imported GPX tracks)
  - `slot-achievements` (Gamification badges & trail milestones)
  - `slot-near-events`, `slot-support`, `slot-sponsor` (Expanded)
* **Recommended to HIDE**:
  - ❌ `slot-journal` — **Hide from Dashboard**: Completed journal entries and field notes are seamlessly integrated into the `Last Adventure` card and the `Trip History` detail drawer (`_openTripDetailSubpanel`). A separate generic journal widget on the dashboard adds visual clutter without an active trip context.
  - ❌ `slot-trip-prep` — Hide (no active trip in progress).
  - ❌ `slot-pitch` — Hide (campsite pitch simulator is specific to an active or planned route).
  - ❌ `slot-gearpack` — Hide or minimize until a specific trip is planned.

---

### 4.2. Active Trip Workspace Recommendations

#### Scenario 2a: Weather Step (`weather`)
* **Goal**: Validate meteorological conditions and assess environmental risks before packing.
* **Recommended Focus**:
  - `slot-weather-at` (High/low temps, precipitation probability, wind gust timeline)
* **Recommended Secondary**:
  - `slot-insights-at` (Weather advisories & severity warnings)
  - `slot-score-at` (Weather safety score deductions)
  - `slot-mission-tips-at` (Weather safety advice)
* **Recommended to HIDE**:
  - ❌ `slot-journal-at`, `slot-debrief-at`, `slot-today-at`, `slot-timer-at` (Irrelevant before departure).
* **Right Panel**: Auto-open **`briefing`** (Weather Briefing Panel).

#### Scenario 2b: Gear Step (`gear`)
* **Goal**: Pack gear matched to the validated weather; optimize base weight.
* **Recommended Focus**:
  - `slot-gearpack-at` (Mandatory clothing layers, MUST/AUTO badges, packed checkmarks, total weight)
* **Recommended Secondary**:
  - `slot-weather-at` (Reference forecast)
  - `slot-insights-at` (Gear-related warnings)
  - `slot-hydration-at` (Water capacity check)
* **Recommended to HIDE**:
  - ❌ `slot-journal-at`, `slot-debrief-at`, `slot-today-at`, `slot-timer-at`.
* **Right Panel**: Auto-open **`gear-checklist`** (Interactive packing checklist & category weight bars).

#### Scenario 2c: Depart Step (`start`)
* **Goal**: Final pre-flight readiness verification before hitting the trail.
* **Recommended Focus**:
  - `slot-today-at` (Day 1 itinerary, distance, start elevation)
  - `slot-pitch-at` (Target campsite pitch quality & wind orientation)
  - `slot-hydration-at` (Day 1 water & calorie targets)
  - `slot-score-at` (Final mission readiness grade)
* **Recommended Secondary**:
  - `slot-weather-at`, `slot-gearpack-at`, `slot-insights-at`, `slot-celestial-at`.
* **Recommended to HIDE**:
  - ❌ `slot-journal-at`, `slot-debrief-at`.
* **Right Panel**: Closed (prevent cognitive clutter on departure).

#### Scenario 2d: Trail Step (`trail`)
* **Goal**: In-field mission execution, live field logging, navigation awareness.
* **Recommended Focus**:
  - `slot-journal-at` (Quick-entry field log: mood, note, voice/photo log, waypoint tag)
* **Recommended Secondary**:
  - `slot-timer-at` (Elapsed time / pace)
  - `slot-elevation-at` (Real-time altitude & remaining ascent)
  - `slot-today-at` (Current trail segment)
  - `slot-hydration-at` (Water tracking)
  - `slot-pitch-at` (Night campsite prep)
* **Recommended to HIDE**:
  - ❌ `slot-debrief-at` (Trip is still active).
  - ❌ `slot-gearpack-at` (Packing is already finalized).
* **Right Panel**: **Closed** (Strict rule: suppress map preview panel auto-open so user can record notes without screen obstructions).

#### Scenario 2e: Summary Step (`summary`)
* **Goal**: Post-mission debrief, achievement reflection, trip log export.
* **Recommended Focus**:
  - `slot-debrief-at` (Completed stats: total km, duration, elevation, pack weight, final score)
  - `slot-score-at` (Final mission performance)
  - `slot-today-at` (Completed route recap)
* **Recommended Secondary**:
  - `slot-journal-at` (Review all field notes & memories recorded on trail)
  - `slot-gearpack-at` (Archived gear weight summary)
  - `slot-elevation-at` (Completed elevation profile)
* **Recommended to HIDE**:
  - ❌ `slot-timer-at`, `slot-pitch-at` (Trip completed).
* **Right Panel**: Auto-open **`summary`** (Debrief Panel with export / PDF / share options).
* **Deploy Button**: Displays `🏠 BACK TO DASHBOARD` to cleanly transition back to Dashboard view.

