# Active Trip Flow — UI/UX Audit

**Date:** Sep 5, 2026
**Scope:** Full Active Trip lifecycle — hero, widgets, sidebar, inspector panels, gear, journal, pitch guide, briefing, confirm flow, finish flow.

---

## 1. Architecture Overview

### Trip States
```
pre-deploy → active → complete
```

### Three-Step Roadmap
| Step | Label | Default Inspector Panel |
|------|-------|------------------------|
| `weather` | Brief | Briefing |
| `ontrail` | On Trail | Active Trip |
| `summary` | Wrap | Summary |

### Layout Layers
| Layer | What | Size |
|-------|------|------|
| Hero | Trip name, status, timer, score, stepper, CTA | Fixed header |
| Canvas (left) | 2-column grid: Focus + Everything Else | Flexible |
| Inspector (right) | Fixed panel slot | 420px |

### Widget Deployment per Step
Each step has a **Focus** grid (primary widgets) and an **Everything Else** grid (secondary). Widget arrays are defined in `AT_STEP_FOCUS_SLOTS` and `AT_STEP_SECONDARY_SLOTS` in `ActiveTripView.mjs`.

---

## 2. Hero Section

**Source:** `ActiveTripView.mjs` (hero HTML) + `ActiveTripView.html` (CSS)

### Current Elements
| Element | Content | Purpose |
|---------|---------|---------|
| Trip icon + name | Icon, destination, activity badge | Identity |
| Origin → Destination | Location chips | Route context |
| Duration badge | "3 days" | Trip length |
| Weather capsule | Temp, wind, condition icon | At-a-glance weather |
| Timer stack | Countdown (pre-deploy) / Elapsed (active) | Time awareness |
| Score ring | 0-100 score with conic gradient | Readiness signal |
| More menu | Three-dot icon | Actions (unclear contents) |
| Roadmap stepper | Brief → On Trail → Wrap | Progression |
| Hint text | Contextual hint | Guidance |
| Tool chips | Quick actions | Shortcuts |
| Deploy CTA | Morphs through 5+ states | Primary action |

### Assessment

**Score ring is meaningful pre-deploy.** The trip is planned in the Trip Designer with real weather conditions from the selected forecast provider. The score reflects actual forecast data, not fabricated placeholders. It earns its place.

**Hero is dense but functional.** 12+ elements compete for attention, but each serves a distinct purpose during a specific phase. The roadmap stepper is the clearest navigation element. The deploy CTA morphs correctly based on state.

**The deploy button does too much.** It morphs through 5+ states:
1. "Review hazards" (red, hazard review dialog)
2. "Confirm forecast" (amber, weather confirm)
3. "Ready to start" (green, deploy)
4. "START TRIP" (green, active state)
5. "FINISH TRIP" (active → complete)
6. "EXPEDITION COMPLETED" (post-complete)

This is a **state machine disguised as a button**. Users can't build a mental model of what clicking it will do without reading the label carefully each time.

**The "more" menu is a hidden action surface.** Three-dot menus are where features go to die. Users don't know what's in there without clicking.

---

## 3. Widget Grids

### Focus Grid (Primary)
Contains the most important widgets per step. Widgets collapse/expand with user control.

### Everything Else Grid (Secondary)
Contains supporting widgets: Achievements, Lunar, Celestial, Mission Tips, Briefing Notes.

### Assessment

**Widgets collapse/expand with user control.** The system supports collapsible widgets with mini-preview states. Users can control which widgets are expanded. This is well-implemented.

**"Everything Else" widgets get low engagement.** Widgets like Achievements, Lunar, and Celestial end up in the secondary grid and are rarely interacted with. However, they serve a passive information role (ambient context) rather than requiring active engagement. This is acceptable — not every widget needs to be interactive.

**Sizing is not an issue.** The gear pack and journal open as full inspector panels (420px), not cramped 2-column cards. The 2-column grid only applies to Focus/Secondary widgets which are simpler cards.

---

## 4. Right Inspector Panels

