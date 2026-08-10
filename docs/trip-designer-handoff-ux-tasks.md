# Trip Designer → Active Trip Handoff & UX Improvements

**Status:** Implemented (2026-08-10)  
**Scope:** `src/views/TripDesignerView.{mjs,html}`, `src/views/ActiveTripView.{mjs,html}`, i18n dictionaries, and associated tests.  
**Goal:** Eliminate the abrupt transition between trip parameter creation and active trip execution by setting clear forward expectations and streamlining the pre-flight checklist.

> **Implementation note:** Tasks 1, 2 and 4 are now landed (see ✓ marks below). Task 3 was already satisfied by the existing deploy-button state machine (`atHydrateDeployBtn`: REVIEW N WARNINGS → CONTINUE → PACK ALL RECOMMENDED GEAR → START TRIP) and the stepper's explicit locked/pending/active/complete states (🔒 / -- / active / ✓ chips via `atHydrateStepper`), so no code change was needed there — the doc's label suggestions were superseded by the warning-gated labels the user requested later.

---

## 1. Executive Summary & Flow Architecture

The user journey transitions through three distinct phases:

```
┌────────────────────────────────┐       ┌────────────────────────────────┐       ┌────────────────────────────────┐
│   Phase 1: Trip Designer       │ ────► │   Phase 2: Pre-Trip Checklist  │ ────► │   Phase 3: Active On-Trail     │
│   • Parameters (Where/When)    │       │   • 1. Weather Acknowledgment  │       │   • Live Tracking & Timers     │
│   • Route / Presets / Custom   │       │   • 2. Gear Pack Verification  │       │   • Hydration & Trail Notes    │
│   • Live Forecast & Map Glance │       │   • 3. Depart / Lock Mission   │       │   • Trip Log & Debrief         │
└────────────────────────────────┘       └────────────────────────────────┘       └────────────────────────────────┘
```

The primary UX friction point is that clicking **"CREATE TRIP"** in Phase 1 currently triggers an immediate mode switch into Phase 2 without communicating the upcoming pre-flight requirements (Weather check + Gear packing).

---

## 2. Detailed Task Breakdown

### Task 1: Trip Designer CTA & Next-Step Expectation ✅
* **Target Files:**
  - `src/views/TripDesignerView.mjs`
  - `src/views/TripDesignerView.html`
  - `src/utils/Config.mjs` / i18n entries
* **Objective:** Give the user advance notice that creating a trip initiates the staging/prep workflow.
* **Detailed Steps:**
   1. **Update CTA Button Copy & Subtext:**
      - Button Label: `🚀 CREATE TRIP & START PREP` (or `🚀 CONTINUE TO TRIP PREP`).
      - Sticky Bar Subtitle/Hint: Add an inline micro-caption beneath the CTA:
        > *"Next step: Weather review & gear packing checklist"*
   2. **Add Micro-Breadcrumbs Above Summary Card:**
      - In the canvas inspector, above the Trip Summary card, add a compact 3-step indicator:
        `[1. Plan] → [2. Weather & Pack] → [3. Depart]`
      - Place it as a subtle horizontal stepper/label above the card, not inside the Trip Summary card itself (space is limited).
   3. **Add i18n Support:**
      - Add `designer.action.createAndPrep` and `designer.action.nextStepsHint` to both `en` and `es` dictionaries.

---

### Task 2: Refine the Mode Transition & Handoff Toast ✅
* **Target Files:**
  - `src/views/TripDesignerView.mjs` (deploy click handler)
  - `src/shell/TripDialedBridge.mjs` / toast system
* **Objective:** Provide a reassuring, informative transition message when the view switches to Active Trip.
* **Detailed Steps:**
   1. **Update Transition Notification:**
      - Change the generic toast (`"Opening your trip"`) to a contextual confirmation:
        > *"Trip saved! Review weather conditions and pack gear to get trail-ready."*
   2. **Smooth Transition Focus:**
      - When `ActiveTripView` mounts in `pre-deploy` mode, auto-focus or gently pulse the active Step 1 (Weather) chip to guide user attention immediately.
   3. **Leverage Existing Default Panel Behavior:**
      - `ActiveTripView` already opens `briefing` when weather is unconfirmed and `gear-checklist` when weather is confirmed (see `atHydrateDeployBtn` default panel logic). Ensure the contextual toast and focus pulse align with this existing behavior rather than adding new plumbing.

---

### Task 3: Active Trip Pre-Deploy Stepper Clarity ✅ (already implemented — see note above)
* **Target Files:**
  - `src/views/ActiveTripView.mjs`
  - `src/views/ActiveTripView.html`
* **Objective:** Clarify why the trip is not yet "Active/Deployed" and make checklist progress self-explanatory.
* **Detailed Steps:**
  1. **Deploy / Continue Button Guidance:**
     - If Weather is unconfirmed: Button reads `🌤️ REVIEW WEATHER (STEP 1/2)`.
     - If Weather is confirmed but Gear is unpacked: Button reads `🎒 PACK GEAR (STEP 2/2)`.
     - If both are satisfied: Button transitions to `🚀 START TRIP (DEPART)`.
  2. **Explicit Stepper States:**
     - Ensure the stepper chips (`Weather`, `Gear`, `Depart`) visually convey locked (`🔒`), pending (`○`), active (`▶`), and complete (`✓`) states.

---

### Task 4: Personalization Indicators on Preset Chips ✅
* **Target Files:**
  - `src/views/TripDesignerView.mjs`
  - `src/views/TripDesignerView.html`
* **Objective:** Differentiate generic presets from dynamically suggested/historical presets.
* **Detailed Steps:**
  1. **Visual Chip Differentiation:**
     - Add a small badge or icon prefix on history-based suggestions:
       `✨ Frequent` or `★ Based on past trips`.
  2. **Tooltip / Aria-Label:**
     - Provide an informative label: *"Suggested based on your most frequent trip settings."*

---

### Task 5: Parity & Documentation Maintenance
* **Target Files:**
  - `proposal/` reference manifests
  - `src/views/TripDesignerView.tests.js`
  - `src/views/ActiveTripView.tests.js`
* **Objective:** Keep tests and audit scripts fully passing.
* **Detailed Steps:**
  1. **Update Unit Tests:**
     - Update string assertions for the new CTA labels, subtext hints, and toast messages.
     - Verify completion models and state transitions remain intact.
  2. **Audit Verification:**
     - Run `npm test`, `npm run audit:dashboard-ux`, and `npm run check:all` to ensure zero regressions.

---

## 3. Implementation Sequence & Priority

| Phase | Tasks Included | Risk Level | Effort |
| :--- | :--- | :--- | :--- |
| **Phase 1 (Quick Win)** | **Task 1, 2 & 3** (CTA copy, next-step subtext, contextual toast, deploy button labels & stepper hints) | Low | ~2 hours |
| **Phase 2 (UX Polish)** | **Task 4** (Preset personalization badges) + **Task 5** (test/audit updates) | Low | ~1.5 hours |

**Notes:**
- Task 3 is merged into Phase 1 because it consists mostly of label/state changes that map directly onto the existing `atHydrateDeployBtn` state machine — no new plumbing required.
- Task 5 (tests and audits) should be updated in parallel with each task rather than as a final cleanup phase; update string assertions and run `npm test` / `npm run audit:dashboard-ux` after each task.
