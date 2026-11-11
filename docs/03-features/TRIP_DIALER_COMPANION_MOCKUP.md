# Trip Dialer Companion — Mockup vs Real-App Review

**Review date:** 2026-08-25 (mockup references removed 2026-09-13 — see the note below)  
**Mockup reviewed:** `proposal/trip_dialer_briefing_companion_mockup.html` — **no longer in the repo**  
**Real-app surfaces reviewed:**

- `src/components/TripDialerCompanionCard.mjs`
- `src/components/TripDialerCompanionCard.tests.js`
- `src/panels/BriefingPanel.mjs`
- `src/panels/BriefingPanel.css`
- `src/views/widgets/TripDialerWidget.mjs`
- `src/views/widgets/TripDialerFullWidget.mjs`
- related focused tests and panel wiring

> **Note (2026-09-13):** the `proposal/` mockup files this review compares against were **deliberately deleted** as obsolete — they had drifted far enough from the shipped app that they were misleading as a contract. Read the mockup rows below as a historical record of a review that happened, not as a specification. The live contract for these surfaces is `docs/trip-guide-widget-spec.md`; the validation counts further down this file are also stale (the compact suite is now 450 assertions and the Full suite 167, up from the 374/48 recorded here).

## Executive verdict

The real app is **not 1:1 with the supplied mockup**.

The current implementation follows the newer read-only Briefing companion-card contract more closely than this mockup, but the implementation is not fully contract-clean yet. The largest concerns are:

1. The standalone Companion Card component is not the production renderer used by `BriefingPanel`.
2. Readiness and crew logic are duplicated across the compact widget, Full widget, Companion Card, and Briefing panel and can drift.
3. The Companion Card emits inline `onclick`, contrary to the project’s legacy-boundary rules.
4. Several mockup actions and telemetry values are absent from the real app.
5. Full-widget telemetry contains a clickable Rules Engine card with no implemented action branch.
6. Briefing live-sync cleanup is incomplete on unmount.

## What matches the mockup

The real Briefing surface contains equivalents for:

- Trip Dialer identity
- readiness percentage
- phase/status indication
- readiness progress bar
- five-pillar micro-radar
- a single blocker summary
- departure information
- optional crew information
- optional gear information
- opening the Trip Dialer Full panel
- collapse/expand behavior
- live refresh from trip, weather, gear, crew, and confirmation signals

## Structural and visual differences

| Mockup | Real app |
|---|---|
| `.tdc-card` | `.br-card--tripprep` |
| Bot badge `🤖` | Generic `🚀` chip |
| `Companion` role tag | No role tag |
| Phase pill in card header | Phase/readiness pill below header |
| `tdc-focus-box` with label, priority tag, and detailed copy | Single `.br-tp-blocker` line |
| Three telemetry cells | Departs plus optional Crew and Gear cells |
| Base Weight telemetry | Not present |
| Explicit Crew/SOS telemetry | Not present; SOS is only implicit in readiness/blocker state |
| Quick action bar | Not present |
| Separate Open Full Radar button | Whole card click only |
| Active next-milestone detail | Generic live phase card; no ETA/distance/elevation/water detail |
| Wrap debrief telemetry | Generic completed state; no equivalent rich debrief action/metrics |

These are substantial differences, not merely CSS/class-name changes.

## Mockup behavior missing from the real app

### Prep

The mockup provides:

- `Pack Top 4 Items`
- immediate readiness update to 100%
- explicit critical blocker label and priority tag
- detailed pending-item text
- explicit Open Full Radar action

The real card only provides a read-only blocker summary and the card-level Full-panel navigation.

### Countdown

The mockup has a distinct countdown scenario with:

- `T-03:45:00`
- departure-window lock state
- `Seal & Deploy Mission`
- immediate transition into active mode

The real app has no separate countdown phase. Countdown is represented as a prep card with departure text.

### Active

The mockup shows:

- next waypoint name
- ETA
- distance ahead
- elevation gain
- water-source guidance
- Day 1 of 3
- wet pack weight
- Garmin/check-in state
- `Log Waypoint Reach`

