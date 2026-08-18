# Active Trip Engineering Plan: Ultralight & On-Field PR Roadmap

**Target Area:** Active Trip Workspace (plugin-dynamic step machine — 3 to 5 visible steps), Right Inspector Companion Panels, and Focus/Secondary Grid Widgets  
**Associated Source Files (canonical seams):**
- `src/views/ActiveTripView.mjs` / `src/views/ActiveTripView.html` — orchestrator, step machine, hero/telemetry, step→slot maps, side-panel routing
- `src/views/widgets/WidgetRegistry.mjs` / `src/views/widgets/WidgetCatalogue.mjs` / `src/views/widgets/BaseWidget.mjs` — mount/profile/meta + full-variant resolution
- Canvas widgets: `ForecastWidget.mjs` (weather), `InsightsWidget.mjs`, `ScoreWidget.mjs`, `GearPackWidget.mjs` / `GearPackCore.mjs` / `GearPackRender.mjs` / `GearKit.mjs`, `HydrationWidget.mjs`, `TodayWidget.mjs`, `TimerWidget.mjs`, `MapWidget.mjs` / `ElevationProfileWidget.mjs`, `PitchWidget.mjs`, `JournalWidget.mjs`, `DebriefWidget.mjs`, `CelestialWidget.mjs`, `LunarPhaseWidget.mjs`, `MissionTipsWidget.mjs`, `TripHistoryWidget.mjs`
- Full/companion variants: `ActiveTripFullWidget.mjs`, `JournalFullWidget.mjs`, `SummaryFullWidget.mjs`, `WeatherFullWidget.mjs`, `ForecastFullWidget.mjs`, `HydrationFullWidget.mjs`, `GearWeightWidget.mjs` / `GearCategoryWidget.mjs` (AT side-panel companions)
- `proposal/active_trip_missing_widgets_mockup.html`

---

## 1. Executive Summary & Strategy

The Active Trip step machine is **plugin-dynamic**, not a fixed 5-step list: the roadmap steps map to
the canonical keys `weather → gear → start → trail → summary`, and the `gear` and `trail` steps are
inserted only when their plugins are enabled (Gear Manager / Trip Journal). The stepper, the rail
tabs, and the sidebar all share the same gating (user request), so the trip shows **3 to 5 visible
steps** depending on which plugins are on:

1. **Conditions (`weather`)** — always present.
2. **Gear Packing (`gear`)** — present only when the Gear Manager plugin is enabled; skipped otherwise (no step gap, pills renumber).
3. **Start Trip / Depart (`start`)** — always present; becomes the active step once weather (and gear, if on) complete.
4. **Journal (`trail`)** — present only when the Trip Journal plugin is enabled; this is the "log my trip" step (there is NO separate `journal` step key — the journal surface lives on `trail`).
5. **Summary & Debrief (`summary`)** — always present; completes the trip.

This roadmap details the specialized **Ultralight (UL) and On-Field execution features** across all 5 steps, answering key functional specifications:
- **Multi-Day 24h Visual Weather Timeline:** Seamless day-switching (Day 1 / Day 2 / Day 3) with SVG temperature gradient waves, Coldest Dawn dip, Midday Heat peak, **Recommended Departure (06:30 AM)** and **Camp Pitch Arrival (18:15 PM)** visual pins and active trekking bands.
- **Integrated Gear Pack & Ultralight Pack Metrics HUD:** Harmonized canvas checklist with activity chips, strategy control (`Manual`/`Recommended`/`⚡ Ultralight`), real-time consumables math (food calories/day $\to$ grams, canister sizing), dynamic water carry slider ($0.5\text{L} \to 4.0\text{L}$), luggage scale delta check, and synchronized Right Inspector companion (Base weight hero + weight/category breakdown cards — the progress bar and confirm CTA live in the canvas card, per user request).
- **On-Trail Water Waypoint Radar:** Automated OSM/GPX extraction + pre-trip route editing + on-trail quick add.
- **Interactive Waypoint Check-In:** Live trail pace tracking and auto-advancing milestone sequence.
- **Rapid Dead-Weight Tagger:** Categorized extension of the packed gear checklist with real-time dead-weight penalty calculations.

> **Exclusions per user direction:**
> - ❌ Voice memos / audio recording
> - ❌ Photo uploading / media attachments
> - ❌ Crew weight sharing / multi-user weight split

---

## 1.5 Current Implementation Status (verified against `src/`)

