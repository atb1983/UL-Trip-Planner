# Active Trip Flow Specification & UX Architecture

**Target View:** `ActiveTripView` (`src/views/ActiveTripView.mjs`)  
**Associated Subsystems:** `RailMounts.mjs`, `WidgetRegistry.mjs`, `ChromeMounts.mjs`, `HeroRing.mjs`, `TripTimeAdvisor.mjs`  
**Status:** Comprehensive Analysis & Recommended Step-by-Step Blueprint

---

## 1. Executive Summary & Flow Evaluation

### Is the current flow good? Does it make sense?
**Yes, the foundational architecture is solid and follows modern progressive disclosure principles.**  
Splitting the deployed workspace into a 5-step sequential journey (`Weather` → `Gear` → `Depart` → `Trail` → `Summary`) ensures the user is guided from pre-flight safety checks to physical pack verification, field execution, and post-trip debrief without feeling overwhelmed.

### Key Strengths of the Current Design:
1. **Dynamic Stepper + CTA Coupling:** The top hero features an interactive 5-step roadmap (`#at-rm-stepper`) with the deploy CTA button (`#at-deploy-btn`) dynamically positioned under the active step.
2. **Dual-Grid Focus Architecture:** The canvas dynamically reorganizes widgets between `#ov-focus-grid` (what to do *right now*) and `#ov-secondary-grid` ("Everything Else").
3. **Contextual Right Inspector:** The right sidebar automatically switches between the Weather Briefing, Gear Pack Weight/Category breakdown, Trip Journal, and Map preview depending on the active stage.

### Areas for Improvement (Gaps Identified):
1. **Step 3 (Depart / Ready):** Currently drops back to default widgets rather than presenting a crisp, consolidated "Pre-Flight Clearance" checklist.
2. **Step 4 (Trail / In-Mission):** `AT_STEP_FOCUS_SLOTS['trail']` currently falls back to `null` (shows pre-planning widgets like Pitch and Insights, while the Map, Celestial, and live field tracking are hidden or in secondary).
3. **Step 5 (Summary / Debrief):** `AT_STEP_FOCUS_SLOTS['summary']` is `null`, and `slot-debrief-at` starts hidden (`display:none`).
4. **Left Rail ↔ Stepper Sync:** When advancing through the stepper, the active rail tab should automatically sync with the right inspector and step context.

---

## 2. Comprehensive Step-by-Step UX Specification

Below is the complete specification for what to show across **Header / Hero**, **Focus Grid**, **Secondary Grid**, **Left Sidebar (Rail)**, and **Right Inspector** at each step.

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│ TOPBAR: Home Location · Live Weather/Sun Times · User Profile · Notifications                    │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ CANVAS HEAD: ← Dashboard | ← Trip Designer               Active Trip                             │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ HERO BANNER:                                                                                     │
│  [Icon] Trip Name & Duration     [Live Wx Block]     [Mission Score Ring]   [⋯ Menu]             │
│  Chips: 📍 Where · 🏔️ Activity · 👤 Crew · 📅 When · ⏱️ Duration · ⚡ Intensity · 📏 Distance      │
│  Stepper: [ 🌤️ Weather ] ➔ [ 🎒 Gear ] ➔ [ 🚀 Depart ] ➔ [ 🥾 Trail ] ➔ [ 📊 Summary ]           │
│  CTA:     [ Dynamic Step Action Button (aligned under active step) ]                             │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ CATEGORY FILTERS: [All] [Weather] [Planning] [Gear] [Activity] [Trips]       [⚙ Customize]       │
├──────────────┬─────────────────────────────────────────────────────────────┬─────────────────────┤
│ LEFT RAIL    │ MAIN CANVAS GRID                                            │ RIGHT INSPECTOR     │
│ (Sidebar)    │                                                             │ (Side Column)       │
│              │ 🎯 FOCUS SECTION (What to do right now)                     │                     │
│ [📋 Briefing]│ ┌───────────────────────────┐ ┌───────────────────────────┐ │ [Contextual Panel:  │
│ [🎒 Gear]    │ │ Focus Card 1              │ │ Focus Card 2              │ │  Briefing / Gear /  │
│ [🌍 Active]  │ └───────────────────────────┘ └───────────────────────────┘ │  Journal / Debrief] │
│ [📓 Journal] │                                                             │                     │
│ [📊 Summary] │ 📋 EVERYTHING ELSE SECTION (Collapsible)                    │ [🗺️ Trip Map Card] │
│              │ ┌───────────────┐ ┌───────────────┐ ┌───────────────┐       │                     │
│ ──────────── │ │ Sec Card 1    │ │ Sec Card 2    │ │ Sec Card 3    │       │                     │
│ [⚙️ Settings]│ └───────────────┘ └───────────────┘ └───────────────┘       │                     │
└──────────────┴─────────────────────────────────────────────────────────────┴─────────────────────┘
```

---

### Step 1: 🌤️ Weather Briefing & Risk Confirmation

> **Goal:** Validate environmental conditions, review safety advisories, and confirm the weather forecast before touching gear.

| Component | State / Content |
|---|---|
| **Stepper Status** | `Weather` is **Active** (`badge: "--"`). Other steps are locked (`🔒`). |
| **Deploy CTA** | • With warnings: `⚠️ ACKNOWLEDGE [N] WEATHER WARNINGS`<br>• No warnings: `→ CONFIRM FORECAST (STEP 1/2)` |
| **Left Sidebar (Rail)** | **Briefing** (`briefing`) tab selected. |
| **Focus Grid (Primary)** | 1. **Weather Forecast Widget (`slot-weather-at`)** — Hourly/daily curve, precip chance, temp range.<br>2. **Insights & Advisories (`slot-insights-at`)** — High/medium environmental risks & tips.<br>3. **Mission Weather Score (`slot-score-at`)** — Calculated weather & safety readiness score. |
| **Secondary Grid** | `Advice`, `Lunar Phase`, `Celestial Outlook`, `Trends`, `Mission Tips`. |
| **Right Inspector** | **📋 Briefing Panel:** Comprehensive conditions breakdown, wind gusts, UV index, sunrise/sunset, and trail alerts.<br>**🗺️ Trip Map Preview:** Route overview with elevation baseline. |

---

### Step 2: 🎒 Gear Packing & Weight Check

> **Goal:** Verify and pack items in the Gear Closet / Pack list, check base weight vs. category targets, and ensure no essential items are missing.

| Component | State / Content |
|---|---|
| **Stepper Status** | `Weather` is **Done** (`✓`). `Gear` is **Active** (`badge: "--"` or `"Packed"`). Depart is `Ready` or `🔒`. |
| **Deploy CTA** | `🎒 PACK GEAR LIST (STEP 2/2)` (Clicking opens packing checklist; completes when packed). |
| **Left Sidebar (Rail)** | **Gear Pack** (`gear-checklist`) tab selected. |
| **Focus Grid (Primary)** | 1. **Gear Pack Checklist Widget (`slot-gearpack-at`)** *(Span 2 cols)* — Interactive checklist with category groupings, pack toggles, worn vs pack weights, and quick-filter buttons. |
| **Secondary Grid** | `Insights`, `Score`, `Weather`, `Lunar`, `Advice`, `Mission Tips`. |
| **Right Inspector** | **🎒 Gear Pack Panel (Stacked Cards):**<br>• **Weight Breakdown Card (`#at-side-gear-weight`):** Base weight, consumable weight, total pack weight ring with UL threshold indicators.<br>• **Category Breakdown Card (`#at-side-gear-category`):** Weight distribution across Shelter, Sleep, Kitchen, Clothing, Electronics. |

