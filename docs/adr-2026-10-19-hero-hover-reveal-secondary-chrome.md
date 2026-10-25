# ADR 2026-10-19 — Active Trip hero hover-reveal of secondary chrome

## Status
Accepted (implemented, tested).

## Context
The Active Trip hero (`src/views/ActiveTripView.mjs` `AT_HERO_TEMPLATE`) already
hover-reveals the trip-summary chip row and the weather capsule's hi/lo line +
"Now" tag. The user asked whether even more not-so-important elements should be
hidden while the hero is at rest.

Three candidates were identified as layout-safe to hide:
1. The mission-score ring (`.hr-ring`, 62px KPI disc, far right of row 1).
2. The roadmap state sub-lines (`.ha-ss` — "Pending"/"Locked"/"On Trail ✓").
3. The timer sub-label (`.ha-timer-sub` — "Starts in"/"Elapsed since").

The score ring was initially the riskiest: it is a 62px box in `.ha-row1-end`,
so hiding it with `display` would collapse the row-1 cluster and move the ⋯ menu
and the title stack. The roadmap `.ha-ss` and the timer sub-label are inside
their own containers, so they were safe regardless.

## Decision
Hide all three on `.at-hero:not(:hover):not(:focus-within)`, reveal on
`.at-hero:hover` / `.at-hero:focus-within`, using **`visibility` + `pointer-events`
only — never `display`**. Each node keeps its own box in flow, so the banner
never reflows under the cursor (the same invariant the chip-row / weather-detail
reveal already enforces, and the one that fixed the earlier ~27px jump).

- Touch devices (`@media (hover: none)`) always get the full reading.
- `prefers-reduced-motion: reduce` drops only the fade.
- The score ring stays a keyboard-operable button (`role=button` + `tabindex` +
  Enter/Space, `atWireScoreRing`), so keyboard users reach it directly and its
  own focus fires `.at-hero:focus-within`, which reveals it. The ⋯ menu and the
  roadmap buttons live in the same rows and are always reachable.

## Consequences
- The hero reads as a compact glance surface at rest; secondary chrome yields
  on interaction. Touch parity is preserved.
- No layout shift on reveal (measured contract, not assumed: `visibility`, never
  `display`, on all three targets).
- New test group `Group 4-C1` in `src/views/ActiveTripView.tests.js` encodes the
  contract (rest rule names all three targets + `visibility:hidden`/`pointer-events:none`;
  hover and focus-within rules restore `visibility:visible`/`pointer-events:auto`;
  touch parity; no `display:none` on any of the three; reduced-motion drop;
  score ring still keyboard-operable).

## Validation
- `node src/views/ActiveTripView.tests.js`: 2357 passed · 25 failed (baseline
  2348 passed · 25 failed — the 25 are pre-existing, unrelated to this change;
  9 new passing assertions, 0 new failures).
- `npm run lint`: 0 errors. (Note: the same pass initially reported 2 parse errors in
  `src/services/HydrationScenario.mjs` — see "Related repair" below; that file was
  unparseable at HEAD and blocked the dev server, so it was repaired in the same
  session.)
- `npm run audit:uikit`, `npm run audit:gas-style`, `npm run audit:attr-escaping`,
  `npm run audit-html-orphans`, `npm run build`, `npm run check:public-freshness`,
  `npm run check:mirror-pairs`: all pass. The only `audit:attr-escaping` finding
  is a pre-existing one in `src/panels/CalendarPanel.mjs`, untouched here.

## Related repair: `HydrationScenario.mjs` was unparseable at HEAD

While validating this change the dev server reported `unexpected token: ':'` at
`src/services/HydrationScenario.mjs:133`. The file is byte-identical to HEAD —
the breakage was introduced by `11f30322` ("HydrationScenario: add veryHard
tier… fix duplicate exports"), which dropped the `var TEMPERATURES = {`
declaration line but left the body orphaned after a new `export { … }`
statement it inserted mid-file. `TEMPERATURES` is exported and read by
`DEFAULT_TRIP_TEMP_C` and the scenario's temperature resolution, so the module
would not parse at all.

Fixed by restoring the `var TEMPERATURES = {` declaration (verbatim from the
prior commit `40a169b6`) and removing the mid-file duplicate `export` block —
the canonical export block at the end of the module already exports everything
including `SCENARIO_ALIASES`, which the comment at line 37/111 says is exported
"via the canonical export block near the end". The duplicate was the reason the
declaration line had to be relocated: it was inserted between the object's
body and its closing brace.

`npm run lint` went from 2 parse errors to 0; `public/js/services/HydrationScenario.mjs`
rebuilds and serves `TEMPERATURES` (cool/mild/warm/hot, `mild.tempC === 22`).
Two `HydrationScenario.tests.js` assertions still fail ("designer high intensity
maps to hard", "a run is graded hard from its activity even when the mirror is
blank (got moderate)") — **pre-existing**, present at `40a169b6` before the
veryHard change and unrelated to this repair.
## Addendum 2026-10-25 — the Dashboard hero adopts the same invariant

The dashboard hero (`.dashboard-hero-card`) carried the same reveal in an older,
layout-changing shape: the teaser hint swapped with `display` and the chip rows
collapsed with `max-height: 0`, so the strip emptied for the length of the
transition and the banner's bottom edge moved under the cursor (user request:
"improve the animation when we show the hint or the real pills when hovering").

It now uses the ADR's contract, in the form a wrapped chip row needs:

- `.dashboard-hero-meta` is a **one-cell grid**; the hint and the chip rows sit
  in the same `grid-area`, so they exchange **in place** whatever the scenario
  leaves un-hidden.
- The hint and both chip rows animate `opacity` + a 3–4px `transform` only —
  never `display`, never `max-height`. Each keeps its line in both states, so the
  banner height is identical at rest and under the pointer (measured in
  `e2e/dashboard-hero-chips.spec.mjs`: banner and meta heights unchanged, hint
  `1 → 0`, chips `0 → 1`, `pointer-events` `none → auto`).
- `pointer-events` follows the fade, so an invisible chip cannot answer a hover
  with its tooltip.
- Touch (`hover: none`) shows the chips and hides the teaser; reduced motion
  keeps the crossfade and drops the travel, in both states.
