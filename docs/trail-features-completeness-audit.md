# Trail Features Completeness Audit

Purpose: map the requested trail/navigation feature set against the current codebase, separating already implemented features from missing or partial work, and defining scoped PRs to close the gaps.

## Summary

- Implemented: ~45%
- Partial / basic only: ~25%
- Not started: ~30%
- **Scope extended 2026-08:** added pre-trip planning, post-trip/share, platform & engagement, and data/units/app-level gaps (sections 6–9, PR-TF.12–27) covering the standard trip-planner feature set beyond trail navigation.
- **Decisions recorded 2026-08 (product owner):**
  - Trip templates → **replaced** by a small "Replan trip" action in the trip-detail subpanel (PR-TF.20). The dynamic quick presets in TripDesignerView are the intended suggestion mechanism; no template/duplicate system.
  - Pre-trip checklist (PR-TF.14) and trip budget (PR-TF.15) → **dropped / parked**. Gear checklist + notes-as-todo cover the checklist; budgeting adds complexity not currently justified.
  - Trip photo album (PR-TF.17) → **dropped**. No server-side photo uploads by product decision; journal already stores local data-URI photos.
  - Web push (PR-TF.19) → **narrowed to in-app wiring**. The notifications plugin's severe-weather producer (`NotificationCenter.weatherAdvisory`) has **zero callers** — a real bug (PR-TF.21). Push/service-worker itself stays deferred.
  - Undo/redo in the Trip Designer (PR-TF.24) → **skipped** — not needed for now; revisit only if planning misclicks become a reported pain point.

## 1. Navigation & Terrain Tracking

### Offline Vector Maps & GPX Snapping
- **Status:** Not implemented / explicitly deferred
- **Evidence:** `docs/desktop-app-plan.md` states offline mode is deferred. Map tiles are online-only (`OpenTopoMap`, IGN, OSM, satellite, terrain tiles in `src/utils/Config.mjs`).
- **Code references:** `src/panels/MapPanel.mjs`, `src/components/MapView.html`
- **Gaps:** offline tile caching, route snapping, GPS breadcrumbs, off-trail audio/visual alerts.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.3` mentions "no offline maps, no add-point modal"; `docs/active-trip-pr-roadmap.md` has an "Offline / PWA Sync Indicator" enhancement entry.

### Interactive Dynamic Elevation Profile
- **Status:** Partial
- **Evidence:** `js/elevation-profile.mjs`, `src/views/widgets/ElevationProfileWidget.mjs`, `src/views/widgets/ElevationProfileFullWidget.mjs`, `src/panels/MapPanel.mjs` elevation toggle, `src/panels/SavedRoutesPanel.mjs` chart.
- **Present:** route elevation gain/loss, basic chart, toggle in map panel.
- **Missing:** interactive scrubber with live position cursor, remaining +m/-m to summit/camp, upcoming gradient spikes.
- **Related PR:** `docs/active-trip-pr-roadmap.md` `PR-AT.3` "Wire ElevationProfileWidget with active GPS/waypoint elevation cursor"; `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.1` notes `ElevationProfileWidget` is basic only.

### Live Compass & Bearings
- **Status:** Implemented (basic)
- **Evidence:** `src/components/MapView.html` renders compass rose; `mapInstance.getBearing()` rotates needle and updates bearing label.
- **Gaps:** quick sight lines to user-defined waypoints/peaks not implemented.
- **Related PR:** None currently scoped for sight-line bearings.

## 2. Resource & Waypoint Management

### Water & Resupply Distance Trackers
- **Status:** Partial / mostly implemented
- **Evidence:** `src/views/widgets/WaterRadarWidget.mjs` is implemented with:
  - Distance to next water source
  - Flow rate reliability
  - Purification requirements
  - Seasonal dry status
  - Dynamic carry calculator
  - "Log Real-Time Water Source Update" button
  - Verified/seasonal/dry status tags
  - Mini-preview state
- **Missing:** distance/elevation to shelter, campsite, or resupply town; real data integration (currently uses hardcoded `DEFAULT_WATER_SOURCES`); community database sharing.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.3` covers water radar + check-in.