| Roadmap item | Status | Notes |
|---|---|---|
| **PR-AT.1** Mountain elevation profile + multi-day 24h timeline, depart/camp pins, rain/gust bars | ❌ Not started | `ElevationProfileWidget` is a basic route profile only (no lapse-rate/altitude engine); no 24h timeline or pins exist today (`ForecastWidget` is the per-day card; `WeatherFullWidget` the full panel). Live data requires the OpenWeather key — see demo-badge strategy below. |
| **PR-AT.2** Checklist + UL metrics HUD + companion | 🟡 Partial | Canvas checklist, `Manual/Recommended/⚡ Ultralight` strategy (GearKit), MUST/AUTO triggers, categorized items, weight pills, and the side companions are **implemented**. Remaining: consumables math (kcal→g, canister sizing), water-carry slider, luggage-scale check. Note: per user request the progress bar + confirm CTA live **in the canvas card** — the AT side gear panel carries only the weight + category breakdown cards (§B4 corrected below). |
| **PR-AT.3** Water waypoint radar, arrival check-in, AMOLED mode | ❌ Not started | Route waypoints exist read-only in the Route pane (`ActiveTripFullWidget`); no OSM water scan, no add-point modal, no check-in, no AMOLED toggle. |
| **PR-AT.4** Categorized dead-weight tagger | ❌ Not started | Only a journal "dead weight lessons" textarea exists (`JournalWidget`). No 3-state toggles / penalty math. Must gate on the Trip Journal plugin. |
| **PR-AT.5** UL shakedown debrief + LighterPack export | ❌ Not started | No shakedown report, no trail-efficiency ratio, no exporter (the only LighterPack reference is the CSV **import** dialog). |

---

## 2. Detailed Feature & Architecture Answers

### A. Multi-Day 24h Temperature Curve, Rain & Gust Timeline
* **Multi-Day Date Switcher:**
  * Top tab-bar selector allowing switching between `Day 1 (Fri, Aug 21)`, `Day 2 (Sat, Aug 22)`, and `Day 3 (Sun, Aug 23)`.
  * Instantly updates the temperature wave, rain bars, gust velocities, and daylight windows for each specific itinerary day.
* **Recommended Departure & Camp Arrival Markers:**
  * 🚀 **Recommended Depart Pin:** e.g., `06:30 AM` (calibrated to start hiking in cool dawn air before midday heat/thunderstorm risk).
  * ⛺ **Recommended Camp Pitch Pin:** e.g., `18:15 PM` (calibrated to arrive at camp 1.5 hours before sunset and ahead of evening katabatic winds).
  * **Active Trekking Band:** Translucent glowing vertical zone spanning between Depart and Camp time on the 24h track.
* **Coldest & Hottest Extremes:**
  * 🥶 **Coldest Dawn Dip:** e.g., `-1.8°C @ 05:30 AM` (freezing/frost warning).
  * ☀️ **Midday Heat Peak:** e.g., `21.4°C @ 14:00 PM` (UV index & hydration consumption warning).
* **Glanceable, Low-Text Design:**
  * Replaces long text blocks with 4 glanceable HUD metric capsules + smooth SVG gradient temperature curve with live hover scrubbing telemetry.

### B. Integrated Gear Pack & Ultralight Pack Metrics HUD (Step 2)
The Gear Pack workflow links the **Main Canvas Gear Checklist** with the **Ultralight Pack Metrics HUD** and the **Right Inspector Companion**:

1. **Main Canvas Header & Strategy Controller:**
   * Activity & Route Tint: `Alpine Trek Profile · High Sierra Route (3 Days)`
   * 3-Way Strategy Segment: `[Manual]` | `[Recommended]` | `[⚡ Ultralight]` (auto-swaps heavy closet items for sub-5kg BPW alternatives).
2. **Ultralight Pack Metrics HUD (Top of Card):**
   * **4 Glanceable Weight Pills:** `Dry BPW (4.35 kg)`, `Food & Fuel (1.85 kg)`, `Water Carry (1.50 kg)`, and `Starting TPW (7.70 kg)`.
   * **Consumables Math:** $3,000\text{ kcal/day} \to 680\text{g/day} \times 3\text{ days} = 2.04\text{kg}$ food + $100\text{g}$ isopro canister for 2 hot meals/day.
   * **Dynamic Water Carry Slider:** Range $0.5\text{L} \to 4.0\text{L}$ adjusting live Total Pack Weight without altering Base Pack Weight.
   * **Pre-Trail Luggage Scale Check:** Real hanging scale weigh-in with $-\Delta$ confirmation (e.g. $7.65\text{kg} \to -50\text{g} \Delta \checkmark$).
