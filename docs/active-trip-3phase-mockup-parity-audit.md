# Active Trip — Three-Phase Mockup vs Production Parity Audit

**Status:** Audit complete; implementation plan
**Audited mockup:** `proposal/active_trip_3phase_mockup.html`
**Audited production sources:** `src/views/ActiveTripView.mjs`, `src/views/ActiveTripView.html`
**Related contract:** `docs/active-trip-3phase-stepper-flow.md`
**Date:** 2026-08-20

## 1. Executive summary

The production flow has the same **mandatory state model** as the mockup:

```text
Brief → On Trail → Wrap
```

The important safety behavior is also aligned:

- forecast confirmation is explicit;
- RED/high hazards require review and acknowledgment;
- the RED action is explicitly labeled **Acknowledge & Confirm Forecast**;
- MED advisories warn without blocking;
- Gear is a tool and does not gate departure;
- the trip moves forward rather than reopening earlier phases;
- the production roadmap uses three milestones and real `track-1` / `track-2` rails.

The production hero is **not yet visually or interactionally 1:1** with the mockup. The highest-impact differences are:

1. Production has no `sc-gear` or `sc-journal` hero chips.
2. Production has no mockup-equivalent contextual secondary CTA row.
3. Production exposes additional warning/legacy affordances that can duplicate the RED primary action.
4. Production routes Gear and Journal through the shell rail/right inspector/widgets, while the mockup uses full-screen tool panels.
5. The mockup has an interactive Journal soft-nudge card and a visible dead-weight wrap audit; production currently uses a toast plus existing summary/debrief surfaces.
6. Production contains compatibility renderers and legacy state comments for the former six-node flow, which makes the source contract look less settled than the mounted three-node hero actually is.

The recommended path is **six small PRs**, not one rewrite. Existing Gear, Journal, summary, rail, and widget components should remain the owners of their domains.

---

## 2. What is already at parity

| Contract | Mockup | Production | Result |
|---|---|---|---|
| Mandatory phases | Brief, On Trail, Wrap | `atHydrateStepper()` renders Brief, On Trail, Wrap | **Aligned** |
| Pre-deploy phase | Brief | `tripState: 'pre-deploy'` resolves to Brief | **Aligned** |
| Live phase | On Trail | `tripState: 'active'` resolves to On Trail | **Aligned** |
| Finished phase | Wrap | `tripState: 'complete'` resolves to Wrap | **Aligned** |
| Forecast consent | Separate explicit Confirm Forecast action | `weatherConfirmed` is required before `globalDeployMission()` | **Aligned** |
| RED/high hazards | Blocks starting until acknowledged | `atHazardsNeedAcknowledgement()` blocks start | **Aligned** |
| RED action | Acknowledge + confirm forecast in one labeled action | `atReviewHazards()` persists both outcomes | **Aligned in intent**; modal presentation still differs |
| MED advisories | Informational, no acknowledgment gate | Counts and warning surfaces do not block after forecast confirmation | **Aligned** |
| Gear departure rule | Unchecked gear only produces a soft nudge | Gear is not checked by production `globalDeployMission()` | **Aligned** |
| Journal departure rule | No trail note produces a skippable wrap nudge | No journal entry produces a non-blocking finish toast | **Semantically aligned**, UI differs |
| Progress rails | Two connectors fill as phases complete | `track-1` / `track-2` are real elements and are toggled by state | **Aligned** |
| One-way state | Earlier phases cannot restart the trip | Completed/future roadmap phases expose locked state and guarded handlers | **Aligned in behavior** |
| Finish persistence | Wrap/export remains available | `globalFinishMission()` archives before clearing active state and preserves the complete marker | **Aligned** |

These behaviors should be protected by tests before visual parity work expands.

---

## 3. Difference inventory

### P0 — Missing hero tools: `sc-gear` and `sc-journal`

**Mockup behavior**

