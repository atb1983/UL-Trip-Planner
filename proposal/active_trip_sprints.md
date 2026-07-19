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
| **AT-12** ✅ | Today's Plan card | `:1140` | §10.4 | `atHydrateTodayCard()` — day's plan summary with segments, distance, ascent, and note. |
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
| **AT-19** ✅ | Debrief / Trip Summary card (on completion) | `:1936` (`.ov-debrief-card`) | §3, §10.5 | `atHydrateDebriefCard()` — stats grid, conditions-vs-forecast compare, reopen action. |
| **AT-20** ✅ | Inspector: hydration + gear-checklist + map | `:1651`, `:990` (`.gc-drawer`) | §5, §10.8 | Inspector holds journal + hydration + gear-checklist + map templates. |
| **AT-21** ✅ | `prefers-reduced-motion` guard | (a11y) | §8, §10.7 | Wraps ring/icon/sparkline animations; all animated elements guarded. |
| **AT-22** ✅ | Final parity pass + responsive check + tests | `:1218` Overview grid | §8, §11 | `npm run build` regenerates `public/`; `ActiveTripView.tests.js` asserts live-default + key cards present. |

**Sprint 5 exit:** debrief + inspector parity + a11y; acceptance §11 fully met.

---

## Sprint 6 — Inspector detail panels + confirmation flows (mockup parity)

> **Audit date:** 2026-07-19. Compares mockup inspector panels, `showPanel()`
> system, and confirmation behaviors against current implementation.

### 6.1 Inspector detail panels — gap audit

The mockup has 11 inspector panels toggled via `showPanel(panelName)`. Current
implementation has 4 (journal + hydration + gear + map). **7 are missing.**

| Panel | Mockup ref | Current | Sprint |
|---|---|---|---|
| Journal sidebar | `:396` `.journal-panel-header` | ✅ P4.1 | — |
| Hydration detail | `:1651` `.at-hydration-panel` | ✅ AT-20 | — |
| Gear checklist | `:990` `.gc-drawer` | ✅ AT-20 | — |
| Route map | `:1712` map panel | ✅ AT-20 | — |
| **Weather detail** | `:2870` `.insp-panel[data-panel-name="weather"]` | ✅ | **AT-23** |
| **Score detail** | `:2904` `.insp-panel[data-panel-name="score"]` | ✅ | **AT-24** |
| **Insights detail** | `:2933` `.insp-panel[data-panel-name="insights"]` | ✅ | **AT-25** |
| **Today's plan** | `:2947` `.insp-panel[data-panel-name="today"]` | ✅ | **AT-26** |
| **Celestial detail** | `:2975` `.insp-panel[data-panel-name="celestial"]` | ✅ | **AT-27** |
| **Timer detail** | `:2999` `.insp-panel[data-panel-name="timer"]` | ✅ | **AT-28** ||**Debrief detail** | `:3022` `.insp-panel[data-panel-name="debrief"]` | ✅ | **AT-29** |

### 6.2 `showPanel()` panel-switching system — gap audit

The mockup has a `showPanel(panelName)` function with a `panelRegistry` and
left-rail icon navigation (briefing · map · gear · hydration · journal).
Current implementation has no panel registry — the inspector shows ALL panels
stacked via `AT_INSPECTOR_TEMPLATE` concatenation.

| Feature | Mockup | Current | Sprint |
|---|---|---|---|
| `showPanel(panelName)` + `panelRegistry` | ✅ `:3088` | ❌ | **AT-30** |
| Left-rail icons with `.active` state | ✅ `:1827–1845` | ❌ (no rail in canvas) | **AT-30** |
| Default panel = `'briefing'` | ✅ | ❌ | **AT-30** |

### 6.3 Confirmation / interaction flows — gap audit

These behaviors change UI state (badges, buttons, stepper) when the user
confirms weather, packs gear, deploys, or completes the trip.

| Behavior | Mockup ref | Current | Sprint |
|---|---|---|---|
| `globalConfirmWeather()` — acknowledge forecast → badge "Confirmed" + stepper step 1 done + deploy button unlocks | `:2134`, `:1883` | ✅ | **AT-31** |
| `globalFinishPacking()` — mark remaining packed → gear ring updates + `packedComplete = true` | `:2090` | ✅ Wired to `window.globalFinishPacking` | — |
| `globalPrimaryAction()` / `globalDeployMission()` — state machine: locked → review warnings → ready → active | `:1924`, `:3246` | ✅ | **AT-32** |
| `globalUpdateHeroWarnings()` — hero warning teaser reflects `tripWarnings.high/med` | `:3210` | ✅ | **AT-31** |
| `globalUpdateTripUI()` — deploy button text/state + trip badge + stepper sync | `:3246` | ✅ | **AT-32** |
| `globalArrangeOverviewSections()` — move cards focus↔secondary grid by trip state | `:3456` | ✅ | **AT-33** |
| `initCardCollapse()` — per-card collapse toggles + `ovCollapseState` persistence | `:3132` | ✅ | **AT-34** |
| `globalScrollToInsights()` — click warning → scroll to advisory card | `:1916` | ✅ `atWireHeroWarnTeaser` | — |
| `globalScrollToScore()` — click score ring → scroll to score card | `:1872` | ✅ `atWireScoreRing` | — |
| `globalReopenMission()` — from debrief card | `:1967` | ✅ Wired | — |
| `globalShowToast()` — for share/export confirmations | `:1963` | ✅ Slide-in toast with auto-dismiss + pause-on-hover | **AT-35** |
| `globalQuickAddNote()` — quick note from overview | `:2248` | ✅ Overview hero inline input (`.ov-note-row`) | **AT-35** |
| **Left rail icons moved to shell rail** | `:1827–1845` | ✅ Moved from `AT_INSPECTOR_RAIL_TEMPLATE` to `DEPLOYED_TABS` in `RailMounts.mjs` — 12 icons (journal + 11 panels) + back-to-dash, wired to `globalShowPanel()` | — |