3. **Categorized Gear Checklist:**
   * Categories: *Shelter & Sleep*, *Clothing & Thermal Layers*, *Kitchen & Hydration*, *Electronics & Navigation*, *First Aid & Essentials*.
   * Item metadata: Item weights, `[MUST]` weather requirements, `[AUTO]` layer triggers, and `[Worn]` exclusions.
4. **Right Inspector Companion (implemented shape — deltas flagged):**
   * **Base Pack Weight Hero:** Displays `4.35 kg` with a prominent `DIALED ✓ < 4.5kg UL` badge — implemented via `GearWeightWidget` in the AT side gear panel.
   * **Weight Breakdown Sub-Bars:** Base Pack (56%), Consumables (24%), Water Carry (20%) — implemented via `GearWeightWidget`.
   * **Category breakdown cards** (per-category packed/total + weight) — implemented via `GearCategoryWidget`.
   * ⚠️ **DELTA vs. this plan:** the **Pack Checklist Progress bar and the `✅ CONFIRM GEAR PACK` CTA were moved INTO the canvas card** (user request) — the AT side gear panel mounts only the weight + category companions (`atMountGearSideWidgets`). Do not re-add a progress bar or CTA to the inspector.
   * The confirm-state machine persists into the `start` step (and shows the read-only summary card from `start` onward, mini-collapsed in the secondary grid).

### C. On-Trail Water Waypoint Radar (Data Ingestion & Management)
* **1. Automated GPX / OpenStreetMap (OSM) Scan:** Queries OSM Overpass for water POIs within a $500\text{m}$ corridor along the trail (`natural=spring`, `waterway=stream`, `amenity=drinking_water`, `water=lake`).
* **2. Pre-Trip Route Editor:** Review, assign flow reliability (*Reliable*, *Seasonal*, *Dry*), and required carry volume in Trip Designer.
* **3. On-Trail "＋ Add Water Point" & Rescan Tool:** Direct field modal for logging new water sources on the fly.

### D. Interactive Waypoint Arrival Check-In
* Tracks current milestone in sequence (e.g. `Mile 4.2: Crystal Spring` $\to$ `Mile 9.8: Shadow Creek Pass`).
* Single tap on **"📍 Mark Arrived"**:
  1. Stamps actual arrival time.
  2. Calculates pace variance against itinerary (e.g. `+12 min ahead of schedule`).
  3. Auto-advances the tracker to the next milestone with updated remaining distance and ETA.

### E. Rapid Dead-Weight Tagger Architecture
* **Direct Step 2 Inheritance:** Populates directly from items marked **Packed** in Step 2 (`lastApiResult.totalList` + `td_gear_checklist`).
* **Categorized Layout:** Grouped by category (*Shelter & Sleep*, *Clothing & Layers*, *Kitchen & Tools*, *Safety & First Aid*).
* **3-State Rapid Toggles:**
  1. `[✓ Used]` (Green): Actively used.
  2. `[✕ Dead Weight]` (Red): Carried but unused. Penalized in dead-weight audit.
  3. `[🛡️ Safety Gear]` (Blue): Emergency insurance gear (First Aid, PLB) — zero penalty.
* **Formulas:**
  $$\text{Dead Weight Total} = \sum \text{Weight of items marked [Dead Weight]}$$
  $$\text{True Utilized Base Weight} = \text{Base Pack Weight} - \text{Dead Weight}$$
* Exports directly into the Step 5 Shakedown Debrief.

---

## 3. PR Roadmap

```
┌────────────────────────────────────────────────────────────────────────┐
│                        PR ROADMAP ARCHITECTURE                        │
├────────────────────────────────────────────────────────────────────────┤
│ PR-AT.1: Multi-Day 24h Temp Wave, Rain/Gusts & Depart/Camp Markers     │
│ PR-AT.2: Gear Pack Checklist, UL Pack Metrics HUD & Right Inspector    │
│ PR-AT.3: Water Waypoint Radar, Interactive Check-In & AMOLED Mode      │
│ PR-AT.4: Categorized Rapid Dead-Weight Tagger & Safety Gear Exception  │
│ PR-AT.5: UL Shakedown Debrief Report, Trail Efficiency & LighterPack   │
└────────────────────────────────────────────────────────────────────────┘
```