- The hero chip row contains stateful Gear and Journal shortcuts.
- Gear shows packed count, missing must-have count, and base pack weight.
- Journal shows entry count or a live “No trail notes” nudge.
- Each chip has an open-state class, accessible name, and tooltip.
- The chips are available in every phase without becoming roadmap nodes.

**Production behavior**

- `AT_HERO_TEMPLATE` has the canonical trip-summary/stat chips, but no `sc-gear` or `sc-journal` elements.
- Gear and Journal are reachable through the deployed shell rail, widget slots, and side-inspector routing.
- The production roadmap still contains compatibility mappings for old `gear`/`trail` keys, but those keys are not part of `atStepOrderKeys()`.

**Impact:** Users cannot reach the mockup’s most important cross-phase tools from the hero, and the visual distinction between “phase” and “tool” is less obvious.

---

### P0 — CTA and warning surface is not the mockup’s single morphing footer

**Mockup behavior**

The footer presents one primary action for the current phase:

- RED: `Review & Acknowledge Hazards`;
- forecast pending: `Confirm Forecast`;
- forecast confirmed: `Start Trip`;
- On Trail: `Finish Trip → Wrap`;
- Wrap: `Export Trip Log`.

A contextual secondary action appears beside it when useful, such as `Review Gear First`, `Log a Journal Entry`, or `View Full Journal`.

**Production behavior**

- The mounted template includes `#at-deploy-btn`, `#at-confirm-weather-cta`, `#at-confirm-gear-cta`, `#at-log-trip-cta`, and `#at-finish-trip-cta`.
- The current three-phase hydrator hides the Gear and Log CTAs and uses the weather CTA plus the deploy/finish CTA, which is directionally correct.
- The footer also contains `#at-footer-warn-btn`, and the production warning teaser can remain visible independently of the primary RED CTA.
- The production labels include `REVIEW HAZARDS & CONFIRM FORECAST` and `FINISH TRIP & VIEW WRAP`, while the mockup uses shorter phase-focused labels.
- The contextual secondary CTA from the mockup is not present in the production hero.

**Impact:** The production footer can communicate more than one “next action,” especially in RED/MED states, and the hero does not provide the same direct tool shortcuts.

---

### P1 — RED hazard modal presentation differs

**Mockup behavior**

The mockup owns a visible modal with:

- serious hazard cards;
- an explicit acknowledgment checkbox;
- a disabled-until-checked action;
- the exact label `Acknowledge & Confirm Forecast`;
- an informational `Got it` mode after acknowledgment or for MED-only advisories.

**Production behavior**

`atReviewHazards()` correctly uses the shared `globalShowDeleteConfirmModal()` seam and passes:

- serious-advisory titles as modal items;
- `Acknowledge & Confirm Forecast` as the confirm label;
- a callback that stores `hazardsAcknowledged`, `hazardFingerprint`, and `weatherConfirmed`.

The shared modal owns the actual checkbox/layout behavior, so the production source does not expose the mockup’s exact card/checkbox DOM.

**Impact:** The safety contract is aligned, but the user sees the application’s shared confirmation surface rather than the mockup’s modal. This is an intentional architecture difference unless the shared modal is extended to support the same presentation.

---

### P1 — Review Hazards affordances can duplicate each other

**Mockup behavior**

- While RED hazards are unacknowledged, the primary CTA opens the acknowledgment flow.
- The separate Review Hazards shortcut is hidden in that state.
- After acknowledgment, the informational hazard shortcut can remain available.

**Production behavior**

- The RED weather CTA opens `atReviewHazards()`.
- `#at-footer-warn-btn` is independently shown for pre-deploy advisories.
- The high-severity `#at-ov-hero-warn` teaser is also a separate warning surface.

**Impact:** In a RED state there can be multiple controls that appear to initiate the same review. The controls are not all equally primary, and their visibility rules are not yet identical to the mockup.

---

### P1 — Gear and Journal surfaces are different shells