### Waymarked Waypoint Dropper
- **Status:** Partial
- **Evidence:** `src/views/widgets/WaypointCheckInWidget.mjs`, `src/panels/MapPanel.mjs` waypoint placement, GPX import/export, ETA chips.
- **Present:** waypoint creation, check-in timeline, pace delta vs planned ETA.
- **Missing:** photo-geotagging, quick notes for water flow/campsite quality/trail hazards, community database sharing.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.3` "Interactive Waypoint Fast Check-In"; `docs/active-trip-pr-roadmap.md` `PR-AT.3` covers waypoint wiring.

## 3. Safety & Situational Awareness

### Dynamic Daylight & Sun Position Calculator
- **Status:** Partial
- **Evidence:** `src/utils/TripTimeAdvisor.mjs` sunrise/sunset/depart/camp/return logic; `src/services/SkyDataService.mjs` sunrise/sunset/golden-hour data; `src/panels/SkytimePanel.mjs` day-phase bar with night/twilight/golden/day segments; Skyline & Celestial widgets.
- **Present:** sunrise, sunset, golden-hour labels and timing, twilight phase labels.
- **Missing:** real-time countdown to civil twilight, sun position against ridge topography shadows.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.1` mentions "sun position" as part of alpine conditions.

### Cached Weather & Barometric Trend
- **Status:** Partial / minimal
- **Evidence:** `src/views/widgets/AlpineConditionsWidget.mjs` shows barometric pressure (hPa) as a single static telemetry pill, not a trend graph. `src/services/WeatherService.mjs` has per-instance TTL cache for weather data.
- **Present:** barometric pressure value (hPa), weather data cache.
- **Missing:** offline-cached multi-hour rain radar, active barometric pressure sensor graph/trend, storm-front detection.
- **Related PR:** None currently scoped for barometric trend graph or rain radar.

### Emergency Quick-Access Card
- **Status:** Partial
- **Evidence:** `src/views/ActiveTripView.mjs` hero SOS chip hydrates emergency contact from profile; emergency dialog shows name + phone.
- **Present:** one-tap emergency dialog, contact info, SOS signaling mention.
- **Missing:** exact raw GPS coordinates in DD/DMS/UTM/MGRS, altitude lock, whistle/flash code protocols.
- **Related PR:** `docs/active-trip-pr-roadmap.md` `PR-AT.4` covers debrief/archive; SOS is already partially implemented in `ActiveTripView.mjs`.

## 4. Pacing & Logistics

### ETA & Pace Estimator (Naismith/Tobler Adjusted)
- **Status:** Partial
- **Evidence:** `src/panels/MapPanel.mjs` waypoint ETAs by transport mode (walking/car); `src/views/widgets/WaypointCheckInWidget.mjs` live pace delta vs planned ETA.
- **Present:** flat-pace ETA by transport mode, live pace delta.
- **Missing:** Naismith/Tobler gradient-adjusted pace, real-time moving pace across specific gradients.
- **Related PR:** None currently scoped for Naismith/Tobler pace.