### Panel Types
| Panel | Content | Opens When |
|-------|---------|------------|
| `briefing` | Trip Prep companion, route map, conditions preview | Default on Brief step |
| `activetrip` | Active trip details | Default on On Trail step |
| `journal` | Journal editor (full-screen modal) / Journal companion (sidebar) | Journal click |
| `gear-checklist` | Gear Pack editor (full-screen modal) / Gear companion (sidebar) | Gear click |
| `pitch` / `pitch-guide` | Pitch Guide simulator (full-screen modal) / Pitch companion (sidebar) | Pitch click |
| `summary` | Trip score, stats, gear performance | Default on Wrap step |

### Routing
`atRoutePanelToSideInspector(panelName, options)` dispatches all right-sidebar panel opens. The same function handles both user-initiated opens and mount-time defaults.

### Assessment

**The routing creates a two-personality problem.** Clicking "Journal" in the left rail opens a full-screen modal (the editor), while the sidebar shows a companion view (JournalFullWidget). This is intentional — the sidebar shows a read-only companion, and the modal opens for editing — but it's not obvious to users that clicking the same label opens different surfaces depending on context.

**The Briefing Panel is a read-only mirror.** It shows the Trip Prep companion card (readiness %, countdown, gear status) which is similar to what the hero already displays. During active/complete states, it shows a more detailed conditions view. It's not redundant — the conditions detail is genuinely more in-depth — but the Trip Prep card overlaps with the hero.

---

## 5. Gear Pack — Four Surfaces

### Current Surfaces
| Surface | Content | When |
|---------|---------|------|
| Gear Pack Widget (Focus grid) | Strategy modes, pack toggles, swap drawer, weight optimizer | Canvas |
| ATF Gear Tab (ActiveTripFullWidget) | Pack verification, dead weight audit, item groups with inline toggles, Pack All/Reset | Active Trip tabs |
| Gear Pack Full Widget (inspector) | Same as canvas widget in panel chrome, edit button → full modal | Right sidebar |
| Briefing "Gear" cell | Packed count summary | Briefing panel |

### Assessment

**Redundancy is real.** The ATF gear tab duplicates the canvas widget's functionality — both have inline pack toggles, both show item groups, both compute weights. The user has to decide which surface to use for packing, and the answer isn't clear.

**The ATF gear tab should be a companion, not a duplicate.** The tab should show a lightweight summary (weight breakdown + pack progress) and direct the user to the full editor via CTA. This is the pattern used by the Route tab (companion view → "Open full map" CTA).

**The Briefing "Gear" cell is fine.** It's a single data point (packed count) in the Go/No-Go radar. It's not a full gear surface — just a readiness indicator.

---

## 6. Journal — Three Surfaces

### Current Surfaces
| Surface | Content | When |
|---------|---------|------|
| Journal Widget (Focus grid) | 9-section editor, moments, summary card | Canvas |
| Quick Log Tab (ActiveTripFullWidget) | Completion ring, last 3 moments, add input | Active Trip tabs |
| Journal Full Widget (inspector) | Progress gauge, quick-jump pills, highlights, edit button → full modal | Right sidebar |

### Assessment

**The three surfaces have distinct purposes.** The canvas widget is the full editor, the Quick Log tab is fast entry, and the inspector is the summary/progress view with a CTA to open the full editor modal. This is the correct pattern — same as Gear (companion → CTA → full editor).

**The Quick Log tab is the strongest companion.** It provides fast moment logging without leaving the Active Trip view. The completion ring shows progress at a glance.

**The Journal Full Widget in the inspector bridges companion and editor.** It shows the progress gauge, quick-jump pills, and highlights stream (companion role), with an edit button that routes to the full-screen modal editor. This matches the Gear pattern: companion in inspector, full editor in modal.

---

## 7. Pitch Guide — Present but Gated

### Current Behavior
- **Plugin gate:** Requires the `pitch` Pro plugin enabled
- **Overnight gate:** Only shown for overnight trips (`_pgIsOvernightTrip(draft)`) — hidden for day trips
- **Pre-deploy:** Full campsite simulator with SVG blueprint, wind simulation, shelter models
- **Active trips:** Present in the Active Trip canvas (`slot-pitch-at`) for overnight trips. The recent change hides it for day trips only.
- **Complete:** Hidden (trip is over)

