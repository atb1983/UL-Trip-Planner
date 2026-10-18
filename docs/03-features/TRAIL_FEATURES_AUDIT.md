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
  - Web push (PR-TF.19) → **narrowed to in-app wiring**. The notifications plugin's severe-weather producer (`NotificationCenter.weatherAdvisory`) initially had **zero callers** — a real bug (PR-TF.21). Push/service-worker itself stays deferred. **2026-09:** the wiring is complete — `weatherAdvisory` is invoked from both mission-result seams (DashboardController locked-mission hydration + `index-shell` `globalRefreshMissionData`), and a second wired producer `NotificationCenter.waterApproach(name, distKm)` runs from the On-Trail Water Radar's trip-clock approach estimate. `weatherAdvisory` now sends through the catalog **`severeWeather`** type (basic tier — non-pro users included — gated on the weather plugin, controlled by the real `notif_severeWeather` config toggle, 12h dedup) instead of the legacy pro-only `'weather'` bridge it was stuck on, which had no config UI and filtered every non-pro user.
  - Undo/redo in the Trip Designer (PR-TF.24) → **skipped** — not needed for now; revisit only if planning misclicks become a reported pain point.
  - Glove / wet-touch mode + hardware shortcuts (PR-TF.11) → **withdrawn (decision 2026-08)** — not wanted. Touch-target sizing stays a standing a11y baseline (AGENTS.md §5.2) independent of the withdrawn feature.
  - Day-by-Day Itinerary Builder (PR-TF.13) → **deferred / not wanted for now** (decision 2026-08). The mockup was removed; no build is scheduled.
