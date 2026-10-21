# ADR 2026-10-21 — One hydration scenario, owned by the service, written only by the panel; and the full widget's two modes

## Status
Accepted (implemented, tested).

## Context
Three surfaces answered "what would this outing need?" and two of them answered
it differently:

- the **Hydration & Nutrition panel** kept five module variables, ran its own
  `calculate()`, and planned for 1–4 synthetic 68 kg strangers;
- the **full widget** persisted its own `htfp_scenario_state` (duration,
  activity, intensity, temperature, weight), merged the trip draft and the
  profile over it, and added the Adventure Crew's real members;
- the **compact card** built `normalizeScenario({ ...saved })` from that stored
  object alone — no draft base, no profile stature — so the optional
  resting-rate refinement applied on one surface and not the other.

The same dashboard could therefore show two totals, and the panel's food was
planned for people who were not on the trip. The numbers themselves were never
wrong; the *inputs* were three different sets.

The second half of the problem is that the full widget rendered one body for
both surfaces. Its dashboard body was the estimate plus a scenario editor plus
the crew editor — a second place to dial the same scenario, over a second stored
state.

## Decision
**One scenario, one owner, one set of numbers. One writer; everyone else reads.**

- **The service owns the state, the builder and the signal.**
  `services/HydrationScenario.mjs` carries the dashboard patch
  (`td_hydration_scenario`), `readDashboardScenario()` /
  `writeDashboardScenario(patch)` / `subscribeDashboardScenario(fn)`,
  `dashboardScenario(draft, opts)` and the one `td:hydration-changed` dispatch.
  `writeDashboardScenario` **merges** (per field, and per member inside `crew`),
  bounds every axis where it is stored, and is the only dispatcher — consumers
  re-read and repaint, never re-dispatch, which is what keeps the signal loop-free.
- **The panel is the only writer.** Its five pills write the patch
  (`resupplyDays` / `temperature` / `activity` / `intensity` / `partySize`); the
  panel projects the shared scenario back into its display vars before each
  paint, so a value changed elsewhere is visible here on the next render.
  Nothing else writes it.
- **The builder is the only place the inputs are ordered.** Draft → profile
  stature → stored patch → party, then `calculate()`. `partySize` counts people
  *including the user*; selected crew fill those slots first and the remainder
  are synthetic companions at `companionWeight` (default 68 kg). If more crew
  are selected than the party has room for, the **crew win and the party grows** —
  a ticked dog is never dropped to keep a number a pill displayed.
- **`duration` and `userWeight` are no longer axes.** Their only controls were
  the widget's dashboard sliders, which were removed. The builder holds a
  constant active day (8 h) and reads the body from the profile, where every
  other surface gets it. `resupplyDays` carries the trip's length and is attached
  to the scenario object directly, because `normalizeScenario` does not model it.
- **The full widget has TWO modes, chosen by one explicit branch.**
  Active Trip is unchanged: the trip's estimate, per-person breakdown, resupply
  plan, packing math and the Gear Pack sync strip, reading the trip draft and
  writing nothing. Dashboard is the **meal plan only**: a head with the plan's
  progress badge, a three-cell stat strip (My meals / Favourites / To buy), three
  native `<details>` sections (this trip's picks, the user's own meals, the
  shopping list) and one CTA into the panel. It states **no hydration numbers**
  and owns no scenario — so the panel is the only scenario surface.
- **One wording.** `MealPlanBrief.mealPlanSummaryText(brief, t)` is the sentence
  both the compact card's meal line and the dashboard mode's badge render. The
  widget's doorway no longer restates the estimate's kcal and kilograms one card
  below the numbers themselves.
- **Every hydration intent opens the panel.** The Trip Dialer's heat and water
  actions, the companion card's trail-water control and the Briefing item call
  `globalShowPanel('hydration-and-nutrition')`; the widget's dashboard mode no
  longer shows the estimate, so a water action must not land on a meal overview.
  The compact card's whole-surface tap still expands into the widget.

## Where this lives

| Concern | File |
|---|---|
| the patch, the builder, the party rule, the dispatch | `src/services/HydrationScenario.mjs` |
| the only writer (the five pills, the projection before each paint) | `src/panels/HydrationAndNutritionTrackerPanel.mjs` |
| the two modes, the bridge publication | `src/views/widgets/HydrationTrackerFullWidget.mjs` |
| the compact card's reader (orb, badge, meal line) | `src/views/widgets/HydrationTrackerWidget.mjs` |
| the one wording both surfaces share | `src/services/MealPlanBrief.mjs` |

## Migration
`htfp_scenario_state` (owned by the widget until this change) is read **once** as
a migration source when `td_hydration_scenario` is absent, reduced to the axes
that still have a control (`activity`, `intensity`, `temperature`), and written
forward. The old document is left in place: a downgrade reads it again, and
nothing is lost by keeping it. Its `duration` and `userWeight` are deliberately
**not** migrated — their controls no longer exist, and carrying forward a number
the user cannot change would be a value that lies. `td_hydration_scenario` is
owned by `services/HydrationScenario.mjs` from here on.

## Consequences
- The panel's hero, the compact card's orb and the Gear Pack's derived rows are
  now three renderings of one result, so they cannot disagree.
- The panel's numbers moved (its default was 8 h × 2 days with one person; the
  shared scenario starts at one day), and the compact card's moved too (it lost
  its separate build). Both were re-pinned in the suites rather than loosened.
- `window.HydrationScenarioCalculator` still comes from the full widget (it is
  the module that imports the service) and now publishes the dashboard API; the
  panel reaches it through that bridge or its own dynamic import, whichever
  answers first. A bridge member the widget uses must be **imported**, not
  reached for as a bare global — the widget suites inject module sources as
  globals, so a missing import passes there and throws in the browser.
- The resupply block keeps two consumers (the widget's Active Trip mode and the
  panel), so its shared renderer still earns its keep; the Adventure Crew block
  is now panel-only, because the widget's crew editor was dashboard-only.
- Reversing this decision means reintroducing a second stored scenario and a
  second set of inputs — the exact drift this ADR exists to prevent.