### Assessment

**Technically impressive.** The SVG blueprint with sun/moon shadows, wind streamlines, and shelter models is well-crafted.

**Present during active trips for overnight routes.** The Pitch Guide IS shown in the Active Trip canvas when the trip is overnight and the pitch plugin is enabled. It is not isolated from the active trip flow — it's gated on the right conditions.

**Should adapt to active state.** During active trips, the Pitch Guide currently shows the general simulator. It could be more useful by showing "Tonight's Camp" — the actual shelter recommendation based on tonight's forecast and the next waypoint's terrain. This is a recommendation, not a gap — the current behavior is functional.

---

## 8. Briefing Panel — Confirm Flow

### Sections
| # | Section | Content |
|---|---------|---------|
| 0 | Trip Prep Companion Card | Readiness %, countdown, gear status, 5-pillar radar |
| 1 | Route Map | Origin → destination with distance/duration |
| 2 | Conditions Preview | Full conditions component with Quick Risks, sunrise/sunset |

### Confirm State Machine
```
{
  weatherConfirmed: false,
  packedComplete: false,
  // The plan size that was CONFIRMED (picks alone are not a confirmation, and
  // the gear confirm does not answer for the plan). Absent = never confirmed; a
  // count that no longer matches `MealLibrary`'s servings re-opens the review.
  mealsConfirmedCount: undefined,
  hazardsAcknowledged: false,
  hazardFingerprint: '',
  tripState: 'pre-deploy'  // 'pre-deploy' | 'active' | 'complete'
}
```

### Hazard Flow
1. `atHazardsNeedAcknowledgement()` checks for HIGH severity advisories
2. If hazards pending → deploy CTA shows "Review hazards" (red)
3. Clicking opens `atReviewHazards()` — modal with all advisories + score verdict
4. "Acknowledge & Continue" sets `hazardsAcknowledged = true` + `weatherConfirmed = true` — or "Acknowledge & Review Gear" when the dialog also lists an unconfirmed gear pack
5. "Start trip anyway" is the dialog's third action: a user who has read the hazards and decided to go acknowledges on the way out (`finishReview`) and then runs `globalDeployMission` — the one start transition, so the trip-active guard and the soft gear-pack caution still apply. It is hidden once `tripState` is no longer `pre-deploy`, and hidden when the brief is already confirmed (next step)
6. `weatherConfirmed: true` (a re-review after the fingerprint changed) collapses the action row to a single **OK**: the brief and the pre-departure review are already answered, so the dialog only acknowledges the changed conditions — it does not promise "continue", does not name a next review, and does not offer the start
7. Hazard fingerprint invalidates stale acknowledgements when conditions change

### Assessment

**The hazard review is hidden behind the weather CTA.** If there are serious hazards, the user has to know to click the weather confirm button to see them. The hazard review dialog is modal and shows all advisories + a score verdict — but it's only reachable from one specific button state.

**The weather confirm auto-satisfies with zero hazards.** If there are no HIGH/MED advisories, the Brief step is auto-satisfied — no confirmation click needed. This is correct behavior.

**The Briefing Panel adapts well to states.** Pre-deploy shows readiness indicators, active shows "🟢 On Trail" with pulsing cyan, complete shows "Completed". The conditions detail is genuinely more in-depth than the hero's weather capsule.

---

## 9. Finish Trip Flow

### Entry Points
1. Deploy button (active state) → `atCompleteTrip(canvas)`
2. `#at-finish-trip-cta` button
3. TripDialer widget's "Finish Trip" button
4. Journal widget's finish strip

### Teardown Sequence (`globalFinishMission`)
1. `atStampMissionCompletion()` — preserves deploy timestamp + stamps completion
2. `atArchiveCompletedTrip()` — saves to history
3. `atDeadWeightSnapshot()` — captures storage audit
4. Sets `tripState = 'complete'` in confirm state
5. `atClearActiveTripState(true)` — clears ALL active-trip keys except confirm state
6. Saves dead weight audit
7. Saves confirm state with `tripState = 'complete'`
8. Sets `is_mission_completed = true`
9. Shows summary panel + toast + achievement overlay

