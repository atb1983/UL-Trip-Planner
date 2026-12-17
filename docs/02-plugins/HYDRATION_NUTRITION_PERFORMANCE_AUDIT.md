# Hydration & Nutrition — Feature and Performance Audit / PR Plan

**Status:** Audit + implementation in progress
**Date:** 2026-12-17
**Scope:** Hydration & Nutrition (H&N) features across the planner panel, compact and full widgets, on-trail log, calculation service, and the Gear Pack's plan rows.
**Method:** Static code-path audit and source inspection. No browser profile or timing capture was taken in this pass. The PR plan starts with deterministic work-count fixes; timing budgets come with PR-HNP-1 follow-up.

---

## 1. Files reviewed

| File | Lines | Role |
|---|---:|---|
| `src/panels/HydrationAndNutritionTrackerPanel.mjs` | ~15.3k | Planner panel: hero, meal plan, shopping list, consumption log, pack sync |
| `src/panels/HydrationAndNutritionTrackerPanel.tests.js` | ~11.6k | Panel tests (many source/DOM harness checks) |
| `src/services/HydrationScenario.mjs` | ~4.0k | One engine: scenario, frozen plan, stepped amounts, resupply legs |
| `src/services/MealPlanner.mjs` | — | Meal allocation and ranking |
| `src/services/MealPlanBrief.mjs` | ~360 | Coverage summary for non-planner surfaces |
| `src/views/widgets/HydrationTrackerWidget.mjs` | ~2.7k | Compact dashboard / Active Trip card |
| `src/views/widgets/HydrationTrackerFullWidget.mjs` | ~2.0k | Full planner widget (trip body + dashboard body) |
| `src/views/widgets/HydrationOnTrailDialog.mjs` | ~3.0k | On-trail logging sheet |
| `src/views/widgets/HydrationScenarioBlocks.mjs` | — | Shared scenario UI blocks |
| `src/views/widgets/GearPackWidget.mjs` / `GearPackCore.mjs` / `MealPlanBrief.mjs` | — | Gear Pack derived plan rows and meal rows |
| `js/trip-gate.mjs` (plan section snapshot) | — | Trip record section touched by plan changes |

Existing reference: `docs/01-architecture/HYDRATION_NUTRITION_ENGINE.md` (formulas and the one-plan-one-answer contract).

---

## 2. Feature map (what the surface does today)

1. **Engine (`HydrationScenario.mjs`)**
   - `calculateScenario` prices water, calories, protein, tabs, food weight and resupply legs from activity, effort, body, weather, altitude, duration/route, party and pets.
   - `tripPlanResult` is the one plan answer: frozen snapshot on a deployed trip, else the engine on the trip draft; `applyPlanAdjust` overlays stepped amounts.
   - `frozenTripResult`, `freezeTripResult`, `recalculateTripPlan`, `readPlanAdjust` own `td_hnp_frozen_plan` and `td_hnp_plan_adjust`.
   - `sandboxPlanResult` / `sandboxScenario` own the dashboard what-if and refuse while a trip runs.

2. **Planner panel (`HydrationAndNutritionTrackerPanel.mjs`)**
   - Three stages in one panel: **Meals (plan)**, **Shop**, **Log (consumption)**; each is rendered in one `_bodyHtml` paint and switched by `applyTab` (hidden toggles only).
   - Hero numbers + simulator (`_heroHtml`, `_simScenario`), meal slots and picks (`_slotsHtml`, `_planResult`), pack sync strip (`_syncPackOnce`, `_syncDerivedRowsToPack`, `_syncPackRemovals`), shop list (`_shopItemsCurrent`), consumption grid (`store.getConsumption`), detail sub-panel (`_detailHtml`), print/export, auto-fill.
   - Caches plan work per paint (`_paintToken`, `_planCache`) and keeps one `_renderPlanResult` while rendering.
   - Subscribes to `td:meals-changed`, `td:gear-closet-changed`, `td:hydration-changed`, `td:hnp-consumption-changed`, `at:draft_saved`, `td:trip-shape-changed`, `td:intake-changed`.

3. **Compact card (`HydrationTrackerWidget.mjs`)**
   - Shows the scenario/trip totals, water orb, tabs, food, meal coverage, shop count, readiness, consumption chip, and the on-trail "Next" advice when a trip is running.
   - Remounts the whole card on plan/consumption/intake/confirm-state events (coalesced to one frame by `_remountSoon`).
   - Reads `tripPlanResult` / `sandboxScenario` / `calculateScenario` and `mealPlanBrief`.