The real Companion card does not show or wire these items. The compact Trip Dialer widget does have a real waypoint stepper and real active metrics, but those are not mirrored into the Briefing Companion card.

### Wrap

The mockup shows:

- completed distance
- dead-weight item count
- final pack weight
- `View Trip Journal`

The real Companion card does not expose these values or action buttons.

## Wiring status

| Behavior | Status | Notes |
|---|---|---|
| Whole card opens Full Trip Dialer panel | **Wired** | Uses `globalOpenWidgetFullPanel('TripDialer')` with fallback behavior |
| Collapse/expand | **Wired** | Uses `aria-expanded` and stops event propagation |
| Briefing live refresh | **Mostly wired** | Listens to trip, weather, gear, crew, storage, and confirmation signals |
| Mockup quick actions | **Not wired** | No equivalent action bar in the real card |
| Active waypoint logging | **Not wired** | No Companion-card action or mirrored milestone state |
| Wrap journal action | **Not wired** | No Companion-card action |
| Base-weight telemetry | **Not wired** | No real equivalent in the Companion Card |
| Explicit SOS telemetry | **Not wired** | SOS only affects readiness/blocker state |
| Standalone Companion Card used in production | **Not wired** | `BriefingPanel.mjs` renders `_brTripDialerCompanionHtml()` independently |
| Briefing sync cleanup on unmount | **Incomplete** | `_brUnmount()` is a no-op; cleanup depends on a later disconnected-slot check |
| Full Rules Engine telemetry action | **Not wired** | `data-tp-tele-act="rules"` has no corresponding `_runFullAction()` branch |

## Important implementation findings

### 1. The “canonical” Companion Card is not integrated

`src/components/TripDialerCompanionCard.mjs` exports:

- `computeCompanionReadiness()`
- `renderCompanionCardHtml()`

However, the real Briefing panel uses its own implementation:

- `_brTripDialerReadiness()`
- `_brTripDialerCompanionHtml()`

Therefore the component tests do not validate the renderer users actually see in Briefing. Fixes to the standalone component will not automatically affect production.

**Recommendation:** integrate the component into `BriefingPanel`, or remove the standalone component and designate the Briefing implementation as canonical. Do not keep two independent renderers.

### 2. Readiness is not one shared model

The specification requires the compact widget, Full widget, and Briefing card to share the same five-pillar readiness model. Currently each surface derives readiness independently.

Differences include:

- separate weather and hazard-acknowledgement readers
- separate wind extraction
- separate crew counting
- different handling of selected crew versus full roster
- duplicated route/start-date logic
- duplicated gear-list parsing

This can produce different percentages, blockers, and crew values on different surfaces.

**Recommendation:** extract a shared pure readiness model and use it from all three surfaces.

### 3. Crew semantics are inconsistent

The Briefing implementation attempts to count trip-selected members from `draft.crew`. The Full widget counts the active roster. The compact widget’s crew suggestions use active crew members. The standalone Companion Card only checks the emergency contact for readiness and accepts crew text from its caller.

This can produce inconsistent values such as:

- `Crew 2`
- `Crew 1`
- no Crew cell
- differing pet counts

**Recommendation:** define one canonical crew-selection and composition reader and use it everywhere.

### 4. Inline `onclick` violates the project rule

The standalone Companion Card emits inline code similar to:

```html
onclick="if(window.globalOpenWidgetFullPanel) ..."
```

This conflicts with the project’s “no inline `onclick`” rule and expands dependence on legacy globals.

**Recommendation:** render semantic controls and wire them with `addEventListener` after mount.

### 5. Full-widget Rules Engine card is a dead affordance

`TripDialerFullWidget.mjs` emits a clickable telemetry card with:

```html
data-tp-tele-act="rules"
```

But `_runFullAction()` has no `rules` case. A user can click a control that does nothing.

**Recommendation:** either wire it to the relevant Preferences/Logic Rules surface or render it as non-clickable telemetry.

### 6. Full-widget telemetry readers do not consistently use canonical sources

The Full widget reads keys such as:

- `td_gear_closet_items`
- `gear_items`
- `saved_routes_list`
- `saved_routes`
- `favourite_locations`
- `favourites`

The documented dashboard sources include:

- `td_gear_closet`
- `td_saved_routes`
- `td_favourite_places`
- `appDataStore` readers

This can cause the Full panel and dashboard to display different inventory counts.

**Recommendation:** use shared repository/store readers or shared defensive adapters.

### 7. Briefing unmount cleanup is incomplete

`BriefingPanel.mjs` defines:

```js
function _brUnmount() { /* no-op */ }
```

The panel registers multiple window-level listeners in `_brLiveSync()`. Cleanup is only attempted later if a sync event notices the slot is disconnected. If the slot remains connected while content is replaced, listeners can remain attached longer than necessary.

**Recommendation:** align the panel unmount contract so the slot is available and call `_brCleanupLiveSync(slotEl)` explicitly.

## Accessibility findings

- The card-level interaction is implemented as a clickable `<div>` rather than a semantic button or link.
- The standalone component relies on inline handlers instead of explicit event wiring.
- Individual radar dots are visually informative but hidden from assistive technology.
- The aggregate accessible name does not expose each pillar’s status.
- Several compact controls are smaller than the repository’s preferred 44×44px touch target.
- The Full widget has good semantic buttons for undone pillar drill-downs, but the Rules Engine telemetry card is an inactive/dead control.

## i18n findings

The compact Trip Dialer widget has relatively strong i18n coverage. The Companion Card and Briefing implementation still contain hardcoded user-facing strings, including:

- `Trip Dialer`
- `Route`
- `Weather`
- `Gear`
- `Pitch`
- `SOS`
- `Completed`
- `No blockers — ready to depart`
- `Departs`
- `Crew`
- `Pack checklist`
- `Toggle Trip Dialer details`

The Full widget also contains hardcoded telemetry labels and values such as `LIVE`, `Items`, `Routes`, `Pins`, `Active`, and `Real-time triggers`.

**Recommendation:** add stable EN/ES keys and add a Spanish render test that checks for English leakage.

## Validation evidence

### Passed

- `node src/components/TripDialerCompanionCard.tests.js`
  - 2 tests passed
- `node src/views/widgets/TripDialerWidget.tests.js`
  - 374 assertions passed
- `node src/views/widgets/TripDialerFullWidget.tests.js`
  - 48 assertions passed
- `npm run lint`
  - 0 errors; existing warnings only
- `npm run audit:dashboard-ux`
  - passed
- `npm run audit:uikit`
  - passed with existing advisory warnings
- `npm run check:html-scripts`
  - passed
- `node scripts/audit-i18n-dict-parse.mjs`
  - passed
- `git diff --check`
  - passed

### Failed or inconclusive

- `npm test` currently reports five failures in shared-modal and other existing test areas. The failures do not appear to originate from the Trip Dialer Companion implementation, but they mean the full repository suite is not green.
- `npm run audit:parse5-fragile` reports two fragile comment matches in `TripDialerWidget.mjs` involving `<=` prose. These should be rewritten as words.
- The initial mockup parity command targeted a nonexistent `proposal/dashboard_mockup.html`.
- The fallback parity invocation checked the Active Trip mockup twice and reported zero selectors checked, so it does not establish meaningful Companion mockup parity.
- Browser/E2E verification was not performed because Chrome is unavailable in the environment.

## Recommended fix order

1. Create one shared readiness model for compact, Full, and Briefing surfaces. A draft adapter has been added at `src/views/widgets/trip-dialer-readiness.mjs`; the remaining legacy widget builders still need to consume it directly because the include pipeline currently loads the window-attached widget files.
2. Integrate or remove `TripDialerCompanionCard.mjs` so there is one production renderer.
3. Standardize crew-selection and crew-composition semantics.
4. Remove inline `onclick` from the Companion Card.
5. Fix or remove the Full-widget Rules Engine dead affordance.
6. Standardize telemetry/data readers.
7. Make Briefing unmount explicitly remove all listeners.
8. Complete i18n coverage for Companion and Full surfaces.
9. Add cross-surface parity tests using identical fixtures.
10. Add widget accessibility tests and perform a real browser comparison against the mockup.