---

### Step 3: 🚀 Departure & Pre-Flight Clearance

> **Goal:** Final Go/No-Go readiness check right before heading to the trailhead.

| Component | State / Content |
|---|---|
| **Stepper Status** | `Weather` is **Done** (`✓`). `Gear` is **Done** (`✓`). `Depart` is **Active** (`badge: "Ready"`). |
| **Deploy CTA** | `🚀 START TRIP (DEPART)` (Green / Ready pulsing state). |
| **Left Sidebar (Rail)** | **Active** (`active`) or **Briefing** tab selected. |
| **Focus Grid (Primary)** | 1. **Today / Departure Summary (`slot-today-at`)** — Start time, trailhead coordinates, crew check.<br>2. **Pitch / Emergency Plan (`slot-pitch-at`)** — Emergency contacts, bail-out points, water sources.<br>3. **Hydration Target (`slot-hydration-at`)** — Initial water carry calculation based on temp & distance. |
| **Secondary Grid** | `Weather`, `Score`, `GearPack`, `Lunar`, `Celestial`, `Trends`, `Mission Tips`. |
| **Right Inspector** | **📋 Briefing / Departure Panel:** Trailhead weather, route overview, expected departure timeline.<br>**🗺️ Trip Map Preview:** Active GPS / Start marker and trail overlay. |

---

### Step 4: 🥾 On Trail (Active Trip Mode)

> **Goal:** In-field navigation, elapsed time & pace tracking, water consumption logging, and day journal entries.

| Component | State / Content |
|---|---|
| **Stepper Status** | `Weather` (`✓`), `Gear` (`✓`), `Depart` (`✓`). `Trail` is **Active** (`badge: "Active"`). |
| **Deploy CTA** | `🏁 FINISH TRIP` (Advances trip to debrief/summary when completed). |
| **Left Sidebar (Rail)** | **Active** (`active`) or **Journal** (`journal`) tab selected. |
| **Focus Grid (Primary)** | 1. **Trail Timer & Pace (`slot-timer-at`)** — Stopwatch/elapsed timer, daylight remaining countdown.<br>2. **Route Elevation & Distance (`slot-elevation-at` / `slot-map-at`)** — Interactive elevation profile with current waypoint.<br>3. **Hydration Tracker (`slot-hydration-at`)** — Quick +/- sip log and refill reminders.<br>4. **Today's Trail Conditions (`slot-today-at`)** — Real-time weather, heat index, sunset alert. |
| **Secondary Grid** | `GearPack`, `Lunar`, `Celestial`, `Debrief (Draft)`, `Insights`. |
| **Right Inspector** | **📓 Trip Journal Panel:** Day selector (`D0`, `D1`, `D2`, `+`), mood selector (😃, 😐, 😫), audio/text quick notes, photo logger.<br>**🗺️ Trip Map Preview:** Interactive Leaflet route map with topo contours and elevation tracker. |

