# Gear Staging Specification: Canvas Workhorse + Sidebar HUD Architecture

**Status:** Approved Architecture Spec  
**Author:** AI Pair Programmer / Trip Dialed Team  
**Scope:** [`src/views/widgets/GearPackWidget.mjs`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/widgets/GearPackWidget.mjs), [`src/views/widgets/PackWeightSummaryFullWidget.mjs`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/widgets/PackWeightSummaryFullWidget.mjs), [`src/views/ActiveTripView.mjs`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/ActiveTripView.mjs), [`src/views/ActiveTripView.html`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/ActiveTripView.html)  
**Related Docs:** [`docs/trip-designer-handoff-ux-tasks.md`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/docs/trip-designer-handoff-ux-tasks.md), [`docs/active-trip-ux-audit-and-recommendations.md`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/docs/active-trip-ux-audit-and-recommendations.md)

---

## 1. Executive Summary & Problem Statement

### 1.1 The Problem with "Sidebar-Only" Packing
Expedition gear checklists for multi-day trips typically contain 25 to 50 items across multiple categories (Shelter, Sleep, Clothing, Kitchen, Water/Filtration, Electronics, First Aid). 

Confining this entire checklist to a narrow 360px sidebar causes severe usability breakdowns:
* **Horizontal Truncation:** Item names, weights, and weather tags get cut off.
* **Vertical Fatigue:** Continuous vertical scrolling loses category context.
* **Disconnected Analytics:** Total pack weight calculations roll off-screen as the user scrolls down the list.

### 1.2 The Solution: Dual-Pane "Workhorse + HUD" Architecture
We decouple the **checklist management** from the **real-time weight analytics**:
1. **Main Canvas (The Workhorse):** A spacious, multi-column inventory widget (`slot-gearpack-at`, `span-2`) displaying full item details, categories, weather-triggered tags, and interactive checkboxes.
2. **Right Sidebar (The Live HUD):** A dedicated, sticky expedition monitor showing live weight accumulation, target goal comparison, safety sanity checks, and the primary completion trigger (`[ ✓ Confirm Gear Packed ]`).

---

## 2. Visual Layout & Dual-Pane Architecture

```
┌─────────────────────────────────────────────────────────────────┬───────────────────────────────┐
│                 MAIN CANVAS (Wide Workhorse)                    │    SIDEBAR (Live Weight HUD)  │
│                                                                 │                               │
│  🎒 EXPEDITION GEAR CHECKLIST (span-2)                          │  ⚖️ LIVE PACK WEIGHT HUD      │
│  [All (24)] [Shelter (2)] [Sleep (3)] [Clothing (6)] [Kitchen]  │                               │
│                                                                 │  ┌─────────────────────────┐  │
│  ┌───────────────────────────────────────────────────────────┐  │  │  6.20 kg / 7.00 kg Goal │  │
│  │ ☑ Ultralight Tent (1P)            850 g   [Shelter]       │  │  │  🟢 -0.80 kg Under Goal │  │
│  │ ☑ 20°F Down Quilt                 620 g   [Sleep]         │  │  └─────────────────────────┘  │
│  │ ☑ Down Puffy Jacket               310 g   [MUST: -2°C] ⚠️ │  │                               │
│  │ ☐ Rain Shell 2.5L                 195 g   [AUTO: 20% PoP] │  │  📊 Weight Breakdown:         │
│  │ ☑ Titanium Pot 750ml + Stove      145 g   [Kitchen]       │  │   • Base Weight:    4.80 kg   │
│  │ ☑ Sawyer Squeeze Filter            85 g   [Water]         │  │   • Consumables:    1.40 kg   │
│  │ ☑ First Aid & Repair Kit          110 g   [Safety]        │  │   • Worn Items:     1.10 kg   │
│  └───────────────────────────────────────────────────────────┘  │                               │
│                                                                 │  ⚠️ Safety Readiness:         │
│  [ ➕ Add Custom Item ]      [ 📥 Import from Closet ]           │   • 21 / 22 Items Packed      │
│                                                                 │   • 1 MUST Item Remaining     │
│                                                                 │                               │
│                                                                 │  [ ✓ Confirm Gear Packed ]    │
└─────────────────────────────────────────────────────────────────┴───────────────────────────────┘
```

---

## 3. Detailed Component Specifications

### 3.1 Main Canvas: `GearPackWidget` (`slot-gearpack-at`)
* **Grid Placement:** Mounted into `slot-gearpack-at` with class `span-2` for full horizontal span.
* **Category Navigation:** Top chip filter bar (`All`, `Shelter`, `Sleep`, `Clothing`, `Cooking`, `Water`, `Safety`, `Electronics`).
* **Item Row Anatomy:**
  * **Checkbox:** Accessible button/input (`aria-checked="true|false"`).
  * **Item Title & Description:** Full un-truncated product name (e.g. *Durston X-Mid 1 Solid*).
  * **Category Chip:** Muted badge indicating category.
  * **Weather Badges:**
    * `[ MUST ]` (Red/Amber): Critical safety items based on forecast extremes (e.g. temps $< 0^\circ\text{C}$).
    * `[ AUTO ]` (Blue/Teal): Precautionary items based on precipitation, wind, or sun exposure.
  * **Item Weight:** Formatted in user preference (`g`, `oz`, `kg`, `lbs`).
  * **Worn Toggle (Optional):** Allows marking clothes/boots as *Worn* (excluded from Base Pack Weight).
* **Batch Controls:** `[ Mark All Category Packed ]`, `[ Reset Category ]`.

---