4. **Full widget (`HydrationTrackerFullWidget.mjs`)**
   - Dashboard body: meal-plan card with door to the planner; repaints on meals, hydration, plan-adjust events.
   - Trip body: scenario results, resupply plan, fuel, packed counts; recomputes on pack changes and stepped-amount changes; dispatches `td:hydration-changed`.
   - Re-mounts on consumption changes through a page-level listener.

5. **On-trail dialog (`HydrationOnTrailDialog.mjs`)**
   - One sheet for logging water/food/tabs/pet items per day, part amounts, refill/use, undo, recipe guide.
   - Repaints its whole body from `onTrailBodyHtml` after every log/undo/day change and on live events.

6. **Gear Pack integration**
   - Plan section reads announced `td:hydration-changed` + `applyPlanAdjust` + `tripPlanResult`; one plan row per derived water/food/tabs/meal.
   - Gear Pack refreshes on panel-driven list changes and on `td:hydration-changed`; panel refreshes on every `td:gear-closet-changed`.

7. **Consumption / intake**
   - `td_hnp_consumption_state` (per-day map via one store) and journal intake announcements (`td:intake-changed`); multiple event channels describe one log press.

---

## 3. Findings

| ID | Severity | Area | Finding | Primary location |
|---|---|---|---|---|
| HNP-01 | High | On-trail dialog | Every open adds 3 window/document live listeners and never removes them. Reopening stacks listeners; one log press repaints the dialog N times. Multiple events in one press also repaint synchronously several times. | `HydrationOnTrailDialog.mjs` `onOpen` |
| HNP-02 | High | Compact widget | Consumption changes mount the card twice: a page-level direct `mountHydrationTrackerWidget` listener plus the coalesced `_remountSoon` listener on `td:hnp-consumption-changed`. | `HydrationTrackerWidget.mjs` module init + `mountHydrationTrackerWidget` |
| HNP-03 | Medium | Full widget | Dashboard body repaints the whole card (including `<style>` and HTML string) synchronously for every `td:meals-changed` / `td:hydration-changed` / `td:hnp-plan-adjust-changed`; one planner press fires several. | `HydrationTrackerFullWidget.mjs` `_mountDashboardBody` |
| HNP-04 | Medium | Engine reads | `frozenTripResult` and `readPlanAdjust` JSON.parse the same stored document on every call; several surfaces ask in one paint pass. | `HydrationScenario.mjs` |
| HNP-05 | High | Planner panel | `refresh()` invalidates every cache and rebuilds the whole panel body (`root.innerHTML = _bodyHtml(...)`) including all three stage markups on every meals/gear/scenario/draft/intake event. Any Gear Pack tick (`td:gear-closet-changed`) repaints the whole planner. | `HydrationAndNutritionTrackerPanel.mjs` `refresh`, `_bodyHtml` |
| HNP-06 | High | Panel mount | The exported `refresh(slotEl, props)` calls `mount()`, so a shell refresh re-runs mount-only side effects (listener teardown/re-wire, `_syncPackOnce`, `_syncPackRemovals`, heal check, `slotEl.innerHTML` rebuild) instead of a lighter body repaint. | `HydrationAndNutritionTrackerPanel.mjs` `HydrationAndNutritionTrackerPanel.refresh` |
| HNP-07 | Medium | Full widget trip body | `td:gear-closet-changed` (every gear tick) runs `update()`, which recomputes `calculateScenario` and diffs a full `JSON.stringify` result before deciding not to dispatch. Plan inputs did not move. | `HydrationTrackerFullWidget.mjs` `_wirePackLiveSync(update)` |
| HNP-08 | Medium | Meal coverage | `mealPlanBrief` calls `MealPlanner.deriveMealPlan` over the whole library on every compact-card mount and full-widget dashboard paint, plus reads the selection twice. No cache keyed by scenario/picks/library version. | `MealPlanBrief.mjs` |
| HNP-09 | Medium | On-trail dialog | Every row press rebuilds the whole dialog body HTML; the body is a long list and guide markup. No row-level patch. | `HydrationOnTrailDialog.mjs` `repaint` |
| HNP-10 | Medium | Panel caches | `_planCache` and `_renderPlanResult` live only during `_bodyHtml`; handlers that ask `_planResult()` outside a paint (e.g., row action checks) run a fresh derivation. Several helpers (`planWaterCarryL`, `planWaterNeedL`, `planCookWaterL`) each call `tripPlanResult` independently. | `HydrationAndNutritionTrackerPanel.mjs` ~8400–9300 |
| HNP-11 | Low | Compact widget | Draft-scope paint reads heuristic label context after the engine result; the fallback heuristic and engine label paths are split, and the card has no work-count tests for mounts/parses. | `HydrationTrackerWidget.mjs` ~2200 |
| HNP-12 | Low | Engine / legacy twin | `src/services/NutritionService.mjs` still carries a parallel calculator (already documented as a known gap). No runtime issue found on the current paths. | `NutritionService.mjs`, engine doc §8.5 |
| HNP-13 | Low | Tests | Existing suites are mostly source/DOM harness and parity tests. No deterministic counters for mounts, JSON parses, plan derivations, listener counts, or already-known work budgets. | H&N test suites |

