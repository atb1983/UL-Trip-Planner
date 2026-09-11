# Trip Guide & Mission Navigator — Specification & Behavior

**Document Status:** Living specification (re-synced 2026-08-25 to the shipped implementation)
**Mockup References:**
- [`proposal/trip_guide_companion_mockup.html`](../proposal/trip_guide_companion_mockup.html) — Active-Trip TripDialerWidget (1-Slot & 2-Slot, audited 2026-08-22)
- [`proposal/trip_guide_dashboard_v2_mockup.html`](../proposal/trip_guide_dashboard_v2_mockup.html) — Dashboard v2 TripDialerWidget (onboarding/data-gap suggestions, new 2026-08-24)**
**Target Files:**
- Focus Widget: `src/views/widgets/TripDialerWidget.mjs` (adaptive 1-Slot Compact & 2-Slot Wide variants)
- Inspector Panel: `src/views/widgets/TripDialerFullWidget.mjs` (right-inspector Full variant)
- Rule Engine: co-located inside the widget modules (see §9 — window-attached modules by contract, rule matrix lives inline)
   - Metadata & Catalogue: `src/widgets/widget-catalogue.mjs`, `src/views/widgets/WidgetCatalogue.mjs` (Active-Trip v1) / `src/views/DashboardView.mjs` (Dashboard v2 mounting via `WidgetRegistry.mountSlots`)

---

## 1. Executive Summary & Purpose

The **Trip Guide & Mission Navigator** (the Active-Trip **Trip Preparation & Readiness** widget) is an adaptive focus widget supporting both **1-Slot Compact** and **2-Slot Wide** grid formats. It anchors the **🎯 Focus / Everything Else** grid of the Active Trip workspace.

### Key Capabilities & Philosophy:
1. **Deduplicated from Hero:** Omits static trip labels and coordinates that already exist in the Active Trip Hero, dedicating 100% of space to actionable guidance and readiness status.
2. **Proactive Intelligence (1-Tap Interactive Actions):** Automatically evaluates live trip data (weather timeline, unified hazards, pack checklist, campsite wind, solar sunset countdown) and serves 1-tap optimization action pills.
3. **Deterministic Priority Ordering:** High-severity hazards and timeline-blocking errors always render before informational checklist or environmental recommendations.
4. **Interactive Recommendations & Confirmation:** When the system recommends an optimized start time or gear adjustments (e.g. shifting start to avoid incoming rain, setting start time to now when past), actions are applied in 1-tap with feedback toasts or reviewed via the **departure-window comparison** dialog (Original vs Recommended, Apply/Keep).
5. **Unified Hazards & Weather Timeline Integration:** Consumes real-time signals from the Unified Environmental Hazard System (freezing warnings, heatwaves, precipitation shifts, storm winds) and the Weather Timeline widget.
6. **Next-Step Guidance ("What's Next?"):** Directs users to the next critical milestone — **but only renders once no suggestion banner is showing** (see §5), so it never duplicates an active hazard.
7. **User Discard Autonomy:** Every recommendation includes an inline **`[✕ Dismiss]`** button. Dismissed suggestions can be reviewed or restored from the Inspector.
8. **Strict Plugin & Data Awareness:** Fails closed if an owning plugin is disabled (`weather`, `pitch`, `gearManager`, `map`, `journal`, `insights`, `adventureTeam`, `celestial`). Suggestions are strictly data-gated against live services (`__tdWeatherService`/`WeatherInteractor`, `td_gear_checklist`, `td_user_profile`, crew lists). No fabricated facts are ever rendered — where a rule's backing data is unavailable, it either stays silent or degrades to an explicit *advisory* fallback (never a fabricated measurement).

---

## 2. Layout Specifications: 1-Slot vs 2-Slot Modes

The widget adapts to the **actual grid slot width** (measured at mount; no persisted preference):

- Width ≥ 380px → 2-Slot Wide (`.tp-span-2`)
- Width < 380px → 1-Slot Compact (`.tp-span-1`)

**Both modes stack the same column order** — suggestion feed on top, tracker under it, footer at the bottom. There is no side-by-side feed/tracker grid (user request: the tracker must always sit below the suggestion feed).

The suggestion feed is a **1-by-1 focused carousel**: only the highest-priority applicable suggestion renders at a time, with a `1 of N` counter, `‹`/`›` navigation, a `[Maybe Later]` advance button, and the inline `[✕ Dismiss]`. When all suggestions are resolved or dismissed, the feed shows the "What's next?" hint (see §5).

```text
+-----------------------------------------------------------------------------------------------+
| 🚀 Trip Prep & Readiness                             [ 80% Ready ]      [ 🎛️ Inspector ]      |
+-----------------------------------------------------------------------------------------------+
| ┌─────────────────────────────────────────────────────────────────────────────────────────────┐ │
| │ 💡 PROACTIVE ADVISOR & HAZARDS FEED (1 of 4)                                ‹ 1 of 4 › ✕   │ │
| │ ┌─────────────────────────────────────────────────────────────────────────────────────────┐ │ │
| │ │ ❄️ FREEZING CONDITIONS                                                                 │ │ │
| │ │ Freezing conditions expected (–2°C). Pack thermal insulation & sub-zero gear.          │ │ │
| │ │                                                            [ 🎒 Check Gear ]  [Maybe Later] │ │ │
| │ └─────────────────────────────────────────────────────────────────────────────────────────┘ │ │
| └─────────────────────────────────────────────────────────────────────────────────────────────┘ │
| 🛡️ TRACKER / VERIFICATION RADAR                                                               │
| [=== Progress 80% ======]                                                                      │
| ⏰ 06:45 AM   🎒 18/21 pkd (4.8 kg)   🌤️ Clear (0% Rain)                                       │
+-----------------------------------------------------------------------------------------------+
| [ 🎒 Gear ]  [ 🌤️ Weather ]  [ 🏕️ Pitch ]        Ready to depart? View in Launch Briefing →    |
+-----------------------------------------------------------------------------------------------+
```

---

## 3. The 4-State Lifecycle (bound to real trip state)

| State | Derivation | Widget Title | Status Badge |
| :--- | :--- | :--- | :--- |
| `idle` | no `td_shell_designer_draft` | `Trip Preparation & Readiness` | `Idle` |
| `prep` | draft exists + `atDeriveTripState() === 'pre-deploy'` | `Trip Preparation & Readiness` | `N% Ready` (warning/success) |
| `active` | draft + `atDeriveTripState() === 'active'` (or legacy `isMissionLocked` / `mission_deployed_at`) | `Trail Companion · Day 1 Live` | `🟢 On Trail` (pulse cyan) |
| `wrap` | draft + `atDeriveTripState() === 'complete'` (or `isMissionCompleted` / `mission_completed_at`) | `Trip Debrief & Wrap-Up` | `Completed` (emerald) |

The widget prefers the canonical `window.atDeriveTripState()` seam and falls back to legacy `window.isMissionLocked` / `window.isMissionCompleted` flags when running in isolation.

> **Known limitation (planned):** the active title currently reads `Day 1 Live` — the live day counter is not yet computed. The `tp-day` hidden bind also hardcodes 1. Do not extend the hardcode; compute the day from `mission_deployed_at`/`startDate` when the AT day tracking lands.

**Active tracker (data-driven, never fabricated):**
- The waypoint stepper renders the real trip chain — origin → middle stops (`draft.destinations`) → destination — one pip per stop. A second camp is never fabricated: origin + single destination yields exactly 2 pips; origin-only trips fall back to a readable 2-step trailhead→camp shape. States: departed trailhead ✓, next goal ●, remaining ○; the progress line fill = done pips ÷ total.
- The live metrics row reads real data when available: ⏱️ pace from `td_waypoint_checkins` (distance ÷ elapsed time between first/last check-in, the same math as SummaryFullWidget), ☀️ sunset clock time from the weather timeline, 💧 water from `draft.waterConsumed`/`draft.waterLiters`. Each reads `—` when its data is absent — never a fabricated reading.

**Live Ticker Lifecycle:**
During `prep` and `active` phases, a background ticker interval (30s) automatically evaluates elapsed time, detecting in real-time if the planned departure time has passed and updating the readiness score and recommendations dynamically. The widget also live-syncs via `storage` events and the `trip:changed` / `at:draft_saved` / `notes:changed` / `td:gear-closet-changed` / `weather:updated` bus events.

---

## 4. Plugin-by-Plugin Suggestion & Unified Hazard Engine

The engine is strictly **plugin-gated AND data-gated**. If a plugin is disabled or its backing service is unavailable, its rules either stay silent or degrade to an explicit advisory fallback (never a fabricated measurement).

### 4.1 Suggestion Priority & Deterministic Ordering Matrix