### Cleared Keys
`td_shell_designer_draft`, `td_active_trip_journal` (if keepConfirmState=false), `is_mission_locked`, `is_mission_completed`, `mission_deployed_at`, `mission_completed_at`, `lastApiResult`, `journal_draft`, `journal_mode`, `last_active_tab`, `td_rail_active`, `gear_checklist_state`, `td_gear_checklist`

### Assessment

**The teardown is aggressive.** 12+ localStorage keys are cleared in one frame. The user goes from "active trip with all my data" to "everything gone, here's a summary" in one transition. There's no gradual handoff.

**No preview before teardown.** The user can't review their journal, gear performance, or stats before the data is cleared. The summary panel shows some of this, but it's computed after the fact, not a snapshot of the live data.

**Multiple entry points are good.** The finish action is reachable from the deploy button, the finish CTA, the TripDialer, and the Journal. This is correct — the user should be able to finish from wherever they are.

---

## 10. Recommendations

### High Priority

1. **Split the deploy button** — Separate the "prep checklist" (what's left to do) from the "deploy action" (start/finish the trip). The current 5-state morphing button creates cognitive load.

2. **Merge redundant gear surfaces** — The ATF gear tab should be a read-only companion (weight summary + pack progress + CTA), not a duplicate editor. See `proposal/gear-merge-mockup.html` for the proposed design.

3. **Surface hazard review in the briefing** — Instead of hiding the hazard review behind the weather CTA, show pending advisories directly in the briefing panel with a "Review hazards" button.

### Medium Priority

4. **Gradual finish flow** — Show a "Trip Summary Preview" before teardown that lets the user review their data (journal, gear performance, stats) while it's still live. Then archive → clear → navigate to summary.

5. **Pitch Guide active-state adaptation** — During active overnight trips, show "Tonight's Camp" — the actual shelter recommendation based on tonight's forecast and next waypoint, not the general simulator. (Requires pitch Pro plugin + overnight trip.)

### Low Priority

6. **Simplify the "more" menu** — Either surface the most-used actions directly in the hero or rename the menu to something discoverable.

7. **Passive widgets in "Everything Else"** — Accept that Achievements/Lunar/Celestial serve an ambient role. No change needed — they're informational, not interactive.

---

## 11. Files Referenced

| File | Lines | Content |
|------|-------|---------|
| `src/views/ActiveTripView.mjs` | Full file | Step system, deploy/finish logic, hero, widget arrays, inspector routing |
| `src/views/ActiveTripView.html` | CSS sections | Hero layout, grid, sidebar |
| `src/views/widgets/ActiveTripFullWidget.mjs` | Full file | ATF tabs (briefing, gear, route, quick log) |
| `src/panels/BriefingPanel.mjs` | Full file | Trip Prep companion, conditions preview, hazard awareness |
| `src/panels/BriefingPanel.css` | Full file | Companion card, review-hazards button, phase pills |
| `src/views/widgets/GearPackWidget.mjs` | Full file | Canvas gear editor |
| `src/views/widgets/GearPackFullWidget.mjs` | Full file | Inspector gear editor |
| `src/views/widgets/JournalWidget.mjs` | Full file | Canvas journal editor |
| `src/views/widgets/JournalFullWidget.mjs` | Full file | Inspector journal companion |
| `src/views/widgets/TripRouteWidget.mjs` | Full file | Canvas route widget **and the trip's one check-in surface** (the standalone Waypoint Check-In card was merged into it — 2026-09) |
| `src/panels/PitchGuidePanel.mjs` | Full file | Pitch simulator |
| `src/views/widgets/SummaryFullWidget.mjs` | Full file | Post-trip summary |
| `src/views/widgets/TripDialerWidget.mjs` | Full file | Trip dialer with finish flow |
| `js/waypoint-checkins.mjs` | Full file | Check-in data + pace |