### Detail notes

- **HNP-01** was verified in source: the only `removeEventListener` in `HydrationOnTrailDialog.mjs` removes the not-started `onStart` handler; the `onOpen` listeners for `at:confirm-state-changed`, `td:intake-changed` and `td:hnp-consumption-changed` are never removed.
- **HNP-02** was verified: lines ~1022–1027 registered a listener calling `mountHydrationTrackerWidget` directly, while `mountHydrationTrackerWidget` itself registers `td:hnp-consumption-changed → _remountSoon()`. Both fire for one event.
- **HNP-05** is the largest remaining cost: `onGearChanged` calls `scheduleRefresh()`, and `refresh()` repaints the complete panel (plan + shop + log + hero + tools). It coalesces bursts per frame, so bursts are safe, but unrelated gear ticks still pay the whole body cost.
- **HNP-06** matters for shell refreshes and repaint triggers; separating `paintBody()` from `mount()` is the first step to incremental repaints.
- **HNP-07** is safe to gate with a scenario-input signature (draft slice + plan-adjust + carry limits), leaving `calculateScenario` untouched for real changes.

---

## 4. Suggested work budgets (to calibrate with PR-HNP-1)

| Action | Target (to calibrate) | Work limits |
|---|---|---|
| One on-trail log press | One dialog body paint per frame | 1 listener set per page; 1 repaint per frame; no listener growth on reopen |
| One consumption change with compact card mounted | One card mount | 1 mount; no duplicate listener mounts |
| One planner event burst | One panel paint per frame | 1 `_bodyHtml` per frame; no per-event derivation |
| One compact card mount | One engine pass, one meal brief pass | 1 `tripPlanResult`, 1 `mealPlanBrief`; 0 duplicate storage parses for frozen plan/adjust |
| Full widget trip body on a gear tick | No scenario recompute when plan inputs unchanged | 1 signature check; 0 engine passes when unchanged |

Use deterministic work counts in unit tests; do not gate CI on wall-clock thresholds.

---

## 5. PR plan

### PR-HNP-1 — Measurement and work-count baseline (partial)

**Goal:** Capture deterministic counts for mounts, listener registrations, repaints and storage parses before further optimization.

**Changes:** Add work-count tests to the existing suites for: on-trail listener count across reopens, compact card mount count on one consumption change, full widget dashboard paint count for a 3-event burst, engine parse count for frozen plan/adjust, and panel `_bodyHtml` count per frame. Optional dev-only timing sink can follow; no new global and no production `console.log`.

**Acceptance:** Counters exist and pass against the current code after each PR below; no wall-clock assertions.

### PR-HNP-2 — Fix on-trail listener leak and coalesce repaint

**Goal:** One live listener set per page; one body paint per frame.

**Changes:** Move the `at:confirm-state-changed`, `td:intake-changed`, `td:hnp-consumption-changed` listeners to one module-level subscription that calls the current dialog's repaint (cleared when the dialog is detached). Coalesce each dialog's repaint through `requestAnimationFrame` (synchronous fallback for hosts without rAF).

**Tests:** Reopening the dialog twice registers no additional live listeners; a burst of intake + consumption events produces one repaint.

### PR-HNP-3 — Remove duplicate compact-card remount on consumption changes

**Goal:** One card mount per consumption change.

**Changes:** Delete the page-level direct-mount `td:hnp-consumption-changed` listener; keep the single coalesced `_remountSoon` listener in `mountHydrationTrackerWidget`.

**Tests:** Source/test harness counts one mount per consumption event; existing card parity tests unchanged.

### PR-HNP-4 — Coalesce full-widget dashboard repaints

**Goal:** One dashboard card paint per frame for a burst of plan/meals events.

**Changes:** Replace synchronous `repaint` in `_mountDashboardBody` with a per-frame scheduler; cancel a pending frame on cleanup; keep sync fallback when no rAF.

**Tests:** Dispatch `td:meals-changed` + `td:hydration-changed` + `td:hnp-plan-adjust-changed` in one frame and assert one paint after draining rAF.

### PR-HNP-5 — Cache parsed plan documents in the engine

**Goal:** Parse `td_hnp_frozen_plan` and `td_hnp_plan_adjust` once per stored raw value.

**Changes:** Raw-text caches keyed by store reference + raw text in `frozenTripResult` and `readPlanAdjust`; return fresh stepped-amount objects; treat cached frozen data as read-only. Writes change raw text and invalidate naturally.

