# Trip Guide & Mission Navigator — Specification & Behavior

**Document Status:** Approved Design Specification (updated 2026-08-23)
**Mockup Reference:** [`proposal/trip_guide_companion_mockup.html`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/proposal/trip_guide_companion_mockup.html)
**Target Files:**
- Focus Widget: `src/views/widgets/TripPrepWidget.mjs` (adaptive 1-Slot Compact & 2-Slot Wide variants)
- Inspector Panel: `src/views/widgets/TripPrepFullWidget.mjs` (right-inspector Full variant)
- Rule Engine: co-located inside the widget modules (see §9 — window-attached modules by contract, rule matrix lives inline)
- Metadata & Catalogue: `src/widgets/widget-catalogue.mjs`, `src/views/widgets/WidgetCatalogue.mjs`

---

## 1. Executive Summary & Purpose

The **Trip Guide & Mission Navigator** (the Active-Trip **Trip Preparation & Readiness** widget) is an adaptive focus widget supporting both **1-Slot Compact** and **2-Slot Wide** grid formats. It anchors the **🎯 Focus / Everything Else** grid of the Active Trip workspace.

### Key Capabilities & Philosophy:
1. **Deduplicated from Hero:** Omits static trip labels and coordinates that already exist in the Active Trip Hero, dedicating 100% of space to actionable guidance and readiness status.
2. **Proactive Intelligence (1-Tap Interactive Actions):** Automatically evaluates live trip data (weather timeline, unified hazards, pack checklist, campsite wind, solar sunset countdown) and serves 1-tap optimization action pills.
3. **Deterministic Priority Ordering:** High-severity hazards and timeline-blocking errors always render before informational checklist or environmental recommendations.
4. **Interactive Recommendations & Confirmation:** When the system recommends an optimized start time or gear adjustments (e.g. shifting start to avoid incoming rain, setting start time to now when past), actions can be applied in 1-tap with feedback toasts or verified via comparison flows.
5. **Unified Hazards & Weather Timeline Integration:** Consumes real-time signals from the Unified Environmental Hazard System (freezing warnings, heatwaves, precipitation shifts, storm winds) and the Weather Timeline widget.
6. **Next-Step Guidance ("What's Next?"):** Directs users seamlessly to the next critical milestone: "Ready to depart? View in Launch Briefing →", weather confirmation, or on-trail debriefs.
7. **User Discard Autonomy:** Every recommendation includes an inline **`[✕ Dismiss]`** button. Dismissed suggestions can be reviewed or restored from the Inspector.
8. **Strict Plugin & Data Awareness:** Fails closed if a plugin is disabled (`weather`, `pitch`, `gearManager`, `map`, `journal`, `crew`, `insights`), preventing ghost suggestions. Suggestions are strictly data-gated against live services (`__tdWeatherService`/`WeatherInteractor`, `td_gear_checklist`). No fabricated facts are ever rendered.

---

## 2. Layout Specifications: 1-Slot vs 2-Slot Modes

The widget adapts to the **actual grid slot width** (measured at mount; no persisted preference):

- Width ≥ 380px → 2-Slot Wide (`.tp-span-2`): body splits into two columns — **suggestion feed (1.25fr)** + **tracker/telemetry (1fr)**; the footer shows the full tool group.
- Width < 380px → 1-Slot Compact (`.tp-span-1`): body stacks vertically; only the **highest-priority** applicable suggestion renders; the tracker collapses under the feed.

### Mode B: 2-Slot Wide Widget (`.tp-span-2`)

```text
+-----------------------------------------------------------------------------------------------+
| 🚀 Trip Preparation & Readiness                   [ 80% Ready ]          [ 🎛️ Inspector ]     |
+-------------------------------------------------------------------+---------------------------+
| 💡 PROACTIVE ADVISOR & HAZARDS FEED                               | 🛡️ VERIFICATION RADAR      |
| ┌───────────────────────────────────────────────────────────────┐ | [=== Progress 80% ======] |
| │ 🌤️ Rain expected at 08:30 (75%). Shift to 06:45 AM to avoid.   │ |                           |
| │    [ ⚡ Shift to 06:45 ]  [ ✕ Dismiss ]                       │ | ⏰ 06:45 AM               |
| ├───────────────────────────────────────────────────────────────┤ | 🎒 18/21 pkd (4.8 kg)     |
| │ ❄️ Freezing conditions (–2°C). Pack thermal insulation.        │ | 🌤️ Clear (0% Rain)       |
| │    [ 🎒 Check Gear ]  [ ✕ Dismiss ]                           │ | ⚠️ 1 Hazard Active        |
| ├───────────────────────────────────────────────────────────────┤ |                           |
| │ 🎒 3 items remaining in checklist (Shelter, Filter, Layer).   │ |                           |
| │    [ ⚡ Pack All (3) ]  [ ✕ Dismiss ]                         │ |                           |
| └───────────────────────────────────────────────────────────────┘ |                           |
+-------------------------------------------------------------------+---------------------------+
| [ 🎒 Gear Pack ]  [ 🌤️ Forecast ]  [ 🏕️ Pitch Guide ]   Ready to depart? View in Launch Briefing → |
+-----------------------------------------------------------------------------------------------+
```