### 6.4 Sprint 6 PRs (proposed order)

| PR | Title | Depends on |
|---|---|---|
| **AT-23** ✅ | Weather detail inspector panel | AT-20 ✅ |
| **AT-24** ✅ | Score detail inspector panel | AT-11 ✅ |
| **AT-25** ✅ | Insights detail inspector panel | AT-10 ✅ |
| **AT-26** ✅ | Today's plan inspector panel | AT-12 ✅ |
| **AT-27** ✅ | Celestial detail inspector panel | AT-18 ✅ |
| **AT-28** ✅ | Timer detail inspector panel | AT-13 ✅ |
| **AT-29** ✅ | Debrief detail inspector panel | AT-19 ✅ |
| **AT-30** ✅ | `showPanel()` registry + rail navigation | AT-23–29 ✅ |
| **AT-31** ✅ | Weather confirm flow (acknowledge → badge/stepper/deploy sync) | AT-23, AT-30 ✅ |
| **AT-32** ✅ | Deploy state machine (locked→review→ready→active) | AT-31 ✅ |
| **AT-33** ✅ | Secondary grid + `globalArrangeOverviewSections()` | AT-30 ✅ |
| **AT-34** ✅ | Per-card collapse toggles for focus grid cards | AT-30 ✅ |
| **AT-35** ✅ | Toast notifications + quick-add note polish | — |

**Sprint 6 exit:** All 11 inspector panels (journal + hydration + gear + map + weather +
score + insights + today + celestial + timer + debrief) are implemented and hydrated
with 48 `data-bind` hooks — **all verified as populated** (7 container/static-label
hooks confirmed as false positives). `showPanel()` registry + left-rail icon navigation
works. Confirmation flows (weather acknowledge, deploy state machine, finish packing)
update UI state reactively. 3 open questions remain unresolved (see below).

### Sprint 6 parity audit (2026-07-19)

**Method:** Automated extraction of all 7 mockup inspector panels from
`active_trip_workspace_mockup.html` (`:2870–:3022`) compared against
`AT_INSPECTOR_*_TEMPLATE` definitions in `ActiveTripView.mjs`, hydrate code, and
CSS coverage in `ActiveTripView.html`.

#### Panel coverage — ✅ all 7 present

| Panel | Mockup ref | Implementation | Hydration | CSS |
|---|---|---|---|---|
| Weather | `:2870` | `AT_INSPECTOR_WEATHER_TEMPLATE` | 8 hooks populated | 7 rules |
| Score | `:2904` | `AT_INSPECTOR_SCORE_TEMPLATE` | 11 hooks populated | 16 rules |
| Insights | `:2933` | `AT_INSPECTOR_INSIGHTS_TEMPLATE` | 4 hooks populated | — (reuses generic) |
| Today's Plan | `:2947` | `AT_INSPECTOR_TODAY_TEMPLATE` | 9 hooks populated | 12 rules |
| Celestial | `:2975` | `AT_INSPECTOR_CELESTIAL_TEMPLATE` | 8 hooks populated | 12 rules |
| Timer | `:2999` | `AT_INSPECTOR_TIMER_TEMPLATE` | 5 hooks populated | 5 rules |
| Debrief | `:3022` | `AT_INSPECTOR_DEBRIEF_TEMPLATE` | 6 hooks populated | 13 rules |

#### Structural refinements vs mockup (intentional improvements)

| Aspect | Mockup | Implementation | Verdict |
|---|---|---|---|
| CSS naming | `.insp-card`, `.h`, `.emoji`, `.title`, `.ic` (flat) | `.at-insp-panel`, `.at-insp-panel-head`, `-icon`, `-title`, `-badge` (namespaced) | ✅ **Better** — prevents collisions |
| Inline styles | 17–22 per panel | 0 (all CSS classes) | ✅ **Better** — maintainable theming |
| Rail icons | 5 (briefing, map, gear, hydration, journal) | 11 (journal + all 7 detail panels + hydration + gear + map) | ✅ **Better** — full navigation |
| Extra panels | None | Hydration, gear, map panels (value-add) | ✅ **Value-add** |

#### Coverage totals
- **Total CSS rules:** 80+ (at-insp-*) across `ActiveTripView.html`
- **Total data-bind hooks:** 48 across 11 panels, all hydrated
- **Zero inline styles** in any template
- **Zero regression** — 264 tests pass, build clean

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
