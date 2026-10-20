# ADR 2026-10-20 — Meal planner consistency pass

## Status
Accepted (implemented, tested).

## Context
An audit of the Hydration & Nutrition planner (the panel, its simulator card and
the pantry/shopping columns) against the parts of the app that already answer the
same questions found three kinds of drift:

1. **The simulator offered a subset of the engine's vocabulary.** `ACTIVITIES`
   has `walk | hike | run | cycle` and `INTENSITIES` has `easy | moderate | hard |
   veryHard`; the panel's scenario card offered 3 activities (no Walk) and 3
   intensities (no Very hard). The full hydration widget's own picker offered all
   four of each, and the Trip Designer offers Walk — so a walker could not
   simulate their own trip, and a run (which the shared effort grade scores
   `veryHigh`) could not be reproduced. `widget.hydration.intensity.veryHard` was
   also missing from both locales, so the widget printed the engine's English
   label in a Spanish session.
2. **The simulator planned a different body than a real trip.** `tripDraftScenario`
   reads the user profile (`readProfileBody`); the simulator passed no body at
   all, so its "what you will see after creating the trip" numbers were computed
   for the default weight. Neither bridge (`window.HydrationScenarioCalculator`,
   nor the panel's self-loaded copy) published `readProfileBody`.
3. **Repeated facts and near-identical actions.**
   - The shopping card stated "N of M in your pantry" in its head AND in the
     progress bar directly below it; the pantry card counted its items twice.
   - The simulator stated the party's food weight (`kg of food to carry`) while
     the hero directly above it stated the same number as "Food to pack".
   - A bundled meal's details pane offered BOTH Duplicate and Save to My meals,
     which differ only in whether the copy's name gains " (copy)" — the row's own
     ⋯ menu already offered exactly one, by ownership.
   - The simulator hint (inline fallback) still said nothing was saved, though the
     picks and the shelf are written and carried into the trip.

## Decision
- The simulator's controls ARE the engine's lists: four activities (Walk, Hike,
  Run, Cycle) and four effort bands (Easy, Moderate, Hard, Very hard), matching
  the full widget and the Trip Designer. The missing `veryHard` translation was
  added to both locales.
- The simulator plans the user's body: `_simScenario` reads `readProfileBody`
  through whichever scenario bridge is present, and `readProfileBody` is now
  published by `window.HydrationScenarioCalculator` and by the panel's
  self-loaded bridge (guarded: a bridge without it falls back to the engine's
  default body, it does not throw).
- ONE number per fact, ONE library action per ownership:
  shop/pantry card heads stop repeating the counts their bodies state; the
  simulator drops the food-weight stat (the hero owns it); the details pane offers
  Duplicate for a meal you own and Save to My meals for a bundled one — never
  both; the hint says what actually happens to the picks.

## Consequences
- A sandbox scenario and the trip created from it now agree on body, activity and
  effort. Changing `walk` on the card changes the water/food estimate the way the
  real trip does.
- Fewer controls, no second place to read the same number, no near-duplicate
  action whose only difference is a "(copy)" suffix.
- **Kept deliberately:** the banner's "Add meal" beside the plan toolbar's (two
  reading contexts, same dialog); the footer's "Open full planner" (a re-expand
  after the shell's ⛶ shrinks the sheet); the simulator's 1–7 day presets (a
  curated range against the engine's 1–60); the full widget's hours + weight
  dials (an outing estimate, a different question from a trip's day count).

## Tests
- `src/panels/HydrationAndNutritionTrackerPanel.tests.js`: the four activities and
  four bands render and reach the engine; the profile body reaches the engine; the
  shelf's single count; the pane's one-action-per-ownership rule (both directions).
- `src/views/widgets/HydrationTrackerFullWidget.tests.js`: the global bridge
  publishes `readProfileBody`.
- `e2e/hydration-panel-layout.spec.mjs`: in a real browser the simulator's
  pickers contain Walk and Very hard, the food total moves with the day count in
  the HERO, and the card no longer prints it.