---

## 3. The 4-State Lifecycle (bound to real trip state)

| State | Derivation | Widget Title | Status Badge |
| :--- | :--- | :--- | :--- |
| `idle` | no `td_shell_designer_draft` | `Trip Preparation & Readiness` | `Idle` |
| `prep` | draft exists + `atDeriveTripState() === 'pre-deploy'` | `Trip Preparation & Readiness` | `N% Ready` (warning/success) |
| `active` | draft + `atDeriveTripState() === 'active'` (or legacy `isMissionLocked` / `mission_deployed_at`) | `Trail Companion · Day N Live` | `🟢 On Trail · HH:MM` (pulse cyan) |
| `wrap` | draft + `atDeriveTripState() === 'complete'` (or `isMissionCompleted` / `mission_completed_at`) | `Trip Debrief & Wrap-Up` | `Completed` (emerald) |

The widget prefers the canonical `window.atDeriveTripState()` seam and falls back to legacy `window.isMissionLocked` / `window.isMissionCompleted` flags when running in isolation.

**Live Ticker Lifecycle:**
During `prep` and `active` phases, a background ticker interval (30s) automatically evaluates elapsed time, detecting in real-time if the planned departure time has passed and updating the readiness score and recommendations dynamically.

---

## 4. Plugin-by-Plugin Suggestion & Unified Hazard Engine

The engine is strictly **plugin-gated AND data-gated**. If a plugin is disabled or its backing service is unavailable, its rules remain completely silent — no ghost suggestions or fabricated facts are ever produced.

### 4.1 Suggestion Priority & Deterministic Ordering Matrix

When multiple triggers fire simultaneously, suggestions sort deterministically by severity tier:

| Tier | Rule ID | Priority | Plugin | Trigger | Severity / Style | Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Blocking / Safety)** | `start_time_passed` | 100 | `core` | Planned start < `Date.now()` | Critical Amber (`.tp-sug-warn`) | `[⚡ Set to Now]` / `[🗓️ Edit Date]` |
| **Tier 1 (Blocking / Safety)** | `score_hazard` | 95 | `insights` | Readiness score < 60% | Critical Amber (`.tp-sug-warn`) | `[🔄 Adjust Trip]` |
| **Tier 2 (Exposure / Weather)** | `freezing_hazard` | 90 | `weather` | Forecast temp ≤ 0°C | Warning Blue (`.tp-sug-warn`) | `[🎒 Check Gear]` |
| **Tier 2 (Exposure / Weather)** | `weather_shift` | 90 | `weather` | Rain probability > 30% at start | Warning Cyan (`.tp-sug-warn`) | `[⚡ Shift to HH:MM]` |
| **Tier 2 (Exposure / Weather)** | `heat_hazard` | 85 | `weather` | Peak temp forecast ≥ 30°C | Warning Amber (`.tp-sug-warn`) | `[💧 Hydration]` |
| **Tier 2 (Exposure / Active)** | `sunset_pitch` | 85 | `weather`+`pitch` | Remaining daylight ≤ 75 min | Twilight Amber (`.tp-sug-warn`) | `[🏕️ Camp Pitch]` |
| **Tier 3 (Logistics / Checklist)**| `gear_pack` | 80 | `gearManager` | Unpacked items (`packed < total`) | Info Cyan (`.tp-sug-box`) | `[⚡ Pack All (N)]` |
| **Tier 3 (Logistics / Crew)** | `crew_sos` | 75 | `crew` | Solo trip without satellite SOS | Info Amber (`.tp-sug-warn`) | `[📡 Configure SOS]` |
| **Tier 3 (Logistics / Prep)** | `pre_trip_check` | 70 | `core` | Pre-flight permits & offline maps | Info Indigo (`.tp-sug-box`) | `[📝 My Notes]` |
| **Tier 3 (Logistics / Pitch)** | `camp_pitch` | 60 | `pitch` | Campsite forecast wind > 20 km/h | Advisory Cyan (`.tp-sug-succ`)| `[🏕️ Check Pitch]` |
| **Tier 4 (Contextual / Route)** | `water_refill` | 50 | `map` | Water POI waypoint ≤ 2.0 km | Info Blue (`.tp-sug-box`) | `[📍 View Map]` |
| **Tier 4 (Contextual / Sky)** | `celestial_event` | 40 | `celestial` | New Moon or Full Moon tonight | Sky Violet (`.tp-sug-succ`) | `[🔭 Sky Outlook]` |
| **Tier 4 (Contextual / Wrap)** | `dead_weight` | 30 | `gearManager` | Post-trip gear audit debrief | Debrief Purple (`.tp-sug-succ`) | `[⚖️ Review Gear]` |