### Gear & Calorie/Hydration Checkers
- **Status:** Partial
- **Evidence:** `src/views/widgets/HydrationTrackerWidget.mjs` shows water target + calorie totals (`kcal`); `src/services/HydrationScenario.mjs` and `src/services/NutritionService.mjs` compute water + calories; `src/panels/GearClosetPanel.mjs` / gear checklist exists.
- **Present:** water intake quick-log, calorie totals, gear checklists.
- **Missing:** calorie burn estimates (activity-adjusted), end-of-day camp setup checklist flow.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.2` covers consumables math (kcal→g, canister sizing) as remaining work.

## 5. Technical UX

### Ultra-Low-Power Dark Mode
- **Status:** Implemented
- **Evidence:** `src/utils/Theme.mjs` dark surfaces; `src/panels/ColorTintPanel.mjs` OLED-dark tints.

### Glove / Wet-Touch Mode
- **Status:** Not implemented
- **Evidence:** No glove-mode toggle, oversized target scaling, or hardware-button shortcut bindings found.
- **Related PR:** None currently scoped.

## 6. Trip Planning & Workflow

### Trip Templates / Reuse Past Trips
- **Status:** Replaced by Replan action (decision 2026-08)
- **Evidence:** No template or duplicate-trip flow found in `src/views/TripDesignerView.mjs` (the only `template` matches are CSS `grid-template` rules). The dynamic quick presets banner in TripDesignerView is the intended suggestion mechanism and should not be duplicated by a template system. The trip-detail subpanel (`src/panels/_shared-panel.mjs` `openTripDetail`) currently offers **only a Share button** — a natural seam for a Replan action.
- **Code references:** `src/panels/_shared-panel.mjs`, `src/views/TripDesignerView.mjs`
- **Gaps:** "Replan this trip" in the trip-detail subpanel (History + Stats panels) that seeds TripDesignerView from the archived trip's saved fields (name, dates, route, activity, crew).
- **Related PR:** PR-TF.20 (replaces the former PR-TF.12)

### Day-by-Day Itinerary Builder
- **Status:** Partial / thin
- **Evidence:** The trip dialer covers day/distance/pace math (`src/views/widgets/TripDialerWidget.mjs`), and `Resupply` appears only inside a notes placeholder (`TripDesignerView.html` `designer.details.notesPh`). There is no explicit per-day leg editor (day 1: X → Y, campsite, water source, distance/elevation per leg).
- **Code references:** `src/views/TripDesignerView.mjs`, `src/views/widgets/TripDialerWidget.mjs`
- **Gaps:** per-leg editor with start/end waypoint, campsite, daily distance/elevation, water + resupply notes per leg.
- **Related PR:** PR-TF.13

### Pre-Trip Checklist
- **Status:** Dropped (decision 2026-08) — covered by the gear checklist + notes-as-todo
- **Evidence:** Gear Pack / Gear Optimizer provide packing checklists with persisted done state; the Active Trip briefing and notes surface serve as a todo list. Product owner deemed a separate trip-level checklist system unnecessary for now.
- **Code references:** `src/views/widgets/GearPackWidget.mjs`, `src/panels/GearOptimizerPanel.mjs`, `src/views/ActiveTripView.mjs`
- **Gaps:** none to close; revisit only if users ask for checkable non-gear items (permits/documents) inside the Active Trip view.
- **Related PR:** none (former PR-TF.14 withdrawn)

### Resupply Planning
- **Status:** Not implemented (tracking only)
- **Evidence:** Water radar tracks distance to water (`WaterRadarWidget.mjs`) with hardcoded `DEFAULT_WATER_SOURCES`; no resupply-town/campsite distance planner exists beyond that widget.
- **Code references:** `src/views/widgets/WaterRadarWidget.mjs`, `src/views/TripDesignerView.html`
- **Gaps:** distance/elevation to resupply towns and campsites, carry-planning math (overlaps PR-AT.2 consumables math).
- **Related PR:** PR-TF.4 + PR-TF.13

### Trip Budgeting / Cost Tracking
- **Status:** Parked (decision 2026-08) — added complexity not justified
- **Evidence:** The only `budget/cost/price` matches are per-item gear prices (`GearRepository.mjs`, `GearClosetPanel.mjs`). There is no per-trip budget, expense log, or cost-sharing for the crew.
- **Code references:** `src/repositories/GearRepository.mjs`, `src/panels/CrewPanel.mjs`
- **Gaps:** if ever revisited, the minimal version is a per-trip budget number + simple expense list stored in trip state (no cost-sharing, no charts).
- **Related PR:** none (former PR-TF.15 parked)

## 7. Post-Trip & Sharing

### PDF Itinerary Export
- **Status:** Not implemented
- **Evidence:** GPX import/export exists in the map/waypoint flow; `docs/active-trip-pr-roadmap.md` PR-AT.5 scopes "Export (PDF/GPX)" — the PDF itinerary leg is not implemented.
- **Code references:** `src/panels/MapPanel.mjs`, `src/views/ActiveTripView.mjs`
- **Gaps:** printable/PDF day-by-day itinerary (daily distance, elevation, waypoints, notes, crew).
- **Related PR:** PR-TF.16 (depends on PR-TF.13 day-by-day editor)

### Trip Photo Album / Media Gallery
- **Status:** Dropped (decision 2026-08) — no server-side photo uploads
- **Evidence:** `src/services/JournalService.mjs` supports photos in journal entries as URLs or **local `data:image/` data URIs** (no upload server involved). Product owner decided not to deal with photo uploads; the journal already covers photo memory-making.
- **Code references:** `src/services/JournalService.mjs`, `src/views/JournalView.html`
- **Gaps:** none to close; revisit only if a local-only (data-URI) trip gallery is ever requested.
- **Related PR:** none (former PR-TF.17 withdrawn)

### Live Location Sharing / Safety Beacon
- **Status:** Not implemented
- **Evidence:** SOS is a manual dialog (`src/views/ActiveTripView.mjs` `atHydrateHeroSos`). Existing "share location" flows share a *favourite place* (`FavouritesPanel.mjs`), not live position. No timed location-sharing or beacon flow to contacts.
- **Code references:** `src/views/ActiveTripView.mjs`, `src/panels/FavouritesPanel.mjs`
- **Gaps:** "share my live location for N hours" with a link/beacon, grace cancellation, battery-aware updates.
- **Related PR:** PR-TF.18

## 8. Platform & Engagement

### PWA Offline Shell
- **Status:** Not implemented / explicitly deferred
- **Evidence:** `docs/desktop-app-plan.md` §9: "A true offline mode is explicitly deferred"; requires service-worker shell caching, offline data model, write queue, conflict handling. Web app is online-only.
- **Code references:** `docs/desktop-app-plan.md`, `src/panels/MapPanel.mjs`
- **Gaps:** service worker, offline shell caching, queued writes, offline weather/map cache (unlocks PR-TF.2 and PR-TF.7).
- **Related PR:** PR-TF.19 (prerequisite for PR-TF.2/PR-TF.7)

### Web Push / Offline Notifications
- **Status:** Split (decision 2026-08): in-app wiring is a **bug to fix**, push stays deferred
- **Evidence:** `NotificationsConfigPanel.mjs` configures notification types, `NotificationCenter.html` implements the feed + dedup + tier gates + a 30-min scheduler, and the producer API `NotificationCenter.weatherAdvisory(alert, locationName)` exists — but **no caller exists anywhere** in `src/` (grep across panels/widgets/views finds zero invocations). The scheduler only runs trip-day reminders + scheduled events. Severe-weather alerts **never fire today** — the weather section of the notifications plugin is config UI with no producer behind it. No service-worker/web-push registration or push server exists.
- **Code references:** `src/components/NotificationCenter.html`, `src/panels/NotificationsConfigPanel.mjs`
- **Gaps:** wire `weatherAdvisory` into the weather data path (WeatherPanel / ActiveTripView, where severe-weather alerts are already detected and shown in-panel). Web push (permission flow, departure nudges, topic subscriptions) remains deferred.
- **Related PR:** PR-TF.21 (in-app wiring, do now); PR-TF.19 narrowed to push/service-worker only

## 9. Data, Units & App-Level Gaps

Newly detected during the 2026-08 audit pass (not part of the original trail-feature request, but standard trip-planner capabilities the app lacks).

### Full Data Export / Backup
- **Status:** Not implemented
- **Evidence:** No account-level export (JSON) of trips, gear, crew, saved routes, or settings found anywhere in `src/` / `js/`. GPX export covers routes only (`SavedRoutesPanel.mjs` `exportGpx`). A user cannot download their own data or migrate it to another app.
- **Code references:** `src/panels/SavedRoutesPanel.mjs`, `src/panels/ProfilePanel.mjs`
- **Gaps:** one-click "export all my data" (JSON bundle) + per-domain exports; complements the existing account-deletion flow (`server/account-deletion.js`).
- **Related PR:** PR-TF.22

### Metric / Imperial Unit Preference
- **Status:** Not implemented
- **Evidence:** All distances/heights hardcoded in km and metres (`MapPanel.mjs` km markers, km/h speeds, `toFixed(1) + ' km'` labels; elevation in `m`). No `imperial/metric` preference exists in Config or Preferences.
- **Code references:** `src/panels/MapPanel.mjs`, `src/utils/Config.mjs`, `src/panels/PreferencesPanel.html`
- **Gaps:** unit-system preference (km/m vs miles/feet) applied across map chips, elevation profile, pace, gear weights, hydration targets, and the trip dialer.
- **Related PR:** PR-TF.23

### Undo / Redo in the Trip Designer
- **Status:** Skipped (decision 2026-08) — not needed
- **Evidence:** No undo/redo or action-history mechanism in `src/views/TripDesignerView.mjs`.
- **Code references:** `src/views/TripDesignerView.mjs`, `src/views/widgets/TripDialerWidget.mjs`
- **Gaps:** none to close; revisit only if misclicks become a reported pain point.
- **Related PR:** none (PR-TF.24 withdrawn)

### Global Search / Command Palette
- **Status:** Not implemented
- **Evidence:** No global search across trips, saved routes, gear items, or crew. The only `search` matches are per-panel list filters (`_shared-panel.mjs` `wireSearch`, journal view search).
- **Code references:** `src/panels/_shared-panel.mjs`, `src/views/JournalView.html`
- **Gaps:** keyboard-invokable command palette / global search to jump to a route, trip, gear item, or panel by name.
- **Related PR:** PR-TF.25

### Route Import Beyond GPX
- **Status:** Partial (GPX only)
- **Evidence:** GPX import/export exists in the map/waypoint flow (`src/panels/MapPanel.mjs`); no KML support, so routes exported from AllTrails/Komoot/Gaia (KML-first platforms) cannot be imported.
- **Code references:** `src/panels/MapPanel.mjs`, `src/panels/SavedRoutesPanel.mjs`
- **Gaps:** KML/KMZ import (converted to the existing waypoint model); optional FIT/TCX for device exports.
- **Related PR:** PR-TF.26

### Weather Layer on the Map
- **Status:** Not implemented
- **Evidence:** WeatherPanel/forecast exists as a panel and widgets exist, but `MapView.html` / `MapPanel.mjs` have no weather/rain overlay tile layer (no `weatherLayer`/`radarLayer` matches).
- **Code references:** `src/components/MapView.html`, `src/panels/MapPanel.mjs`, `src/panels/WeatherPanel.mjs`
- **Gaps:** toggleable rain-radar / precipitation overlay on the map (online-only; depends on a radar tile provider), point forecast on tap.
- **Related PR:** PR-TF.27 (lightweight version of the PR-TF.7 rain-radar work)

### Collaborative Trip Planning
- **Status:** Deliberate non-goal (stretch)
- **Evidence:** Trip "Share" is one-way output (share text/GPX from `_shared-panel.mjs` `_tripDetailShare`); no invite-another-account flows exist. This is a platform-level feature, not a trail gap.
- **Code references:** `src/panels/_shared-panel.mjs`
- **Gaps:** none scheduled; revisit only if multi-account trip collaboration becomes a product goal.
- **Related PR:** none

## Key File References

- `js/elevation-profile.mjs`
- `src/views/widgets/ElevationProfileWidget.mjs`
- `src/views/widgets/ElevationProfileFullWidget.mjs`
- `src/views/widgets/WaterRadarWidget.mjs`
- `src/views/widgets/WaypointCheckInWidget.mjs`
- `src/views/widgets/AlpineConditionsWidget.mjs`
- `src/views/widgets/HydrationTrackerWidget.mjs`
- `src/panels/MapPanel.mjs`
- `src/components/MapView.html`
- `src/utils/TripTimeAdvisor.mjs`
- `src/services/SkyDataService.mjs`
- `src/services/WeatherService.mjs`
- `src/services/NutritionService.mjs`
- `src/services/HydrationScenario.mjs`
- `src/views/ActiveTripView.mjs`
- `src/panels/SkytimePanel.mjs`
- `src/widgets/widget-catalogue.mjs`
- `src/components/NotificationCenter.html`
- `src/panels/NotificationFeedPanel.mjs`
- `src/panels/_shared-panel.mjs`
- `src/panels/HistoryPanel.mjs`
- `src/panels/PreferencesPanel.html`
- `src/services/JournalService.mjs`
- `docs/active-trip-gaps-and-prs-plan.md`
- `docs/active-trip-pr-roadmap.md`
- `docs/active-trip-flow-specification.md`
- `docs/desktop-app-plan.md`

---

## Proposed PR Plan

The following scoped PRs close the gaps identified above. Each PR maps to the missing features, references existing seams, and aligns with the repo's existing `PR-AT.x` naming convention where applicable.

### PR-TF.1: Elevation Profile Scrubber + Gradient Spikes
- **Scope:** Enhance `js/elevation-profile.mjs` and `src/views/widgets/ElevationProfileWidget.mjs` with an interactive scrubber/cursor showing exact current position, remaining +m/-m to next summit/camp, and upcoming gradient spikes.
- **Depends on:** PR-AT.3 in `docs/active-trip-pr-roadmap.md` (GPS cursor wiring).
- **Files:** `js/elevation-profile.mjs`, `src/views/widgets/ElevationProfileWidget.mjs`, `src/views/widgets/ElevationProfileFullWidget.mjs`
- **Validation:** `npm test` across elevation widget tests; `npm run audit:uikit`

### PR-TF.2: Offline Vector Maps + GPX Snapping + GPS Breadcrumbs
- **Scope:** Implement offline tile caching (OpenTopo/IGN), route snapping to GPX tracks, GPS breadcrumb trail, and off-trail audio/visual alerts.
- **Depends on:** `docs/desktop-app-plan.md` offline-mode deferral must be lifted; service-worker shell caching required.
- **Files:** `src/panels/MapPanel.mjs`, `src/components/MapView.html`, `src/utils/Config.mjs`, new offline tile service
- **Validation:** `npm test`, `npm run audit:server-routes`, build + e2e offline smoke test

### PR-TF.3: Compass Sight Lines + Waypoint Bearing Assist
- **Scope:** Add quick sight lines from current heading to user-defined waypoints/peaks on the map compass rose.
- **Depends on:** Existing compass rose in `src/components/MapView.html`.
- **Files:** `src/components/MapView.html`, `src/panels/MapPanel.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.4: Water Radar Data Integration + Resupply/Campsite Trackers
- **Scope:** Replace hardcoded `DEFAULT_WATER_SOURCES` in `src/views/widgets/WaterRadarWidget.mjs` with live route-proximity data; add distance/elevation to shelter, campsite, and resupply town.
- **Depends on:** PR-AT.3 in `docs/active-trip-gaps-and-prs-plan.md` (water waypoint radar).
- **Files:** `src/views/widgets/WaterRadarWidget.mjs`, new water-source repository/service
- **Validation:** `npm test`, widget mount/unmount tests