When multiple triggers fire simultaneously, suggestions sort deterministically by severity tier. The shipped CSS offers exactly three suggestion surfaces — `.tp-sug-box` (info), `.tp-sug-warn` (amber warning), `.tp-sug-succ` (success/positive) — so the "color" column below maps to those three classes only.

| Tier | Rule ID | Priority | Plugin | Trigger | Style | Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Blocking / Safety)** | `start_time_passed` | 100 | `core` | Planned start < `Date.now()` | Warning `.tp-sug-warn` | `[⚡ Update Start]` / `[🗓️ Edit Date]` |
| **Tier 1 (Blocking / Safety)** | `score_hazard` | 95 | `insights` | `atComputeTripScore(draft).score < 60` | Warning `.tp-sug-warn` | `[🔄 Adjust]` |
| **Tier 2 (Exposure / Weather)** | `freezing_hazard` | 90 | `weather` | Forecast temp ≤ 0°C (current or day-min) | Warning `.tp-sug-warn` | `[🎒 Check Gear]` (only when gearManager on; else advice-only) |
| **Tier 2 (Exposure / Weather)** | `weather_shift` | 90 | `weather` | Rain probability > 30% at the planned start hour | Warning `.tp-sug-warn` | `[⚡ Shift]` → opens the departure-window comparison (see §7.1) |
| **Tier 2 (Exposure / Notes)** | `priority_notes` | 88 | `core` (My Notes is a base widget) | Open high/medium priority notes exist (`td_notes`) | Warning `.tp-sug-warn` (high) / info (medium) | `[📝 Review Notes]` |
| **Tier 2 (Exposure / Weather)** | `heat_hazard` | 85 | `weather` | Peak temp forecast ≥ 30°C | Warning `.tp-sug-warn` | `[💧 Hydration]` (weather-owned surface; else advice-only) |
| **Tier 2 (Exposure / Active)** | `sunset_pitch` | 85 | `weather`+`pitch` | Active phase; advisory when sunset data is unavailable | Warning `.tp-sug-warn` | `[🏕️ Camp Pitch]` |
| **Tier 3 (Logistics / Checklist)**| `gear_pack` | 80 | `gearManager` | Unpacked items (`packed < total`) in `td_gear_checklist` | Info `.tp-sug-box` | `[⚡ Pack All (N)]` |
| **Tier 3 (Logistics / Crew)** | `crew_sos` | 75 | `adventureTeam` | Solo trip (no active human crew) without an emergency contact in `td_user_profile` | Warning `.tp-sug-warn` | `[📡 Configure SOS]` |
| **Tier 3 (Logistics / Crew)** | `crew_pets` | 72 | `adventureTeam` | At least one active pet (`type:'partner'` in the crew lists, `isActive !== false`) | Success `.tp-sug-succ` | `[👥 Manage Crew]` |
| **Tier 3 (Logistics / Prep)** | `pre_trip_check` | 70 | `core` | Prep phase (dismissible; docs/permits/offline-map checklist) | Info `.tp-sug-box` | `[📝 My Notes]` |
| **Tier 3 (Logistics / Crew)** | `crew_size` | 65 | `adventureTeam` | 2+ active human crew members configured (canonical crew count ≥ 2) | Success `.tp-sug-succ` | `[👥 Manage Crew]` |
| **Tier 3 (Logistics / Pitch)** | `camp_pitch` | 60 | `pitch` | Pitch plugin on; wind-based message when wind data exists, advisory otherwise | Success `.tp-sug-succ` | `[🏕️ Check Pitch]` |
| **Tier 4 (Contextual / Route)** | `water_refill` | 50 | `map` | Active phase, map on; hydration action when weather on (no live waypoint-distance data yet) | Info `.tp-sug-box` | `[💧 Hydration]` |
| **Tier 4 (Contextual / Sky)** | `celestial_event` | 40 | `celestial` | `atComputeLunarPhase` returns New or Full Moon | Success `.tp-sug-succ` | `[🔭 Sky Outlook]` |
| **Tier 4 (Contextual / Wrap)** | `dead_weight` | 30 | `gearManager` | Wrap phase with a gear checklist recorded (usage tracking not yet available) | Success `.tp-sug-succ` | `[⚖️ Review Gear]` |

> **Drift notes vs the original mockup:** `crew_sos`, `crew_pets`, and `crew_size` are owned by `adventureTeam` (there is no `crew` plugin id). `priority_notes`, `crew_pets`, and `crew_size` are real shipped rules missing from the original matrix. The mockup's "Indigo/Violet/Blue/Cyan" language predates the shipped color system: severity is expressed by the three classes above (`.tp-sug-box` info / `.tp-sug-warn` amber / `.tp-sug-succ` success, plus `.tp-sug-red` for critical), and **each suggestion card additionally carries the owning plugin/widget tint** via the `tp-tint-*` classes (`.tp-tint-sky`, `.tp-tint-red`, `.tp-tint-forest`, `.tp-tint-navy`, `.tp-tint-violet`, `.tp-tint-teal`, `.tp-tint-emerald`, `.tp-tint-slate`). Those tints mirror the plugin color/tint system defined in `fixtures/plugin-surfaces.json5` + `_widgets.css` — do not introduce one-off colors. Important actions/hazards still break neutrality with `.tp-sug-warn`/`.tp-sug-red` (amber/red), while app-flow guidance ("What's next?") stays color-neutral.

### 4.2 Core & Environmental Rules Breakdown

#### Plugin: `core` (Built-in Trip Lifecycle & Schedule Engine)
- **Rule `start_time_passed` (Overdue Departure):**
  - **Phase:** `prep`
  - **Trigger:** Planned `startDate` timestamp < current time (`Date.now()`).
  - **Readiness Impact:** Route & Timing pillar is marked incomplete (`done: false`), preventing 100% readiness and switching the status pill to `warning`.
  - **Visual:** Warning amber banner (`.tp-sug-warn`, ⏰ icon).
  - **User Options & Actions:**
    - `[⚡ Update Start]`: Updates `startDate` & `startTime` in `td_shell_designer_draft` to the current local timestamp **+ 5 minutes**, refreshes the Hero badge, and recalculates readiness.
    - `[🗓️ Edit Date]`: Routes directly to the Trip Designer (mirroring `#at-btn-back-designer` with `window.__tdEditActivePending = true`).
    - `[✕ Dismiss]`: Silences the warning for the active trip; the "What's next?" hint then carries the same two actions.

- **Rule `pre_trip_check` (Permits & Offline Maps):**
  - **Phase:** `prep`
  - **Trigger:** Dismissible prep-phase recommendation (always offered — My Notes is a base widget).
  - **Visual:** Info banner (`.tp-sug-box`, 📋 icon).
  - **User Options & Actions:**
    - `[📝 My Notes]`: Opens the Notes / Documentation panel.
    - `[✕ Dismiss]`: Silences the recommendation.

- **Rule `priority_notes` (Pending High/Medium Notes):**
  - **Phase:** `prep`
  - **Trigger:** `td_notes` contains open (`!done`) notes with `priority: high` and/or `medium`.
  - **Visual:** Warning banner for high-priority notes (`.tp-sug-warn`, ⚠️), info banner for medium-only (📝).
  - **User Options & Actions:**
    - `[📝 Review Notes]`: Opens the Notes full panel.
    - `[✕ Dismiss]`: Silences the recommendation.

#### Plugin: `weather` (Weather Timeline & Atmospheric Hazards)
- **Rule `weather_shift` (Rain Departure Window Optimization):**
  - **Phase:** `prep`
  - **Trigger:** Rain probability > 30% at the scheduled start hour (derived from live Weather Timeline).
  - **Visual:** Warning banner (`.tp-sug-warn`, 🌤️ icon).
  - **User Options & Actions:**
    - `[⚡ Shift]`: Opens the **departure-window comparison** (see §7.1) showing Original vs Recommended start; `[⚡ Apply Recommended]` writes the recommended hour, `[Keep Original]` leaves the draft untouched.
    - The recommended hour is the **nearest clear hour** (rain ≤ 40% or no data at that hour) to the original start hour, resolved once at rule-build time so the dialog and the apply action can never disagree.
    - `[✕ Dismiss]`: Retains the original start time.

- **Rule `freezing_hazard` (Sub-Zero Cold Weather Warning):**
  - **Phase:** `prep`
  - **Trigger:** Temperature ≤ 0°C (current conditions, else the day-min forecast).
  - **Visual:** Warning banner (`.tp-sug-warn`, ❄️ icon).
  - **User Options & Actions:**
    - `[🎒 Check Gear]`: Opens the Gear Pack panel — rendered only when `gearManager` is enabled; otherwise the suggestion is advice-only with the instruction highlighted.
    - `[✕ Dismiss]`: Acknowledges the cold warning.