---

### 4.2 Core & Environmental Rules Breakdown

#### Plugin: `core` (Built-in Trip Lifecycle & Schedule Engine)
- **Rule `start_time_passed` (Overdue Departure):**
  - **Phase:** `prep`
  - **Trigger:** Planned `startDate` timestamp < current time (`Date.now()`).
  - **Readiness Impact:** Route & Timing pillar is marked incomplete (`done: false`), preventing 100% readiness and switching the status pill to `warning`.
  - **Visual:** Warning amber banner (`.tp-sug-warn`, ⏰ icon).
  - **User Options & Actions:**
    - `[⚡ Set to Now]`: Updates `startDate` & `startTime` in `td_shell_designer_draft` to the current local timestamp + 5 minutes, updates the Hero badge, and recalculates readiness.
    - `[🗓️ Edit Date]`: Routes directly to the Trip Designer (mirroring `#at-btn-back-designer` with `window.__tdEditActivePending = true`).
    - `[✕ Dismiss]`: Silences the warning for the active draft.

- **Rule `pre_trip_check` (Permits & Offline Maps):**
  - **Phase:** `prep`
  - **Trigger:** Trip is loaded and unconfirmed; checklist items or permits require verification.
  - **Visual:** Indigo advice banner (`.tp-sug-info`, 📋 icon).
  - **User Options & Actions:**
    - `[📝 Open Notes]`: Opens the Notes / Documentation panel to review downloaded offline maps, trail permits, and ID requirements.
    - `[✕ Dismiss]`: Silences the recommendation.

#### Plugin: `weather` (Weather Timeline & Atmospheric Hazards)
- **Rule `weather_shift` (Rain Departure Window Optimization):**
  - **Phase:** `prep`
  - **Trigger:** Rain probability > 30% at the scheduled start hour (derived from live Weather Timeline).
  - **Visual:** Cyan weather banner (`.tp-sug-info`, 🌤️ icon).
  - **User Options & Actions:**
    - `[⚡ Shift to HH:MM]`: In 1-tap, adjusts `draft.startTime` to the earliest preceding/following clear hour with a confirmation toast.
    - `[✕ Dismiss]`: Retains original start time.

- **Rule `freezing_hazard` (Sub-Zero Cold Weather Warning):**
  - **Phase:** `prep`
  - **Trigger:** Temperature ≤ 0°C at trailhead or high elevation points.
  - **Visual:** Blue ice hazard banner (`.tp-sug-warn`, ❄️ icon).
  - **User Options & Actions:**
    - `[🎒 Check Gear]`: Opens Gear Manager focused on thermal layers, sleeping pad R-value, and freezing-safe water filtration.
    - `[✕ Dismiss]`: Acknowledges the cold warning.

- **Rule `heat_hazard` (Extreme Heat & Dehydration Risk):**
  - **Phase:** `prep`
  - **Trigger:** Peak temperature forecast ≥ 30°C.
  - **Visual:** Amber thermal banner (`.tp-sug-warn`, ☀️ icon).
  - **User Options & Actions:**
    - `[💧 Hydration]`: Opens Hydration Tracker with heat-adjusted electrolyte and fluid volume guidelines.
    - `[✕ Dismiss]`: Acknowledges the heat warning.

