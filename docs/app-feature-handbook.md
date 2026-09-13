# Trip Dialed — Feature Handbook and Gap Audit

**Status:** source-based product documentation; implementation update current through the latest reliability, offline, mobile, consistency, and weather-status PRs
**Scope:** shipped behavior, cross-surface contracts, offline/mobile readiness, and suggested follow-up work  
**Source of truth:** `fixtures/plugin-surfaces.json5`, `src/`, `js/`, `docs/`, and the registered shell panels/widgets

> This document describes what the repository currently implements. Items under **Gaps and suggestions** are recommendations, not promises that the behavior already exists.

## Implementation update — reliability and consistency PRs

The following handbook recommendations have now been implemented:

- **Map lifecycle feedback:** `mapLeaflet.bootInlineMap()` reports waiting, loading, ready, and error states, retries transient missing-container conditions, and keeps caller-provided map containers authoritative.
- **Map transition safety:** `MapPanel` and `SavedRoutesPanel` pass their mounted containers explicitly, reset boot guards across panel transitions, rescue the shared modal before rerender/unmount, and invalidate map size as containers resize.
- **Map mobile layout:** the full MapPanel becomes a stacked map-plus-bottom-sheet layout below 560px; key map controls use 44px minimum touch height and header controls wrap safely.
- **Shared connection status:** MapPanel consumes `ConnectionMonitor` for offline and degraded-connection messaging without blocking map use.
- **Shared sync visibility:** the shell footer network popover displays pending offline mutations and updates live through `OfflineQueueService.onChange()`.
- **Plugin offline capability labels:** Preferences extension cards now expose `Offline ready`, `Cached read-only`, or `Needs connection` labels based on the owned surface and current local-first support.
- **Offline map preparation feedback:** Saved Routes map downloads now show an active progress affordance, report estimated coverage percentage, identify bounded/partial completion, and recover visibly to Retry on unavailable, empty, or failed cache warming.

These changes were validated with focused map, Saved Routes, MapPanel, shell, Preferences, weather, lint, UI-kit, plugin-mapping, and production-build checks. Visual device testing remains necessary for mobile breakpoints because no browser automation environment is available in this checkout.

---

## 1. Product at a glance

Trip Dialed is an expedition planning and field-use workspace. The main loop is:

1. **Dashboard** — see readiness, weather, gear, history, tips, inspiration, and other widgets.
2. **Plan a trip** — open Trip Designer, choose route/location, activity, crew, timing, and optional details.
3. **Review and deploy** — inspect weather, route, gear, risks, and readiness; create the active trip.
4. **Active Trip** — use the deployed trip canvas for navigation context, checkpoints, weather, gear, journal, timer, and field advice.
5. **Debrief and history** — complete the trip, review notes/statistics, and use the result to improve future plans.

The shell supports three primary modes:

| Mode | Purpose | Main surfaces |
|---|---|---|
| `dashboard` | Home and planning hub | Dashboard widgets, sidebar, Preferences |
| `designing` | Build or edit a trip | Trip Designer, route/map tools, planning panels |
| `deployed` | Use a prepared trip | Active Trip canvas, field widgets, deployed panels |

The right inspector is the main panel navigation surface. Panels follow the contract `{ mount, refresh, unmount }`; nested sub-panels stack over the current panel so users can configure something without losing context.

### Consistency rules

- Plugin ownership is cataloged in `fixtures/plugin-surfaces.json5`.
- Shared panels should use the shell inspector rather than creating independent drawers.
- User-facing strings need English and Spanish entries.
- Interactive controls should use native buttons/inputs, visible focus, ARIA state, and 44×44px touch targets.
- Generated files under `public/` are outputs; source changes belong in `src/`, `js/`, fixtures, or docs.
- Persisted data must use the existing storage adapters and keep migration/backward compatibility.

---

## 2. Main application surfaces

### 2.1 Dashboard

The Dashboard is the default overview and prioritizes a configurable widget grid. Widget placement/visibility is persisted through the canonical widget persistence contract. Widgets can provide compact summaries and open full panels or focused sub-panels.

Typical dashboard content includes:

- Trip readiness and score summaries.
- Weather/forecast and hydration.
- Gear checklist, gear closet, and optimizer entry points.
- Trip Dialer readiness guidance.
- Inspiration/discovery.
- Tips, history, stats, achievements, lunar/sky information, and sponsor content when enabled.

The dashboard also provides navigation into Trip Designer, Active Trip, Preferences, and plugin-specific panels.

**Suggestions**

- Add a first-run “recommended layout” that explains why each widget is present.
- Give every widget a consistent loading, empty, offline, and error state.
- Add a dashboard-wide “offline readiness” summary showing what is cached and what is stale. The shared footer now provides pending-sync visibility; a richer per-feature readiness view remains open.
- Verify that widget actions preserve focus and return users to the originating widget after closing a panel.

### 2.2 Preferences

Preferences is the configuration hub for:

- Basic preferences, units, language, font size, and color tint.
- Extensions/plugin enablement and tier status.
- API-key configuration through masked provider status and the API Keys panel.
- Notifications and notification types.
- Sidebar visibility, labels, and auto-hide behavior.
- Dedicated configuration cards for Inspiration, Activities, Network, and other extension-owned panels.

Extension tiles describe the plugin, tier, dependencies, owned surfaces, key status, and configuration path. The right inspector is used for deeper configuration.

**Suggestions**

- Add a single “Configuration health” view listing missing keys, disabled dependencies, stale cached data, and offline limitations.
- Make every extension tile show a compact “works offline?” capability badge.
- Add a reset-to-default action per extension, with an explicit preview of affected local settings.
- Ensure the Preferences hub remains usable at 320px and with long Spanish translations.

### 2.3 Trip Designer

Trip Designer is the planning workflow. It uses a progressive roadmap with sections for:

1. **Where** — origin, destination, stops, saved-route loading, route clearing, and map-related context.
2. **What** — activity and intensity, including the shared custom activity picker.
3. **Who** — crew and companions.
4. **When** — start date/time and duration, including recommended choices and the Start/End range picker.
5. **Details** — trip name, distance, notes, and optional description.

The designer includes an inspector-side trip summary, map preview, conditions/weather context, daylight information, route details, suggestions, and a sticky create/update action. It supports fresh trips, drafts/inspiration prefill, saved-route use, active-trip editing, reset, and a create/deploy handoff.

**Suggestions**

- Add a persistent progress checklist that distinguishes required, optional, and unavailable-offline fields.
- Make route geometry and named waypoints visibly distinct from straight-line fallback connections.
- Add an explicit “offline plan” mode that allows cached maps and local trip creation without failed network spinners.
- Test every section with keyboard-only navigation and screen readers; progressive disclosure must not hide the next required action.

### 2.4 Active Trip

Active Trip is the deployed field workspace. It provides a trip canvas with context-aware cards/widgets for:

- Route/map and waypoint check-in.
- Weather, forecast timeline, alpine conditions, water radar, and hydration.
- Gear checklist, gear pack, pack weight, and gear optimizer context.
- Trip Insights & Warnings, Trip Score, Trail Tips, and Advice.
- Timer, Today, Elevation Profile, journal, debrief, and trends.
- Trip Route (mini map of the trip's loaded route / start → destination → waypoints, with jump-to-waypoint pills + distance/ascent/duration stats).
- Celestial/sky and Pitch Guide features where enabled.

Active Trip is designed to keep mission-critical information visible while allowing optional cards to be configured through the plugin/widget system.

**Suggestions**

- Add a “field essentials” profile that guarantees route, weather, water, safety, and emergency actions remain visible.
- Separate stale/offline data from live data with a consistent timestamp and source label on every card.
- Add a one-tap “save field note/check-in offline” confirmation with sync status.
- Verify landscape phone layouts, glove-friendly controls, and recovery after the device resumes from sleep.

### 2.5 Saved Routes and MapView

Saved Routes owns route records, route selection, route preview, route creation, and route actions. A saved route may include:

```text
id, name, activity, difficulty, distance, duration, ascent,
waypoints[{lat, lon, name, type, notes}], transportMode,
createdAt, routeFeature, offline-cache metadata
```

Available route actions include:

- Edit route in the full MapPanel.
- Rename inline.
- Duplicate.
- Delete with confirmation.
- Use in a trip.
- Export GPX.
- Export printable PDF.
- Export PDF map overview/detailed variants.
- Download/delete the route’s offline map cache.

MapPanel supports new-route drawing, saved-route editing, read-only route/location viewing, waypoint markers, route geometry, base-layer selection, overlays, GPX import/export, point details, elevation context, and save/update flows.

The shared `mapLeaflet` module owns the map boot entry point, Leaflet loading, base layers, route helpers, cache warming, PDF raster rendering, and map opener registration. Inline map callers should pass their own mounted container; this is essential because several surfaces can contain an element named `#map-inline-container` during transitions.

**Suggestions**

- Replace the shared DOM id with a generated/container-scoped identifier where practical; duplicate IDs remain a fragile legacy boundary.
- Add an explicit map lifecycle status UI: loading Leaflet, waiting for container, loading tiles, ready, offline, and failed/retry.
- Persist and restore the viewport only when it belongs to the same route, otherwise fit the route deterministically.
- Add route geometry integrity checks before save/export and clearly label straight-line fallback versus calculated geometry.
- Add browser tests for rapid panel transitions: Saved Routes → MapPanel → back → another route.

---

## 3. Plugin catalogue

The catalog defines 26 plugin/system entries and their owned surfaces. The table below summarizes the actual ownership contract; a surface may be a sidebar tab, dashboard/Active Trip widget slot, panel, designer surface, badge, or notification group.

### System and core

#### System Core — system

Always-on application infrastructure. Owns support and notes widgets, several Active Trip baseline cards (Timer, Debrief, Today), designer context, and safety-critical notification plumbing.

**Suggestions:** expose a system diagnostics page for storage, service worker, queue, cache, and last-sync health; keep safety notifications available even when optional insight UI is disabled.

#### Status Bar — system

Meta-gate for status badges such as location, data quality, and connection state.

**Suggestions:** make badge ownership and meta-gating visible in Preferences; never rely on color alone for offline/degraded status.

#### Ultralight Loadout Toggle — system

Controls the Comfort/Ultralight loadout choice in gear-related planning.

**Suggestions:** show the active mode in Dashboard, Trip Designer, and Active Trip with one consistent label and persistence explanation.

### Planning and field utilities

#### Trip Dialer — basic

Dashboard and Active Trip widgets for adaptive mission control, departure readiness, trail suggestions, and readiness radar.

**Suggestions:** provide a compact “why this recommendation?” explanation and an offline fallback based on the last prepared trip.

#### Trip Insights — basic

Active Trip Trip Insights & Warnings and Trip Score widgets, deployed Smart Insights sidebar panel, tactical warnings, gear logic advice, and safety highlights.

**Suggestions:** distinguish safety-critical advice from optional coaching; show the data timestamp and rule inputs used to produce each warning.

#### Travel Tips — basic

Dashboard Tips widget plus Active Trip Trail Tips and Advice widgets.

**Suggestions:** cache the last useful tips locally, avoid repeating advice, and provide a “not relevant” control for noisy recommendations.

#### Adventure Team — pro

Dashboard/designing Crew sidebar entries and Crew inspector panel for people, pets, weights, and roster management.

**Suggestions:** add an offline roster snapshot and clear sync conflict handling for edits made by multiple devices.

#### Activities Customisation — pro

Preferences/Extensions configuration for enabled activities and the custom activity definition shared with Trip Designer. The Activities panel also links to the shared custom activity pack panel.

**Suggestions:** preview how an activity changes gear, hydration, energy, and route recommendations before saving; validate custom names and intensity consistently in both locales. Activities now provides an impact preview explaining hydration, energy, and gear effects; route-specific preview and stricter localized validation remain open.

#### Stats — pro

Dashboard Stats widget, Active Trip Trends widget, and Stats inspector panel.

**Suggestions:** provide an offline-first local summary and explain when totals are pending server synchronization. Stats now labels its local summary and pending-sync limitation; server freshness and per-total provenance remain open.

#### Achievements — pro

Dashboard Achievements widget and Achievements inspector panel.

**Suggestions:** make achievement progress available offline and queue completion events safely for later sync. Achievements now labels device-available progress; queued completion-event handling remains open.

#### Sponsor Slideshow — basic

Dashboard Sponsor widget displaying sponsored gear recommendations.

**Suggestions:** disclose sponsorship consistently, respect reduced motion, and provide a data-saver/offline placeholder rather than repeatedly fetching media. Sponsor cards now disclose sponsored recommendations and that media may be unavailable offline; data-saver-specific media suppression remains open.

### Weather and environment

#### Detailed Forecast — basic

Deployed Weather Detail and Hydration sidebar tabs; Dashboard Weather Window and Hydration widgets; Active Trip Alpine Conditions, Timeline, and Water Radar widgets; Weather and Hydration panels. Includes severe-weather, temperature, precipitation, hydration, freeze, lightning, and electrolyte notifications according to tier/settings.

**Suggestions:** show forecast age/source on every weather surface; cache the trip window; degrade to a clearly labeled last-known/demo state when offline; avoid blocking planning when weather is unavailable. The normal WeatherFullWidget exposes shared availability/freshness status (the legacy cfw-panel surface, TodayWeatherFullWidget, is retired — the topbar weather pill now opens the same Forecast Detail panel as the dashboard Forecast widget); full source attribution and trip-window caching remain open.

#### Pitch Guide — pro

Deployed Pitch Guide sidebar/panel, Active Trip Pitch Guide widget, campsite simulator, wind/cold guidance, surface scenarios, and camp-comfort notifications.

**Suggestions:** make sample-data versus live-weather inputs unmistakable; provide a manual wind/temperature input for offline field use.

### Sky and astronomy

#### Celestial Outlook — pro

Dashboard Celestial Outlook sidebar and Near Events widget; Active Trip Celestial panel; Near Events configuration panel; celestial event notifications.

**Suggestions:** cache the trip-window event data and show calculation date/location; provide a lightweight offline ephemeris summary.

#### Lunar Forecast — pro

Dashboard Lunar Forecast sidebar/widget and Lunar inspector panel with moon-phase and night-hike information.

**Suggestions:** preserve the next relevant phase offline and label timezone/location assumptions. Lunar Forecast now discloses that phase data is calculated locally and times use the device timezone; location-specific accuracy remains open.

#### Sky Map — pro

Dashboard Skytime sidebar and Skyline widget; Skytime inspector panel with night-sky timelines and stargazing guidance.

**Suggestions:** provide a static offline sky summary and reduce animation/data use under Data Saver.

### Places and navigation

#### IP Geolocation — basic

Location status/badge and Set Location inspector. Helps resolve a starting location and timezone.

**Suggestions:** show the source and precision of the location; keep manual coordinate entry fully usable when the API or network is unavailable. Set Location now shows source/precision guidance and explicitly preserves manual coordinate entry offline; provider-specific precision remains open.

#### Favourite Locations — pro

Dashboard/designing Favourites sidebar and Favourites inspector for saved places.

**Suggestions:** make saved locations available offline with explicit local/server sync state; validate coordinates and names at import boundaries. Favourites now labels local availability and pending sync changes; import-boundary validation and conflict handling remain open.

#### Discovery — pro

Dashboard Discovery sidebar and Inspiration widget; Discovery inspector and Inspiration configuration panel. Supports nearby places, landmarks, curated inspiration, and destination suggestions.

**Suggestions:** cache the user’s last results, show provider/source attribution, and offer a “use cached suggestions” path offline. Discovery now labels cached suggestions versus offline unavailability; provider attribution and an explicit cached-results action remain open.

#### In-App Map — pro

Dashboard Routes sidebar, deployed Route Map sidebar, Map Preview and Routes widgets, the Active Trip Trip Route card (route + waypoint check-in) and Elevation Profile widgets, MapPanel, SavedRoutesPanel, map overlays, route calculation, route cache, GPX/PDF export, and route notifications.

**Suggestions:** prioritize reliability and transparent lifecycle states; add offline route editing and a route-cache coverage map; ensure map controls remain usable at 320px and in landscape.

### Gear and packing

#### Gear Manager — pro

Dashboard Gear, Pack Optimizer, Gear Checklist, Gear Closet, and Gear Optimizer surfaces; deployed Gear Checklist; designing Gear Closet; Active Trip Gear Pack; Gear Closet and Gear Optimizer panels. Supports item taxonomy, weight classification, layering, suggestions, swaps, checklists, and pack analysis.

**Suggestions:** expose one shared “current kit” identifier across all surfaces; show offline mutation queue state beside edits; add import/export recovery guidance.

### Connectivity and settings

#### Network Control — pro

Network status/data badges and Network configuration panel. Supports unrestricted, WiFi-only, and Flight Mode/offline behavior, bandwidth tracking, cellular gating, and local network telemetry.

**Suggestions:** show which features are currently unavailable under each mode; add a per-feature data budget and a one-tap “prepare this trip offline” action.

#### Notifications — pro

Notification settings and notification feed panels, plus notification/status badge surfaces. Owns trip-day reminders, event reminders, achievement alerts, and related notification configuration.

**Suggestions:** group alerts by safety, planning, engagement, and marketing; provide a global quiet-hours setting and offline queued-delivery explanation. Notifications now explains that scheduled safety/planning alerts remain available offline and provides opt-in quiet-hours start/end controls; category grouping and actual delivery suppression remain open.

### History and journal

#### Trip & Search History — basic

Dashboard Trip History sidebar/widget and History/Trip History inspector panels for archived trips and recent coordinate searches.

**Suggestions:** make history searchable offline; show what has and has not synchronized; provide export/delete controls with clear retention semantics.

#### Trip Journal — pro

Active Trip Trip Journal widget for day-by-day notes, moods, and highlights.

**Suggestions:** make journal entry creation offline-first with queued sync, autosave indicators, attachment size limits, and recovery after a tab crash.

---

## 4. Offline readiness audit

### Existing strengths

- Network Control supports WiFi-only and Flight Mode/offline gates.
- Connection monitoring exposes online/offline/degraded state.
- Offline-aware fetch, cached RPC, service worker, tile cache, and mutation/outbox services exist.
- Saved route maps can warm and clear tile caches using real cache coverage checks.
- Gear mutations and other user changes can use the offline queue.
- GPX/PDF generation can operate locally once route data is present.
- Active Trip and planning surfaces have multiple local persistence paths.

### Completion status

The documented reliability batch is substantially implemented, but the handbook is **not fully closed out**. Preferences now exposes capability labels in both extension cards and detail panels, weather and Celestial expose freshness/availability status, the shared footer exposes pending and failed sync, and the outbox has focused quota/replay recovery coverage. Remaining gaps are deliberate follow-ups: browser/device verification, a canonical machine-readable capability matrix for every panel, quota-specific map-cache handling, sync conflicts, cold-start offline boot, and complete freshness/source metadata for all remote surfaces.

### Gaps to close

1. **Unified offline contract:** plugin metadata now supports canonical `offlineCapability` values (`offline-ready`, `cached-readonly`, `queued-edits`, `connection-required`, or `demo`), and Preferences consumes the value when present. Existing entries still need to be classified comprehensively.
2. **Freshness semantics:** weather shows an explicit availability/current-update status and uses provider timestamps when supplied; Celestial now shows cached update time when available and an unavailable fallback. Discovery and other remote-derived cards still need source, cache age, and demo-data distinction.
3. **Queue observability:** the shared footer now shows the pending-sync count, live queue changes, and failed queued items awaiting retry; conflict resolution and per-item error detail remain to be implemented. The outbox already has regression coverage for quota failures and failed replay.
4. **Cache preparation:** “Download map” now reports live tile progress, coverage percentage, bounded partial completion, and failure/retry states. Tile warming is bounded on every axis it can stall on — service-worker control, per-tile preload, and the overall download deadline — and reports a timeout with Retry rather than staying in-flight. Estimated size and quota-specific messaging remain open.
5. **Cold-start behavior:** the app should open a prepared trip offline without waiting for network-dependent boot work.
6. **Recovery tests:** outbox quota exhaustion and failed replay have focused coverage; browser restart, service-worker update, and partially cached-route recovery still need browser/device coverage.
7. **Sensitive local data:** review journal, location, crew, and route storage against the threat model; provide clear account/device reset behavior.

### Recommended offline capability labels

Use one consistent vocabulary:

- **Offline ready** — required data is cached and the surface is usable.
- **Cached read-only** — last-known data is available but edits need connectivity.
- **Queued offline edits** — changes are local and awaiting sync.
- **Needs connection** — no safe local fallback exists.
- **Demo/sample** — displayed data is not live and must never appear live.

---

## 5. Mobile and responsive audit

The intended targets include 320px/375px phones, 768px tablets, 1024px small laptops, and desktop widths. Current shell work includes a mobile bottom tab bar, safe-area handling, inspector slide-over behavior, reduced-motion support, and touch-target hardening, but visual QA and several edge cases remain important.

### Cross-app mobile requirements

- Keep core actions at least 44×44px.
- Avoid horizontal overflow at 320px and 375px.
- Support portrait and landscape.
- Respect safe-area insets.
- Preserve focus and back navigation when panels stack.
- Avoid hover-only controls; provide tap and keyboard alternatives.
- Ensure map controls do not cover route/waypoint content.
- Keep long translated labels readable without clipped buttons.
- Support reduced motion and low-bandwidth/data-saver states.

### Priority mobile gaps

1. Full visual pass at 320, 375, 768, and landscape widths.
2. Map gestures and controls with one hand and without accidental route-point placement.
3. Saved Routes action menu positioning near viewport edges and virtual keyboards.
4. Trip Designer sticky CTA and section expansion while the keyboard is open.
5. Active Trip card ordering and emergency actions on narrow screens.
6. Focus restoration after closing nested inspector panels.
7. Offline/retry banners that do not obscure field controls.

---

## 6. Suggested consistency program

### P0 — reliability and safety

- Add shared panel state components for loading, cached, offline, error, retry, and empty states.
- Add a map lifecycle state machine and browser tests for rapid mount/unmount/navigation. The shared boot helper now exposes lifecycle states and bounded retries; full browser transition coverage remains recommended.
- Add a central offline readiness/sync center. The shared footer is the current shipped entry point for pending-sync visibility; a dedicated per-feature center remains recommended.
- Verify all safety-critical warnings remain available or are explicitly marked unavailable.

### P1 — cross-surface coherence

- Generate a human-readable plugin/surface matrix from `plugin-surfaces.json5` during documentation/build checks; Preferences now consumes the canonical offline capability field where declared.
- Standardize titles, icons, status labels, timestamps, and CTA wording across Dashboard, Preferences, Trip Designer, and Active Trip.
- Make each plugin’s full panel, widgets, settings, and offline capability discoverable from one place.
- Add cross-surface contract tests for plugin disablement, tier locking, and stale data.

### P2 — polish and discovery

- Contextual suggestions already adapt to planning stage and support dismissal; the Trip Dialer now also explains why a suggestion is shown. Add snooze controls and richer per-rule explanations next.
- Add first-run tours for Dashboard, Trip Designer, Active Trip, map, gear, and offline preparation.
- Add export/import/recovery documentation inside relevant panels.

---

## 7. Validation checklist for future feature work

### Behavior

- Does the feature have one owner and one persistence contract?
- Does it work from its compact widget, full panel, and relevant main flow?
- What happens when the plugin is disabled, the user is Basic, data is stale, or the network is unavailable?

### Accessibility and mobile

- Can it be completed with keyboard and touch?
- Does every icon-only control have an accessible name?
- Are loading, empty, error, permission, offline, and retry states visible?
- Does it work at 320px, 375px, tablet, desktop, and landscape widths?

### Offline

- Is the data cached, queued, read-only, or connection-required?
- Is freshness visible?
- Can the user retry or recover without losing local work?

### Engineering

- Is the source file canonical and the generated output regenerated?
- Are English and Spanish strings present?
- Are user-controlled values escaped at output boundaries?
- Are focused tests and the relevant build/audit gates included?

---

## 8. Source references

- Plugin ownership: `fixtures/plugin-surfaces.json5`
- Shell and panel contracts: `src/shell/`, `src/panels/`
- Dashboard: `src/views/DashboardView.mjs`, `src/views/widgets/`
- Trip Designer: `src/views/TripDesignerView.html`, `js/views/trip-designer/`
- Active Trip: `src/views/ActiveTripView.mjs`, `src/views/active-trip/`
- Map: `src/components/mapLeaflet.js`, `src/panels/MapPanel.mjs`, `src/panels/SavedRoutesPanel.mjs`
- Offline/network: `js/offline-cache.mjs`, `js/offline-outbox.mjs`, `src/services/OfflineQueueService.mjs`, `src/panels/NetworkConfigPanel.mjs`
- Mobile: `docs/mobile-app-plan.md`, `docs/mobile-shell-audit.md`, `docs/browser-support-matrix.md`
- Security/architecture: `docs/architecture-security-legacy-audit-2026-08.md`
---

## 9. Detailed implementation guides

The following focused material was consolidated from the former standalone feature guides and remains the detailed reference for these subsystems. The handbook above is the canonical cross-app/product summary.

### 9.1 Gear Closet

Gear Closet spans the Dashboard gear widgets, the condensed inspector summary, and the full-screen `GearClosetPanel`. The full panel supports Card, Grid, and List views, category grouping, weight distribution, item detail subpanels, edit/clone/delete actions, tag healing, dual-unit formatting, CSV/LighterPack import, presets, and Base/Worn/Consumable classification. Gear mutations use the app data store and offline queue where available.

**Implementation references:** `src/panels/GearClosetPanel.mjs`, `src/views/widgets/GearPackWidget.mjs`, `src/views/widgets/GearOptimizerWidget.mjs`, `src/services/GearKit.mjs`, `server/rpc/gear-items.js`.

**Suggestions:** keep one canonical kit identifier across Closet, Optimizer, Dashboard, and Active Trip; show queued-sync/conflict state beside edits; test drag/drop and detail actions at narrow mobile widths. The current implementation already shares GearKit vocabulary; queue/conflict UI remains open.

### 9.2 Gear Optimizer

Gear Optimizer evaluates actual closet items across temperature bands, activities, clothing layers, sleep reuse, weather conditions, trip style, and weight targets. It offers Manual, Recommended, and Ultralight modes, coverage-gap indicators, recommendations, swap choices, and weight impact.

Its ⋯ overflow menu also opens the **shared Trip Dialed Recommendations digest** (the same modal as the Gear Closet's ⋯ menu) — a read-only summary of the closet: weight snapshot + backpack verdict, Clothing band × activity coverage, top gaps, and **duplicates / "things to sell"** candidates with a **Select in closet** action. See `docs/gear-duplicates-to-sell.md` for the flagging rules.

**Implementation references:** `src/panels/GearOptimizerPanel.mjs`, `src/services/GearKit.mjs`, `src/components/GearSwapDialog.mjs`, `src/panels/GearClosetPanel.mjs` (shared recommendations digest).

**Suggestions:** explain recommendation inputs and safety assumptions; make simulator state recoverable offline; avoid presenting a recommendation as a guarantee when weather or gear data is stale. The panel already shares simulator calculations with GearKit; an explicit input-summary panel and persisted simulator draft remain open.

### 9.3 Network Control

Network Control combines `WindowNetworkMonitorService`, `ConnectionMonitor`, the Network configuration panel, footer telemetry, and Network Stats. It supports unrestricted, WiFi-only, and Flight Mode/offline operation; local bandwidth categories; connection/latency status; data-saving behavior; and offline mutation/outbox integration.

**Implementation references:** `src/services/WindowNetworkMonitorService.mjs`, `src/services/ConnectionMonitor.mjs`, `src/panels/NetworkConfigPanel.mjs`, `src/components/NetworkStats.html`, `js/offline-cache.mjs`, `js/offline-outbox.mjs`.

**Suggestions:** centralize a per-feature capability matrix; expose pending queue and failed-sync details; show cache age and estimated download size before starting large offline preparation.

## 10. Documentation ownership

- **Product overview and cross-surface behavior:** this handbook.
- **Plugin ownership contract:** `fixtures/plugin-surfaces.json5`.
- **Detailed widget/panel specifications:** focused specifications such as `docs/trip-guide-widget-spec.md`.
- **Architecture/security/legacy policy:** architecture and threat-model documents.
- **Roadmaps and audits:** retain their separate status and do not treat proposed behavior as shipped behavior.

When a focused guide conflicts with this handbook or the source code, update the focused guide or mark its claim as historical/proposed; do not silently preserve contradictory “current” claims.