- **Rule `heat_hazard` (Extreme Heat & Dehydration Risk):**
  - **Phase:** `prep`
  - **Trigger:** Peak temperature forecast ≥ 30°C (day-max, else current).
  - **Visual:** Warning banner (`.tp-sug-warn`, ☀️ icon).
  - **User Options & Actions:**
    - `[💧 Hydration]`: Opens the Hydration Tracker — the tracker is a **weather-owned surface** (there is no standalone `hydration` plugin id), so the action follows the weather plugin.
    - `[✕ Dismiss]`: Acknowledges the heat warning.

- **Rule `sunset_pitch` (Daylight & Sunset Countdown):**
  - **Phase:** `active`
  - **Trigger:** Weather + pitch enabled. When sunset data is available the banner reads "Sunset in N min"; without data it degrades to an advisory ("Plan the sunset camp pitch ahead."). The strict ≤ 75 min gate is not yet enforced.
  - **Visual:** Warning banner (`.tp-sug-warn`, 🌅 icon).
  - **User Options & Actions:** `[🏕️ Camp Pitch]` opens the Pitch Guide; `[✕ Dismiss]`.

#### Plugin: `gearManager` (Checklist & Weight Optimization)
- **Rule `gear_pack` (Unpacked Gear Checklist):**
  - **Phase:** `prep`
  - **Trigger:** `td_gear_checklist` contains unpacked items (`packed < total`).
  - **Visual:** Info banner (`.tp-sug-box`, 🎒 icon).
  - **User Options & Actions:**
    - `[⚡ Pack All (N)]`: Marks all checklist items as packed and recalculates readiness.
    - `[✕ Dismiss]`: Acknowledges remaining packing tasks.

- **Rule `dead_weight` (Post-Trip Gear Audit):**
  - **Phase:** `wrap`
  - **Trigger:** Trip completed + a gear checklist recorded (`gc.total > 0`). Per-item "never used" tracking is not yet available, so the rule is advisory rather than data-measured.
  - **Visual:** Success banner (`.tp-sug-succ`, ⚖️ icon).
  - **User Options & Actions:** `[⚖️ Review Gear]` opens the Gear Pack panel; `[✕ Dismiss]`.

#### Plugin: `pitch` (Campsite Wind & Shelter Model)
- **Rule `camp_pitch` (Campsite Wind Deflection & Storm Exposure):**
  - **Phase:** `prep`
  - **Trigger:** Pitch plugin on. With wind data: "Camp wind N km/h. Check pitch angle." Without data: advisory "Verify your campsite pitch before departure." (The wind > 20 km/h escalation gate is not yet enforced.)
  - **Visual:** Success banner (`.tp-sug-succ`, 🏕️ icon).
  - **User Options & Actions:** `[🏕️ Check Pitch]` opens the Pitch Guide; `[✕ Dismiss]`.

#### Plugin: `celestial` (Lunar Phases & Night Sky Outlook)
- **Rule `celestial_event` (Stargazing / Moonlight Navigation):**
  - **Phase:** `prep`
  - **Trigger:** `window.atComputeLunarPhase(draft)` returns `phaseName === 'New Moon'` or `'Full Moon'`.
  - **Visual:** Success banner (`.tp-sug-succ`, ✨/🌕 icon).
  - **User Options & Actions:** `[🔭 Sky Outlook]` opens the Celestial & Lunar Outlook inspector; `[✕ Dismiss]`.

#### Plugin: `insights` (Unified Hazard & Risk Radar)
- **Rule `score_hazard` (Elevated Risk / Low Readiness Score):**
  - **Phase:** `prep`
  - **Trigger:** `window.atComputeTripScore(draft).score < 60` (the canonical score the hero ring + Score widget show).
  - **Visual:** Warning banner (`.tp-sug-warn`, ⚠️ icon).
  - **User Options & Actions:** `[🔄 Adjust]` routes to the Trip Designer; `[✕ Dismiss]`.
  - **Plugin-off:** rule is silent when the `insights` plugin is disabled (no score is ever shown without it).
  - **Degradation:** the rule is `try/catch`-wrapped and requires `typeof window.atComputeTripScore === 'function'` **and** a numeric `score` (`typeof _scoreInfo.score === 'number'`). A missing seam, a thrown computation, or an `undefined`/`NaN` result degrades to **silent** — the rule does not fire and no fabricated low score is rendered.