### PR-TF.5: Photo-Geotagging Waypoints + Community Share
- **Scope:** Add photo attachment + quick notes (water flow, campsite quality, trail hazards) to waypoints; optional community database share.
- **Depends on:** Existing waypoint + journal photo infrastructure (`src/services/JournalService.mjs`, `src/views/JournalView.html`).
- **Files:** `src/panels/MapPanel.mjs`, `src/views/widgets/WaypointCheckInWidget.mjs`, new waypoint-media service
- **Validation:** `npm test`, `npm run audit:uikit`, ES+Spanish strings for new labels

### PR-TF.6: Civil Twilight Countdown + Sun Position / Ridge Shadows
- **Scope:** Add real-time countdown to civil twilight and sun-position arc against ridge topography shadows.
- **Depends on:** `src/utils/TripTimeAdvisor.mjs`, `src/services/SkyDataService.mjs`.
- **Files:** `src/utils/TripTimeAdvisor.mjs`, `src/services/SkyDataService.mjs`, `src/panels/SkytimePanel.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.7: Barometric Trend Graph + Rain Radar + Storm Detection
- **Scope:** Replace single hPa pill in `AlpineConditionsWidget.mjs` with a time-series barometric pressure graph; add offline-cached rain radar and storm-front detection.
- **Depends on:** PR-TF.2 (offline caching layer) for rain radar persistence.
- **Files:** `src/views/widgets/AlpineConditionsWidget.mjs`, new barometric/radar data service
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.8: Emergency Quick-Access Card with DD/DMS/UTM/MGRS + Altitude Lock
- **Scope:** Enhance the existing SOS emergency dialog (`src/views/ActiveTripView.mjs`) to display exact GPS coordinates in DD, DMS, UTM, and MGRS; lock altitude; add whistle/flash code protocol reference.
- **Depends on:** Existing `atHydrateHeroSos` / emergency dialog flow.
- **Files:** `src/views/ActiveTripView.mjs`, new coordinate-format utility
- **Validation:** `npm test -- src/views/ActiveTripView.tests.js`

### PR-TF.9: Naismith/Tobler Gradient-Adjusted Pace
- **Scope:** Replace flat transport-mode ETA with gradient-adjusted trail pace using Naismith/Tobler formulas; wire into `WaypointCheckInWidget.mjs` and `MapPanel.mjs` ETA chips.
- **Depends on:** Existing elevation profile geometry (`js/elevation-profile.mjs`).
- **Files:** `js/elevation-profile.mjs` or new `js/pace-engine.mjs`, `src/panels/MapPanel.mjs`, `src/views/widgets/WaypointCheckInWidget.mjs`
- **Validation:** `npm test`, unit tests for pace math against known gradient profiles

### PR-TF.10: Calorie Burn Estimates + End-of-Day Camp Checklist
- **Scope:** Add activity-adjusted calorie burn estimator to `HydrationTrackerWidget.mjs`; add end-of-day camp setup checklist flow to Gear Pack.
- **Depends on:** `src/services/NutritionService.mjs`, `src/services/HydrationScenario.mjs`.
- **Files:** `src/views/widgets/HydrationTrackerWidget.mjs`, `src/views/widgets/GearPackWidget.mjs`, `src/services/NutritionService.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.11: Glove / Wet-Touch Mode + Hardware Shortcuts
- **Scope:** Add app-wide glove-mode toggle (oversized tap targets + high-contrast buttons) and hardware-button shortcut bindings for zoom/waypoint drop.
- **Depends on:** Existing `Theme.mjs` + `ColorTintPanel.mjs` theming infrastructure.
- **Files:** `src/utils/Theme.mjs`, `src/panels/ColorTintPanel.mjs`, `src/panels/MapPanel.mjs`, new glove-mode service
- **Validation:** `npm test`, `npm run audit:uikit`, touch-target size audit, keyboard-only navigation audit