- **Delivered 2026-08 (this pass):** PR-TF.16 (client-side print→PDF trip/journal report, decoupled from TF.13), PR-TF.26 (KML route import), PR-TF.6 (civil-twilight countdown), PR-TF.3 (bearing/sight-line math; on-map rendering is a thin follow-up), PR-TF.25 (⌘K command palette), PR-TF.10 (end-of-day camp checklist engine + Gear Pack mount; calorie-burn half already existed as the widget's Fuel target), PR-TF.27 (Open-Meteo rain overlay on the map — dependency + supply-chain/CSP review documented), **PR-TF.7** (barometric pressure trend graph + storm signal), **PR-TF.5** (waypoint quick-notes — text only, no photos/share per decision), **PR-TF.2** (offline service worker: app-shell + map-tile caching, PLUS GPS breadcrumb trail, route snapping, and off-trail alerts), **PR-TF.18** (live location sharing / safety beacon — full server + client + privacy review). **Follow-ups resolved 2026-08 (second pass):** TF.1 GPS-cursor wiring (scrubber starts at the live fix), TF.3 on-map sight-line rendering (More → 🧭 Sight lines), TF.4 real route-proximity POI distances (computed from the route geometry), TF.7 RainViewer radar overlay (More → 🌦️ Radar, offline-cached tile host), TF.9 check-in pace wiring (real on-trail pace from persisted check-ins), TF.27 in-app point forecast (waypoint menu → Open-Meteo dialog). **Third pass (2026-08):** TF.19 delivered (push-ready service worker, SW-displayed notifications, explicit browser-permission flow in the Notifications config panel, departure nudges) and TF.6 ridge shadows delivered (sun-position math + Open-Meteo elevation ray sampling → waypoint 🌗 Shadow check). **Still open:** true server push (VAPID) is a documented provider decision; TF.6's residual limits are point-in-time + discrete ray sampling (documented).

## 1. Navigation & Terrain Tracking

### Offline Vector Maps & GPX Snapping
- **Status:** Partial → offline caching + breadcrumbs + snapping + off-trail alerts delivered (2026-08, PR-TF.2)
- **Evidence:** `src/sw.js` + `js/offline-cache.mjs` (service-worker shell/static/tile caching — `/api` never cached); `js/gps-trail.mjs` (`window.GpsTrail`: haversine, point-to-segment, `snapPointToRoute`, `isOffTrail`, `trailStats`, `td_gps_breadcrumbs` store, `buildTrackGpx`/`exportTrackGpx` — the recorded trail as a GPX `<trk>`); MapPanel More menu **📍 GPS trail** toggle (geolocation watch → breadcrumbs on the map, green snapped trail, red off-trail markers, throttled off-trail toast) + **🧹 Clear trail** + **📤 Export trail** (recorded breadcrumb → GPX, same DEV + editor gate); the Active Trip wrap-up *Share & Export* menu’s **Recorded Track** item; `mapLeaflet.renderGpsTrail`/`clearGpsTrail` LayerGroup seam.
- **Code references:** `src/panels/MapPanel.mjs`, `src/components/mapLeaflet.js`, `src/components/MapView.html`
- **Gaps:** true offline vector tiles + a full offline data model remain a platform decision (the `desktop-app-plan.md` offline deferral stance is unchanged for the desktop shell).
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
- **Evidence:** `src/views/widgets/NearbyTrailsWidget.mjs` is implemented with:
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
- **Evidence:** `src/views/widgets/TripRouteWidget.mjs` (the check-in row — the standalone Waypoint Check-In card was merged into it, 2026-09), `src/panels/MapPanel.mjs` waypoint placement, GPX import/export, ETA chips.
- **Present:** waypoint creation, check-in timeline, pace delta vs planned ETA.
- **Missing:** photo-geotagging, quick notes for water flow/campsite quality/trail hazards, community database sharing.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.3` "Interactive Waypoint Fast Check-In"; `docs/active-trip-pr-roadmap.md` `PR-AT.3` covers waypoint wiring.

## 3. Safety & Situational Awareness

### Dynamic Daylight & Sun Position Calculator
- **Status:** Partial → civil-twilight countdown added (2026-08)
- **Evidence:** `src/utils/TripTimeAdvisor.mjs` sunrise/sunset/depart/camp/return logic + new `civilTwilightWindow`/`civilTwilightCountdown` (PR-TF.6); `src/services/SkyDataService.mjs` sunrise/sunset/golden-hour data; `src/panels/SkytimePanel.mjs` day-phase bar with night/twilight/golden/day segments + live civil-twilight countdown chip (today condensed view); Skyline & Celestial widgets.
- **Present:** sunrise, sunset, golden-hour labels and timing, twilight phase labels, live countdown to/within civil dusk.
- **Missing:** sun position against ridge topography shadows.
- **Related PR:** `docs/active-trip-gaps-and-prs-plan.md` `PR-AT.1` mentions "sun position" as part of alpine conditions.

### Cached Weather & Barometric Trend
- **Status:** Partial → time-series pressure trend added (2026-08, PR-TF.7)
- **Evidence:** `js/barometric-trend.mjs` (`window.BarometricTrend`): versioned `td_pressure_history` storage, dedupe + cap, Δ1h/3h/6h trend classification, storm-signal rule (Δ3h ≤ −2.5 or Δ6h ≤ −4.0 hPa), pure SVG sparkline. `AlpineConditionsWidget` records a sample on each conditions check and renders a sparkline + trend chip (steady/rising/dropping + storm signal) under the summit pressure pill.
- **Present:** barometric value (hPa), live pressure trend + storm signal, weather data cache.
- **Missing:** offline-cached multi-hour rain radar (blocked on PR-TF.2 offline cache; the SW tile cache now covers the rain overlay's S3 tiles).
- **Related PR:** PR-TF.7 (below).

### Emergency Quick-Access Card
- **Status:** Partial
- **Evidence:** `src/views/ActiveTripView.mjs` hero SOS chip hydrates emergency contact from profile; emergency dialog shows name + phone.
- **Present:** one-tap emergency dialog, contact info, SOS signaling mention.
- **Missing:** exact raw GPS coordinates in DD/DMS/UTM/MGRS, altitude lock, whistle/flash code protocols.
- **Related PR:** `docs/active-trip-pr-roadmap.md` `PR-AT.4` covers debrief/archive; SOS is already partially implemented in `ActiveTripView.mjs`.

## 4. Pacing & Logistics

### ETA & Pace Estimator (Naismith/Tobler Adjusted)
- **Status:** Partial
- **Evidence:** `src/panels/MapPanel.mjs` waypoint ETAs by transport mode (walking/car); `src/views/widgets/TripRouteWidget.mjs` live pace delta vs planned ETA on its current-waypoint row.
- **Present:** flat-pace ETA by transport mode, live pace delta.
- **Missing:** Naismith/Tobler gradient-adjusted pace, real-time moving pace across specific gradients.
- **Related PR:** None currently scoped for Naismith/Tobler pace.

### Gear & Calorie/Hydration Checkers
- **Status:** Partial
- **Evidence:** `src/views/widgets/HydrationTrackerWidget.mjs` shows water target + calorie totals (`kcal`); `src/services/HydrationScenario.mjs` and `src/services/NutritionService.mjs` compute water + calories; `src/panels/GearClosetPanel.mjs` / gear checklist exists.
- **Present:** water intake quick-log, calorie totals, gear checklists.
- **Missing:** calorie burn estimates (activity-adjusted — already surfaced as the widget's "Fuel target", activity-adjusted), end-of-day camp setup checklist flow → **now shipped** (`js/camp-checklist.mjs` + Gear Pack mount, PR-TF.10).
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
- **Evidence:** No template or duplicate-trip flow found in `src/views/TripDesignerView.mjs` (the only `template` matches are CSS `grid-template` rules). The dynamic quick presets banner in TripDesignerView is the intended suggestion mechanism and should not be duplicated by a template system. The trip-detail subpanel (`src/panels/_shared-panel.mjs` `openTripDetail`) offers the Replan action instead.
- **Code references:** `src/panels/_shared-panel.mjs`, `src/views/TripDesignerView.mjs`
- **Gaps:** none for the replan path — "Start trip" pre-fills TripDesignerView from the archived trip (place + position, activity, length, distance; the route, dates and name are deliberately not carried).
- **Related PR:** PR-TF.20 (replaces the former PR-TF.12)

### Day-by-Day Itinerary Builder
- **Status:** Deferred (decision 2026-08) — not wanted for now
- **Evidence:** The trip dialer covers day/distance/pace math (`src/views/widgets/TripDialerWidget.mjs`), and `Resupply` appears only inside a notes placeholder (`TripDesignerView.html` `designer.details.notesPh`). There is no explicit per-day leg editor (day 1: X → Y, campsite, water source, distance/elevation per leg). Product owner deferred the build; the mockup file was removed.
- **Code references:** `src/views/TripDesignerView.mjs`, `src/views/widgets/TripDialerWidget.mjs`
- **Gaps:** per-leg editor with start/end waypoint, campsite, daily distance/elevation, water + resupply notes per leg. Revisit only if explicitly prioritized.
- **Related PR:** PR-TF.13. Note: PR-TF.16 (PDF export) was the original downstream consumer; it is now implemented as a client-side printable full-trip report decoupled from the day-by-day model, so the deferral no longer blocks PDF export. A per-leg PDF still depends on this model if ever built.

### Pre-Trip Checklist
- **Status:** Dropped (decision 2026-08) — covered by the gear checklist + notes-as-todo
- **Evidence:** Gear Pack / Gear Optimizer provide packing checklists with persisted done state; the Active Trip briefing and notes surface serve as a todo list. Product owner deemed a separate trip-level checklist system unnecessary for now.
- **Code references:** `src/views/widgets/GearPackWidget.mjs`, `src/panels/GearOptimizerPanel.mjs`, `src/views/ActiveTripView.mjs`
- **Gaps:** none to close; revisit only if users ask for checkable non-gear items (permits/documents) inside the Active Trip view.
- **Related PR:** none (former PR-TF.14 withdrawn)

### Resupply Planning
- **Status:** Not implemented (tracking only)
- **Evidence:** Nearby Trails POIs tracks distance to water (`NearbyTrailsWidget.mjs`) from route waypoints; no resupply-town distance planner exists beyond that widget.
- **Code references:** `src/views/widgets/NearbyTrailsWidget.mjs`, `src/views/TripDesignerView.html`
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
- **Status:** Implemented (2026-08, client-side printable report)
- **Evidence:** GPX import/export exists in the map/waypoint flow; `docs/active-trip-pr-roadmap.md` PR-AT.5 scopes "Export (PDF/GPX)". The trip/journal "EXPORT" buttons previously hit no-op `exportMissionPdf`/`exportJournalOnlyPdf` server stubs → "not implemented" toast. Now they open `window.PrintExport` printable reports (Print → Save as PDF), decoupled from the deferred day-by-day model.
- **Code references:** `src/panels/MapPanel.mjs`, `src/views/ActiveTripView.mjs`, `src/utils/GlobalPdf.html`, `js/print-export.mjs`
- **Gaps:** a per-day itinerary PDF still depends on the deferred PR-TF.13 model; the current report is the full-trip summary/journal, not per-leg.
- **Related PR:** PR-TF.16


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
- **Gaps:** wire `weatherAdvisory` into the weather data path (the active-trip weather/forecast surfaces — ForecastFullWidget / WeatherFullWidget — where severe-weather alerts are already detected and shown; the legacy WeatherPanel adapter is retired). Web push (permission flow, departure nudges, topic subscriptions) remains deferred.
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
- **Status:** Implemented (2026-08, KML; KMZ needs a zip decompress dep)
- **Evidence:** `js/kml.mjs` (`window.KmlParser`) parses KML Placemark Points, LineStrings, and gx:Tracks into the waypoint model; MapPanel More menu offers "Import KML/KMZ" alongside the existing GPX import.
- **Code references:** `src/panels/MapPanel.mjs`, `src/panels/SavedRoutesPanel.mjs`, `js/kml.mjs`
- **Gaps:** KMZ (zipped KML) requires a zip library not present in the repo; FIT/TCX for device exports not scoped.
- **Consistency audit:** see [`docs/saved-routes-map-panel-consistency-audit.md`](saved-routes-map-panel-consistency-audit.md) — the importer advertises `.kmz` while the exporter writes KMZ, so the round trip is currently one-directional (F4).
- **Related PR:** PR-TF.26

### Weather Layer on the Map
- **Status:** Provider selected; implementation gated on the dependency supply-chain review
- **Evidence:** WeatherPanel/forecast exists as a panel and widgets exist, but `MapView.html` / `MapPanel.mjs` have no weather/rain overlay tile layer. Open-Meteo chosen (free/no-key); requires `@openmeteo/weather-map-layer` (GPL-2.0) + §3.6 supply-chain/CSP review.
- **Code references:** `src/components/MapView.html`, `src/panels/MapPanel.mjs`, `src/views/widgets/ForecastFullWidget.mjs`, `src/views/widgets/WeatherFullWidget.mjs`
- **Gaps:** toggleable precipitation overlay via the `om://` protocol + point forecast on tap.
- **Related PR:** PR-TF.27 (lightweight version of the PR-TF.7 rain-radar work) — **shipped 2026-08** as the MapPanel 🌧️ Rain overlay.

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
- `src/views/widgets/NearbyTrailsWidget.mjs`
- `src/views/widgets/TripRouteWidget.mjs`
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
- **Status:** ✅ Implemented (2026-08) — incl. the GPS-cursor follow-up (second pass)
- **Scope:** Interactive scrubber on the elevation chart (dashboard + inspector) with remaining +m/−m from the cursor, upcoming steep-pitch readout, and amber spike bands over steep segments. ARIA slider (role="slider", arrow/Home/End keys) + pointer/touch drag; window listeners detached on unmount.
- **Follow-up delivered (2026-08, second pass):** `attachScrubber` gained `opts.initialKm` — the cursor now starts at the **live GPS position** along the route instead of the trailhead. Both widgets compute km-along-route for the latest fix via `GpsTrail.positionAlongRouteKm` (new general `nearestRouteKm` projection helper) over the route's GeoJSON geometry, and pass it through; no fixes → trailhead (unchanged).
- **Files:** `js/elevation-profile.mjs` (+ tests), `js/gps-trail.mjs` (nearestRouteKm, + tests), `src/views/widgets/ElevationProfileWidget.mjs`, `src/views/widgets/ElevationProfileFullWidget.mjs`
- **Validation:** ✅ `js/elevation-profile.tests.js` 81 pass (4 new initialKm: nearest-point cursor, km readout, trailhead default, clamp); `js/gps-trail.tests.js` 15 pass; `ElevationProfileWidget.tests.js` 49 pass; `ElevationProfileFullWidget.tests.js` 33 pass; eslint + build clean

### PR-TF.2: Offline Vector Maps + GPX Snapping + GPS Breadcrumbs
- **Status: ✅ Implemented (2026-08) — all three slices delivered.** (Slice 1: offline app-shell + tile caching via service worker. Slices 2–3: GPS breadcrumb trail, route snapping, off-trail alerts.)
- **Scope delivered (slice 1 — offline shell + tiles):** `src/sw.js` (module service worker) + `js/offline-cache.mjs` (`window.OfflineCache` — pure, tested classifier). Policy: `/api/*` network-only (auth/session never cached); map tiles cache-first + background fill (OSM/OpenTopoMap/ArcGIS/Open-Meteo S3 — map keeps working offline once tiles are seen); same-origin static assets stale-while-revalidate (which now includes the shell's root-level ESM entries — `/src/utils/Config.mjs` + Theme.mjs — because the dev-module bypass is a DEV rule: `src/sw.js` probes `/@vite/client` at install, and only a production verdict lets those two URLs cache, so an offline boot keeps `window.MAP_CONFIG`); shell navigation network-first with a cached-shell fallback + minimal offline page. Registered on load (HTTPS/localhost only, best-effort); versioned caches (`td-shell|static|tiles-<VERSION>`) cleaned on activate; served same-origin at `/sw.js` (vite mirror + express route with no-cache headers) — the single path every server uses, so no hostname-based dev/prod guessing.
- **Scope delivered (slices 2–3 — breadcrumbs + snapping + alerts):** `js/gps-trail.mjs` (`window.GpsTrail`) — haversine + point-to-segment distance, `snapPointToRoute` (snap a GPS fix onto the planned route polyline, flagged off-trail beyond the threshold), `isOffTrail`, `trailStats` (distance traveled, max deviation, on-route fraction), and a versioned `td_gps_breadcrumbs` store (append throttled to ≥15 m / ≥10 s, capped at 400, malformed-safe). MapPanel's More (⋮) menu gained **📍 GPS trail** (`role="menuitemcheckbox"`): toggling starts a high-accuracy geolocation watch that records fixes, renders the raw breadcrumb trail (cyan dashed) + snapped-to-route trail (green) + red off-trail markers through a new `mapLeaflet.renderGpsTrail`/`clearGpsTrail` LayerGroup seam, and fires a throttled off-trail toast (once/min) when a planned route exists (ORS geometry → waypoints). **🧹 Clear trail** wipes the store + layers. Recording stops and the watch is cleared on unmount (no geolocation leaks). i18n EN+ES.
- **Export delivered 2026-10 (master-plan item E):** the recorded trail could be drawn but not taken out of the app. `GpsTrail.buildTrackGpx(opts)` (pure) and `GpsTrail.exportTrackGpx(opts)` now turn `td_gps_breadcrumbs` into a GPX `<trk>` — one `<trkpt>` per fix, passed as `track` (the breadcrumb IS the geometry), newest 10 000 fixes kept — through the shared `mapLeaflet.buildGpx` + `downloadTextFile` pair, i.e. the SAME builder the route export uses, and named `<trip> — recorded trail`. Surfaces: the map More menu **📤 Export trail** (the recorder's DEV + editor gate, so the item is never an empty promise) and the Active Trip wrap-up *Share & Export* menu’s **Recorded Track** item (hidden until a trail exists). Nothing recorded → “No recorded trail to export” instead of an empty file; no `mapLeaflet` → an honest unavailable toast. i18n EN+ES.
- **Still open (out of audit scope):** *offline vector maps* (offline tile caching is delivered; true vector tiles + a full offline data model remain a platform decision — the `desktop-app-plan.md` deferral stance for the desktop shell is unchanged). The breadcrumb recorder itself is still DEV-gated, so the trail (and its export) is a developer surface for now.
- **Files:** `src/sw.js`, `js/offline-cache.mjs` (+ tests), `js/gps-trail.mjs` (+ tests), `src/components/mapLeaflet.js` (+ tests), `src/panels/MapPanel.mjs` (+ tests), `src/views/ActiveTripView.mjs` (+ tests), `js/i18n-dict.mjs`, `src/views/index-shell.html`, `vite.config.mjs`, `server/bootstrap/middleware.mjs`.
- **Validation:** `js/offline-cache.tests.js` 11 pass; `js/gps-trail.tests.js` 19 pass (segment distance incl. endpoint projection, snapping on/off-route + bad input, off-trail thresholds, stats, store throttle/cap/malformed, track GPX as `track` + name localization, empty/capped/host-less export refusals); `mapLeaflet.tests.js` 89 pass (10 new trail-render: layers drawn, re-render replaces, empty render, clear + idempotence); `MapPanel.tests.js` 1391 pass (2 new export-trail menu assertions); `ActiveTripView.tests.js` 2171 pass (6 new wrap-hub trail assertions); `npm run build` green; eslint + all gates clean except the 3 pre-existing PreferencesPanel bare pictographs.

### PR-TF.3: Compass Sight Lines + Waypoint Bearing Assist
- **Status:** ✅ Implemented (2026-08) — incl. the on-map rendering follow-up (second pass)
- **Scope:** New canonical `js/sight-lines.mjs` (`window.SightLines`) — pure, unit-tested bearing geometry: `bearingBetween` (great-circle initial bearing), `distanceKm` (haversine), `relativeBearing` (signed ±180° turn from a heading — positive right / negative left), `compassCardinal` (8-point + wraparound), `sightLine(origin, heading, target)` returning `{ bearing, turn, distanceKm, cardinal, isDeadAhead }`, and `sightLinesFor(waypoints)` (all waypoint→waypoint pair descriptors). This is the reusable distance/bearing core the map compass and waypoint list need; it degrades gracefully when no live heading is provided.
- **Follow-up delivered (2026-08, second pass):** MapPanel's More (⋮) menu gained **🧭 Sight lines** (`role="menuitemcheckbox"`). Toggling computes `SightLines.sightLinesFor` over the panel's waypoints and draws dashed amber bearing polylines + endpoint dots via a new `mapLeaflet.renderSightLines`/`clearSightLines` LayerGroup seam (re-render replaces; cleared on unmount). Requires ≥2 waypoints with coordinates — otherwise a toast explains and the toggle stays off. i18n EN+ES (`panel.map.sightLines*`).
- **Files:** new `js/sight-lines.mjs` (+ `.tests.js`) included in `index-shell.html`, `src/components/mapLeaflet.js` (+ tests), `src/panels/MapPanel.mjs` (+ tests)
- **Validation:** ✅ `js/sight-lines.tests.js` 45 pass; `mapLeaflet.tests.js` 112 pass (9 new sight-line: two lines + dots drawn, from→to geometry, dashed, re-render replaces, clear idempotent, guards); `MapPanel.tests.js` 112 pass; eslint clean; gas-style + mirror-pairs clean

### PR-TF.4: Nearby Trails POIs Data Integration + Resupply/Campsite Trackers
- **Status:** ✅ Implemented (2026-08) — incl. the live route-proximity follow-up (second pass)
- **Scope:** Added a category tab switcher to `src/views/widgets/NearbyTrailsWidget.mjs` — 💧 Water / ⛺ Shelter / 🏕️ Campsite / 🏪 Resupply — each with its own POI list, hero, and status tags. Water keeps the original carry-recommendation banner; non-water categories get a clean category hero. POI data comes from route waypoints by point type unless the caller injects `props.poi` (`{ water, shelter, campsite, resupply }`). Distance badges go through the canonical `Units.formatDistance` (falls back to km).
- **Follow-up delivered (2026-08, second pass) — real route-proximity:** when `props.poi` entries carry coordinates AND `props.route` has GeoJSON geometry, distances are **computed from the actual route** — each POI's km-along-route via the nearest polyline projection (`GpsTrail.nearestRouteKm`, the general form behind the GPS-cursor helper) — and lists are sorted by it (closest first). Entries without coords keep their supplied km; no route → lists unchanged. Never fabricates. The remaining gap is a real source *database* of POIs (community/curated) — that stays out of scope by the no-photo/no-share product stance.
- **Files:** `src/views/widgets/NearbyTrailsWidget.mjs` (`_routeAwarePois`), `js/gps-trail.mjs` (`nearestRouteKm`, + tests), `src/views/widgets/NearbyTrailsWidget.tests.js`
- **Validation:** ✅ `NearbyTrailsWidget.tests.js` 27 pass (3 new: computed km replaces stub, no-route keeps supplied km); `js/gps-trail.tests.js` 15 pass; eslint + build clean

### PR-TF.5: Photo-Geotagging Waypoints + Community Share
- **Status: ✅ Implemented (2026-08, trimmed per product decision).** Quick notes only — **no photo uploads and no community share** (owner decision).
- **Scope delivered:** 📝 **Add note** / ✏️ **Edit note** in each waypoint's ⋮ context menu opens an inline editor (textarea, ⌘/Ctrl+Enter save, Esc cancel, 🗑️ delete) right in the waypoint list; saved notes render as a labeled line under the waypoint. Notes live on the waypoint object (`wp.notes`, capped at 280 chars, escaped at every output boundary) and ride along on route save + all seeding paths — including a fixed bug where re-opening a saved route dropped the notes field (all three mount seeding paths now preserve it).
- **Files:** `js/waypoint-notes.mjs` (`window.WaypointNote`: normalizeNote/hasNote/noteRowHtml/editorHtml — escaping owned by the module), `src/panels/MapPanel.mjs` (ctx action + inline editor wiring + notes preserved through seeding), `src/panels/MapPanel.css`, i18n EN+ES.
- **Validation:** `js/waypoint-notes.tests.js` 10 pass (trim/cap, hasNote, XSS escaping at the HTML boundary, editor value escaping); `MapPanel.tests.js` 105 pass (5 new: note row rendered, note text present, ctx action present, editor gated, no-notes case); eslint + i18n parity clean.

### PR-TF.6: Civil Twilight Countdown + Sun Position / Ridge Shadows
- **Status: ✅ Implemented (2026-08) — civil-twilight countdown slice + the ridge-shadow arc (second pass, via Open-Meteo elevation sampling).**
- **Scope:** New `TripTimeAdvisor.civilTwilightWindow(date, sunTimes)` (civil dawn/dusk endpoints: sunrise−offset → sunset+offset, offset scaling 32–40 min with the season) and `TripTimeAdvisor.civilTwilightCountdown(now, sunTimes)` (live phase classification — dawn/day/dusk/night — with minutes-to-next-boundary and a human, escaped safety label). Wired a live countdown chip into the SkytimePanel condensed (today) view, gated on TripTimeAdvisor presence so partial shells degrade to nothing. Deterministic sine-model approximation consistent with the app's existing sun times (no new solver dependency); the `astronomy-engine` civil-dawn solver remains future work.
- **Ridge shadows — DELIVERED (2026-08, second pass):** `js/ridge-shadow.mjs` (`window.RidgeShadow`) — pure, unit-tested: `solarPosition(date, lat, lon)` (NOAA-style algorithm: declination, equation of time, hour angle, azimuth-from-north + standard near-horizontal refraction), `horizonAngle(observerElevM, terrainElevM, distM)` (apparent angular height with earth-curvature drop + refraction boost), `destPoint`/`sampleRayPoints` (points along a bearing ray), and `ridgeShadow({lat, lon, elevM, date, terrain})` (max horizon along the sun-azimuth ray vs sun altitude → `{ occluded, sunAltDeg, sunAzDeg, horizonDeg, blocker? }`; the observer's own ground floors the horizon at 0° so a sun below the horizon is always "in shadow"). Terrain elevations come from the **free Open-Meteo elevation API** (same provider/terms as the rain overlay + point forecast — non-commercial, no key; `checkWithElevationApi` fetches the origin + 7 samples along the ray at 0.25–8 km). MapPanel's waypoint ⋮ menu gained **🌗 Shadow check** → an in-app dialog (safety-beacon style, labels via the dict, all text escaped): "☀️ In the sun / 🌑 In shadow" + sun altitude/azimuth/horizon chips + blocker readout ("Blocked by 0.3 km ridge (horizon 67°)"). i18n EN+ES (`panel.map.shadow*`). No terrain tiles/DEM dependency — the elevation API IS the data source; the previously-documented deferral is resolved.
- **Residual limits (documented):** the check is **point-in-time at the waypoint** (not per-hour trip shadow forecasting), and the ray is sampled at discrete distances (a very narrow needle ridge between samples can be missed). Both are acceptable for a waypoint sanity check; per-hour shadow forecasts would need the DEM model anyway.
- **Validation (second pass):** `js/ridge-shadow.tests.js` 7 pass (equinox solar-position invariants incl. TZ-independent azimuth-south, horizon refraction/curvature, ray geometry, occlusion/clear/night decisions, elevation API fetch path with fake fetch); `MapPanel.tests.js` 113 pass (shadow-check ctx item); eslint + i18n parity clean.
- **Files:** `src/utils/TripTimeAdvisor.mjs` (+ new `src/utils/TripTimeAdvisor.tests.js`), `src/panels/SkytimePanel.mjs` (`_buildTwilightCountdown`), `src/panels/SkytimePanel.css`, `src/panels/panel-content.tests.js` (countdown-chip assertions)
- **Validation:** ✅ `TripTimeAdvisor.tests.js` 21 pass; `panel-content.tests.js` Skytime condensed group passes (10 failures in the file are a pre-existing baseline verified against HEAD — none from this change); eslint clean

### PR-TF.7: Barometric Trend Graph + Rain Radar + Storm Detection
- **Status: ✅ Implemented (2026-08) — trend graph AND the rain-radar data layer (second pass).**
- **Scope delivered (trend half):** `js/barometric-trend.mjs` (`window.BarometricTrend`) — versioned `td_pressure_history` (JSON `{t, hpa, source}[]`, newest last, capped 96, near-identical samples deduped within 2h), `recordSample`/`getSamples`/`clearSamples`, `trendOf` (Δ1h/3h/6h nearest-sample windows; direction steady/rising/rising-fast/dropping/dropping-fast; storm signal Δ3h ≤ −2.5 or Δ6h ≤ −4.0 hPa — advisory only, samples come from conditions checks, not a barometric altimeter), and `sparklineSvg` (pure SVG, numeric-only content). `AlpineConditionsWidget` records a sample on every mount and renders a sparkline + trend chip (with ΔhPa/3h readout and storm styling) in the summit card; degraded path hides the row when the module is absent.
- **Scope delivered (radar half, 2026-08 second pass):** **🌦️ Radar overlay** in MapPanel's More (⋮) menu. Provider: **RainViewer Weather Maps API** — free for personal/educational use (app is non-commercial: no subscriptions, no display ads), attribution required and wired into the layer option ("Radar © RainViewer", `rel="noopener noreferrer"`). Service status verified 2026-08: the API transition (Jan 2026) kept the **past-radar tiles product** (2 hours, 10-minute frames, max zoom 7, Universal Blue palette); nowcast/satellite were discontinued. `js/rainviewer.mjs` (`window.RainViewer`): `parseManifest` (validate + newest-first), `latestFrame`, `tileUrlTemplate` (host + path + `/256/{z}/{x}/{y}/2/1_1.png`). MapPanel's toggle fetches the manifest (5-min throttle), picks the latest frame, and draws it via `mapLeaflet.toggleRainViewerLayer(frame)` (opacity 0.7, maxZoom 7, LayerGroup-agnostic L.TileLayer; removed on unmount). The tile host `tilecache.rainviewer.com` was added to the offline-cache classifier, so viewed radar tiles survive offline. Failure → toast, toggle stays off. i18n EN+ES (`panel.map.radar*`).
- **Depends on:** PR-TF.2's service worker (tile cache now also covers the RainViewer host). Frame stepping / looping through the past-2h frames is a trivial follow-up (the manifest already carries all frames) — not built to keep the toggle minimal.
- **Files:** `js/barometric-trend.mjs` (+ tests), `js/rainviewer.mjs` (+ tests), `src/views/widgets/AlpineConditionsWidget.mjs` (+ tests), `src/components/mapLeaflet.js` (+ tests), `src/panels/MapPanel.mjs` (+ tests), `js/offline-cache.mjs` (+ tests), i18n EN+ES (`widget.alpine.trend.*`, `panel.map.radar*`).
- **Validation:** `js/barometric-trend.tests.js` 15 pass; `js/rainviewer.tests.js` 5 pass; `mapLeaflet.tests.js` 112 pass (12 new radar: frame→tile URL, maxZoom 7, attribution, no-op idempotence, null-frame guard, no-bridge guard); `MapPanel.tests.js` 112 pass; `js/offline-cache.tests.js` 11 pass; `AlpineConditionsWidget.tests.js` 46 pass; eslint + i18n parity clean.

### PR-TF.8: Emergency Quick-Access Card with DD/DMS/UTM/MGRS + Altitude Lock
- **Status:** ✅ Implemented (2026-08)
- **Scope:** The shared Emergency SOS dialog (footer + hero chip, both funnel through `runEmergencySosAction` in `src/views/widgets/ActiveTripFullWidget.mjs`) now shows exact GPS coordinates in DD, DMS, UTM, and MGRS + altitude, with a one-tap "Get my coordinates" geolocation button, a Copy button, and the whistle/flash SOS protocol reference. New `js/coords.mjs` (`window.CoordFormatter`) computes the four formats + altitude (altitude via the canonical `Units.formatElevation`, so it honors the metric/imperial pref). Verified against authoritative references: Times Square → UTM `18N 585633 4512388`, MGRS `18T YF 85633 12388`; Mount Whitney zone/band; Sydney southern-hemisphere zone/band.
- **Depends on:** Existing `globalShowConfirmDialogV2` (added a backward-compatible `onOpen(overlayEl)` post-render hook so the coordinates/copy buttons can bind after the card is in the DOM; simple no-op callers are unaffected).
- **Files:** `js/coords.mjs` (new), `js/coords.tests.js` (new), `src/views/widgets/ActiveTripFullWidget.mjs`, `src/views/widgets/ActiveTripFullWidget.tests.js`, `src/controllers/ModalsController.html`, `src/views/index-shell.html`, `js/i18n-dict.mjs`
- **Validation:** ✅ `js/coords.tests.js` all pass; `ActiveTripFullWidget.tests.js` 114 pass (7 new coords assertions; 1 pre-existing demo-badge API-key failure); `ModalsController.tests.js` pass; eslint clean; mirror-pairs ✓, gas-style ✓, window-namespace ✓, `build:legacy` ✓

### PR-TF.9: Naismith/Tobler Gradient-Adjusted Pace
- **Status:** ✅ Implemented (2026-08) — incl. the check-in pace wiring follow-up (second pass)
- **Scope:** New `js/pace-engine.mjs` (paceForGrade / timeAtDistance / etaForProfile / **checkInPace** — base pace on flat, −10% per +5% ascent, +6% per 5% descent capped at −12%, taper back on steeper descents, 0.5 km/h floor). MapPanel walking waypoint ETAs now use the route's elevation profile (z-values + ORS summary distance) via the engine; other transport modes and routes without elevation stay flat.
- **Follow-up delivered (2026-08, second pass):** WaypointCheckInWidget no longer fabricates a "12 Min Ahead" demo. New `js/waypoint-checkins.mjs` (`window.WaypointCheckins`) persists check-ins (`td_wp_checkins`, route-scoped via `routeKey`, capped 50, malformed-safe); each check-in click records `{wpId, routeKey, timestamp, lat?, lon?}` (coords only when the waypoint carries real ones). The pace hero + header meta + mini preview now come from `PaceEngine.checkInPace` (first/last check-in: haversine distance ÷ elapsed vs the elevation-aware plan) — showing the **real** "X Min Ahead/Behind" when ≥2 coordinate-bearing check-ins exist, and an honest "check in twice to track" neutral state otherwise. Hero refreshes in place after each check-in.
- **Depends on:** Existing elevation profile geometry (`js/elevation-profile.mjs`) + `js/pace-engine.mjs`.
- **Files:** new `js/pace-engine.mjs` (included in `index-shell.html`), `js/waypoint-checkins.mjs` (+ tests), `src/views/widgets/WaypointCheckInWidget.mjs` (+ tests), `src/panels/MapPanel.mjs` (route-geometry `_paceProfile` + per-waypoint ETA wiring — **since removed 2026-09**; the engine now only shapes the trip duration estimate, still gated to walking)
- **Validation:** ✅ `js/pace-engine.tests.js` 44 pass; `js/waypoint-checkins.tests.js` 4 pass; `WaypointCheckInWidget.tests.js` 22 pass (3 new: real delta from seeded check-ins, neutral without, click persists route-scoped record); `MapPanel.tests.js` 112 pass; eslint + build clean

### PR-TF.10: Calorie Burn Estimates + End-of-Day Camp Checklist
- **Scope:** Add activity-adjusted calorie burn estimator to `HydrationTrackerWidget.mjs`; add end-of-day camp setup checklist flow to Gear Pack.
- **Depends on:** `src/services/NutritionService.mjs`, `src/services/HydrationScenario.mjs`.
- **Files:** `src/views/widgets/HydrationTrackerWidget.mjs`, `src/views/widgets/GearPackWidget.mjs`, `src/services/NutritionService.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`
- **Status 2026-08: DELIVERED (camp-checklist half).** The calorie-burn half already existed: `HydrationTrackerWidget` computes activity-adjusted calories ("Fuel target") via `NutritionService`/`HydrationScenario`. The missing end-of-day camp checklist flow shipped as a canonical, decoupled engine `js/camp-checklist.mjs` (`window.CampChecklist`, classic-script bridge): stable task keys (pitch/sleep/water/cook/food/bear/stove/safety) with EN+ES labels, persistence under `td_camp_checklist` (malformed/missing → all-unchecked), toggle/progress/reset math, and a self-contained `render()` that appends a card **without wiping the host slot** (it replaces only its own `.cc-root`). Mounted additively in the Gear Pack interactive checklist (`GearPackWidget.mjs` mount tail; absent module = no-op), localized title via `widget.gearpack.camp.title` (EN+ES). Validation: `js/camp-checklist.tests.js` 28 pass; `GearPackWidget.tests.js` 747 pass; eslint clean; i18n parity OK; include + build green.

### PR-TF.11: Glove / Wet-Touch Mode + Hardware Shortcuts
- **Status:** Withdrawn (decision 2026-08) — not wanted. No build is scheduled; the audit entry is closed.
- **Scope (never built):** app-wide glove-mode toggle (oversized tap targets + high-contrast buttons) and hardware-button shortcut bindings for zoom/waypoint drop.
- **Note:** touch-target sizing remains a standing a11y baseline (44×44px) per AGENTS.md §5.2, independent of this withdrawn feature.

### PR-TF.12: Trip Templates (Duplicate Past Trip)
- **Status:** Withdrawn (decision 2026-08) — replaced by PR-TF.20 (Replan from history). Dynamic quick presets are the intended suggestion mechanism; no template/duplicate system.

### PR-TF.13: Day-by-Day Itinerary Builder
- **Status:** 🕒 Deferred (decision 2026-08) — not wanted for now; revisit only if explicitly prioritized. The mockup file was removed; no build is scheduled.
- **Scope:** Per-leg editor (start/end waypoint, campsite, daily distance/elevation, water + resupply notes) feeding the trip dialer and elevation widget.
- **Depends on:** trip-state RPC (`server/rpc/trip-state.js`). (Former PR-TF.12 template dependency withdrawn — Replan via PR-TF.20 can seed the itinerary.)
- **Mockup:** removed (2026-08 decision). Formerly an interactive auto-split of an applied route into `durationDays` legs balancing daily distance/elevation with a recommended campsite + water notes per day and an adjustable split knob; no drag-waypoint-editing.
- **Files:** `src/views/TripDesignerView.mjs`, `src/views/widgets/TripDialerWidget.mjs`, `src/views/widgets/ElevationProfileWidget.mjs`
- **Validation:** `npm test`, `npm run audit:uikit`

### PR-TF.14: Pre-Trip Checklist
- **Status:** Withdrawn (decision 2026-08) — covered by the gear checklist + notes-as-todo. Revisit only if users ask for checkable non-gear items in the Active Trip view.

### PR-TF.15: Trip Budget & Cost Tracking
- **Status:** Parked (decision 2026-08) — complexity not currently justified. Minimal version if ever revisited: per-trip budget number + simple expense list in trip state, no cost-sharing.

### PR-TF.16: PDF Itinerary Export
- **Status:** ✅ Implemented (2026-08, client-side printable report)
- **Scope:** The active-trip / journal / history "📝 EXPORT" buttons now open a clean, print-optimized trip OR journal report that the user saves as PDF via the browser Print dialog (Ctrl/Cmd+P). Deliberately decoupled from the deferred PR-TF.13 day-by-day model: the report renders the existing trip/journal data (header, activity, origin→destination, dates, round/crew/duration/score chips, conditions, gear checklist, journal reflections) without a per-day editor.
- **Why this approach:** the audit's original scope assumed the day-by-day itinerary model. That is deferred, but the *underlying* PDF export was broken independently: the `exportMissionPdf`/`exportJournalOnlyPdf` server RPCs were Phase-32 no-op stubs returning `{ skipped: true }`, and the legacy GAS `Global_PDF_Service` references globals absent from the web app. Product owner chose a zero-dependency client-side printable report (no jsPDF/pdfkit/puppeteer in the repo).
- **Files:** new `js/print-export.mjs` (+ `.tests.js`), included in `index-shell.html`; `src/utils/GlobalPdf.html` (`globalDownloadTripSummary` / `globalDownloadJournalOnlyPdf` / `globalDownloadHistoryLogPdf` now call `window.PrintExport.openTripReport` instead of the stub RPCs).
- **Validation:** ✅ `js/print-export.tests.js` 34 pass (live + archived shapes, escaping, gear normalization, Units fallback, popup-block smoke); `ActiveTripView.tests.js` pass; eslint + gas-style + mirror-pairs + i18n parity clean. Server stubs (`server/rpc/journal.js`) left as-is (now unused by the client path); `GlobalPdf.html` dead RPC handlers kept for documentation.

### PR-TF.17: Trip Photo Album
- **Status:** Withdrawn (decision 2026-08) — no server-side photo uploads; journal already stores local data-URI photos.

### PR-TF.18: Live Location Sharing / Safety Beacon
- **Status: ✅ Implemented (2026-08)** — ephemeral link-based live-location sharing.
- **Scope delivered:** Owner creates a share from the Emergency SOS card (📡 Share live location) → gets a one-time link → live GPS position pushed on movement/fix → viewer opens the link (no account) and sees the last known location polling live → Stop deletes immediately; auto-expires after 72h (TTL).
- **Files:** `server/location-shares.mjs` (service: hashed-token storage, ownership-enforced update/delete, location validation, TTL), `server/api/location-shares.routes.mjs` (POST create · GET public status · POST :token/location · DELETE :token), `server/bootstrap/middleware.mjs` (per-user create/update + per-IP view rate limits), `server/mongo-indexes.js` (unique tokenHash + expiresAt TTL), `js/safety-beacon.mjs` (`window.SafetyBeacon`: create/stop/status/update via `window.API`, geolocation live-watch with movement threshold, owner dialog, `?beacon=` viewer auto-boot, all user text escaped), `src/views/widgets/ActiveTripFullWidget.mjs` (SOS-card button + dialog wiring), i18n EN+ES.
- **Privacy / threat-model review (2026-08):**
  - Token is 256-bit random, stored ONLY as SHA-256 — a DB leak never exposes live links; returned exactly once at creation.
  - Every mutation requires the authenticated ownerId to match (cross-user update/delete rejected — tested).
  - Viewer responses expose only the owner-chosen label, last location + timestamp, and expiry — never owner identity, account data, or the token hash. Owners control identity via the label (UI advises a trip name, not a personal name).
  - Bounded exposure: 72h default TTL (Mongo TTL index auto-cleans) + immediate Stop; expired shares are indistinguishable from missing (404, no oracle).
  - Precision is as-reported by the browser (GPS accuracy passed through); the owner consciously shares, and the note in the dialog states who can see it. Battery-aware updates: pushes on first fix + movement ≥20 m, throttled to every 30 s.
  - All mutations are POST/DELETE behind global CSRF + per-user rate limits (10/h create, 240/5min updates); the public GET is read-only, rate-limited by IP (240/min). No tokens or coordinates ever enter log lines.
  - **Acceptance for this pass:** the share link works cross-session and cross-device via the public endpoint; a privacy-minded user may prefer rotating the token on viewer revoke — the Stop action covers the current flow.
- **Validation:** `server/api/location-shares.tests.js` 16 pass (hashing at rest, cross-user rejection, viewer redaction, expired 404, malformed location 400, unauthenticated 401, mount contract); `js/safety-beacon.tests.js` 12 pass (URL parsing, countdown, viewer-card escaping, transport via `window.API`, live-watch start/stop/GPS-error, viewer boot guard); `api.routes.tests.js` + `bootstrap.tests.js` (rate-limit inventory incl. the 3 new limiters) pass; `ActiveTripFullWidget.tests.js` 114 pass (1 pre-existing demo-badge failure, unchanged); eslint + i18n parity clean.

### PR-TF.19: PWA Offline Shell + Web Push Notifications
- **Status: ✅ Implemented (2026-08) — shell cache (TF.2 slice 1) + the in-app push/permission/nudge half (second pass).** Server-push routes (VAPID) remain a **provider decision** — see below.
- **Scope delivered (2026-08, second pass):**
  - **Push-ready service worker:** `src/sw.js` gained `push` + `notificationclick` handlers (payload `{ title, body, tag, icon, url }`, displayed via `registration.showNotification`, click focuses/navigates an existing window or opens `/`). The worker was already in place from TF.2 — this makes the future VAPID server half pure plumbing.
  - **SW-displayed notifications:** `NotificationCenter` now shows browser notifications through the active service worker (`registration.showNotification` — they persist when the tab is backgrounded), falling back to a direct `Notification` object. Both send paths (granted + first-grant) use it.
  - **Explicit permission flow:** `NotificationCenter.permissionState()` exposed; the Notifications config panel gained a **browser-permission row** — live status (Allowed / Blocked / Not requested / Unsupported), an explicit **Request permission** button, and an opt-in request the moment the master switch is turned ON with permission undecided (instead of a surprise prompt on first alert). i18n EN+ES (`notif.perm.*`).
  - **Departure nudge:** `NotificationCenter.scheduleDepartureNudge(trip)` schedules a one-off "⏰ Depart in ~1h" event ~1h before the trip start through the existing durable event scheduler (idempotent by id, skipped when <2h lead or already scheduled); `registerTrip` wires it automatically.
- **Still open (decision 2026-08):** true **server push** — VAPID keypair (a new secret), `web-push` dependency, a `push_subscriptions` collection, and a server-side weather monitor to *originate* pushes. The app's weather alerts are client-computed (mission-result producers), so server-originated pushes need a server weather pipeline that doesn't exist; the in-app + SW-displayed route above covers the user-visible behavior. Revisit only with a deliberate provider/ops decision. The SW is push-ready for when that lands.
- **Depends on:** TF.2 slice 1 (SW shell) + existing NotificationsConfigPanel + NotificationCenter event scheduler.
- **Validation:** `shell.tests.js` 878 pass (7 new PR-TF.19 source-contract assertions: nudge + registerTrip wiring, permissionState, SW-preferred display, SW push/notificationclick handlers, panel permission row + explicit request); `panel-content.tests.js` at the pre-existing 10-failure baseline (no new failures); eslint + i18n parity clean

### PR-TF.20: Start Trip from History (was "Replan Trip")
- **Status:** ✅ Implemented (2026-08); handoff corrected 2026-10; relabelled + forecast-gated 2026-10
- **Scope:** "Start trip" button in the shared trip-detail subpanel (`openTripDetail`, used by History + Stats panels) next to Share. It hands the archived trip to the Trip Designer PRE-FILLED, through the one handoff `window._sharedPanel.planTripFromRecord` (also used by the journal summary's "Plan similar trip"): build a designer draft (`tripDesignerSeed`) from the record, write it to the draft key, raise `window.__tdInspirationDraft`, unlock the mission context, close the inspector, flip the shell to `designing`. EN + ES toast + button labels.
- **Seed contract:** WHERE (both ends + their positions, a `lat,lon` label read through `RouteUiHelpers.coordinatePair`), WHAT (activity), WHEN (length; logged hours round onto the whole-day grid, floor 1), distance (through `js/trip-distance.mjs`). NOT carried: the route (`Saved Routes` owns that association), the dates (the plan is for the user's next window), and the name (a re-planned trip is a new trip).
- **The forecast gate:** a trip more than `START_TRIP_MAX_DAYS` (5) days out is REFUSED — there is no forecast to start a departure against. One number (`START_TRIP_MAX_DAYS`) and one date reader (`tripStartTooSoonBy`, sharing `_tripDetailTs` with the detail heading so gate and label cannot disagree); both are exported so no surface keeps a private copy. The boundary is inclusive: +5 starts, +6 is refused. A trip with no readable date is NOT blocked (refusing to plan an undated trip would invent a constraint), and a PAST trip is never blocked (replanning history is not starting a trip). The refusal is a shared-modal DIALOG naming the trip and how far out it is — a toast states a refusal as a passing notice — with an error-toast fallback if the modal helper is absent, because a silent refusal reads as "it started".
- **Label vs action (deliberate):** the button is labelled "Start trip"; the action is still the designer hand-off. The `.trip-detail-replan` class, the `data-trip-detail-replan` hook and `_tripDetailReplan()` keep their original spelling — they are the selectors the stylesheet and `e2e/trip-detail-replan.spec.mjs` bind to. NOTE this is not the app's Start Trip: that one lives on the Active Trip hero (`at.cta.startTrip`) and flips the trip to active on trail.
- **Why the 2026-10 fix:** the action wrote `last_mission_params`, the retired planner wizard's input store, which no live surface reads — so the designer opened blank for the trip on screen. It also mounted the designer itself after the mode flip; on a real flip the designer's own `ShellMode` subscriber has already mounted and consumed the prefill flag, so that second (fresh) mount painted a blank form over the seed.
- **Depends on:** Existing trip-state persistence; no new storage key.
- **Files:** `src/panels/_shared-panel.mjs` (`tripDesignerSeed`, `planTripFromRecord`, `_tripDetailReplan`, `tripStartTooSoonBy`), `src/views/widgets/JournalFullWidget.mjs` (delegates to the same handoff), `js/i18n-dict.mjs` (`panel.history.replan`/`startTripTooSoon`/`startTripTooSoonTitle`/`replanToast`, `panel.history.calendar` → "Add to Google calendar"), `e2e/trip-detail-replan.spec.mjs`
- **Validation:** ✅ `_shared-panel.tests.js` (seed shape, draft write + prefill flag, mode-flip vs already-designing mount, legacy record, the gate boundary today/+5/+6/past/undated, the refusal dialog + its no-modal fallback, the action labels); `JournalFullWidget.tests.js` (delegation); `e2e/trip-detail-replan.spec.mjs` (real browser: prefilled WHERE/WHAT/WHEN/distance, both entry points); eslint + build clean; dict mirrored

### PR-TF.21: Wire In-App Weather Notifications (bug fix)
- **Status:** ✅ Implemented (2026-08)
- **Scope:** New `NotificationCenter.processMissionResult(result, locationName)` producer — consumes the mission result's `forecastAlerts` (severity ≥ 1) and fires one `weatherAdvisory` per alert through the existing tier/plugin/pref/dedup gates. Wired at both mission-result seams: DashboardController locked-mission hydration + `globalRefreshMissionData` in `index-shell.html`. No UI change — alerts already displayed in-panel now also notify.
- **Files:** `src/components/NotificationCenter.html` (producer), `src/controllers/DashboardController.html`, `src/views/index-shell.html`, `src/shell/shell.tests.js` (wiring contract)
- **Validation:** ✅ `shell.tests.js` passes; eslint + build clean; manual smoke still recommended

### PR-TF.22: Full Data Export / Backup
- **Status:** ✅ Implemented (2026-08)
- **Scope:** One-click "export all my data" — a server archive of every user-owned Mongo collection (the same manifest the account-deletion flow uses: trips, trip_logs, favourite_places, gear_items, gear_logic_rules, crew_members, trip_drafts, mission_states, sheets, feedbacks) plus a redacted profile manifest. New `GET /api/export` route is auth-guarded (`ensureApiAuthenticated` 401) + rate-limited (`rateLimits.export`, per-user) + size-bounded (fails closed at 413 over 16 MB). Secrets are impossible by construction: the profile embedded is `toPublicUser(req.user)` (explicit allowlist) and every collection doc passes through `redactUserObject`. The ProfilePanel's existing Export button now fetches the server archive and merges it (`clientOnly`) with the local-only data it already collected (profile, home location, plugin states, saved routes, designer draft). New `panel.profile.exportPartial` i18n (en+es) for the offline-archive fallback toast.
- **Depends on:** Existing `server/account-deletion.js` manifest, `server/user-dto.js` redaction/DTOs.
- **Files:** `server/api/export.routes.mjs` (new), `server/server.js` (require + mount), `server/bootstrap/middleware.mjs` (export limiter), `src/panels/ProfilePanel.mjs`, `js/i18n-dict.mjs`, `server/api/api.routes.tests.js`
- **Validation:** ✅ `api.routes.tests.js` all pass (route 200/redaction/413/401/429 + mount assertions); eslint clean; `audit:server-routes` ✓; `build:legacy` ✓

### PR-TF.23: Metric / Imperial Unit Preference
- **Status:** ✅ Implemented (2026-08, trip-planning surfaces)
- **Scope:** New canonical `js/units.mjs` (window.Units) with `formatDistance`/`formatElevation`/`formatPace`, reading `pref_dist_unit` ('metric'|'imperial') with display-time conversion only (stored data stays metre/km). The existing Units panel's Metric/Imperial toggle now drives BOTH weight (`pref_unit`) and distance (`pref_dist_unit`) via `Units.setSystem` (+ `units:changed` event). Wired into: MapPanel route stats + waypoint segment distances + walking ETA, SavedRoutesPanel route chips/stats, ElevationProfileWidget + ElevationProfileFullWidget gain/descent/high/low tiles, and the shared trip-detail subpanel (History/Stats) stat cards + share summary. Falls back to historical metre strings when window.Units is absent.
- **Files:** new `js/units.mjs` (+ `.tests.js`) included in `index-shell.html`, `src/panels/UnitsPanel.mjs`, `src/panels/MapPanel.mjs`, `src/panels/SavedRoutesPanel.mjs`, `src/views/widgets/ElevationProfileWidget.mjs`, `src/views/widgets/ElevationProfileFullWidget.mjs`, `src/panels/_shared-panel.mjs`
- **Validation:** ✅ `js/units.tests.js` 36 pass; `_shared-panel`/`MapPanel`/`SavedRoutesPanel`/elevation widget tests all pass; eslint + build + gates clean
- **Follow-up:** Pacific dashboards/widgets (hydration targets, trail tips, stats panels) and the trip dialer still hardcode km — a broader sweep can route them through window.Units next.

### PR-TF.24: Undo / Redo in the Trip Designer
- **Status:** Withdrawn (decision 2026-08) — not needed. Revisit only if planning misclicks become a reported pain point.

### PR-TF.25: Global Search / Command Palette
- **Status:** ✅ Implemented (2026-08)
- **Scope:** ⌘K / Ctrl+K opens a keyboard-searchable command palette (`src/shell/chrome/CommandPalette.mjs`) to jump to **panels** (via the canonical `globalShowPanel` seam), **recent trips** (via `window.journalRepo`, the same accessor GlobalPdf/History use), and **quick actions** (New trip / Preferences / Active trip). Arrow/Home/End/Enter/Esc keyboard nav, `role="dialog" aria-modal` + escaped output + autofocused input (a11y), i18n EN/ES through the `window.globalT` bridge. Self-mounted idempotently in the shell module block; no ad-hoc `window.*` global.
- **CSS:** new `src/styles/styles/_command-palette.css` partial composed into `Styles.html` (build path — NOT a gated `<style>` inline include; direct `<style><?!= include(CommandPalette.css)></style>` would count as a GAS-style include and trip `audit:gas-style`).
- **Files:** `src/shell/chrome/CommandPalette.mjs` (+ `.tests.js`), `src/styles/styles/_command-palette.css`, `scripts/rebuild-styles.mjs` (± `_command-palette.css` in IMPORT_ORDER), `src/views/index-shell.html` (module include + restored CSS composition), `js/i18n-dict.mjs` (`shell.cmd.*`, EN+ES)
- **Validation:** ✅ `CommandPalette.tests.js` 16 pass (init idempotence, filtering, i18n EN/ES, escaping, exports); eslint clean; i18n parity 2769/2769; gas-style ✓ (110 include baseline restored — CSS moved off the inline path); index-shell-graph ✓

### PR-TF.26: Route Import Beyond GPX (KML/KMZ)
- **Status:** ✅ Implemented (2026-08, KML; KMZ is a zip so requires a decompress dep — KML-first platforms export KML directly)
- **Follow-up:** [`docs/saved-routes-map-panel-consistency-audit.md`](saved-routes-map-panel-consistency-audit.md) tracks the KMZ import gap (F4) plus export fidelity (F1).
- **Scope:** New canonical `js/kml.mjs` (`window.KmlParser`) parses KML Placemark Points, LineStrings, and gx:Tracks into the existing waypoint model (`{lat,lon,name,type}`), with coordinate dedupe, 500-waypoint cap, dest marking on the tail, and a regex fallback for headless parsing. MapPanel's More (⋮) menu gained "📥 Import KML/KMZ", and the import file-picker + ingestion steps were extracted into shared `_pickImportFile` / `_ingestImportedWaypoints` helpers reused by both GPX and KML.
- **Files:** new `js/kml.mjs` (+ `.tests.js`) included in `index-shell.html`, `src/panels/MapPanel.mjs`, `js/i18n-dict.mjs` (`panel.map.importKml`/`kmlUnavailable`, EN+ES)
- **Validation:** ✅ `js/kml.tests.js` 20 pass; `MapPanel.tests.js` 100 pass; i18n parity + gas-style + mirror-pairs clean

### PR-TF.27: Weather Layer on the Map
- **Provider decision (2026-08):** Open-Meteo — free, no API key, open data. Its precipitation tiles use the **`om://` file-protocol** via the official `@openmeteo/weather-map-layer` npm package (ships a **Leaflet adapter**; the app uses Leaflet), NOT a plain `x/y/z` raster URL — so a vanilla `L.TileLayer` cannot render them. Raw S3 endpoint: `https://openmeteo.s3.amazonaws.com/data_spatial/{model}/latest.json?variable=precipitation[&time_step=current_time_1H][&dark=true]`.
- **Status 2026-08: DELIVERED** — toggleable 🌧️ **Rain overlay** in MapPanel's More (⋮) menu (PR-TF.27), with the supply-chain/CSP review below. See the PR entry.

  **Supply-chain / CSP review — `@openmeteo/weather-map-layer@0.1.0` (PR-TF.27):**
  - **Privacy:** free, no API key, no account. The `om://` protocol only sends tile coordinates + the OM URL params (`variable=precipitation&time_step=current_time_1H&dark=true`) to `https://openmeteo.s3.amazonaws.com` (raw S3 endpoint — no referer restriction, unlike `data-spatial.open-meteo.com`). No user PII or trip data leaves the app.
  - **License (resolved 2026-08):** the package is **GPL-2.0**; the project was ISC. GPL-2.0 code ships in the distributed client bundle, so the combined client must be distributed GPL-2.0-compatible. **Resolution: the project was relicensed to GPL-2.0** (root `LICENSE` + `package.json`, `desktop/package.json`, `mobile/package.json` all `"license": "GPL-2.0"`) — the only fully compatible choice (GPL-3.0/AGPL would be incompatible with a GPL-2.0-only dependency). ⚠️ Relicensing requires the consent of all copyright holders — confirmed by the project owner (2026-08). Owner re-confirmed **GPL-2.0 stands** after reviewing the permissive alternatives (MIT/ISC/Apache + dropping the overlay or rebuilding it on the Forecast API): donation/affiliate monetization is unaffected by GPL, and the copyleft obligations (source-on-request for distributed builds, GPL for derivatives, app-store friction) are accepted. **Open-Meteo terms (2026-08, owner-confirmed):** the app qualifies as **non-commercial** — the pro tier is always free (no subscriptions) and there is no advertising (Open-Meteo's own non-commercial examples: "private or non-profit websites or apps that do not have subscriptions or advertising"). Donations + recommended-gear affiliate links are not display ads; revisit only if they become a primary revenue driver. **CC BY 4.0 attribution is mandatory** — wired into the rain overlay layer option ("Precipitation © Open-Meteo (CC BY 4.0)" via Leaflet's attribution control). Rate limits for the free tier: 10,000 calls/day, 5,000/hour, 600/min — fine at current scale; revisit before heavy use.
  - **CSP:** no change needed. Web app has no CSP meta tag; the opt-in desktop CSP already allows `unpkg.com` scripts and `connect-src 'self' https:` (tiles are fetched over https from the S3 endpoint) — and the vendored lib is served same-origin (`/vendor/om-weather-map-layer.js`), so even a strict `script-src 'self'` policy is satisfied.
  - **Stability (⚠️):** upstream README marks the package "still under construction and not yet fully production-ready; API changes may occur." Mitigation: we vendor a **lean esbuild build** (`scripts/build-om-vendor.mjs` → `src/vendor/om-weather-map-layer.js`, 105 KB vs the 3 MB published UMD) of ONLY the Leaflet adapter, pinned to 0.1.0 via npm; the vendored artifact isolates us from upstream API churn and keeps the payload lazy (loaded only on first toggle).
  - **Integrity:** version locked in `package-lock.json`; `npm audit` clean (0 vulnerabilities, 2026-08).
- **Implementation:** `@openmeteo/weather-map-layer@0.1.0` added to `package.json` (npm audit clean). A reproducible esbuild bundle of ONLY the Leaflet adapter is vendored at `src/vendor/om-weather-map-layer.js` (105 KB; regenerate with `node scripts/build-om-vendor.mjs`) and mirrored to `public/vendor/` by `vite.config.mjs` (served same-origin; `/vendor` express static mount added in `server/bootstrap/middleware.mjs`). `mapLeaflet.toggleOmRainLayer(force)` lazy-loads the vendored lib (dev fallback `/src/vendor/…`), registers the `om://` protocol once, and toggles an `opacity: 0.75` precipitation GridLayer (`dwd_icon` current-hour, dark palette) on the live map; `mapLeaflet.omRainLayerState()` + `omRainUrl` exposed. MapPanel's More (⋮) menu gained a 🌧️ **Rain overlay** toggle item (`role="menuitemcheckbox"`, `aria-checked`, `.active` state) + `_handleMoreAction('rain-overlay')` with on/off toasts. i18n EN+ES: `panel.map.rainOverlay/rainOn/rainOff`.
- **Validation:** `mapLeaflet.tests.js` 112 pass (toggle group: enable/disable, lazy-load, re-mount, failure + CC-BY attribution assertion), `MapPanel.tests.js` 112 pass, eslint clean, `audit:console` clean, gas-style OK, i18n parity OK, `npm run build` green (vendor mirrored).
- **Point-forecast follow-up DELIVERED (2026-08, second pass):** the waypoint ⋮ menu's **🌤️ Check Forecast** no longer opens OpenWeatherMap in a tab — it opens an **in-app point forecast** dialog. New `js/point-forecast.mjs` (`window.PointForecast`): `forecastUrl` (Open-Meteo `/v1/forecast`, current + hourly), `parseForecast` (normalized current conditions + next-12h hourly; WMO codes → coarse `codeKind` bands), `summarize` (3-hour horizon), and `openForecastDialog({lat, lon, labels})` — a safety-beacon-style self-contained overlay (strings injected via `labels` from the flat-key dict, all user text escaped, Escape/backdrop/✕ close, focus the close button, fetch failure → error state). Open-Meteo relationship is the same non-commercial + attribution terms already documented for the rain overlay. i18n EN+ES (`panel.map.forecast*`, `panel.map.forecastKind.*`). Validation: `js/point-forecast.tests.js` 6 pass (URL shape, WMO band mapping, normalization, malformed rejection, 3-hour horizon, exposure); `MapPanel.tests.js` 112 pass; eslint + i18n parity clean.

---

## Sequencing Recommendation

1. **PR-TF.21** (wire in-app weather notifications) — a real bug (producer exists, zero callers); cheap, user-facing, already decided.
2. **PR-TF.20** (Replan trip from history) — replaces templates; small, builds on the trip-detail subpanel seam.
3. **PR-TF.1** (elevation scrubber) — highest trail impact, builds on existing widget.
4. **PR-TF.9** (Naismith/Tobler pace) — unblocks waypoint ETAs and check-in accuracy.
5. **PR-TF.23** (unit preference) — pervasive display gap, cheap formatting helper.
6. **PR-TF.4** (water radar data) — replaces hardcoded data with real route-aware sources.
7. **PR-TF.22** (data export) — complements account deletion; GDPR-friendly, low risk.
8. **PR-TF.8** (emergency card coords) — closes the SOS gap cleanly.
9. **PR-TF.6** (twilight countdown) — extends existing `TripTimeAdvisor` cleanly.
10. **PR-TF.7** (barometric trend) — requires offline cache from PR-TF.19, so after.
11. **PR-TF.27** (weather map layer) — needs a radar tile provider; lightweight alternative to PR-TF.7's radar.
12. **PR-TF.2** (offline maps) — largest slice; schedule after smaller PRs land.
13. **PR-TF.5** (photo-geotagging) — medium complexity, depends on waypoint/media seams.
14. **PR-TF.3** (compass sight lines) — small enhancement after compass rose is stable.
15. **PR-TF.18** (location sharing) — safety-critical; needs privacy/threat-model review before scheduling.
16. **PR-TF.10** (calorie burn + camp checklist) — extends existing nutrition/gear services.
17. **PR-TF.25** (command palette) — app-level nicety; lands after core gaps.
18. **PR-TF.19** (PWA offline + push) — deliberate architecture decision; lifts the offline deferral and unlocks PR-TF.2/PR-TF.7.
19. **PR-TF.11** (glove mode) — last, as it is a global UX layer on top of all others.

**Implemented 2026-08 (beyond the original tracking):** PR-TF.16 (client-side printable trip/journal report), PR-TF.26 (KML import), PR-TF.7 (barometric trend), PR-TF.5 (waypoint notes), PR-TF.2 (offline shell/tile cache + GPS breadcrumbs/snapping/off-trail alerts), PR-TF.18 (safety beacon) — see their PR entries.

**Withdrawn/parked/deferred:** PR-TF.11 (not wanted — withdrawn 2026-08), PR-TF.12 (→ PR-TF.20), PR-TF.13 (deferred), PR-TF.14, PR-TF.15, PR-TF.17, PR-TF.24 — see decision notes in the Summary.