#### Plugin: `adventureTeam` (Crew & Satellite SOS)
- **Rule `crew_sos` (Solo Trip Without Satellite SOS):**
  - **Phase:** `prep`
  - **Trigger:** Solo trip (`readCrewCount() === 1` — no active human crew beyond the user, mirroring `atComputeTripScore` semantics) **and** no emergency contact configured (`td_user_profile.emergencyName`/`emergencyPhone` empty).
  - **Visual:** Warning banner (`.tp-sug-warn`, 📡 icon).
  - **User Options & Actions:**
    - `[📡 Configure SOS]`: Opens User Profile → Emergency Contact (the same seam as the hero SOS chip's setup flow).
    - `[✕ Dismiss]`: Acknowledges the missing channel.

- **Rule `crew_pets` (Trail Partner Packing):**
  - **Phase:** `prep`
  - **Trigger:** At least one **active pet** (`type:'partner'`, `isActive !== false`) in the crew lists (`crew_partners_list`/`getCrewMembers`) — the same `type:'partner'` convention as CrewPanel and the HydrationTracker's pet-aware hydration. Data-gated: no pet ⇒ silent, never a fabricated pet.
  - **Visual:** Success banner (`.tp-sug-succ`, 🐕 icon — 🐕 is a canonical emoji, cataloged as Dog/Pet in `docs/emoji-catalog.md`). Names the pet(s): "Koda is on the trip — pack food, fresh water, and paw/heat protection."
  - **User Options & Actions:** `[👥 Manage Crew]` opens the Crew right-inspector panel (the rail's `mountPanel('crew')` seam) and dismisses `crew_pets`; `[✕ Dismiss]`.

- **Rule `crew_size` (Crew Coordination):**
  - **Phase:** `prep`
  - **Trigger:** 2+ active human crew members configured (`readActiveHumans().length >= 2`; canonical crew count = the configured humans, floor 1 — mirroring `atComputeTripScore`).
  - **Visual:** Success banner (`.tp-sug-succ`, 👥 icon). "Crew of N — scale water, food, and pack weight for everyone; confirm each member's gear and roles."
  - **User Options & Actions:** `[👥 Manage Crew]` opens the Crew right-inspector panel and dismisses `crew_size`; `[✕ Dismiss]`.

#### Plugin: `map` (Trail Waypoints & On-Trail Navigation)
- **Rule `water_refill` (Water Source Approach):**
  - **Phase:** `active`
  - **Trigger:** Map plugin on. The spec's waypoint-distance gate (≤ 2.0 km) is not yet backed by live waypoint data — the rule is currently advisory, with the hydration action shown when the weather plugin (the tracker's owner) is on.
  - **Visual:** Info banner (`.tp-sug-box`, 💧 icon).
  - **User Options & Actions:** `[💧 Hydration]` opens the Hydration Tracker; `[✕ Dismiss]`.

---

## 5. "What's Next?" & Next-Step Guidance Flow

**Invariant: the "What's next?" hint renders ONLY when no suggestion banner is showing** (all proactive hazards addressed or dismissed). It never duplicates an active suggestion — the suggestion feed and the hint are mutually exclusive.

1. **Pre-flight Weather Briefing (`prep` phase, no suggestions):**
   - **Visual:** Emerald success box (`.tp-wn-succ`, 🌤️ icon).
   - **Text:** *"What's next? Review the weather briefing and confirm your forecast."*
   - **Actions:** `[🌤️ Confirm Forecast]` (focuses `#at-confirm-weather-cta` with glow) and `[🚀 Start Trip]` (triggers the deploy flow).
   - **Hazard-review mode (hero CTA is `warn-red`, "REVIEW HAZARDS & CONTINUE"):** the widget mirrors the Active Trip hero confirm-weather CTA (`atHazardsNeedAcknowledgement`, with the hydrated CTA's `.cta-label` as exact-parity fallback). In this mode the box switches to the warning tint (`.tp-wn-warn`) and **`[🚀 Start Trip]` is hidden** — the deploy gate is locked until serious hazards are explicitly reviewed, so no shortcut may bypass it. The remaining action becomes a single warn-red `[🚩 REVIEW HAZARDS & CONTINUE]` button (`.tp-btn-red`, same `#ef4444→#b91c1c` gradient as the hero CTA) whose label verbatim-matches the CTA's wording; tapping it clicks the CTA, opening the shared hazard-review dialog. When no hazard review is owed, the two standard actions render unchanged.
2. **Start Date Overdue (`prep` phase, start passed, suggestion dismissed):**
   - **Visual:** Amber warning box (`.tp-wn-warn`, ⏰ icon).
   - **Text:** *"What's next? Update your start date to continue."*
   - **Actions:** `[⚡ Set to Now]` and `[🗓️ Edit Date]`.
3. **Unpacked Gear (`prep` phase, items remaining, suggestion dismissed):**
   - **Visual:** Neutral slate packing box (`.tp-whats-next`, 🎒 icon — What's-next is color-neutral by design: app-flow guidance never carries a plugin/hazard tint, per the 2026-08 color rule in §4.1).
   - **Text:** *"What's next? Pack {n} remaining gear item(s)."*
   - **Actions:** `[⚡ Pack All]`.
4. **Active phase (no suggestions):** `[📍 Check In]` (Map panel) and `[🏁 Finish Trip]`.
5. **Wrap phase (no suggestions):** `[📊 View Summary]` (Debrief panel) and `[🧭 New Trip]` (Trip Designer).

---

## 6. Readiness Score Invariant & Presentation Model

### 6.1 Compact Card vs. Expanded Sheet
- **Compact Widget Card:** Renders the unified aggregate progress bar (`pct%`), the top status badge pill (`Idle` | `N% Ready` | `🟢 On Trail` | `Completed`), and the interactive suggestion carousel/actions/dismissal.
- **Expanded Right-Inspector Sheet (`TripDialerFullWidget`):** The **read-only readiness breakdown + drill-down hub** (see §11). Renders the granular 5-Pillar checklist breakdown (`Route & Timing`, `Weather Window`, `Gear Checklist`, `Campsite Pitch`, `Crew & SOS`), phase-aware sections, and — for every **undone** pillar — a real button that drills into the surface that resolves it. No dead checkboxes: status is a static ✓/○/– marker, never a fake toggle.

### 6.2 Mathematical Invariant Rule
The 5-Pillar readiness model evaluates:
1. **Route & Timing** (requires valid route AND `!startPassed`).
2. **Weather Window** (requires weather loaded AND **no unacknowledged serious (RED) hazards** — `readCtaHazardMode().red === false` via `window.atHazardsNeedAcknowledgement` with DOM warn-red parity; n/a if plugin off).
3. **Gear Checklist** (requires all items packed; n/a if plugin off).
4. **Campsite Pitch** (requires wind ≤ 20 km/h with data; n/a if plugin off).
5. **Crew & Satellite SOS** (requires an emergency contact configured — `td_user_profile`; **data-driven, never a fabricated green check**).

> [!IMPORTANT]
> **Three hard caps:**
> 1. If `startDate` has elapsed (`startPassed === true`), the **Route & Timing** pillar is `done: false`, capping the maximum possible readiness and rendering the pill amber. It is mathematically impossible to claim 100% with an overdue departure.
> 2. If **no emergency contact** is configured, the **Crew & SOS** pillar is `done: false`, so readiness caps at 80% even when every other pillar is green. 100% requires a configured SOS channel.
> 3. If **serious (RED) hazards are present but unacknowledged** (the hero CTA is in its warn-red "REVIEW HAZARDS & CONTINUE" mode), the **Weather Window** pillar is `done: false`, so readiness caps at 80% — the review gate must be closed before the trip can claim full readiness. This is the same seam the "What's next?" hint uses, so the readiness pill, the hint, and the hero CTA can never disagree.

> **Single source of truth (canonical invariant):** every surface that renders the 5-pillar readiness — the compact widget, the Full inspector panel (§11), and the Briefing card (§10) — must compute from the **same pillar model and data seams** (`buildReadiness` parity). Never maintain a second model; a change to the pillar model must be mirrored across every surface. §10.4 and §11.5 reference this invariant rather than restating it.

---

## 7. Interactive Flows & State Management

### 7.1 Instant 1-Tap Apply & Confirmation Feedback
- **1-Tap Start Correction:** "Set to Now" computes the current local timestamp **+ 5 minutes**, writes `startDate`/`startTime` to `td_shell_designer_draft`, refreshes the Hero badge, and shows a confirmation toast.
- **Departure-Window Comparison Dialog:** Clicking `[⚡ Shift]` on the `weather_shift` suggestion expands an in-card diff panel (no external modal):
  - `Departure Window Diff`
  - Original Start: `08:00 · 60% Rain` (amber)
  - Recommended Start: `06:00 · Clear Skies` (green; `No data` when the hour has no reading)
  - `[⚡ Apply Recommended]` / `[Keep Original]`
  - **Apply** writes the recommended hour to the draft, shows a toast, refreshes the AT view (`globalRefreshActiveTripView`), and dismisses the suggestion. **Keep** closes the panel and leaves the draft untouched. The recommendation (nearest clear hour to the original start) is resolved once at rule-build time, so the dialog and the apply action can never disagree.
- **Trip identity for dismissal invalidation** uses the departure **date** (not the time-of-day), so a weather shift on the same day does not reset dismissals.

### 7.2 Loading, Error & Graceful Degradation States
- **Weather Fetching / Cold Start:** While weather is loading, the weather metric shows an animated pulse placeholder (`—`), and weather-dependent rules remain silent until data arrives.
- **Malformed Checklist / Storage Error:** Fails safely with zero items rather than throwing an exception.
- **Offline Mode:** Gracefully falls back to cached local draft state without breaking the readiness radar.
- **Missing data on advisory rules:** `camp_pitch` / `sunset_pitch` / `water_refill` degrade to explicit advisory text when their measurement data is unavailable (never a fabricated number).

---

## 8. Persistence & Dismissal Lifecycle Contract

| Key | Format | Scope & Invalidation Rule |
| :--- | :--- | :--- |
| `td_shell_designer_draft` | JSON | Read/mutate trip start time, start date, destination, route ID. |
| `td_gear_checklist` | JSON (array or `{name: bool}`) | Read/mutate packed items. |
| `td_guide_dismissed_suggestions` | JSON `string[]` | Bound to the active trip. Auto-invalidated whenever the trip **departure date**, destination, origin, duration, or activity changes (a same-day start-hour shift does NOT reset it), ensuring safety warnings resurface if conditions shift. |
| `td_guide_dismissals_trip_key` | String (trip fingerprint) | Companion to the dismissal list. Records the trip identity (`origin|destination|start-date|duration|activity`) the dismissals belong to, so a **fresh mount** (page reload / canvas remount) still resets dismissals when the active trip differs — the fingerprint survives unmount/remount where the in-memory baseline cannot. Written on every mount; used only to invalidate stale dismissals. |
| `td_user_profile` | JSON | **Read-only** (`emergencyName`/`emergencyPhone`) — drives the Crew & SOS pillar and the `crew_sos` rule. |
| `crew_explorers_list` / `crew_partners_list` | JSON arrays | **Read-only** — drive the solo-trip determination (`readCrewCount`), with `window.appDataStore.getCrewMembers()` preferred when present. |

---

## 9. Canonical Implementation Rules

- **Design tokens only:** `var(--accent)`, `var(--success)`, `var(--warning)`, `var(--text-*)`, `var(--radius-*)`, Sora/Inter/JetBrains Mono.
- **Shared card contract:** Shell conforms to `.widget`/`--widget-card-bg` system with the shared top-accent line (no custom `::before` override).
- **No inline `onclick`:** All interactions wired via `addEventListener` after DOM mount.
- **i18n:** Every user-facing string goes through `window.globalT` / `window.i18nDict` with EN + ES entries (`dashboard.widget.tripDialer.*`, `dashboard.widget.tripDialerFull.*`). Keys live in `js/i18n-dict.mjs` (bridge, flat) and the AT view dict (`src/views/DashboardView.html`, object form).
- **a11y:** Keyboard focus, semantic `<button type="button">`, `aria-label`, and `prefers-reduced-motion` compliance.
- **Co-located Rule Engine:** Maintains import-free, window-attached compatibility with test suites (`TripDialerWidget.tests.js`, `TripDialerFullWidget.tests.js`).
- **Suggestion carousel state** (`_tpSugIndex`) and **comparison state** (`_tpCompare`) live on the slot element, so re-mounts preserve position and multiple widget instances stay independent.

---

## 10. Briefing Companion Card Contract (`BriefingPanel`)

**Role:** The Briefing panel's Trip Prep card is the **read-only pre-flight verdict** shown at the moment of the Brief/deploy step. The widget is the **interactive mission control**; the card is its at-a-glance synthesis. They never compete: the card has **no suggestions, no actions, and no dismissal** — everything interactive lives in the widget.

### 10.1 Division of labor

| Concern | TripDialerWidget (owns it) | Briefing card (must NOT duplicate) |
|---|---|---|
| Suggestion carousel + 1-tap actions + dismissal | ✅ driver | ✗ none (tapping the card opens the TripDialer full panel) |
| Live tracker, waypoint stepper, metrics | ✅ driver | ✗ none |
| Readiness % + phase pill | ✅ compact card + full inspector | ✅ **same %** — read-only verdict line |
| "What's holding me back?" synthesis | full inspector pillar list | ✅ **top blocker only** (single highest-priority undone pillar) |
| Departure countdown / gear stat | compact card | ✅ compact cells (countdown, `X/Y pkd`) |
| Decorative narrative (e.g. "Summit window") | compact card | ✗ dropped (Sun + Start Conditions cards already anchor date context) |

### 10.2 Card contents (in order)
1. **Phase pill + readiness %** — identical 5-pillar model as the widget (Route & Timing, Weather Window, Gear, Campsite Pitch, Crew & SOS; plugin-off pillars are n/a). Same data seams (`atDeriveTripState`, `td_gear_checklist`, `td_user_profile` emergency contact, weather service wind) so the two surfaces **can never disagree** — including the Crew cap (no emergency contact ⇒ ≤ 80%).
2. **Top-blocker line** (`.br-tp-blocker`): the single highest-priority **undone** pillar in the widget's `RULE_PRIORITIES` tier order — route (start passed) → gear → crew → pitch → weather — phrased as the answer to "what's holding me back?" (e.g. `🎒 2 of 3 gear packed`, `📡 Set an emergency contact`, `🚀 Start date passed — update it`). At 100%: `✅ No blockers — ready to depart` (success tint). Amber while a blocker exists.
3. **Departs** countdown cell (kept — decision-critical at the Brief step).
4. **Crew** cell (👥) — shown only when crew is configured: the real active composition from the same crew lists/seams as the widget's crew-aware rules (§4.2), e.g. `2 · 1 pet` (humans + pets), `2` (humans only), `1 pet` (pets only). Solo + no pets ⇒ no cell.
5. **Gear** cell `X/Y pkd` (kept — the most common blocker; hidden when `gearManager` is off).

### 10.3 Interaction contract
- The whole card is tappable → `globalOpenWidgetFullPanel('TripDialer')` (the interactive panel).
- Collapse/expand toggle only; no other controls. No suggestion actions, no dismiss ✕, no "Apply" — all of those are widget surfaces.
- Card hidden when no draft exists.

### 10.4 Consistency invariants
- Readiness %, phase pill, and the crew cap must be computed from the **same pillar model/seams as the widget** — see the §6.2 single-source-of-truth invariant (mirror `buildReadiness`, never a separate model).
- The blocker line must not repeat a hazard that the Quick Risks card already shows; hazards stay in Quick Risks, prep-blockers stay in this card.

---

## 11. Full Right-Inspector Panel Contract (`TripDialerFullWidget`)

**Role:** The Full panel is the **read-only breakdown + drill-down hub**. The compact widget owns the interactive suggestion carousel/actions/dismissal; the Full panel answers "where exactly do I stand, and what do I tap to fix it?" It must **never duplicate the carousel, its actions, or dismissal** — those live in the compact widget only. The panel is opened via `globalOpenWidgetFullPanel('TripDialer')` from the compact card's 🎛️ inspector button and the Briefing companion card.

### 11.1 Division of labor vs. the compact widget

| Concern | TripDialerWidget (compact, owns it) | TripDialerFullWidget (must NOT duplicate) |
|---|---|---|
| Suggestion carousel, 1-tap apply, dismiss ✕, "Maybe Later" | ✅ driver | ✗ none |
| Departure-window comparison dialog (`[⚡ Shift]`) | ✅ driver | ✗ none |
| Readiness % + phase pill | ✅ compact card | ✅ **same %** — re-computed from the same pillar model/seams, so the two never disagree |
| Pillar-by-pillar breakdown | compact card shows only the aggregate bar | ✅ full 5-pillar list |
| "What do I tap to fix this pillar?" drill-down | suggestion actions only | ✅ every **undone** pillar is a real button into its resolving surface |
| Dismissed-suggestion recovery | ✗ (no controls) | ✅ Advisor Controls → `Restore ({n})` |

### 11.2 Phase-aware sections (same 4-state lifecycle as the compact widget)
1. **Prep** → `🛡️ Pre-Trail Go / No-Go Radar`: the 5 pillars (Route & Timing, Weather Window, Gear Checklist, Campsite Pitch, Crew & SOS) — identical model, caps, and n/a rules as §6.2 and the Briefing card (§10). The badge shows `{pct}% Ready` (amber below 100%).
2. **Active** → `📍 Live Trail Milestones`: **Trailhead Departure** is informational (✓ fact, no action); every remaining real stop from the draft chain (`origin` → `destinations[]` → `destination`) is an actionable `⛰️` row that opens the Map panel. No fabricated "Camp 1".
3. **Wrap** → `⚖️ Dead-Weight Gear Review`: data-only rows (`X/Y items carried`, journal sync) — never fabricated permit/gear figures.

### 11.3 Actionable pillar rows (no dead checkboxes)
- A pillar renders as a real `<button type="button">` **only when undone** (and plugin-enabled), with `data-tp-full-act` + `aria-label="Fix: {title}"`. Done pillars render as static ✓ rows; plugin-disabled pillars render as muted `–` n/a rows. Status is always a rendered marker, never a toggle checkbox.
- Drill-down dispatch (same seams as the compact widget's suggestion actions):

| Pillar | Opens |
|---|---|
| Route & Timing | Trip Designer (`at-btn-back-designer` / `globalShellMode('designing')` / `globalReturnToDesigner`) |
| Weather Window | Forecast full panel |
| Gear Checklist | GearPack full panel |
| Campsite Pitch | Pitch full panel |
| Crew & SOS | Profile → Emergency Contact (right-inspector `mountPanel('profile', {section:'emergency'})`, fallback `globalOpenWidgetFullPanel('Profile')`); when green, the pillar desc names the real crew composition (crew count + pets, locale-aware `{pets}` var) from the same crew lists as the widget's `crew_pets`/`crew_size` rules |
| Active stop / wrap gear | Map / GearPack full panel |

### 11.4 Advisor Controls
- `💡 Proactive Advisor Controls` box: when `td_guide_dismissed_suggestions` is non-empty, shows `Restore ({n})` which clears the key and re-mounts the panel (the compact widget resurface on its next mount). When empty, shows the `AUTO` status chip and a one-line "all rule engines running" note.

### 11.5 Consistency invariants
- **Same 5-pillar model and seams as the compact widget** — see the §6.2 single-source-of-truth invariant (`buildReadiness` parity: `atDeriveTripState` phase, `td_shell_designer_draft` route/start, weather-service wind, `td_gear_checklist` gear, `td_user_profile` emergency contact). A change to one surface's model must be mirrored in the other two (widget / Full panel / Briefing card).
- **No fabricated facts:** no demo permit numbers, no fake milestones, no hardcoded crew — every row is data- or plugin-gated.
- **No dead affordances:** a done or n/a pillar is never a button; an undone pillar is always one.
- i18n via `dashboard.widget.tripDialerFull.*` flat keys (EN + ES, plain-text with `{var}` interpolation, no HTML in the dict).

---

## 12. Dashboard Surface (v2) — App-Level Onboarding & Data-Gap Suggestions

**Implemented (2026-08-25):** the dashboard *surface* of the same `TripDialerWidget` — **not** a separate widget, slot, or mount function. The widget detects its surface at mount (`detectSurface()`: a slot id ending in `-at` → Active-Trip canvas; the dashboard focus slot `slot-trip-dialer`, or an explicit `props.surface`, → dashboard) and renders a **dashboard-only rule set** directly in the **dashboard widget grid**: onboarding and data-gaps as actionable 1-tap pills driven by the same plugin/data-gating philosophy. The trip-lifecycle feed (§§3–11) never renders on the dashboard, and the §12 feed never renders on the Active-Trip canvas — one widget, two mutually exclusive feeds (§12.7).

### 12.1 Mount Contract

The dashboard feed runs through the **existing** `window.mountTripDialerWidget(slotEl, props)` / `window.unmountTripDialerWidget(slotEl)` contract — the same mount the Active-Trip canvas uses. No new window global, registry entry, or mount function is introduced (per user direction 2026-08: the dashboard focus slot should work, not spawn a second widget).

- **Surface detection:** `detectSurface(slotEl, props)` — a slot id ending in `-at` (e.g. `slot-trip-dialer-at`) → Active-Trip surface; any other slot (the dashboard focus slot `slot-trip-dialer`) → dashboard surface. `props.surface: 'dashboard' | 'active'` overrides slot-id detection for explicit/full-panel mounts.
- **`props.draft`** *(optional)*: a trip designer draft. When present (or when `globalGetDesignerDraft()` returns a non-stale draft), the dashboard collapses to a compact "Continue planning →" card pointing at the draft rather than emitting onboarding suggestions (§12.4 `draft_in_progress`).
- **`props.locale`**: `'en' | 'es'` (default: `detectLocale()`).
- **Grid slot:** the dashboard focus grid mounts the widget in the existing `slot-trip-dialer` slot (`WIDGET_GRID_TEMPLATE` in `DashboardView.mjs`, `data-widget="TripDialer"`), first in `#dw-focus-grid` (highest priority, user request 2026-08). The catalogue's `slot-trip-dialer-at` entry already carries `dashboardSlot: 'slot-trip-dialer'` — no new catalogue id was added.
- **Widget visibility** is governed by `td_widget_visibility` (read via `WidgetPersistence.load()`) like every other dashboard widget — the user can hide it from the Widgets panel just like `Forecast` or `LifetimeStats`.

### 12.2 Data Sources (all read-only, plugin-gated)

| Source | Key / Seam | Reader | Plugin Gate |
|---|---|---|---|
| Gear closet (item count) | `td_gear_closet` / `window.appDataStore.getGearCount()` | `readGearItemCount()` | `gearManager` |
| Favourite locations | `td_favourite_places` / `appDataStore.getFavourites()` | `readFavouritesCount()` | `locations` |
| Saved routes | `td_saved_routes` | `readSavedRoutesCount()` | `map` |
| Home location | `user_location_name` / `td_home_location` / `user_location_coords` | `readHomeLocation()` | `geolocation` |
| Achievements | `td_achievements` | `readAchievementCount()` | `achievements` |
| Tips viewed | `td_tips_viewed` | `readTipsViewed()` | `tips` |
| Recent trips logged | `td_trip_history` / `lastApiResult` | `readTripCount()` | `history` |
| Draft in progress | `td_shell_designer_draft` (staleness-checked via `globalGetDesignerDraft()`) | `readDesignerDraft()` | `system` |
| Disabled plugins | `window.pluginList` (generated catalogue) × `isPluginEnabled()` | `readDisabledToggleablePlugins()` | `system` |

Each helper is **purely defensive** — missing localStorage, a disabled plugin, or an unavailable service returns `null`/`0` and the corresponding rule **stays silent** (never fabricates a measurement). The pattern mirrors the trip-side `readGearChecklist()` / `readEmergencyContact()` readers in `TripDialerWidget.mjs` — same defensive shape, separate dashboard-scoped functions.

### 12.3 Suggestion Priority Matrix (Dashboard v2)

When multiple triggers fire, suggestions sort deterministically by severity tier. The v2 reuses the **same three suggestion surface classes** as the Active-Trip widget: `.tp-sug-box` (info), `.tp-sug-warn` (amber warning), `.tp-sug-succ` (success/positive) — no new CSS classes are introduced.

| Tier | Rule ID | Priority | Plugin | Trigger | Style | Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 0 (Live Trip)** | `active_trip_inprogress` | 12 | `system` | An ACTIVE (started/in-progress) trip is under way (`atDeriveTripState()==='active'` / `mission_deployed_at`) while the dashboard feed would otherwise be empty | Success `.tp-sug-succ` | `[🎯 View Active Trip]` → mounts the Active Trip canvas |
| **Tier 0 (Forward Action)** | `all_set_ready` | 10 | `system` | Fully configured dashboard — no draft, no data gap, no disabled plugins, no active trip (the feed would otherwise be empty) | Success `.tp-sug-succ` | `[🧭 Plan New Trip]` → opens Trip Designer |
| **Tier 1 (Blocking / Safety)** | `no_home_location` | 100 | `geolocation` | No home location configured (`user_location_name` empty AND `user_location_coords` absent) | Warning `.tp-sug-warn` | `[📍 Set Home]` → opens location picker |
| **Tier 2 (Data Gap)** | `gear_closet_empty` | 90 | `gearManager` | `getGearCount()` === 0 | Warning `.tp-sug-warn` | `[🎒 Add Items]` / `[⬆️ Import]` |
| **Tier 2 (Data Gap)** | `favourites_empty` | 88 | `locations` | `getFavourites().length` === 0 | Info `.tp-sug-box` | `[🌟 Add Favourite]` → opens Favourites panel |
| **Tier 2 (Data Gap)** | `no_saved_routes` | 85 | `map` | `td_saved_routes` is empty or absent | Info `.tp-sug-box` | `[🗺️ Save a Route]` → opens Saved Routes panel |
| **Tier 3 (Onboarding)** | `profile_incomplete` | 75 | `system` | No profile name to show AND/OR no avatar/photo (explicit `td_user_profile.name`/`avatarUrl` and `__userIdentity` displayName/photo all absent — the name check never compares against the email prefix, so a legitimately chosen name can't false-positive) | Info `.tp-sug-box` | `[👤 Complete Profile]` → opens Profile panel |
| **Tier 3 (Onboarding)** | `tips_not_started` | 70 | `tips` | `td_tips_viewed` is absent (user never opened Tips) | Info `.tp-sug-box` | `[💡 View Tips]` → opens Tips panel |
| **Tier 3 (Onboarding)** | `achievements_unlocked` | 60 | `achievements` | 3+ achievements in `td_achievements` | Success `.tp-sug-succ` | `[🏅 View Achievements]` → opens Achievements panel |
| **Tier 3 (Prep)** | `draft_in_progress` | 50 | `system` | `td_shell_designer_draft` exists + not stale (see `globalGetDesignerDraft()` staleness window) | Info `.tp-sug-box` | `[🧭 Continue Planning]` → opens Trip Designer |
| **Tier 4 (Contextual)** | `nearby_celestial_event` | 40 | `celestial` | `atComputeLunarPhase()` returns New/Full Moon **or** the Near Events widget has events within 7 days | Success `.tp-sug-succ` | `[🔭 Sky Outlook]` → opens the Celestial Outlook panel |
| **Tier 5 (Discovery)** | `plugins_discover` | 30 | `system` | ≥1 toggleable plugin is off (`window.pluginList`, `location: plugin`, `isCard !== false`, non-developer) | Info `.tp-sug-box` + `.tp-tint-slate` | `[⚙️ Manage Plugins]` → Preferences → plugins section |

> **Design rationale:** these are *onboarding/data-gap* signals, not trip-lifecycle hazards. They fire only on the **Dashboard surface** (the `slot-trip-dialer` mount). On the Active-Trip canvas the §4 rule set owns suggestions exclusively — the §12 feed never renders there, and vice versa (surface-gated, §12.7).

### 12.4 Rule-by-Rule Breakdown

#### Plugin: `geolocation` — Rule `no_home_location`
- **Trigger:** `user_location_name` is empty/whitespace AND `user_location_coords` is absent (no home base configured).
- **Visual:** Warning amber banner (`.tp-sug-warn`, 📍 icon).
- **Actions:** `[📍 Set Home]` opens the location picker (the existing high-accuracy home-location flow the Dashboard hero chips and `NearEventsFullWidget` reuse — no duplicated GPS wrapper); `[✕ Dismiss]` silences via the persistent `td_guide_dashboard_dismissed` key (§12.5).
- **Plugin-off:** rule is silent (no home location can still be set without the geolocation plugin's GPS; the location picker is the fallback).

#### Plugin: `gearManager` — Rule `gear_closet_empty`
- **Trigger:** `window.appDataStore.getGearCount()` returns `0` (or `td_gear_closet` is empty/absent).
- **Visual:** Warning amber banner (`.tp-sug-warn`, 🎒 icon).
- **Actions:** `[🎒 Add Items]` opens the Gear Closet panel; `[⬆️ Import]` opens the gear import dialog (the same `ImportDialog` surface `src/components/ImportDialog.html` provides). `[✕ Dismiss]` silences.
- **Plugin-off:** rule is silent.

#### Plugin: `locations` — Rule `favourites_empty`
- **Trigger:** `window.appDataStore.getFavourites()` returns an empty array (after preload completes).
- **Visual:** Info banner (`.tp-sug-box`, 🌟 icon).
- **Actions:** `[🌟 Add Favourite]` opens the Favourites panel (`FavouritesPanel.mjs`, `mountPanel('favourites')`). `[✕ Dismiss]` silences.
- **Plugin-off:** rule is silent.

#### Plugin: `map` — Rule `no_saved_routes`
- **Trigger:** `td_saved_routes` key is empty or absent (same data source as `SavedRoutesWidget`'s route reader).
- **Visual:** Info banner (`.tp-sug-box`, 🗺️ icon).
- **Actions:** `[🗺️ Save a Route]` opens the Saved Routes panel (`mountPanel('saved-routes')`). `[✕ Dismiss]` silences.
- **Plugin-off:** rule is silent.

#### Plugin: `system` — Rule `profile_incomplete`
- **Trigger:** the user hasn't completed their profile — no profile name to show AND/OR no avatar/photo. Name is only flagged as missing when there is genuinely no name anywhere (`td_user_profile.name` — the Profile panel save — and `__userIdentity.displayName` both absent); the check deliberately does **not** compare against the email prefix, so a user named `alex` with `alex@email.com` is never flagged. The avatar gap is the common case (no account gets a photo by default).
- **Visual:** Info banner (`.tp-sug-box`, 👤 icon). Copy adapts to what's missing: name only, avatar only, or both (three i18n keys, §12.8).
- **Actions:** `[👤 Complete Profile]` opens the Profile panel in the right inspector (`mountPanel('profile')`, falling back to `globalShowPanel('profile')`) — the same surface where the single-name edit persists server-side (`POST /api/auth/profile`). `[✕ Dismiss]` silences under the dashboard-only key (§12.5).
- **Plugin-off:** n/a — profile is core (`system`), never plugin-gated.

#### Plugin: `tips` — Rule `tips_not_started`
- **Trigger:** `td_tips_viewed` is absent from localStorage (the user has never interacted with the Tips widget).
- **Visual:** Info banner (`.tp-sug-box`, 💡 icon).
- **Actions:** `[💡 View Tips]` opens the Tips panel. `[✕ Dismiss]` silences.
- **Plugin-off:** rule is silent.

#### Plugin: `achievements` — Rule `achievements_unlocked`
- **Trigger:** `td_achievements` contains 3+ unlocked achievements (a meaningful threshold — the first few unlocks happen naturally during onboarding, so this fires when the user is meaningfully engaged).
- **Visual:** Success banner (`.tp-sug-succ`, 🏅 icon).
- **Actions:** `[🏅 View Achievements]` opens the Achievements panel (`mountPanel('achievements')`). `[✕ Dismiss]` silences.
- **Plugin-off:** rule is silent.

#### Plugin: `system` — Rule `draft_in_progress`
- **Trigger:** `globalGetDesignerDraft()` returns a non-null, non-stale draft (respects the same 30-day staleness check as `DashboardView.mjs` line 61–65).
- **Visual:** Info banner (`.tp-sug-box`, 🧭 icon).
- **Actions:** `[🧭 Continue Planning]` routes to the Trip Designer via the widget's own `openTripDesigner()` seam (`at-btn-back-designer` click or `globalShellMode.set('designing')`). `[✕ Dismiss]` silences.
- **Note:** when a draft exists, the v2 widget renders *only* this card (no onboarding suggestions) so the grid isn't cluttered with both "add gear" and "continue planning."

#### Plugin: `celestial` — Rule `nearby_celestial_event`
- **Trigger:** `window.atComputeLunarPhase(draft)` returns `phaseName === 'New Moon'` or `'Full Moon'` (same seam as the Active-Trip `celestial_event` rule, §4.2) **or** the Near Events widget's 7-day event window (the same `getMoonEvents` + API event merge the Near Events full panel uses) has events.
- **Visual:** Success banner (`.tp-sug-succ`, ✨/🌕 icon).
- **Actions:** `[🔭 Sky Outlook]` opens the Celestial Outlook inspector panel (`globalShowPanel('celestial')`). `[✕ Dismiss]` silences. (The dedicated Near Events full panel (`mountNearEventsFull`) was retired 2026-09.)
- **Plugin-off:** rule is silent.

#### Plugin: `system` — Rule `plugins_discover`
- **Trigger:** `window.pluginList` (the generated catalogue from `fixtures/plugin-surfaces.json5`) contains ≥1 toggleable user plugin (`location: 'plugin'`, `isCard !== false`, non-developer) that is switched off via `isPluginEnabled()`. This is the **discovery-tier filler** — it keeps the dashboard from looking "out of ideas" once the data-gap rules are handled, and invites the user to explore plugins they may have disabled.
- **Visual:** Info banner with the system slate tint (`.tp-sug-box.tp-tint-slate`, 🔌 icon); the copy lists up to 3 disabled plugin names (count always accurate via `{n}`).
- **Actions:** `[⚙️ Manage Plugins]` opens the Preferences panel's plugins section (`globalOpenPreferencesModal('plugins')`, falling back to `mountPanel('preferences', { section: 'plugins' })` / `globalShowPanel('preferences')` — the same seam as `ProfilePanel.mjs`). `[✕ Dismiss]` silences under the dashboard-only key (§12.5).
- **Plugin-off / degradation:** no catalogue on `window` → silent (the rule never fabricates a plugin list).

#### Plugin: `system` — Rule `all_set_ready`
- **Trigger:** no other dashboard rule fired (no draft — that early-returns to `draft_in_progress` — no data gap, no disabled plugins worth surfacing). It fires only when the dashboard feed would otherwise be empty, i.e. the fully-configured "all set" state.
- **Visual:** Success banner (`.tp-sug-succ`, 🧭 icon).
- **Actions:** `[🧭 Plan New Trip]` routes to the Trip Designer via the widget's `openTripDesigner()` seam (same as `draft_in_progress` / `actContinuePlanning`). `[✕ Dismiss]` silences — in which case the passive `allClearDashboard` all-clear hint (§12.8) returns to the What's-next slot.
- **Rationale:** a fully-configured dashboard must still offer a useful next step rather than look "out of ideas" (same intent as `plugins_discover` but for the case where nothing is disabled); the Plan New Trip card replaces the former passive "All set on the dashboard" hint, which now only shows once this card is dismissed.

#### Plugin: `system` — Rule `active_trip_inprogress`
- **Trigger:** an ACTIVE (started/in-progress) trip is under way via `atDeriveTripState()==='active'` (fallback: `isMissionLocked` / `mission_deployed_at`), AND the dashboard feed would otherwise be empty. The dashboard dialer must be aware of a live trip and never advertise "plan your next adventure" while one is running.
- **Visual:** Success banner (`.tp-sug-succ`, 🎯 icon).
- **Actions:** `[🎯 View Active Trip]` mounts the Active Trip canvas (`globalShellMode.set('deployed')`, falling back to `globalShowPanel('activetrip')`). `[✕ Dismiss]` silences — after which the passive `allClearDashboard` hint / `all_set_ready` card can take the feed.
- **Priority:** outranks `all_set_ready` (12 > 10); data-gap + discovery rules (which describe prep for a future trip) still outrank it, so onboarding gaps surface first.

### 12.5 Suggestion Carousel & Dismissal

- The v2 renders a **single focused suggestion at a time** (highest priority), with `1 of N` counter + `‹`/`›` navigation + inline `[✕ Dismiss]` — reusing the **exact same carousel DOM pattern** as the Active-Trip widget (§4.1, `.tp-sug-nav` / `.tp-sug-counter` / `.tp-sug-nav-btn`).
- Dismissal persistence uses a **separate** key from the Active-Trip widget to avoid cross-context invalidation: `td_guide_dashboard_dismissed` (JSON `string[]`), scoped by the user-level identity (not a trip key, since the dashboard is trip-agnostic). Written on every dismiss; cleared only when the user manually restores via a future "Reset onboarding suggestions" action.
- Carousel state reuses the same `_tpSugIndex` slot property as the trip feed — a slot is only ever one surface at a time, so the two feeds can never share a slot or fight over index state.

### 12.6 Mount Path & Lifecycle

1. **Grid slot:** the dashboard focus grid already contains `slot-trip-dialer` (`WIDGET_GRID_TEMPLATE` in `DashboardView.mjs`, first in `#dw-focus-grid`, `data-widget="TripDialer"`). No new slot or catalogue id.
2. **Mounting:** `WidgetRegistry.mountSlots()` calls the existing `window.mountTripDialerWidget(slotEl, { locale })` — the same registry seam the Active-Trip canvas uses. `detectSurface()` reads the slot id and selects the §12 feed.
3. **Reactive sync:** reuses the widget's existing `_wireLiveSync` seams (`storage` events + the `trip:changed` / `at:draft_saved` / `notes:changed` / `td:gear-closet-changed` / `weather:updated` bus) so dismissal state and item counts update live without a full page reload. A dismissed dashboard card re-mounts the feed immediately via `mountTripDialerWidget(slotEl, props)`.
4. **Unmount:** `unmountTripDialerWidget(slotEl)` clears `slotEl.innerHTML` — same contract as the Active-Trip surface.
5. **Draft detection:** reads the draft via `globalGetDesignerDraft()` (the staleness-aware reader in `DashboardView.mjs`) so a 30-day-old stale draft does not surface a "Continue Planning" card; `props.draft` is the fallback when the global seam is unavailable.

### 12.7 Consistency Invariants (Dashboard vs. Active-Trip feed)

- **Mutually exclusive feeds, one widget:** the §12 dashboard feed and the §§3–11 trip feed never render simultaneously. `detectSurface()` routes each mount to exactly one feed — the Active-Trip canvas (`-at` slot) never renders `tp-dash-sug-*` cards, and the dashboard slot never renders trip-lifecycle cards. A change to the surface contract must be mirrored in both feeds.
- **Shared CSS surface classes:** `.tp-sug-box`, `.tp-sug-warn`, `.tp-sug-succ`, and the `tp-tint-*` plugin tints are defined once in the widget's `TP_CSS` constant. The dashboard feed reuses them verbatim — no new CSS file or inline styles are introduced.
- **Shared i18n prefix** `dashboard.widget.tripDialer.*` with new `dashboard.widget.tripDialerDash.*` keys for the dashboard-only rules (§12.8).
- **Same dismissal seam** (`dismissSuggestionId` pattern) with a separate storage key (`td_guide_dashboard_dismissed`) so dashboard dismissals never invalidate trip dismissals or vice versa.

### 12.8 i18n Key Index (Dashboard v2 additions)

All keys follow the flat-key pattern in `DashboardView.html`'s i18n dict (§9, `dashboard.widget.tripDialer.*`):

| Key | EN | ES |
|---|---|---|
| `dashboard.widget.tripDialerDash.title` | Trip Dialer | Sintonizador de Viaje |
| `dashboard.widget.tripDialerDash.emptyGearCloset` | Your gear closet is empty. Add items or import to track what you carry. | Tu armario de equipo está vacío. Añade artículos o importa para rastrear lo que llevas. |
| `dashboard.widget.tripDialerDash.actAddGear` | 🎒 Add Items | 🎒 Añadir Artículos |
| `dashboard.widget.tripDialerDash.actImportGear` | ⬆️ Import | ⬆️ Importar |
| `dashboard.widget.tripDialerDash.emptyFavourites` | You have no favourite locations saved. Add places to build your go-to spots. | No tienes ubicaciones favoritas guardadas. Añade lugares para crear tus puntos habituales. |
| `dashboard.widget.tripDialerDash.actAddFavourite` | 🌟 Add Favourite | 🌟 Añadir Favorito |
| `dashboard.widget.tripDialerDash.noSavedRoutes` | No saved routes yet. Save routes to plan future adventures. | Aún no tienes rutas guardadas. Guarda rutas para planificar futuras aventuras. |
| `dashboard.widget.tripDialerDash.actSaveRoute` | 🗺️ Save a Route | 🗺️ Guardar Ruta |
| `dashboard.widget.tripDialerDash.profileIncompleteName` | Add your name to personalize your dashboard. | Añade tu nombre para personalizar tu panel. |
| `dashboard.widget.tripDialerDash.profileIncompleteAvatar` | Add a profile photo to personalize your dashboard. | Añade una foto de perfil para personalizar tu panel. |
| `dashboard.widget.tripDialerDash.profileIncompleteBoth` | Add your name and a profile photo to personalize your dashboard. | Añade tu nombre y una foto de perfil para personalizar tu panel. |
| `dashboard.widget.tripDialerDash.actCompleteProfile` | 👤 Complete Profile | 👤 Completar Perfil |
| `dashboard.widget.tripDialerDash.noTipsViewed` | Haven't checked the travel tips yet? Quick safety & prep advice inside. | ¿Aún no has revisado los consejos de viaje? Consejos rápidos de seguridad y preparación dentro. |
| `dashboard.widget.tripDialerDash.actViewTips` | 💡 View Tips | 💡 Ver Consejos |
| `dashboard.widget.tripDialerDash.achievementsUnlocked` | {n} achievements unlocked. Check your progress and what's next. | Has desbloqueado {n} logros. Revisa tu progreso y qué sigue. |
| `dashboard.widget.tripDialerDash.actViewAchievements` | 🏅 View Achievements | 🏅 Ver Logros |
| `dashboard.widget.tripDialerDash.draftInProgress` | You have a trip draft in progress. Continue planning when you're ready. | Tienes un borrador de viaje en progreso. Continúa planificando cuando estés listo. |
| `dashboard.widget.tripDialerDash.actContinuePlanning` | 🧭 Continue Planning | 🧭 Continuar Planificando |
| `dashboard.widget.tripDialerDash.noHomeLocation` | No home location is set. Set your base for weather, sunrise, and trip insights. | No se ha configurado tu ubicación base. Configura tu base para el clima, amaneceres y perspectivas de viaje. |
| `dashboard.widget.tripDialerDash.actSetHome` | 📍 Set Home | 📍 Configurar Base |
| `dashboard.widget.tripDialerDash.nearbyCelestialEventNew` | New Moon tonight — optimal dark skies for stargazing. | Luna Nueva esta noche — cielos oscuros óptimos para observar estrellas. |
| `dashboard.widget.tripDialerDash.nearbyCelestialEventFull` | Full Moon tonight — bright moonlight along the route. | Luna Llena esta noche — luz de luna brillante a lo largo de la ruta. |
| `dashboard.widget.tripDialerDash.actSkyOutlook` | 🔭 Sky Outlook | 🔭 Perspectiva del Cielo |
| `dashboard.widget.tripDialerDash.allClearDashboard` | All set on the dashboard. Ready to plan your next adventure? (passive fallback What's-next hint — shows only once `all_set_ready` is dismissed) | Todo listo en el panel. ¿Listo para planificar tu próxima aventura? |
| `dashboard.widget.tripDialerDash.allSetReady` | Everything's ready. Plan your next adventure. | Todo está listo. Planifica tu próxima aventura. |
| `dashboard.widget.tripDialerDash.actPlanTrip` | 🧭 Plan New Trip | 🧭 Planificar Nuevo Viaje |
| `dashboard.widget.tripDialerDash.activeTripInProgress` | Your trip is live — track progress on the Active Trip surface. | Tu viaje está en marcha — haz seguimiento en la superficie de Viaje Activo. |
| `dashboard.widget.tripDialerDash.actViewActiveTrip` | 🎯 View Active Trip | 🎯 Ver Viaje Activo |

---

## 13. Trip Dialer & Mission Navigator V2 Innovations & Suggestions

### 13.1 Visual & UX Enhancements (V2 Target)

> **Status legend:** ✅ Shipped · 🚧 In Progress (partially shipped) · 📋 Planned (spec-only — not built). This section is the V2 roadmap; it is *not* a description of the shipped widget, and colors here map to the token system in §4.1 (no one-off neon/pastel values).

1. **5-Pillar Arc Radar & Hex Ring** — 📋 **Planned**
   - Would replace the static linear progress bar with an interactive multi-segment arc/ring (Route, Weather, Gear, Pitch, Crew).
   - Each arc segment glows in real-time according to status (`success` = optimal, `warning` = caution/gap, `critical` = hazard/blocker, muted = n/a).
   - Tapping an arc segment directly inspects that pillar without opening the full inspector sheet.

2. **Interactive Weather Window Departure Ribbon (Micro Sparkbar)** — ✅ **Shipped** (hourly-data mode; text diff is the fallback)
   - Direct inline visual timeline in the `weather_shift` compare panel.
   - Displays a 12-hour hourly weather bar chart (precipitation probability gradient + temperature curve) when the weather payload carries hourly data; the text diff remains the fallback without it.
   - The recommended hour is highlighted with the standard success/accent tokens in the compare panel (the mockup's "neon green bounding box" maps to these tokens — no hardcoded neon color), with 1-tap `[⚡ Apply Recommended]`.

3. **Dynamic Terrain & Waypoint Elevation Profile (Active Phase)** — 📋 **Planned**
   - Would replace the horizontal dot stepper with an interactive mini elevation track.
   - Shows current position on the trail slope, upcoming elevation delta (e.g. `+340m ascent to Pass`), next water refill milestone with live distance countdown, and daylight remaining countdown.
   - Pips pulse with trail status (departed, in-transit, summit, camp).

4. **Multi-Hazard Ambient Shimmers** — 🚧 **In Progress** (hazard shimmer shipped; per-condition variants planned)
   - Shipped: `.tp-sug-warn` / `.tp-sug-red` cards already carry a pulsing hazard shimmer (`tpHazardShimmer`) and amber/red glow.
   - 📋 **Sub-zero / Frost Warning:** subtle crystalline cyan frosted border shimmer (would use the `--accent`/ice tokens, not a one-off color).
   - 📋 **Heatwave / Dehydration Alert:** warm solar amber-crimson gradient flare with dynamic water burn rate indicator.
   - 📋 **Gale / Lightning Exposure:** dynamic high-contrast hazard pulse.

5. **Optimistic 1-Tap Actions & 5-Second Undo Toast** — 🚧 **In Progress** (1-tap shipped; undo deliberately deferred)
   - ✅ Actions like "Pack All (N)" or "Shift Start Window" apply instantly with feedback toasts and optimistic state updates.
   - 📋 The floating 5-second undo toast is **deliberately excluded** (user decision 2026-08) — no undo affordance is planned for now.

6. **Post-Trip Debrief & Gear Utility Analytics (Wrap Phase)** — 📋 **Planned**
   - Visual breakdown of "Base Weight Carried vs Gear Actually Utilized" (Packsmarter Index).
   - Weather Accuracy Delta: Compares forecasted vs experienced trailhead conditions.
   - 1-Tap "Export to Trail Journal / Share Debrief Card" with social & community stats format.