- **Rule `sunset_pitch` (Daylight & Sunset Countdown):**
  - **Phase:** `active`
  - **Trigger:** Sunset is within ≤ 75 minutes according to solar calculations.
  - **Visual:** Amber twilight warning banner (`.tp-sug-warn`, 🌅 icon).
  - **User Options & Actions:**
    - `[🏕️ Camp Pitch]`: Opens Pitch Guide panel to begin campsite selection before dark.
    - `[✕ Dismiss]`: Acknowledges remaining daylight.

#### Plugin: `gearManager` (Checklist & Weight Optimization)
- **Rule `gear_pack` (Unpacked Gear Checklist):**
  - **Phase:** `prep`
  - **Trigger:** `td_gear_checklist` contains unpacked items (`packed < total`).
  - **Visual:** Cyan packing banner (`.tp-sug-info`, 🎒 icon).
  - **User Options & Actions:**
    - `[⚡ Pack All (N)]`: Marks all checklist items as packed in `td_gear_checklist` and instantly recalculates the readiness radar to 100%.
    - `[🎒 Open Gear]`: Deep-links to Gear Manager for granular item-by-item checklist packing.
    - `[✕ Dismiss]`: Acknowledges remaining packing tasks.

- **Rule `dead_weight` (Post-Trip Gear Audit):**
  - **Phase:** `wrap`
  - **Trigger:** Trip is completed; checklist logged items that were never used on trail.
  - **Visual:** Purple analysis banner (`.tp-sug-info`, ⚖️ icon).
  - **User Options & Actions:**
    - `[⚖️ Review Gear]`: Opens Gear Debrief panel to trim base weight for future trips.
    - `[✕ Dismiss]`: Dismisses audit.

#### Plugin: `pitch` (Campsite Wind & Shelter Model)
- **Rule `camp_pitch` (Campsite Wind Deflection & Storm Exposure):**
  - **Phase:** `prep`
  - **Trigger:** Campsite forecast wind > 20 km/h or exposed ridge location.
  - **Visual:** Amber shelter advisory banner (`.tp-sug-warn`, 🏕️ icon).
  - **User Options & Actions:**
    - `[🏕️ Check Pitch]`: Opens Pitch Guide with optimal windward/leeward tent orientation and stake recommendation.
    - `[✕ Dismiss]`: Acknowledges shelter conditions.

#### Plugin: `celestial` (Lunar Phases & Night Sky Outlook)
- **Rule `celestial_event` (Stargazing / Moonlight Navigation):**
  - **Phase:** `prep`
  - **Trigger:** New Moon (optimal dark sky astrophotography/stargazing) or Full Moon (natural moonlight night trail navigation).
  - **Visual:** Violet lunar banner (`.tp-sug-info`, 🌌 icon).
  - **User Options & Actions:**
    - `[🔭 View Sky]`: Opens Celestial & Lunar Outlook inspector panel for illumination percentage and moonrise timings.
    - `[✕ Dismiss]`: Dismisses sky advisory.

#### Plugin: `insights` (Unified Hazard & Risk Radar)
- **Rule `score_hazard` (Elevated Risk / Low Readiness Score):**
  - **Phase:** `prep`
  - **Trigger:** Overall calculated readiness score < 60% with active environmental or packing hazards.
  - **Visual:** Red/amber risk banner (`.tp-sug-warn`, ⚠️ icon).
  - **User Options & Actions:**
    - `[💡 Review Risks]`: Opens Insights / Risk Radar to audit contributing hazard factors.
    - `[✕ Dismiss]`: Acknowledges risk score.

#### Plugin: `map` (Trail Waypoints & On-Trail Navigation)
- **Rule `water_refill` (Water Source Approach):**
  - **Phase:** `active`
  - **Trigger:** Distance to next verified water waypoint ≤ 2.0 km.
  - **Visual:** Blue hydration notice (`.tp-sug-info`, 💧 icon).
  - **User Options & Actions:**
    - `[📍 View Map]`: Centers Trail Map Navigator on the upcoming water source.
    - `[✕ Dismiss]`: Dismisses waypoint alert.

---

## 5. "What's Next?" & Next-Step Guidance Flow

When all proactive hazards are addressed or dismissed, the widget presents actionable next steps without duplicate banners:

1. **Pre-flight Weather Briefing (`prep` phase, all clear):**
   - **Visual:** Emerald success box (`.tp-wn-succ`, 🌤️ icon).
   - **Text:** *"What’s next? Review the weather briefing and confirm your forecast."*
   - **Action:** Direct link to `Launch Briefing →` (focuses `#at-confirm-weather-cta` with glow).
