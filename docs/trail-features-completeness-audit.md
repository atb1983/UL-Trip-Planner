# Trail Features Completeness Audit

Purpose: map the requested trail/navigation feature set against the current codebase, separating already implemented features from missing or partial work, and defining scoped PRs to close the gaps.

## Summary

- Implemented: ~45%
- Partial / basic only: ~25%
- Not started: ~30%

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

---

## Sequencing Recommendation

1. **PR-TF.1** (elevation scrubber) — highest trail impact, builds on existing widget.
2. **PR-TF.9** (Naismith/Tobler pace) — unblocks waypoint ETAs and check-in accuracy.
3. **PR-TF.4** (water radar data) — replaces hardcoded data with real route-aware sources.
4. **PR-TF.8** (emergency card coords) — closes the SOS gap cleanly.
5. **PR-TF.6** (twilight countdown) — extends existing `TripTimeAdvisor` cleanly.
6. **PR-TF.7** (barometric trend) — requires offline cache from PR-TF.2, so after.
7. **PR-TF.2** (offline maps) — largest slice; schedule after smaller PRs land.
8. **PR-TF.5** (photo-geotagging) — medium complexity, depends on waypoint/media seams.
9. **PR-TF.3** (compass sight lines) — small enhancement after compass rose is stable.
10. **PR-TF.10** (calorie burn + camp checklist) — extends existing nutrition/gear services.
11. **PR-TF.11** (glove mode) — last, as it is a global UX layer on top of all others.