**Sequencing note (status per §1.5):** PR-AT.2 is the only partially-built slice — land its remaining
consumables math, water-carry slider, and luggage-scale check first, since they are the shared
foundation for PR-AT.4 (dead-weight tallying) and PR-AT.5 (shakedown report). PR-AT.1 depends on
the Weather plugin key state; PR-AT.4 on the Trip Journal plugin. Every PR ships with: regression
tests (including plugin on/off + missing-key cases), a11y checks (keyboard, focus, reduced motion),
ES/Spanish strings, and no new `window.*` globals — route through the existing slot/registry seams
(WidgetRegistry, WidgetCatalogue, the `AT_STEP_*` slot maps, and GearKit for any weight/strategy
vocabulary).



---

### PR-AT.1: Step 1 (Conditions) — Mountain Elevation Profile & Multi-Day 24h Timeline
* **Dual-View Toggleable Alpine Widget (`AlpineConditionsWidget.mjs`):** Standalone widget belonging to the `weather` plugin, fully compliant with `BaseWidget` chrome (`window.BaseWidget.header` + `.container`), ARIA `role="region"`, `labelledBy="alpine-conditions-title"`, collapsed mini-preview state (`[data-widget-state="mini"]`). Defaults to compact **Dual Telemetry Cards** (Trailhead Base $1,420\text{m}$ vs. Target Summit $3,240\text{m}$). A single tap on `[🏔️ Show Mountain Profile]` smoothly toggles/replaces the view with the expanded **Mountain Elevation Profile & Isotherm Boundary**, and toggling again collapses back to the compact telemetry cards.
* **Mountain Elevation Profile SVG:** Interactive ascent visual (Trailhead $1,420\text{m} \to$ High Pass $3,240\text{m}$), $0^\circ\text{C}$ freezing isotherm line ($2,850\text{m}$), un-stretched HTML point pins, and dynamic waypoint marker tracking.
* **Interactive Alpine Altitude Engine:** Altitude scrubber slider ($1,420\text{m} \to 4,421\text{m}$) and quick target chips (`Valley`, `Mid-Camp`, `High Pass`, `Whitney`) dynamically calculating Environmental Lapse Rate ($-6.5^\circ\text{C}/1,000\text{m}$), real-time Apparent Wind Chill, Barometric Pressure ($hPa$), and Effective $\text{O}_2$ saturation.
* **Dual High-Contrast Telemetry Cards:** Trailhead Valley Station vs. Target Summit Pass with severe drop chips and hypothermia/gust warnings.
* **Multi-Day 24h Visual Weather Timeline (`WeatherTimelineWidget.mjs`):** Standalone widget belonging to the `weather` plugin, fully compliant with `BaseWidget` chrome (`window.BaseWidget.header` + `.container`), ARIA `role="region"`, `labelledBy="weather-timeline-title"`, collapsed mini-preview state (`[data-widget-state="mini"]`), multi-day selector (`Day 1`, `Day 2`, `Day 3`), smooth SVG temperature gradient wave with un-stretched callout pins, 🚀 **Recommended Depart** and ⛺ **Recommended Camp Pitch** timeline pins, active trekking band, and hourly rain/gust hover telemetry.
* **Gating & data strategy:** live hourly data requires the OpenWeather key. When the key is missing (or the Weather plugin is off — which hides the step entirely), reuse the established `plugin-demo-badge` strategy + demo-data fallback (`PluginKeyAvailability.computeStatus('weather')` — see the AT hero `wx-main` badge) so the timeline stays usable in degraded mode.
* **Acceptance:** day switcher updates all series; depart/camp pins + altitude scrubber are keyboard-accessible and respect `prefers-reduced-motion`; no user/route input interpolated into the SVG without escaping (AGENTS.md §3.6); ES/Spanish strings for all new labels.