2. **Start Date Overdue (`prep` phase, start passed):**
   - **Visual:** Amber warning box (`.tp-wn-warn`, ⏰ icon).
   - **Text:** *"What’s next? Update your start date to continue."*
   - **Actions:** `[⚡ Set to Now]` and `[🗓️ Edit Date]`.
3. **Unpacked Gear (`prep` phase, items remaining):**
   - **Visual:** Cyan packing box (`.tp-whats-next`, 🎒 icon).
   - **Text:** *"What’s next? Pack {n} remaining gear item(s)."*
   - **Actions:** `[⚡ Pack All]`.

---

## 6. Readiness Score Invariant & Presentation Model

### 6.1 Compact Card vs. Expanded Sheet
- **Compact Widget Card:** Renders the unified aggregate progress bar (`pct%`) and the top status badge pill (`Idle` | `N% Ready` | `🟢 On Trail` | `Completed`).
- **Expanded Right-Inspector Sheet (`TripPrepFullWidget`):** Renders the granular 5-Pillar checklist breakdown (`Route & Timing`, `Weather Window`, `Gear Checklist`, `Campsite Pitch`, `Crew & SOS`), showing specific itemized requirements for each pillar.

### 6.2 Mathematical Invariant Rule
The 5-Pillar readiness model evaluates:
1. **Route & Timing** (requires valid route AND `!startPassed`).
2. **Weather Window** (requires weather loaded; n/a if plugin off).
3. **Gear Checklist** (requires all items packed; n/a if plugin off).
4. **Campsite Pitch** (requires wind ≤ 20 km/h; n/a if plugin off).
5. **Crew & Satellite SOS** (emergency channels configured).

> [!IMPORTANT]
> If `startDate` has elapsed into the past (`startPassed === true`), the **Route & Timing** pillar evaluates to `false` (`done: false`), capping the maximum possible readiness score and rendering the status pill in amber `warning` mode. It is mathematically impossible for the readiness bar to claim 100% when the departure is overdue.

---

## 7. Interactive Flows & State Management

### 7.1 Instant 1-Tap Apply & Confirmation Feedback
- **1-Tap Shifting & Start Correction:** Automatically calculates the adjusted timestamp (+5 minutes for past start; nearest clear hour for weather shifts), writes to `td_shell_designer_draft`, triggers `tdRefreshWhenSummary` and `globalRefreshActiveTripView`, and displays a concise confirmation toast.
- **Comparison Dialog / Departure Window Diff:** Clicking on the timeline chip or the weather suggestion reveals a mini comparison popover showing:
  - Original Start: `14:00 (Heavy Rain, 75%)`
  - Recommended Start: `16:00 (Clear Skies, 0% Rain)`
  - `[Apply Recommended]` / `[Keep Original]`

### 7.2 Loading, Error & Graceful Degradation States
- **Weather Fetching / Cold Start:** While weather is loading, the weather metric shows an animated pulse placeholder (`—`), and weather-dependent rules remain silent until data arrives.
- **Malformed Checklist / Storage Error:** Fails safely with zero items rather than throwing an exception.
- **Offline Mode:** Gracefully falls back to cached local draft state without breaking the readiness radar.

---

## 8. Persistence & Dismissal Lifecycle Contract

| Key | Format | Scope & Invalidation Rule |
| :--- | :--- | :--- |
| `td_shell_designer_draft` | JSON | Read/mutate trip start time, destination, route ID. |
| `td_gear_checklist` | JSON (array or `{name: bool}`) | Read/mutate packed items. |
| `td_guide_dismissed_suggestions` | JSON `string[]` | Bound to active trip draft. Auto-invalidated whenever the trip departure date or destination changes, ensuring safety warnings resurface if conditions shift. |

---

## 9. Canonical Implementation Rules

- **Design tokens only:** `var(--accent)`, `var(--success)`, `var(--warning)`, `var(--text-*)`, `var(--radius-*)`, Outfit/Inter/JetBrains Mono.
- **Shared card contract:** Shell conforms to `.widget`/`--widget-card-bg` system with 3px accent top-bar.
- **No inline `onclick`:** All interactions wired via `addEventListener` after DOM mount.
- **i18n:** Every user-facing string goes through `window.i18nDict` with EN + ES entries (`dashboard.widget.tripPrep.*`).
- **a11y:** Keyboard focus, semantic `<button type="button">`, `aria-label`, and `prefers-reduced-motion` compliance.
- **Co-located Rule Engine:** Maintains import-free, window-attached compatibility with test suites (`TripPrepWidget.tests.js`).
