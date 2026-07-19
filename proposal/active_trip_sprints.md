# Active Trip — Sprints & PRs (AT series)

> **Source of truth = mockup.** `proposal/active_trip_workspace_mockup.html` is
> canonical (decision: mockup wins — see `proposal/active_trip_uiux_gap.md` §0).
> Every PR below cites the mockup `:line` it implements from, so the UI/UX cannot
> drift. PR numbering: **AT-1 … AT-n** (new series, Active Trip only).
>
> **Scope:** Active Trip workspace only. Driven by `proposal/active_trip_uiux_gap.md`
> (§9 REMOVE/CHANGE, §10 ADD, §11 Acceptance).
> **Constraint:** edit `src/views/ActiveTripView.{mjs,html}` only; never `public/`;
> CSS stays in `ActiveTripView.html` (no FOUC). Live data default (no `mock`).

---

## Legend
- **Sprint** = a batch of PRs shippable together.
- **Mockup ref** = `:line` in `active_trip_workspace_mockup.html` the PR implements from.
- **Gap** = section in `active_trip_uiux_gap.md` the PR closes.
- **Status**: planned · in progress · done.

---

## Sprint 1 — Restructure to single Overview (mockup wins)

| PR | Title | Mockup ref | Gap | Notes |
|---|---|---|---|---|
| **AT-1** ✅ | Revert rail-tabs to single scrolling Overview canvas | `:1855–1861` | §9.4 | Removed rail tabs, all tab templates, sticky CTA, wiring functions. Canvas = header + overview + briefing. −583 lines stale CSS. |
| **AT-2** ✅ | Port Overview hero (route, weather, metrics) from mockup | `:1863–1875` (`.ov-hero`) | §2, §3 | Replaced `AT_OVERVIEW_TEMPLATE` with `.ov-hero`: hero row (icon+title/sub+badge+score ring), weather row, metrics grid, warning teaser. |
| **AT-3** ✅ | Trip-state badge reflects real state | `:1871` (`.ov-badge`) | §9.2 | `atDeriveTripState()` + `atTripStateBadge()` — overview badge + trip header badge show Planning/Deployed dynamically from `isMissionLocked`/`mission_deployed_at`. |
| **AT-4** ✅ | Make briefing cards live (remove mock fallback) | `:257`+ briefing | §9.1 | Removed hardcoded fallbacks → `'--'` placeholders. 3-tier scoring: WPS.calculateScore() → live weather penalties → heuristic. Live sun/UV via `atGetLiveSunAndUV()`. +13 test assertions. |

**Sprint 1 exit:** app shows the mockup's Overview canvas; no top-level tabs; no mock data.

---

## Sprint 2 — Hero richness (score + stepper + warning + deploy)

| PR | Title | Mockup ref | Gap | Notes |
|---|---|---|---|---|
| **AT-5** ✅ | Trip Score ring (mini gauge) | `:1872` (`.ov-score-ring`) | §3, §10.1 | Conic-gradient score ring with `--ring-pct`/`--ring-color` CSS vars. WPS live score integration via `atComputeWeatherScore()`. (Separate Score card widget deferred.) |
| **AT-6** ✅ | Horizontal 5-step progress stepper | `:1878–1913` (`.ov-stepper`) | §3, §10.2 | 5 `.ov-hstep` buttons with `.done`/`.active` states, `::after` connectors. `atHydrateStepper()` + `atWireStepper()` with click handlers (weather→expand, gear→panel, start→deploy). |
| **AT-7** ✅ | Hero warning teaser to Insights | `:1916` (`.ov-hero-warn`) | §3, §10.3 | `atWireHeroWarnTeaser()` — click/keyboard expands advisory card + smooth scroll. `data-wired-warn` guard. |
| **AT-8** ✅ | Deploy Mission button (hero) + state machine | `:1924`, `:787–845` | §3, §7 | State-driven deploy button: `.pre-deploy` (cyan glow) / `.active` (pulsing green) / `.complete` (amber). Click → `globalDeployMission()` + re-hydrate. `prefers-reduced-motion` guard. |

**Sprint 2 exit:** hero matches mockup (ring + stepper + warning + deploy).

---

## Sprint 3 — Focus card grid (part 1: insights/score/plan/timer)

| PR | Title | Mockup ref | Gap | Notes |
|---|---|---|---|---|
| **AT-9** ✅ | Focus grid container + section heads | `:1927–1933` (`.ov-grid`) | §3 | `.ov-section-head` (🎯 Focus label + rule + count badge) + `.ov-grid` (2-col, 12px gap, mobile collapse). Inserted between overview hero and briefing cards. |
| **AT-10** ✅ | Trip Insights & Warnings card | `:1972` (`.ov-insights-card`) | §3, §10.4 | Glass-morphism `.ov-card` with 🛡️ title + "Live analysis" badge. HIGH/MED counts + advice list (up to 5 items) from `atDeriveAdvisories()`. Border-left red accent when HIGH advisories. "Full report" → scrolls to advisory card. |
| **AT-11** ✅ | Trip Score widget (full) | `:2024` | §10.4 | 96px conic-gradient dial (`--sc-pct`/`--sc-color`). Good/Caution/Danger badge. Heuristic penalty breakdown (wind/rain/temp/UV) with progress bars. Base score + deductions footer. Border-left colored by score tier. "Open trip score" → hero ring scroll. |
| **AT-12** | Today's Plan card | `:1140` | §10.4 | Day's plan summary. |
| **AT-13** ✅ | Day-dots timer track | `:1161` | §10.4 | Progress track across trip days. `span-2` card with 🕒 elapsed timer (from `mission_deployed_at`), `.ov-daydots` (connector bars + `.done`/`.current` states), progress bar, mockup-default labels (Portal/Outpost/Summit/Exit). "Open trip timer" → expand briefing. |