### 3.2 Right Sidebar: `PackWeightSummaryFullWidget` (The Live HUD)
Mounted into `#shell-inspector` via `globalRightInspector.mountPanel('pack-weight-summary')` when the user is on Step 2 (Gear).

* **Module 1: Live Pack Weight vs. Goal Meter**
  * Reads target weight from trip draft (`draft.packWeight` set in Trip Designer).
  * Calculates current packed weight in real-time.
  * Displays delta status:
    * Under Target: `🟢 -0.80 kg under goal (Within Target)`
    * Over Target: `⚠️ +0.45 kg over target (Ultralight limit exceeded)`
* **Module 2: Tri-Part Weight Breakdown Donut / Meter**
  * **Base Weight:** Non-consumable gear in pack (shelter, sleep, kitchen, spare clothes).
  * **Consumables:** Food, fuel, and carry water (calculated from trip duration & water sources).
  * **Worn Weight:** Clothes worn on body, trekking poles, trail shoes.
* **Module 3: Pre-Flight Safety Sanity Guard**
  * Evaluates if any `MUST` item is unchecked.
  * Displays warning callout: *"⚠️ 1 safety-critical item unpacked: Rain Shell"*.
* **Module 4: Primary Confirmation Action**
  * Sticky bottom button: `[ ✓ Confirm Gear Packed (21/22) ]`.
  * **Click Behavior:**
    1. Sets `tdTripConfirmState.packedComplete = true`.
    2. Persists to `localStorage` (`td_active_trip_confirm_state`).
    3. Triggers pop animation on `#rm-step-gear` in the stepper.
    4. Shows toast: *"✓ Gear packed & verified"*.
    5. Advances stepper and active CTA to **Step 3: Depart** (`🚀 START TRIP`).

---

## 4. Real-Time Reactive Data Flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Canvas as GearPackWidget (Canvas)
    participant Store as GearStore / LocalStorage
    participant Sidebar as PackWeightSummary (Sidebar HUD)
    participant Stepper as ActiveTripView Stepper & CTA

    User->>Canvas: Toggles Item Checkbox (e.g. Puffy Jacket)
    Canvas->>Store: Updates 'td_gear_checklist' & item.packed=true
    Canvas-->>Sidebar: Fires 'td:gear-pack-change' CustomEvent
    Sidebar->>Sidebar: Recalculates Total Weight, Base Weight & MUST items
    Sidebar->>Sidebar: Updates Live Gauge, Donut & Delta to Goal
    User->>Sidebar: Clicks [ ✓ Confirm Gear Packed ]
    Sidebar->>Store: Sets tdTripConfirmState.packedComplete = true
    Sidebar->>Stepper: Calls globalUpdateTripUI()
    Stepper->>Stepper: Step 2 turns ✓; CTA shifts to [ 🚀 START TRIP ]
```

---

## 5. Responsive Behavior Across Viewports

| Viewport | Main Canvas Presentation | Sidebar / HUD Presentation |
| :--- | :--- | :--- |
| **Desktop / Large Tablet ($>1180\text{px}$)** | Full 2-column wide layout (`span-2`). Category tabs on top, 2 rows of items. | Pinned right-side column (380px fixed width). Real-time HUD sits alongside canvas. |
| **Mobile / Small Tablet ($<1180\text{px}$)** | Single-column full-width scrollable list. | **Sticky Floating Bottom HUD:** Collapsed bottom pill showing `6.2 kg | 21/22 Packed` + `[ Confirm ]` button. Tap expands bottom sheet with full weight breakdown. |

---

## 6. Implementation Map & File Boundaries

| Component | Target File | Key Functions / Responsibilities |
| :--- | :--- | :--- |
| **Canvas Workhorse** | [`src/views/widgets/GearPackWidget.mjs`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/widgets/GearPackWidget.mjs) | `mountGearPackWidget`, category filter tabs, MUST/AUTO evaluation, item checkboxes, reactive event dispatch. |
| **Sidebar HUD** | [`src/views/widgets/PackWeightSummaryFullWidget.mjs`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/widgets/PackWeightSummaryFullWidget.mjs) | `mountPackWeightSummaryFull`, weight meter, goal delta comparison, donut breakdown, `[ Confirm Gear Packed ]` button. |
| **Orchestration & State** | [`src/views/ActiveTripView.mjs`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/ActiveTripView.mjs) | `globalFinishPacking()`, `atHydrateStepper()`, `atHydrateDeployBtn()`, step advancement logic. |
| **Styling & Tokens** | [`src/views/ActiveTripView.html`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/src/views/ActiveTripView.html) | Responsive grid styling, sticky mobile HUD sheet, gauge progress animations. |

---

## 7. Phased Rollout Checklist

- [ ] **Phase 1 (Canvas Polish):** Ensure `GearPackWidget.mjs` category chips and MUST/AUTO badges render cleanly on wide layouts.
- [ ] **Phase 2 (Sidebar HUD):** Wire `PackWeightSummaryFullWidget.mjs` to listen for `'td:gear-pack-change'` and display live goal deltas.
- [ ] **Phase 3 (Confirmation Flow):** Add the `[ ✓ Confirm Gear Packed ]` CTA to the bottom of the sidebar HUD and bind to `globalFinishPacking()`.
- [ ] **Phase 4 (Mobile Sticky Pill):** Implement the collapsed bottom HUD bar for viewports $<1180\text{px}$.
- [ ] **Phase 5 (Automated Tests):** Add unit tests in `ActiveTripView.tests.js` verifying the reactive weight sync and confirmation transition.
