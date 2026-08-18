# Active Trip Engineering Plan: Ultralight & On-Field PR Roadmap

**Target Area:** Active Trip Workspace (Steps 1–5), Inspector Companion Panels, and Focus Grid Widgets  
**Associated Source Files:**
- `src/views/ActiveTripView.mjs`
- `src/views/widgets/WeatherFullWidget.mjs`
- `src/views/widgets/GearPackWidget.mjs` / `src/views/widgets/GearPackCore.mjs`
- `src/views/widgets/ActiveTripFullWidget.mjs`
- `src/views/widgets/JournalFullWidget.mjs` / `src/views/widgets/JournalWidget.mjs`
- `src/views/widgets/SummaryFullWidget.mjs` / `src/views/widgets/DebriefWidget.mjs`
- `proposal/active_trip_missing_widgets_mockup.html`

---

## 1. Executive Summary & Strategy

The Trip Dialed Active Trip flow operates in 5 consecutive steps:
1. **Conditions (`weather`)**
2. **Gear Packing (`gear`)**
3. **Start Trip / Depart (`start` / `trail`)**
4. **Journal (`journal`)**
5. **Summary & Debrief (`summary`)**

This roadmap details the specialized **Ultralight (UL) and On-Field execution features** across all 5 steps, answering key functional specifications:
- **Multi-Day 24h Visual Weather Timeline:** Seamless day-switching (Day 1 / Day 2 / Day 3) with SVG temperature gradient waves, Coldest Dawn dip, Midday Heat peak, **Recommended Departure (06:30 AM)** and **Camp Pitch Arrival (18:15 PM)** visual pins and active trekking bands.
- **On-Trail Water Waypoint Radar:** Automated OSM/GPX extraction + pre-trip route editing + on-trail quick add.
- **Interactive Waypoint Check-In:** Live trail pace tracking and auto-advancing milestone sequence.
- **Rapid Dead-Weight Tagger:** Categorized extension of the packed gear checklist with real-time dead-weight penalty calculations.

> **Exclusions per user direction:**
> - ❌ Voice memos / audio recording
> - ❌ Photo uploading / media attachments
> - ❌ Crew weight sharing / multi-user weight split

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

### B. On-Trail Water Waypoint Radar (Data Ingestion & Management)
* **1. Automated GPX / OpenStreetMap (OSM) Scan:** Queries OSM Overpass for water POIs within a $500\text{m}$ corridor along the trail (`natural=spring`, `waterway=stream`, `amenity=drinking_water`, `water=lake`).
* **2. Pre-Trip Route Editor:** Review, assign flow reliability (*Reliable*, *Seasonal*, *Dry*), and required carry volume in Trip Designer.
* **3. On-Trail "＋ Add Water Point" & Rescan Tool:** Direct field modal for logging new water sources on the fly.

### C. Interactive Waypoint Arrival Check-In
* Tracks current milestone in sequence (e.g. `Mile 4.2: Crystal Spring` $\to$ `Mile 9.8: Shadow Creek Pass`).
* Single tap on **"📍 Mark Arrived"**:
  1. Stamps actual arrival time.
  2. Calculates pace variance against itinerary (e.g. `+12 min ahead of schedule`).
  3. Auto-advances the tracker to the next milestone with updated remaining distance and ETA.

### D. Rapid Dead-Weight Tagger Architecture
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
│ PR-AT.2: Consumables (Food/Fuel) Calculator & Water Carry Split        │
│ PR-AT.3: Water Waypoint Radar, Interactive Check-In & AMOLED Mode      │
│ PR-AT.4: Categorized Rapid Dead-Weight Tagger & Safety Gear Exception  │
│ PR-AT.5: UL Shakedown Debrief Report, Trail Efficiency & LighterPack   │
└────────────────────────────────────────────────────────────────────────┘
```

---

### PR-AT.1: Step 1 (Conditions) — Multi-Day 24h Timeline & Depart/Camp Pins
* Multi-day date selector (`Day 1`, `Day 2`, `Day 3`).
* 24h multi-variable SVG temperature gradient wave with cold dip & heat peak callouts.
* 🚀 **Recommended Depart** and ⛺ **Recommended Camp Pitch** timeline pins and active trekking band.
* Alpine elevation lapse-rate calculator ($-6.5^\circ\text{C}/1000\text{m}$).
* Hourly rain bars ($mm/h$) and peak gust indicators ($km/h$) with hover scrubbing telemetry HUD.

### PR-AT.2: Step 2 (Gear Pack) — Consumables (Food/Fuel) & Water Carry HUD
* Consumables calculator: Food calories/day $\to$ grams ($3,000\text{ kcal} \approx 680\text{g/day}$) and canister fuel sizing.
* Water carry slider: Dynamically adds initial water liters to Total Pack Weight (TPW) without altering Base Pack Weight (BPW).
* Pre-departure luggage scale quick-check field ($-\Delta$ calculation).

### PR-AT.3: Step 3 (Start Trip) — Water Radar, Check-In & AMOLED Mode
* OSM / GPX water POI parser and manual *"＋ Add Water Point"* modal.
* Interactive waypoint arrival check-in with pace variance and auto-advance to next target.
* AMOLED pure black low-power theme toggle for battery preservation and direct sunlight readability.

### PR-AT.4: Step 4 (Journal) — Categorized Dead-Weight Tagger
* Populates packed items from Step 2 into categorized groups.
* 3-way toggle per item (`Used` / `Dead Weight` / `Safety Insurance`).
* Real-time dead-weight tallying ($g$ and $\%$ of BPW).
* Milestone-linked text note logging.

### PR-AT.5: Step 5 (Summary) — UL Shakedown Debrief & LighterPack Export
* Post-trip UL Shakedown report: Total dead weight carried, potential next BPW, and top 3 recommended items to drop/swap.
* Trail efficiency ratio: Moving time vs. Stopped rest time.
* One-click LighterPack / Reddit `r/Ultralight` markdown exporter.