## Follow-up implementation review — 2026-08-25

The first wiring pass improved Briefing listener cleanup and keyboard activation, but a deeper review found that the central parity problem remains: the compact widget, Full inspector, and Briefing card still calculate phase/readiness through separate local functions. The dashboard also needs an explicit active-trip guard so it never renders prep/on-trail guidance from a stale draft.

### Confirmed remaining risks

- `TripDialerWidget.mjs` is surface-aware for dashboard versus Active Trip, but the dashboard decision must also consider the canonical trip state; a stale `td_shell_designer_draft` must not make the dashboard appear to be the active-trip surface.
- `TripDialerFullWidget.mjs`, `BriefingPanel.mjs`, and the compact widget still have duplicated route, weather, wind, gear, emergency-contact, and phase logic.
- The standalone card renderer is now reachable through the bridge when that bridge is present, but the include boot path must expose it consistently; otherwise Briefing falls back to its local renderer.
- The shared model must define `idle` explicitly. A missing draft is not `prep` with empty fields: it is a distinct state with no readiness percentage or active-trip blockers.
- The three surfaces should share the same pillar keys, ordering, plugin `n/a` semantics, blocker selection, and phase labels. Visual density may differ, but meaning must not.
- Browser/E2E verification remains outstanding because Chrome is unavailable in this environment.

### Required next implementation slice

1. Load one shared readiness module at the build boundary and expose only a compatibility adapter where legacy widget files require it.
2. Replace each local `buildReadiness`/phase derivation with the shared model, passing explicit surface and canonical trip-state inputs.
3. Add a dashboard invariant: active trips show an “View Active Trip” dashboard action, while no-draft dashboards show onboarding and stale drafts show “Continue planning”; neither may show Active-Trip suggestion rules.
4. Make the Briefing card render `idle` as absent and use the same readiness DTO as the compact and Full surfaces.
5. Add fixture-based parity tests asserting equal phase, percentage, pillar states, and blocker key across all three surfaces.
6. Add lifecycle tests proving a Briefing unmount removes every window listener and remount does not double-wire them.

## Polish and date-consistency pass — 2026-08-25

The Trip Dialer and Trip Designer now follow the same correction rule for an overdue start: **current local time plus five minutes**, written to both `startDate` and `startTime`, with `startSource: 'now'`. Weather-window shifts continue to preserve the selected local calendar date and update the matching `startTime`.

This avoids the previous inconsistency where one action changed only the displayed time, another wrote a UTC-style timestamp, and the designer could subsequently rehydrate a different wall-clock time. The correction remains persisted through `td_shell_designer_draft`, and the existing live-sync events refresh the compact, Full, and Briefing surfaces.

## Implementation status — 2026-08-25

Completed in this pass:

- Dashboard active-trip detection now recognizes the persisted active mission instead of treating the dashboard as an empty idle surface.
- Full-panel lifecycle derivation preserves completed/active mission flags when a caller omits the draft.
- The Full Rules Engine telemetry affordance now routes to the Logic Rules surface instead of being inert.
- Briefing Companion activation is keyboard accessible and its live-sync listeners are explicitly removed on unmount.
- Focused regression suites remain green: compact widget 374 assertions, Full widget 48 assertions, Companion Card 2 tests.
- `npm run lint` reports zero errors.

Still required before final sign-off:

- Replace the remaining duplicated legacy readiness builders with the shared adapter in the actual window-attached widget files.
- Add production-bridge loading for the Companion Card where the include pipeline permits it; until then Briefing retains its defensive fallback renderer.
- Add cross-surface fixture parity tests and browser verification.

## Final assessment

The Trip Dialer compact widget is reasonably mature and well tested. The Briefing Companion is **functionally related to the mockup but not 1:1**, and it is **not fully wired as the mockup depicts**. It should be treated as a newer simplified/read-only design until the product decision is made to restore the mockup’s quick actions, active milestone telemetry, and wrap/debrief actions.