---

### Step 5: 📊 Trip Debrief & Summary

> **Goal:** Record post-trip reflections, compare planned vs. actual stats, unlock achievements, and archive to Trip History.

| Component | State / Content |
|---|---|
| **Stepper Status** | `Weather` (`✓`), `Gear` (`✓`), `Depart` (`✓`), `Trail` (`✓`). `Summary` is **Active** (`badge: "✓"`). |
| **Deploy CTA** | `📄 VIEW SUMMARY` or `💾 ARCHIVE TO TRIP HISTORY`. |
| **Left Sidebar (Rail)** | **Summary** (`summary`) tab selected. |
| **Focus Grid (Primary)** | 1. **Trip Debrief (`slot-debrief-at`)** — Planned vs actual time, pack weight accuracy, gear rating (used vs unused).<br>2. **Trip Summary Score & Metrics (`slot-score-at` / `slot-summary-at`)** — Final mission score, total distance, total elevation gain.<br>3. **Journal Memories (`slot-summary-at`)** — Complete timeline of trip notes, photos, and moods. |
| **Secondary Grid** | `Lifetime Stats`, `Achievements`, `Gear Optimizer`, `Trends`. |
| **Right Inspector** | **📊 Summary Panel:** Comprehensive PDF export CTA, Share Trip link, Strava/GPX export, and permanent Archive button. |

---

## 3. Recommended Code Improvements in `ActiveTripView.mjs`

To implement this flow cleanly, update `AT_STEP_FOCUS_SLOTS` in `src/views/ActiveTripView.mjs`:

```javascript
// Step → widgets that belong in the FOCUS grid per trip phase
var AT_STEP_FOCUS_SLOTS = {
  'weather': [
    'slot-weather-at', 
    'slot-insights-at', 
    'slot-score-at'
  ],
  'gear': [
    'slot-gearpack-at'
  ],
  'start': [
    'slot-today-at', 
    'slot-pitch-at', 
    'slot-hydration-at', 
    'slot-score-at'
  ],
  'trail': [
    'slot-timer-at', 
    'slot-today-at', 
    'slot-hydration-at', 
    'slot-elevation-at'
  ],
  'summary': [
    'slot-debrief-at', 
    'slot-score-at', 
    'slot-summary-at'
  ]
};
```

And ensure `atWireStepper` triggers corresponding rail tab activations:
- `weather` ➔ `globalShowPanel('briefing')`
- `gear` ➔ `globalShowPanel('gear-checklist')`
- `start` ➔ `globalShowPanel('briefing')`
- `trail` ➔ `globalShowPanel('journal')` or `globalShowPanel('map')`
- `summary` ➔ `globalShowPanel('summary')`

---

## 4. Shared Utilities

### 4.1 TripTimeAdvisor

`src/utils/TripTimeAdvisor.mjs` is the single source of truth for sunrise/sunset and recommended depart/camp/return times. All Active Trip, Trip Designer, Briefing Panel, and Weather Timeline surfaces route through it.

**Consumers:**
- `TripDesignerView.mjs` — `tdComputeSunTimes` delegates to `TripTimeAdvisor.computeSunTimes`
- `BriefingPanel.mjs` — `_brCampTimeFromStart` / `_brReturnTimeFromDraft` delegate to `TripTimeAdvisor.recommendedCamp` / `recommendedReturn`
- `ActiveTripFullWidget.mjs` — solar hero times and "Use suggested start" button use `recommendedDepartFromRaw` / `recommendedCampFromRaw`

### 4.2 Weather Thresholds

`src/views/ActiveTripView.mjs` defines module-scoped `WX_THRESH` to keep score deductions and hero warning chips aligned:

```js
var WX_THRESH = {
  WIND: 30,
  RAIN: 30,
  COLD: 2,
  UV: 8
};
```

Three consumers share these constants:
- `atComputeTripScore` — computes the score number + deductions array; blends in the Pitch score (15% campsite quality) when available
- `atHydrateScoreCard` — renders the score card visual breakdown (same thresholds and penalty values)
- `atHydrateHeroWeather` — renders the hero warning chips

`atDeriveAdvisories` is intentionally separate — it produces narrative advisories (season/crew/intensity) rather than sensor-driven thresholds.

### 4.3 Pitch Score

`PitchWidget.mjs` and `PitchFullWidget.mjs` both define `_computePitchScore(data)` — a campsite-quality score (15–100) based on wind speed, rain probability, temperature, and moon illumination. Exposed as `window._computePitchScore` for the trip score blend.

Blend: `finalScore = round(weatherScore × 0.85 + pitchScore × 0.15)` — only when live weather + pitch function are available.