### PR-TF.12: Trip Templates (Duplicate Past Trip)
- **Status:** Withdrawn (decision 2026-08) — replaced by PR-TF.20 (Replan from history). Dynamic quick presets are the intended suggestion mechanism; no template/duplicate system.

### PR-TF.13: Day-by-Day Itinerary Builder
- **Scope:** Per-leg editor (start/end waypoint, campsite, daily distance/elevation, water + resupply notes) feeding the trip dialer and elevation widget.
- **Depends on:** trip-state RPC (`server/rpc/trip-state.js`). (Former PR-TF.12 template dependency withdrawn — Replan via PR-TF.20 can seed the itinerary.)
- **Files:** `src/views/TripDesignerView.mjs`, `src/views/widgets/TripDialerWidget.mjs`, `src/views/widgets/ElevationProfileWidget.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.14: Pre-Trip Checklist
- **Status:** Withdrawn (decision 2026-08) — covered by the gear checklist + notes-as-todo. Revisit only if users ask for checkable non-gear items in the Active Trip view.

### PR-TF.15: Trip Budget & Cost Tracking
- **Status:** Parked (decision 2026-08) — complexity not currently justified. Minimal version if ever revisited: per-trip budget number + simple expense list in trip state, no cost-sharing.

### PR-TF.16: PDF Itinerary Export
- **Scope:** Printable/PDF day-by-day itinerary (daily distance, elevation, waypoints, notes, crew) built on the PR-TF.13 itinerary model.
- **Depends on:** PR-TF.13; GPX export seam in `src/panels/MapPanel.mjs`.
- **Files:** `src/views/ActiveTripView.mjs`, `src/views/TripDesignerView.mjs`, new export util
- **Validation:** `npm test`, `npm run audit:server-routes`

### PR-TF.17: Trip Photo Album
- **Status:** Withdrawn (decision 2026-08) — no server-side photo uploads; journal already stores local data-URI photos.

### PR-TF.18: Live Location Sharing / Safety Beacon
- **Scope:** "Share my live location for N hours" link/beacon to contacts, grace cancellation, battery-aware updates.
- **Files:** new location-share RPC + widget, `src/views/ActiveTripView.mjs`
- **Validation:** `npm test`, `npm run audit:server-routes`, privacy/threat-model review

### PR-TF.19: PWA Offline Shell + Web Push Notifications
- **Status:** Narrowed (decision 2026-08) — push/service-worker portion only. The in-app weather-notification wiring is a separate bug fix (PR-TF.21) and should land first.
- **Scope:** Service worker with offline shell caching + queued writes; web-push permission flow and weather-warning/departure nudges. Unblocks PR-TF.2 (offline maps) and PR-TF.7 (rain radar cache).
- **Depends on:** Lifting the offline deferral in `docs/desktop-app-plan.md` §9.
- **Files:** new service worker + push service, `src/panels/NotificationsConfigPanel.mjs`, `server/` push routes
- **Validation:** `npm test`, `npm run audit:server-routes`, offline smoke test

### PR-TF.20: Replan Trip from History
- **Status:** New (replaces PR-TF.12, decision 2026-08)
- **Scope:** Add a "Replan trip" action to the shared trip-detail subpanel (`openTripDetail` in `src/panels/_shared-panel.mjs`, used by History + Stats panels) that seeds TripDesignerView from the archived trip's saved fields (name, dates, route, activity, crew) and switches the user to it.
- **Depends on:** Existing trip-state persistence; no new storage.
- **Files:** `src/panels/_shared-panel.mjs`, `src/views/TripDesignerView.mjs`, `src/panels/HistoryPanel.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`, `npm run audit:console`, `npm run audit:window-namespace`

### PR-TF.21: Wire In-App Weather Notifications (bug fix)
- **Status:** New (decision 2026-08) — do now
- **Scope:** `NotificationCenter.weatherAdvisory()` exists with zero callers; wire it into the weather data path so severe-weather alerts (storm/high-wind/heavy-rain) fire the in-app notification. Hook WeatherPanel/ActiveTripView where alerts are already detected and displayed in-panel; respect the existing dedup, tier, and plugin gates.
- **Files:** `src/components/NotificationCenter.html` (scheduler pass), `src/panels/WeatherPanel.mjs`, `src/views/ActiveTripView.mjs`
- **Validation:** `npm test`, `npm run audit:console`, manual smoke of severe-weather → feed entry

### PR-TF.22: Full Data Export / Backup
- **Scope:** One-click "export all my data" (JSON bundle of trips, gear, crew, saved routes, settings) + per-domain exports, complementing the existing account-deletion flow.
- **Depends on:** Existing repositories/DTOs; new server export route (authz + size-bound).
- **Files:** new `server/rpc/` or route handler, `src/panels/ProfilePanel.mjs`
- **Validation:** `npm test`, `npm run audit:server-routes`, redaction/secret tests

### PR-TF.23: Metric / Imperial Unit Preference
- **Scope:** Unit-system preference (km/m vs miles/feet) in Preferences, applied across map chips, elevation profile, pace, gear weights, hydration targets, and the trip dialer. Introduce a single formatting helper; keep stored data canonical (metric) and convert at display.
- **Files:** `src/utils/Config.mjs` or new units util, `src/panels/PreferencesPanel.html`, `src/panels/MapPanel.mjs`, `js/elevation-profile.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.24: Undo / Redo in the Trip Designer
- **Status:** Withdrawn (decision 2026-08) — not needed. Revisit only if planning misclicks become a reported pain point.