**Mockup behavior**

- Gear and Journal open as full-screen panels with a centered readable column.
- The panel footer switches between Gear and Journal.
- Escape closes the panel and focus returns to the original chip/button.

**Production behavior**

- Gear and Journal are existing shell-rail/right-inspector/widget surfaces.
- Gear uses the Gear Pack widget plus weight/category/hydration companion cards.
- Journal uses the existing Journal widget/panel and journal persistence boundary.
- The production architecture intentionally keeps Gear/Journal in the inspector and does not replace the middle workspace with a duplicated full-screen implementation.

**Impact:** The tool semantics can match, but the panel transition and available layout do not. This should be treated as an architecture-constrained parity target: match entry points, labels, counts, state, focus, and close behavior first; do not duplicate the Gear or Journal components just to copy the mockup shell.

---

### P1 — Journal wrap nudge is toast-only in production

**Mockup behavior**

Attempting to finish with no trail entries displays a skippable inline nudge card. The user can:

- open Journal and log a note;
- skip and wrap immediately;
- continue adding notes after the first note.

**Production behavior**

`atCompleteTrip()` shows a non-blocking toast when no journal entry exists, then continues into the existing completion confirmation. It does not show an inline nudge card or route the user directly to Journal.

**Impact:** Production preserves the non-blocking rule but loses the mockup’s contextual guidance and one-click Journal handoff.

---

### P1 — Dead-weight audit is not visible in the production hero/wrap contract

**Mockup behavior**

- Packed items receive a used/unused control only once the trip is live.
- The Gear panel shows a live dead-weight total.
- Wrap shows a dead-weight audit with unused item names and projected base pack weight.
- The scope is explicit: only packed items can be dead weight.

**Production behavior**

- The flow document says existing Gear/debrief surfaces remain the owners of this data.
- `globalFinishMission()` archives the journal and routes to the existing summary/debrief panel.
- The three-phase Active Trip hero template does not itself render the mockup’s dead-weight audit card.
- The audit must be verified against the current Gear Pack and Debrief widgets before claiming complete parity; the hero flow currently has no direct contract test for it.

**Impact:** The data may exist in downstream widgets, but the user-visible Wrap experience is not demonstrably equivalent to the mockup.

---

### P2 — Roadmap styling is similar, not identical

**Mockup behavior**

- Compact route deck with milestone icons, small secondary number badges, labels, state text, and continuous dotted rails.
- The rails are visually central; the phase buttons are compact stations.
- The mockup’s `sc-gear`/`sc-journal` tools sit outside the roadmap.

**Production behavior**

- The production template uses `.ha-roadmap`, `.ha-step`, `.ha-road-track`, `track-1`, and `track-2`.
- Production uses shell/theme CSS and its own compact hero geometry.
- The source still contains a separate legacy six-node renderer (`atHydrateStepperLegacy`) and legacy CTA renderer (`atHydrateDeployBtnLegacy`) for isolated compatibility callers.

**Impact:** The mounted production roadmap is structurally correct, but visual regression work must compare the mounted hero rather than assuming the standalone mockup CSS can be copied directly.

---

### P2 — Status vocabulary differs

| Mockup | Production |
|---|---|
| `Brief` / `Planning & Prep` | `Brief` / `Planning` |
| `On Trail` / `Live` | `On Trail` / `Active` or `In progress` |
| `Wrap` / `Complete` | `Wrap` / `Complete` |
| `Review Hazards` | `Review Warnings`, `Review serious hazards` |
| `Finish Trip → Wrap` | `FINISH TRIP & VIEW WRAP` |

This is not a state bug, but the vocabulary should be normalized during visual parity work so the roadmap, state badge, CTA, and panel titles do not describe the same phase differently.

---

### P2 — Mockup-only/demo differences that should not be copied

These are not production parity gaps:

- the mockup’s Clear/MED/RED scenario switcher;
- mockup-specific sample telemetry and deterministic gear items;
- mockup-only sample trail stats and campsite names;
- standalone Google Font loading and mockup-only color tokens;
- mockup-local in-memory state instead of the production persistence boundary;
- mockup-local overlay markup when the production shell already owns panel focus, routing, and plugin attribution.

The production implementation should use real draft/weather/Gear/Journal/history seams, not copy fake values or create parallel stores.

---

## 4. Recommended PR plan

### PR-AT-PARITY-1 — Add the hero tool cluster

**Priority:** P0
**Goal:** Make Gear and Journal visibly available from the hero without adding them to the roadmap.

**Tasks**

- Add `sc-gear` and `sc-journal` to the production hero chip row, using the mockup’s compact tool-cluster anatomy.
- Add stable text bind hooks for packed count, missing must-have count, base pack weight, journal entry count, and trail-note status.
- Hydrate Gear from the existing Gear Pack/weight source; do not create a second checklist reader.
- Hydrate Journal from the existing Active Trip Journal reader; do not create a second journal key.
- Add `aria-label`, `title`, `aria-expanded`, and `aria-controls` for both tools.
- Route clicks through existing `globalShowPanel('gear-checklist')` and `globalShowPanel('journal')` seams.
- Re-sync the chips after Gear changes, Journal saves, phase transitions, plugin toggles, and reload.
- Keep the chips outside `atStepOrderKeys()` and ensure they never change `tripState`.
- Match the mockup’s warn/ready/open state language without relying on color alone.

**Acceptance criteria**

- The production hero contains exactly one Gear tool and one Journal tool.
- The roadmap still contains exactly three mandatory phases.
- A missing must-have item changes the Gear text/status but never disables Start Trip.
- A trail note changes the Journal status immediately without changing the current phase.
- The chips work in Brief, On Trail, and Wrap and remain reachable at narrow widths.
- Focus and `aria-expanded` stay correct when the existing side panel is opened or closed.

**Tests**

- Add template assertions for `sc-gear` and `sc-journal`.
- Add hydration tests for empty, partial, complete, and stale Gear state.
- Add Journal tests for zero entries, non-trail entries, and trail entries.
- Add a regression test that clicking either tool does not mutate `tripState`.

---

### PR-AT-PARITY-2 — Normalize the single CTA and warning rules

**Priority:** P0
**Goal:** Make the production footer present one unambiguous next action per phase, matching the mockup.

**Tasks**

- Define one production CTA state table for Brief, On Trail, and Wrap.
- Keep the explicit RED label **Review Hazards & Confirm Forecast** and the shared modal seam.
- Hide the generic `Review Warnings` footer shortcut while RED hazards are unacknowledged, because the primary CTA already opens the required gate.
- Keep MED-only review informational and use the mockup-equivalent wording: advisories inform the plan but do not block departure.
- Decide whether the high-severity hero teaser should remain visible after the primary CTA appears; if retained, make it a read-only/status affordance or route it to the same review surface without presenting a second primary action.
- Remove or quarantine the unused Gear/Journal CTA variants from the mounted three-phase path, while preserving only the compatibility seam needed by isolated callers.
- Add the contextual secondary CTA only if it can route to existing components; do not duplicate Gear or Journal markup.
- Normalize labels to `Brief`, `On Trail`, `Wrap`, `Confirm Forecast`, `Start Trip`, and `Finish Trip → Wrap` unless a production accessibility label needs additional detail.

**Acceptance criteria**

- Exactly one primary CTA is visible in every mounted phase/state.
- RED requires one explicit hazard review/acknowledgment action and one explicit forecast commitment, combined only under the labeled action.
- MED advisories never create a blocking modal or disabled departure state.
- Gear never appears in the start-gate reasons.
- No duplicate RED review control is visually presented as a competing primary action.

**Tests**