**Tests:** Two reads with unchanged storage call `JSON.parse` once; a write invalidates; malformed JSON still returns null/empty; custom test stores do not share cache entries.

### PR-HNP-6 — Panel refresh without re-running mount side effects

**Goal:** Shell `refresh()` repaints the body without resetting pack-sync state or re-wiring listeners.

**Changes:** Split `mount()` into one-time wiring/side effects and `paintBody()`; exported `refresh` calls `paintBody` when the slot is already wired, and `mount` when not. Keep side-effect guards (`_syncPackOnce`, `_syncPackRemovals`, heal) on their current ownership path.

**Tests:** Existing panel tests; new count test that two body refreshes wire one listener set and run pack sync once per trip step.

### PR-HNP-7 — Repaint only the visible panel stage

**Goal:** A click or event on one stage does not rebuild hidden stages' markup.

**Changes:** Cache stage HTML fragments by their own inputs or render only the active stage plus update hero/foot; the rail handles visibility. Start with the Shop and Log stages (cheapest fragment caches), then Plan.

**Tests:** Work-count test that a Log tick rebuilds the Log stage only; tab switch still shows fresh state; focus restoration kept.

### PR-HNP-8 — Gate full-widget trip recompute on plan-input signature

**Goal:** Gear ticks do not run `calculateScenario` when the plan inputs did not change.

**Changes:** Track a signature over draft plan fields, plan-adjust, carry limits and party inputs; on `td:gear-closet-changed` return early when the signature matches and only the pack changed. Keep the full `update` on real plan/adjust changes.

**Tests:** A gear-only change triggers zero `calculateScenario` calls; a plan-input change still recomputes and dispatches once.

### PR-HNP-9 — Cache meal-plan brief by inputs

**Goal:** Stop re-deriving the meal plan on every compact-card mount and dashboard paint.

**Changes:** Cache `mealPlanBrief` by trip key, selection snapshot, library revision/size, scenario signature and duration inputs; invalidate on write events. Keep output shape unchanged.

**Tests:** Two paints with the same picks read the selection once and derive once; a selection change invalidates.

### PR-HNP-10 — Incremental on-trail row update

**Goal:** Stop rebuilding the whole on-trail sheet body for one log press.

**Changes:** Patch the affected row and summary rings in place; keep full body repaint for day switch / guide open / supply changes.

**Tests:** Row tap changes only its row's markup; day switch still repaints the list.

### PR-HNP-11 — Shared panel plan-query cache for handler paths

**Goal:** Helpers called outside a paint reuse one `tripPlanResult` result per event.

**Changes:** Extend the paint cache token to an event scope, or pass the result from the handler into `planWaterNeedL` / `planWaterCarryL` / `planCookWaterL`; invalidate on mutation events.

**Tests:** One handler burst asks `tripPlanResult` once for the same trip state.

---

## 6. What not to do

- Do not bypass `tripPlanResult` with a new `calculateScenario(tripDraftScenario(...))` in any surface.
- Do not let a dashboard simulation become a trip plan; keep `sandboxPlanResult` / `sandboxScenario` refusal gates.
- Do not write to another owner's storage keys; the checklist stays with GearPackCore, plan documents stay with `HydrationScenario` / the panel's documented owners.
- Do not weaken `audit:hydration-plan-readers`, `audit:hnp-trip-scope`, or `audit:trip-gate` to gain speed.
- Do not drop the engine cache invalidation on writes; cache by raw text or clear on the owner's write.
- Do not add new window globals for caches or schedulers; keep module-scope state and existing bridges.

---

## 7. Implementation status (2026-12-17)

- **PR-HNP-1 — open.** No browser timing harness or consolidated work-count suite yet.
- **PR-HNP-2 — done.** On-trail live signals use one page-level subscription, and dialog repaint coalesces to one frame (sync fallback).
- **PR-HNP-3 — done.** Removed the duplicate page-level consumption listener from the compact card; only the coalesced `_remountSoon` path remains.
- **PR-HNP-4 — done.** Full-widget dashboard body paints once per frame and cancels a pending frame on cleanup.
- **PR-HNP-5 — done.** Frozen plan and plan-adjust reads cache parsing by store + raw text.
- **PR-HNP-6 — done.** A bare refresh on a live panel repaints its body without re-running mount's one-time wiring, bridges and pack handover. A refresh with a requested stage or footer element still does a full mount. Repaints still reconcile removed picks against the pack.
- **PR-HNP-7 — open.**
- **PR-HNP-8 — open.**
- **PR-HNP-9 — open.**
- **PR-HNP-10 — open.**
- **PR-HNP-11 — open.**