### PR-TF.25: Global Search / Command Palette
- **Scope:** Keyboard-invokable command palette / global search to jump to a trip, saved route, gear item, crew member, or panel by name.
- **Files:** new shell command palette, `src/shell/chrome/`, per-domain search indices
- **Validation:** `npm test`, `npm run audit:uikit`, keyboard-only audit

### PR-TF.26: Route Import Beyond GPX (KML/KMZ)
- **Scope:** KML/KMZ import converted to the existing waypoint model, alongside GPX. Optional FIT/TCX for device exports.
- **Files:** new `js/` route-import util, `src/panels/MapPanel.mjs`, `src/panels/SavedRoutesPanel.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.27: Weather Layer on the Map
- **Scope:** Toggleable rain-radar/precipitation overlay tile layer on the map + point forecast on tap (online-only; depends on a radar tile provider). Lightweight version of the PR-TF.7 rain-radar work.
- **Files:** `src/components/MapView.html`, `src/panels/MapPanel.mjs`, `src/services/WeatherService.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

---

## Sequencing Recommendation

1. **PR-TF.21** (wire in-app weather notifications) — a real bug (producer exists, zero callers); cheap, user-facing, already decided.
2. **PR-TF.20** (Replan trip from history) — replaces templates; small, builds on the trip-detail subpanel seam.
3. **PR-TF.1** (elevation scrubber) — highest trail impact, builds on existing widget.
4. **PR-TF.9** (Naismith/Tobler pace) — unblocks waypoint ETAs and check-in accuracy.
5. **PR-TF.23** (unit preference) — pervasive display gap, cheap formatting helper.
6. **PR-TF.4** (water radar data) — replaces hardcoded data with real route-aware sources.
8. **PR-TF.13** (day-by-day itinerary) — foundational for PR-TF.16 (PDF) and richer planning.
9. **PR-TF.22** (data export) — complements account deletion; GDPR-friendly, low risk.
10. **PR-TF.8** (emergency card coords) — closes the SOS gap cleanly.
11. **PR-TF.6** (twilight countdown) — extends existing `TripTimeAdvisor` cleanly.
12. **PR-TF.16** (PDF itinerary) — depends on PR-TF.13; ships once the itinerary model exists.
13. **PR-TF.7** (barometric trend) — requires offline cache from PR-TF.19, so after.
14. **PR-TF.27** (weather map layer) — needs a radar tile provider; lightweight alternative to PR-TF.7's radar.
15. **PR-TF.26** (KML import) — small, high-value for AllTrails/Komoot users.
16. **PR-TF.2** (offline maps) — largest slice; schedule after smaller PRs land.
17. **PR-TF.5** (photo-geotagging) — medium complexity, depends on waypoint/media seams.
18. **PR-TF.3** (compass sight lines) — small enhancement after compass rose is stable.
19. **PR-TF.18** (location sharing) — safety-critical; needs privacy/threat-model review before scheduling.
20. **PR-TF.10** (calorie burn + camp checklist) — extends existing nutrition/gear services.
21. **PR-TF.25** (command palette) — app-level nicety; lands after core gaps.
22. **PR-TF.19** (PWA offline + push) — deliberate architecture decision; lifts the offline deferral and unlocks PR-TF.2/PR-TF.7.
23. **PR-TF.11** (glove mode) — last, as it is a global UX layer on top of all others.

**Withdrawn/parked:** PR-TF.12 (→ PR-TF.20), PR-TF.14, PR-TF.15, PR-TF.17, PR-TF.24 — see decision notes in the Summary.