- Add CTA matrix tests for clear, MED, RED-unacknowledged, RED-acknowledged, forecast-confirmed, active, and complete states.
- Assert the generic warning shortcut is hidden for RED-unacknowledged state.
- Assert Start Trip cannot bypass forecast confirmation or the RED fingerprint check.

---

### PR-AT-PARITY-3 — Match tool-panel entry, focus, and close behavior

**Priority:** P1
**Goal:** Match the mockup’s tool experience while preserving the production shell’s panel ownership.

**Tasks**

- Make the new hero chips open the existing Gear and Journal surfaces through the canonical panel router.
- Preserve right-inspector ownership and plugin attribution; do not mount duplicate full-screen Gear/Journal implementations inside ActiveTripView.
- Match the mockup’s user-visible behavior: open state, close state, Escape, focus return, and switching between Gear and Journal where the existing panel shell supports it.
- If full-screen behavior is still required by product, extend the shared panel/sheet primitive once and reuse it for both tools instead of adding a local overlay system.
- Verify mobile behavior at 320px, 375px, tablet, and desktop widths.

**Acceptance criteria**

- A user can reach Gear and Journal from the hero in one click at every phase.
- Closing a tool returns focus to the originating chip or shell control.
- Switching tools does not change the roadmap phase or trip state.
- The middle Active Trip workspace is not overwritten by a tool panel.
- No new persistence key or `window.*` service bridge is introduced.

**Tests**

- Add panel-routing tests for Gear and Journal.
- Add focus restoration and Escape tests at the shared panel boundary.
- Run the UI-kit and dashboard UX audits.

---

### PR-AT-PARITY-4 — Reproduce the Journal soft nudge and Wrap audit

**Priority:** P1
**Goal:** Bring the end-of-trip experience to the mockup’s usefulness without making Journal or Gear gates.

**Tasks**

- Replace the production toast-only journal reminder with the existing shared soft-confirmation or inline prompt primitive, if available.
- Offer `Open Journal` and `Wrap without notes` actions in the prompt.
- Keep completion possible without a note; never block `globalFinishMission()`.
- Make the prompt re-evaluate from the canonical journal store after phase re-entry, reload, and Journal save.
- Confirm the existing Gear Pack data exposes packed/used/unused state. If it does, wire the existing summary/debrief owner to show the mockup-equivalent dead-weight card.
- If used/unused data is not currently persisted, add it at the Gear Pack ownership seam with a bounded migration—not in ActiveTripView.
- Show unused item names, carried dead-weight grams, and projected base pack weight in Wrap.
- Keep the scope statement visible: only packed items can be dead weight.

**Acceptance criteria**

- Finishing with no trail notes presents a skippable Journal prompt.
- Logging a note updates the prompt without losing the user’s place.
- Wrap displays the existing journal count and dead-weight audit when data exists.
- Finish, archive, export, and history behavior remain unchanged for trips with and without notes.
- No dead-weight value is calculated from unchecked items.

**Tests**

- Test finish with zero notes, non-trail notes, and at least one trail note.
- Test the prompt after reload and after returning to On Trail.
- Test packed-used and packed-unused Gear rows, projected weight, and empty audit state.
- Add a secrecy/escaping regression if item names or note text enter generated markup.

---

### PR-AT-PARITY-5 — Remove six-node compatibility ambiguity

**Priority:** P1
**Goal:** Make the production source and tests clearly communicate the three-phase contract.

**Tasks**

- Inventory all remaining callers of `atHydrateStepperLegacy`, `atHydrateDeployBtnLegacy`, `globalDeployMissionLegacy`, and old six-node keys.
- Keep compatibility only where an external legacy caller is proven; otherwise remove the dead renderer and stale comments.
- Update `src/views/ActiveTripView.tests.js` so it no longer asserts Gear/Start/Journal as mandatory phases or Gear-gated departure.
- Keep `src/views/ActiveTripView.3phase.tests.js` focused on state-machine behavior, and move shared fixtures/helpers into the established test structure if that reduces duplication.
- Add template assertions that the mounted hero contains no old `rm-step-gear`, `rm-step-start`, or `rm-step-journal` nodes.
- Update the migration note so it distinguishes mounted production behavior from compatibility-only helpers.