**Sprint 3 exit:** Focus grid renders insights/score/plan/timer cards.

---

## Sprint 4 — Focus card grid (part 2: hydration/map/weather/celestial)

| PR | Title | Mockup ref | Gap | Notes |
|---|---|---|---|---|
| **AT-14** ✅ | Weather Snapshot card + 4-day trend | `:2093`, `:2106` | §3 | Full weather card (real thumbnail vs hero mini). `.ov-wx-hero` with live temp/feel, 4-day SVG sparkline + forecast tiles, 3-col meta (Wind/Rain/UV), amber acknowledge button, reduced-motion guards. Live data from `__tdWeatherService`. |
| **AT-15** ✅ | Gear Progress card | `:2068` | §3 | Readiness driver from packing state. 72px conic-gradient ring (packed/total + weight), 4 category bars (Shelter/Sleep/Kitchen/Clothing), `appDataStore.getGearList()` integration, finish-packing → `globalFinishPacking()`. |
| **AT-16** ✅ | Hydration card (Focus) + Hydration panel (inspector) | `:1328`, `:1651` | §10.4, §10.6 | Card in grid + panel in inspector. Blue gauge card with daily water target, 3-cell meta (Rate/Electrolytes/Sources), draft-driven, no service dependency. |
| **AT-17** ✅ | Map card (Focus, real thumbnail) + Map panel | `:1309`, `:1712` | §3, §5 | Replace "coming soon" (`.mjs:443`) with route thumbnail to full Map panel. `.ov-mapmini` (120px, SVG polyline + 🚩/🗻 pins), location rows (Start/Summit), 3-stat grid, thumbnail + expand → `globalShowPanel('map')`. |
| **AT-18** ✅ | Celestial / sky tiles | `:1677` | §3 | Sky/celestial mini tiles. `.ov-tiles` (3-col grid), 3 `.ov-tile` buttons (🌒 Lunar / ☀️ Sun / 🔭 Stars). `AstroEventsService.getMoonPhase()` for live lunar data, `atGetLiveSunAndUV()` for sunrise/sunset. Tiles → briefing cards. |

**Sprint 4 exit:** all Focus cards from mockup present (weather/gear/hydration/map/celestial).

---

## Sprint 5 — Debrief, inspector parity, a11y

| PR | Title | Mockup ref | Gap | Notes |
|---|---|---|---|---|
| **AT-19** | Debrief / Trip Summary card (on completion) | `:1936` (`.ov-debrief-card`) | §3, §10.5 | Stats + conditions-vs-forecast compare + actions. |
| **AT-20** | Inspector: hydration + gear-checklist + map | `:1651`, `:990` (`.gc-drawer`) | §5, §10.8 | Ensure inspector holds journal + hydration (+ gear/map if mockup-intended). |
| **AT-21** | `prefers-reduced-motion` guard | (a11y) | §8, §10.7 | Wrap ring/icon/sparkline animations. |
| **AT-22** | Final parity pass + responsive check + tests | `:1218` Overview grid | §8, §11 | `npm run build` regenerates `public/`; `ActiveTripView.tests.js` asserts live-default + key cards present. |

**Sprint 5 exit:** debrief + inspector parity + a11y; acceptance §11 fully met.

---

## PR dependency graph
```
AT-1 ─┬─ AT-2 ─┬─ AT-3
      │        ├─ AT-4
      │        ├─ AT-5
      │        ├─ AT-6
      │        ├─ AT-7
      │        └─ AT-8
      └─ AT-9 ─┬─ AT-10
                ├─ AT-11
                ├─ AT-12
                ├─ AT-13
                ├─ AT-14
                ├─ AT-15
                ├─ AT-16
                ├─ AT-17
                └─ AT-18
AT-19, AT-20, AT-21, AT-22 (depend on AT-1/AT-2, independent of S2-S4)
```
Sprints 1 to 5 are sequential (each builds on the Overview restructure).

---

## Open questions (resolve before sprint start)
1. **Gear/Map in inspector vs Focus card?** Mockup shows both an inspector gear-checklist (`:990`) and a Focus Map card (`:1309`). AT-17/AT-20 assume both exist — confirm.
2. **Debrief trigger** — on trip "Completed" state. Confirm state machine wires Completion to debrief card visibility.
3. **Map real thumbnail** — AT-17 needs a route render; confirm reuse of existing `Component_MapView` / map service vs a static thumbnail.

## Acceptance gate (all sprints)
- [ ] Every PR cites its mockup `:line`.
- [ ] `npm run build` regenerates `public/`; change lands.
- [ ] `npm test` (incl. `ActiveTripView.tests.js`) passes — live-default asserted.
- [ ] No `public/` edits; CSS in `ActiveTripView.html`.
- [ ] UI/UX matches mockup per `proposal/active_trip_uiux_gap.md` §11.

## Cross-references
- Gap analysis: `proposal/active_trip_uiux_gap.md`
- Mockup (canonical): `proposal/active_trip_workspace_mockup.html`
- Real: `src/views/ActiveTripView.mjs`, `src/views/ActiveTripView.html`
- Data wiring: `src/views/ActiveTripView.migration.md`
