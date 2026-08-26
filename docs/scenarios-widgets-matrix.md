# Scenario Widget & Panel Distribution Matrix

This document provides the definitive specification for widget placement, section partitions, priority ordering, and panel states across all application scenarios.

---

## 1. Executive Summary & Design Principles

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             CORE UX PRINCIPLES                                   │
│  1. Zero-Clutter First Impression: Hide unpopulated cards on onboarding (1a).    │
│  2. Actionable Dashboard: Keep Dashboard focused on high-level status & entry.  │
│  3. Journal Belonging: Live journaling belongs exclusively in Active Trip (2d).  │
│  4. Phased Active Stepper: In Active Trip, surface ONLY step-relevant widgets.   │
│  5. Clear Canvas vs Drawer Boundary: Gear Pack = Canvas; Checklist = Drawer.   │
└──────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Canonical Target UX Specification (Recommended Production Matrix)

This is the unified, non-contradictory target UX specification for all scenarios.

### 2.1. Scenario 1a: Dashboard — First-Time User (No Trips Logged, No Active Trip)
* **Profile**: `at-dashboard-welcome` (0 completed trips, no active draft).
* **Hero**: Time-of-day greeting (e.g. `"Good Morning, Scout"`), empty stats chips, `"Plan New Trip"` / `"Explore"` CTAs.
* **🎯 Focus Section (`#dw-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-forecast` — **Weather Window** (Priority 1: Multi-day forecast & temperature trends for home location)
  2. `slot-inspiration` — **Inspiration Card** (Priority 2: Curated featured trails & seasonal outing recommendations)
  3. `slot-near-events` — **Near Events** (Priority 3: Celestial highlights & daylight window)
* **📂 Everything Else Section (`#dw-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-gear-closet` — **Gear Closet** (Priority 1: Add and catalog first gear items)
  2. `slot-saved-routes` — **Routes** (Priority 2: Browse starter routes or import GPX)
  3. `slot-skyline` — **Skyline & Sun Curve** (Priority 3: Solar daylight curve)
  4. `slot-tips` — **Travel Tips** (Ultralight backpacking advice & tactical beginner checklist — user request: Today's Tips lives in "Everything else", not Focus)
  5. `slot-lunar-phase` — **Lunar Phase**
  6. `slot-support` — **Support the App**
  7. `slot-sponsor` — **Sponsored Gear**
* **🚫 Hidden Widgets (Excluded to prevent noise on empty account)**:
4. `slot-achievements` — **Achievements** (Priority 4: Milestones & trail goals to unlock)
  - ❌ `slot-journal` — *Hidden*: No active trip or completed trips to log.
  - ❌ `slot-last-adventure` — *Hidden*: Showing an empty "Last Adventure" card with 0 trips is confusing.
  - ❌ `slot-history` — *Hidden*: No past trip history exists yet.
  - ❌ `slot-stats` — *Hidden*: Cumulative statistics are zero; summarized in hero chips instead.
  - ❌ `slot-trip-dialer` — *Hidden*: No trip has been drafted or planned yet.
  - ❌ `slot-pitch` — *Hidden*: Campsite pitch simulation requires a destination.
  - ❌ `slot-elevation` — *Hidden*: No elevation profile exists without a route.
  - ❌ `slot-gearpack` & `slot-pack-weight` — *Hidden*: Layering & pack weight calculations require an active destination and dates.
  - ❌ `slot-score` & `slot-insights` — *Hidden*: Readiness scores apply to active or planned trips.
* **📋 Right Inspector Panel**: Closed by default.

---

### 2.2. Scenario 1b: Dashboard — Trip Active in Progress
* **Profile**: `at-dashboard-active` (Active trip draft or in-flight mission).
* **Hero**: Active Trip context (e.g. `"ACTIVE TRIP · SIERRA HIGH ROUTE"`, countdown / daylight left), prominent `"Resume Trip"` CTA.
* **🎯 Focus Section (`#dw-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-trip-dialer` — **Trip Prep & Active Mission** (Priority 1: Active mission status card with step progress & `"Resume Mission"` button)
  2. `slot-forecast` — **Weather Window** (Priority 2: Destination weather & conditions timeline)
  3. `slot-insights` — **Trip Insights & Warnings** (Priority 3: Active advisories & weather warnings)
  4. `slot-score` — **Trip Score** (Priority 4: Current mission readiness score)
  5. `slot-gearpack` — **Gear Pack** (Priority 5: Weather-matched clothing layers & packing status)
* **📂 Everything Else Section (`#dw-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-pack-weight` — **Pack Weight Summary** (Priority 1: Base weight & consumable breakdown)
  2. `slot-gear-closet` — **Gear Closet** (Priority 2: Gear list access)
  3. `slot-pitch` — **Pitch Guide** (Priority 3: Campsite conditions & tent orientation)
  4. `slot-map` — **Dashboard Map** (Priority 4: Route overview)
  5. `slot-skyline` — **Skyline & Sun Curve**
  6. `slot-near-events` — **Near Events**
  7. `slot-elevation` — **Elevation Profile**
  8. `slot-hydration` — **Hydration Tracker**
  9. `slot-saved-routes` — **Routes**
  10. `slot-tips` — **Travel Tips**
  11. `slot-support` — **Support the App**
  12. `slot-sponsor` — **Sponsored Gear**
  13. `slot-achievements` — **Achievements**
* **🚫 Hidden Widgets**:
  - ❌ `slot-journal` — *Hidden*: Live field logging belongs exclusively inside Active Trip view (`shellMode: deployed`).
  - ❌ `slot-last-adventure` & `slot-history` — *Hidden*: User is currently mid-trip; past trips are secondary.
  - ❌ `slot-inspiration` — *Hidden*: User is already on a mission.
* **📋 Right Inspector Panel**: Closed by default.

---

### 2.3. Scenario 1c: Dashboard — Past Trips Logged, No Active Trip (Returning User)
* **Profile**: `at-dashboard-returning` (>0 completed trips, no active trip in progress).
* **Hero**: Time-of-day greeting + lifetime stats counter (e.g. `"Welcome back, Scout"`, `3 trips · 124 km · 4.2k elev`), `"Plan New Trip"` / `"Saved Routes"` CTAs.
* **🎯 Focus Section (`#dw-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-last-adventure` — **Last Adventure** (Priority 1: Rich recap card of the most recent completed outing: distance, elevation, packed weight, mood & inspect link)
  2. `slot-forecast` — **Weather Window** (Priority 2: Home location multi-day weather window)
  3. `slot-stats` — **Lifetime Stats** (Priority 3: Cumulative metrics: total distance, trips count, longest trek & elevation milestones)
  4. `slot-inspiration` — **Inspiration Card** (Priority 4: Curated trail ideas tailored to user activity)
  5. `slot-near-events` — **Near Events** (Priority 5: Upcoming celestial markers & seasonal highlights)
* **📂 Everything Else Section (`#dw-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-history` — **Trip History** (Priority 1: Chronological timeline of all completed adventures)
  2. `slot-saved-routes` — **Routes** (Priority 2: Saved & imported GPX routes library)
  3. `slot-gear-closet` — **Gear Closet** (Priority 3: Gear inventory management & audit)
  4. `slot-achievements` — **Achievements** (Priority 4: Badges & milestone progression)
  5. `slot-skyline` — **Skyline & Sun Curve**
  6. `slot-lunar-phase` — **Lunar Phase**
  7. `slot-tips` — **Travel Tips**
  10. `slot-map` — **Dashboard Map**
  8. `slot-support` — **Support the App**
  9. `slot-sponsor` — **Sponsored Gear**

* **🚫 Hidden Widgets**:
  - ❌ `slot-journal` — *Hidden*: Completed journal entries are embedded directly inside the `Last Adventure` card and the `Trip History` detail drawer. A separate generic journal widget adds unnecessary visual noise on the dashboard.
  - ❌ `slot-trip-dialer` — *Hidden*: No active trip in progress.
  - ❌ `slot-pitch` — *Hidden*: Pitch simulation is specific to a planned route.
  - ❌ `slot-gearpack` & `slot-pack-weight` — *Hidden*: Layering & pack weights are contextual to an active or planned trip.
  - ❌ `slot-score` & `slot-insights` — *Hidden*: Real-time readiness scoring requires an active route.
* **📋 Right Inspector Panel**: Closed by default (accessible on demand via Rail tabs).

---

## 3. Active Trip Workspace Scenarios (Stepped Phase Machine)

In the Active Trip workspace (`#at-canvas`), the mission stepper controls step transitions across the 5 phases: **Weather → Gear →  → Trail → journal Summary**.

* **Focus Grid**: Contains ONLY the widgets critical for the active step (expanded by default).
* **Secondary Grid**: Contains supporting widgets (collapsed into mini mode by default).
* **Canvas vs Drawer Clarification**:
  - `slot-gearpack-at` is the **Canvas Widget** (weather-matched clothing layers, MUST/AUTO badges, total weight).
  - `gear-checklist` is the **Right Inspector Drawer** (interactive check/uncheck packing list & category breakdown).

---

### 3.1. Active Trip — Step 2a: Weather Step (`weather`)
* **Mission Stepper**: Step 1 active (`#rm-step-weather`).
* **Deploy Button**: Col 5 (`grid-column: 5`). Displays `⚠️ START TRIP` (review state).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-weather-at` — **Weather Forecast** (Priority 1: High/low temps, precipitation probability, hourly window & wind speeds)
    1. `slot-insights-at` — **Trip Insights & Warnings** (Priority 1: Weather advisories & wind alerts)
  2. `slot-score-at` — **Trip Score** (Priority 2: Weather safety score impact)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  3. `slot-trends-at` — **Weather Trends**
  . `slot-lunar-at` — **Lunar Phase**
  4. `slot-celestial-at` — **Celestial Outlook** 
  5. `slot-mission-tips-at` — **Trail Tips**
  6. `slot-pitch-at` — **Pitch Guide**
  7. `slot-hydration-at` — **Hydration Tracker** (User request: shown on the conditions step under Everything Else; also joins Focus on the gear step)
  8. `slot-elevation-at` — **Elevation Profile**
  11. `slot-advice-at` — **Travel Advice**
  . `slot-map-at` — **Map Widget**
* **🚫 Hidden Widgets**:
  - ❌ `slot-journal-at`, `slot-debrief-at`, `slot-today-at`, `slot-gearpack` , , `slot-timer-at`  (Premature before departure).
* **📋 Right Inspector Panel**:
  - **Default**: **`briefing`** (Weather & Tactical Briefing Panel auto-opened).

---

### 3.2. Active Trip — Step 2b: Gear Step (`gear`)
* **Mission Stepper**: Step 2 active (`#rm-step-gear`).
* **Deploy Button**: Col 5 (`grid-column: 5`). Displays `⚠️ START TRIP` until packing is complete.
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-gearpack-at` — **Gear Pack Widget** (Priority 1: Weather-matched clothing layers, MUST/AUTO tags, packed checkmarks & weight calculation)
  2. `slot-hydration-at` — **Hydration Tracker** (User request: water capacity is important while packing)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-weather-at` — **Weather Forecast** (Priority 1: Weather reference for clothing layers)
  2. `slot-insights-at` — **Trip Insights & Warnings** (Priority 2: Gear-related tactical alerts)
  3. `slot-score-at` — **Trip Score** (Priority 3: Readiness score impact as gear is packed)
  5. `slot-pitch-at` — **Pitch Guide** (Shelter requirements)
  6. `slot-elevation-at` — **Elevation Profile** (Climbing gear needs)
  7. `slot-mission-tips-at` — **Trail Tips**
  8. `slot-map-at` — **Map Widget**
    11. `slot-lunar-at` — **Lunar Phase**
  9. `slot-celestial-at` — **Celestial Outlook**
  10. `slot-trends-at` — **Weather Trends**
  12. `slot-advice-at` — **Travel Advice**
* **🚫 Hidden Widgets**:
  - ❌ `slot-journal-at`, `slot-debrief-at`, `slot-today-at`, `slot-timer-at`.
* **📋 Right Inspector Panel**:
  - **Default**: **`gear-checklist`** (Interactive checklist & weight categories drawer auto-opened).

---

### 3.3. Active Trip — Step 2c: Depart Step (`start`)
* **Mission Stepper**: Step 3 active (`#rm-step-start`).
* **Deploy Button**: Col 5 (`grid-column: 5`). Displays `🚀 START TRIP` (ready) or `⚠️ START TRIP` (missing prep).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded)*:
  5 `slot-timer-at` — **Mission Timer** (Armed for start)
  1. `slot-today-at` — **Today's Plan** (Priority 1: Departure time, day 1 schedule, distance goal & route waypoints)
  2. `slot-score-at` — **Trip Readiness Score** (Priority 2: Final green/amber pre-flight safety validation)
  6 `slot-map-at` — **Map Widget**
   `slot-elevation-at` — **Elevation Profile** (Priority 4: Day 1 elevation curve)

  3. `slot-hydration-at` — **Hydration & Nutrition** (Priority 3: Day 1 water bottle target & electrolyte balance)
  4. `slot-pitch-at` — **Pitch Guide** (Priority 4: Night campsite pitch conditions & tent orientation)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-weather-at` — **Weather Forecast** (Priority 1: Departure weather conditions)
  2. `slot-insights-at` — **Trip Insights & Warnings** (Priority 2: Route advisories)
  3. `slot-gearpack-at` — **Gear Pack** (Priority 3: Packed gear weight summary)
  7. `slot-celestial-at` — **Celestial Outlook** (Daylight remaining)
  8. `slot-trends-at` — **Weather Trends**
  9. `slot-lunar-at` — **Lunar Phase**
  10. `slot-mission-tips-at` — **Trail Tips**
  11. `slot-advice-at` — **Travel Advice**
* **🚫 Hidden Widgets**:
  - ❌ `slot-journal-at`, `slot-debrief-at`. `slot-gearpack`
* **📋 Right Inspector Panel**: Closed by default.

---

### 3.4. Active Trip — Step 2d: Trail Step (`trail`)
* **Mission Stepper**: Step 4 active (`#rm-step-trail`, trip state = `active`).
* **Deploy Button**: Col 7 (`grid-column: 7`). Displays `🏁 FINISH TRIP` (clicking confirms & completes mission).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-journal-at` — **Trip Journal & Field Log** (Priority 1: Quick-entry field logger for moods, notes, photos, voice notes & waypoint tags)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-today-at` — **Today's Plan** (Priority 1: Current trail segment, distance & remaining waypoints)
  2. `slot-timer-at` — **Mission Timer** (Priority 2: Live elapsed time & pace tracking)
  9. `slot-map-at` — **Map Widget**
  3. `slot-elevation-at` — **Elevation Profile** (Priority 3: Live GPS altitude & remaining climb)
  4. `slot-hydration-at` — **Hydration Tracker** (Priority 4: Real-time water replenishment tracker)
  5. `slot-pitch-at` — **Pitch Guide** (Priority 5: Night campsite selection & wind conditions)
  6. `slot-weather-at` — **Weather Forecast** (Live atmospheric updates)
  7. `slot-insights-at` — **Trip Insights & Warnings** (En-route hazard alerts)
  8. `slot-score-at` — **Trip Score**

  11. `slot-gearpack-at` — **Gear Pack**  but in edit only / summary mode
  12. `slot-trends-at` — **Weather Trends**
  13. `slot-mission-tips-at` — **Trail Tips**
  14. `slot-lunar-at` — **Lunar Phase**
  10. `slot-celestial-at` — **Celestial Outlook** (Hours of daylight remaining before sunset)
  15. `slot-advice-at` — **Travel Advice**
* **🚫 Hidden Widgets**:
* **📋 Right Inspector Panel**:
  - **Default**: **`journal`** (Field Journal & Reflections Full Inspector auto-mounted; includes 🏁 Finish Trip CTA).

---

### 3.5. Active Trip — Step 2e: Summary Step (`summary`)
* **Mission Stepper**: Step 5 active (`#rm-step-summary`, trip state = `complete`).
* **Deploy Button**: Col 9 (`grid-column: 9`). Displays `🏠 BACK TO DASHBOARD` (navigates to updated Dashboard).
* **🎯 Focus Section (`#ov-focus-grid`) — In Priority Order** *(Expanded)*:
  1. `slot-journal` — **Mission Debrief & Stats** (Priority 1: Total distance, duration, elevation, pack weight & mission grade)
  2. `slot-score-at` — **Final Trip Score** (Priority 2: Total execution score & performance breakdown)
  3. `slot-today-at` — **Final Route Plan & Waypoints Recap** (Priority 3: Completed itinerary & milestone log)
* **📂 Everything Else Section (`#ov-secondary-grid`) — In Priority Order** *(Collapsed / Mini mode)*:
  1. `slot-journal-at` — **Trip Journal & Completed Notes** (Priority 1: Review full field timeline & recorded moods) we need a summary version of this widget
  2. `slot-elevation-at` — **Completed Elevation Profile** (Priority 2: Total elevation gain & profile curve)
  3. `slot-gearpack-at` — **Packed Gear Recap** we need a summary verison of ths widget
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
* **🚫 Hidden Widgets**:
  - ❌ `slot-timer-at` (Armed timer not needed post-trip).
* **📋 Right Inspector Panel**:
  - **Default**: **`summary`** (Debrief Panel auto-opened; Summary rail tab activated).

---