### PR-AT.2: Step 2 (Gear Pack) — Checklist, UL Pack Metrics HUD, Utilization Tagger & Shakedown Debrief
* **Integrated Canvas Gear Card (Interactive Checklist & Tri-Mode Workspace):**
  1. **Packing Checklist Mode:**
     * **Collapsible Weather Briefing Banner:** Explains live weather condition triggers (e.g. night lows triggering MUST insulation, ridge gusts triggering wind shells, precipitation rules).
     * **Auto-Pack Mode & Strategy Selector:** `Manual` / `Recommended` / `⚡ Auto-Pack Ultralight` strategy control plus one-tap *"⚡ Auto-Pack Mandatory Gear"* action.
     * **Quick-Add Search Component (`.gp-quick-add-bar`):** Search closet items with real-time autocomplete, category context filter pill (`[⛺ Shelter ✕]`), and direct custom item placeholder creation without leaving the view.
     * **Category Filter Tabs:** Fast category filtering (`All Categories`, `⛺ Shelter`, `👕 Clothing`, `🍳 Kitchen`, `🛡️ Safety`).
     * **Categorized Gear Items:** Owned and ghost-packed items with MUST/AUTO badges, weight tags, and checklist pack state.
     * **Action & Progress Bar:** Live checklist progress bar (7/7 Packed · 100%) and `✅ CONFIRM GEAR PACK (7.70 KG)` confirmation CTA.
  2. **Rapid Dead-Weight / Gear Utilization Tagger Mode:** Adapts the exact same Gear Pack widget directly into a fast post-trail/on-trail utilization tagger without creating a redundant widget! Replaces the checkmark with a 3-way segmented toggle per item: `[✓ Used]`, `[⚠️ Dead Weight]`, and `[🛡️ Safety Only]` (exempted from dead-weight penalties). Top HUD transforms into live Dead-Weight telemetry: Dry BPW, Dead Weight ($g$ and $\%$ of BPW), Safety Gear reserve, and Potential Next Trip BPW.
  3. **Post-Trip Ultralight Shakedown Report Mode:** Built directly into the Gear Pack widget! Telemetry hero cards with unused dead weight carried ($g$ and $\%$ of BPW), potential next BPW, trail efficiency ratio (moving vs. stopped time), top 3 recommended gear drops/swaps based on actual conditions, and one-click Reddit `r/Ultralight` / LighterPack markdown export.
* **Synchronized Right Inspector Companion (Telemetry, Consumables & Auxiliary Tools):**
  * **Base Pack Weight Hero:** Base Pack Weight `4.35 kg` (`DIALED ✓ < 4.5kg UL` badge) + sub-weight breakdown bars (Base Dry / Consumables / Water Carry).
  * **🍱 Consumables Math & Nutrition Info Card:** Daily food ration calculation ($3,000\text{ kcal} / 680\text{g/day} \to 3\text{ Days} = 2.04\text{kg}$), fuel canister sizing ($2\text{ hot meals/day} \to 100\text{g isopro}$), and dynamic water carry slider ($0.5\text{L} \to 4.0\text{L}$).
  * **⚙️ Gear Weight Optimizer Widget Card:** Surfaces closet alternative recommendations ($-\Delta g$) with one-click review matrix without cluttering the canvas packing list.
  * **⚖️ Pre-Trail Luggage Scale Check Card:** Physical verification tool to cross-check real-world hanging scale measurements against calculated digital TPW and record weight delta ($\Delta g$).

### PR-AT.3: Step 3 (Start Trip) — Water Radar, Check-In & AMOLED Mode
* **On-Trail Water Waypoint Radar (`WaterRadarWidget.mjs`):** Standalone widget belonging to the `hydration` plugin, fully compliant with `BaseWidget` chrome (`window.BaseWidget.header` + `.container`), ARIA `role="region"`, `labelledBy="water-radar-title"`, collapsed mini-preview state (`[data-widget-state="mini"]`). Displays verified stream/spring flow rates, distance to next source, target carry recommendation, and interactive flow reporting.
* **Interactive Waypoint Fast Check-In (`WaypointCheckInWidget.mjs`):** Standalone widget belonging to the `map` plugin, fully compliant with `BaseWidget` chrome, ARIA `role="region"`, `labelledBy="waypoint-checkin-title"`, collapsed mini-preview state. Route waypoint timeline checklist with single-tap "CHECK IN NOW" button recording timestamps, calculating live pace delta vs. planned ETA, and auto-advancing to the next target.
* **AMOLED High-Contrast / Low-Power Mode:** Pure black low-power theme toggle for on-trail battery preservation and direct sunlight readability.

### PR-AT.4: Step 4 (Journal) — Field Journal Notes & Gear Utilization Linkage
* Milestone-linked text note logging, trail highlights, and condition remarks.
* Direct bidirectional sync with Gear Pack's Utilization Tagger state (reads and persists tagger status into `td_active_trip_journal` day-state shape).
* **Gating:** this surface lives on the `trail` (Journal) step — gate the whole step + sidebar/rail entry on the Trip Journal plugin (`atIsPluginEnabled('journal')`), same as the existing stepper/sidebar sync. Persist per-day via the existing `td_active_trip_journal` day-state shape with a migration test for old/malformed values (AGENTS.md §4.3).

### PR-AT.5: Step 5 (Summary) — UL Shakedown Debrief & LighterPack Export
* Post-trip UL Shakedown report: Total dead weight carried, potential next BPW, and top 3 recommended items to drop/swap.
* Trail efficiency ratio: Moving time vs. Stopped rest time.
* One-click LighterPack / Reddit `r/Ultralight` markdown exporter.