**Acceptance criteria**

- `npm test` does not fail because of retired six-node assertions.
- There is one documented production phase resolver and one mounted stepper hydrator.
- Compatibility code has an owner, caller, and removal target—or is removed.
- No legacy helper can reintroduce Gear or Journal as a production gate.

**Tests**

- Full Active Trip suite plus focused three-phase contract tests.
- `npm run lint` and the relevant HTML/source audits.

---

### PR-AT-PARITY-6 — Visual and accessibility parity pass

**Priority:** P2
**Goal:** Make the mounted hero look and behave like the compact roadmap mockup at supported widths.

**Tasks**

- Compare the mounted hero against the mockup at desktop, tablet, 375px, and 320px widths.
- Match node/rail geometry, vertical centering, spacing, active/done/locked states, and reduced-motion behavior.
- Ensure the route fill is not the only state signal; retain text state and accessible names.
- Confirm all roadmap/tool controls have at least 44×44px effective targets.
- Ensure active step uses `aria-current="step"`; locked phases expose `aria-disabled="true"` and still provide the explanatory interaction behavior intentionally documented by the production contract.
- Verify keyboard Enter/Space and arrow navigation do not accidentally advance locked phases.
- Add English and Spanish strings for any new user-facing labels.
- Run `npm run audit:uikit`, `npm run audit:dashboard-ux`, `npm run check:html-scripts`, `npm run audit:html-orphans`, and `npm run check:mirror-pairs` where applicable.

**Acceptance criteria**

- The production hero is visually indistinguishable from the approved compact mockup within the shell’s intentional layout constraints.
- No horizontal overflow or clipped tool chips at 320px/375px.
- Focus, reduced motion, state labels, and panel restoration work with keyboard and screen reader flows.
- No generated `public/` files are manually edited.

---

## 5. Suggested delivery order and dependencies

```text
PR-AT-PARITY-1  Hero Gear/Journal chips
        ↓
PR-AT-PARITY-2  CTA + hazard affordance normalization
        ↓
PR-AT-PARITY-3  Tool routing/focus parity
        ↓
PR-AT-PARITY-4  Journal nudge + Wrap dead-weight audit
        ↓
PR-AT-PARITY-5  Retire six-node compatibility ambiguity
        ↓
PR-AT-PARITY-6  Final visual/accessibility QA
```

Parallelization:

- PR 1 and the test-fixture portion of PR 5 can begin independently.
- PR 2 can begin after the current production three-phase tests are stable.
- PR 4 depends on confirming the existing Gear Pack used/unused ownership model.
- PR 6 should be last because spacing and labels will change during PRs 1–4.

## 6. Non-goals and guardrails

- Do not copy the mockup’s fake weather, Gear, Journal, or trail data into production.
- Do not create a second Gear checklist, Journal store, dead-weight calculation, or summary archive.
- Do not reintroduce Gear or Journal as numbered phases or start/finish gates.
- Do not replace the shell’s inspector/panel contract with a local overlay solely for visual similarity.
- Do not edit generated `public/` output.
- Do not treat the scenario switcher as a production requirement.
- Do not remove the forecast/hazard fingerprint safety rule for the sake of click-count parity.

## 7. Audit conclusion

The production implementation is **state-machine close but surface-level incomplete**. The safe three-phase journey is already in place. To reach “almost 1:1,” the next highest-value change is not another stepper rewrite—it is restoring the mockup’s cross-phase tool visibility in the hero, then making the footer’s next action and warning affordances unambiguous. The existing application components can support that parity if ActiveTripView remains an orchestrator and the Gear, Journal, summary, and panel modules remain the domain owners.
