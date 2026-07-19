# Active Trip Workspace — Deep UI/UX Comparison: Mockup vs Real Implementation

> **Lead = mockup** (`proposal/active_trip_workspace_mockup.html`, 4012 lines).
> Real = `src/views/ActiveTripView.mjs` (2316) + `src/views/ActiveTripView.html` (1325).
> This is a structural + visual + behavioral deep-dive. Findings are evidence-based
> (file:line cited). Items tagged `SHELL` are owned by the shell, not the view.
>
> **Biggest finding up front:** the real view is **not a 1:1 port** of the mockup.
> The mockup is a **single scrolling Overview canvas** with a rich hero (score ring,
> 5-step stepper, warning teaser, deploy button) + a Focus card grid + debrief.
> The real view instead uses **horizontal rail tabs** (Overview / Journal / Gear /
> Map / Ready) — a *different navigation model* — and the Overview tab is a much
> simpler hero. Many mockup sections simply don't exist in the real code yet.
>
> **DECISION (2026-07-19): the MOCKUP WINS.** The single-Overview-canvas model is
> canonical. The real view's rail-tabs architecture (Overview/Journal/Gear/Map/Ready)
> must be reverted/reshaped to match the mockup: a single scrolling Overview with
> hero + Focus card grid + debrief, and the Journal/Gear/Map/Hydration surfaces
> rendered as cards/panels *within* that canvas (or as inspector panels), NOT as
> top-level tabs. The mockup is the source of truth; update the mockup only for
> genuine corrections, not to chase the tab model.

---

## 0. Architecture divergence (root cause)

| Aspect | Mockup | Real |
|---|---|---|
| Navigation | Single scrolling `.canvas` → Overview with all cards inline | `AT_RAIL_TABS_TEMPLATE` (`.mjs:341`) — pill tabs: Overview/Journal/Gear/Map/Ready, content swapped via `hidden` sections |
| Overview hero | `.ov-hero` with **score ring + 5-step horizontal stepper + warning teaser + deploy button** (`:1863–1925`) | `AT_OVERVIEW_TEMPLATE` (`.mjs:290`) — compact: icon/title/route/badge + weather + 4 metrics. **No score ring, no stepper, no warning teaser.** |
| Focus grid | `.ov-grid` with Summary(span-2) / Insights(span-2) / Trip Score / Today's Plan / Weather / Gear / Hydration / Map / celestial tiles (`:1927+`) | Not present. Real splits these into separate *tabs* (Gear tab = packing, Map tab = placeholder, Ready tab = checklist). |
| Debrief/Summary | Full `ov-debrief-card` (`:1936`) shown on completion | Not present. |

**Verdict:** the real implementation reorganized the mockup's Overview into tabbed sub-views. That's a legitimate product decision, but it means the mockup's Overview-centric UI is **largely unrealized**. The migration doc (`src/views/ActiveTripView.migration.md`) already flags live-default + inspector rules; this report focuses on the UI/UX gaps.

---

## 1. Top bar / footer / rail (chrome)

| Element | Mockup | Real | Action |
|---|---|---|---|
| Top bar | `.topbar` (`:1762`) brand + location + user | **SHELL** (`Topbar.html`) | ✅ leave to shell |
| Trip card header | `.trip-header` (`:1783`): route (origin→dest), big weather block, ⋯ overflow menu (Edit/Share/Save) | `at-trip-card` (`.mjs:41`) present; route + weather present | ⚠️ **VERIFY:** overflow menu (Edit/Share/Save) + big weather block parity. Real may have a simpler header. |
| Rail | 56px `.rail` (`:193`) icon rail | **SHELL** icon-rail (`RailMounts.mjs`); real also renders **in-canvas** `AT_RAIL_TABS_TEMPLATE` (`.mjs:341`) | ⚠️ **DECIDE:** mockup uses the left icon-rail for section nav; real uses in-canvas pill tabs. Pick one model (the rail-tabs is the real one now). |
| Footer status bar | `.footer` (`:363`) live pulse + save state | **SHELL** (`Footer.html`) | ✅ leave to shell |

---

## 2. Overview hero — missing mockup components

| Mockup component | Mockup ref | Real | Action |
|---|---|---|---|
| **Trip Score ring** | `.ov-score-ring` (`:1872`, `--ring-pct:78`) | `at-ov-score-ring` CSS count = **0** | ⚠️ **ADD:** the mini score gauge ring (or document as deferred). Big visual gap. |
| **Horizontal 5-step stepper** | `.ov-stepper` / `.ov-hstep` (`:1878–1913`): Weather→Gear→Start→On Trail→Summary | `ov-stepper`/`ov-hstep` CSS = **0** | ⚠️ **ADD:** progress stepper (or replace with the rail-tabs model + a simpler progress indicator). |
| **Hero warning teaser** | `.ov-hero-warn` (`:1916`): "2 HIGH · 3 MED → Review" | `ov-hero-warn` CSS = **0** | ⚠️ **ADD:** one-line warning pointer to Insights. |
| **Deploy Mission button (hero)** | `.deploy-btn.ov-deploy-btn.pre-deploy.locked` "🔒 PACK 5 MORE TO START" (`:1924`) | Deploy lives in **Ready tab** (`at-ready-deploy`, `.mjs:505`) with states `pre-deploy locked` | ✅ functionally present, but **moved** out of hero into Ready tab. ⚠️ Confirm deploy-button *state machine* (locked/pre-deploy/active/complete) matches mockup `:787–845`. |
| **Trip state badge** | `.ov-badge` "Planning" (`:1871`) + `.ov-state-title/sub` | real uses `at-ov-badge` "⚡ Deployed" (`.mjs:304`) | ⚠️ **ALIGN:** badge reflects state (Planning/Deployed/On Trail/Completed). Real seems hardcoded "Deployed". |

---

## 3. Focus grid cards (mockup `:1927+`) vs real tabs

| Mockup card | Real equivalent | Status |
|---|---|---|
| Trip Summary (debrief) `:1936` | none | ⚠️ ADD (on completion) |
| Trip Insights & Warnings `:1972` | none in Overview; warnings appear in briefing cards | ⚠️ ADD as a dedicated Insights card or keep in briefing |
| Trip Score widget `:2024` (full) | none (ring missing) | ⚠️ ADD |
| Today's Plan card `:1140` | none | ⚠️ ADD (or fold into Overview) |
| Day-dots timer track `:1161` | none | ⚠️ ADD |
| Weather Snapshot `:2093` + 4-day trend `:2106` | `at-ov-weather` in hero (`.mjs:306`) | ✅ partial (hero weather exists; full snapshot card not) |
| Gear Progress `:2068` | Gear **tab** packing list (`.mjs:407`) | ✅ equivalent (different location) |
| Hydration card `:1328` + Hydration panel `:1651` | none | ⚠️ ADD |
| Map card `:1309` + Map panel `:1712` | Map **tab** placeholder (`.mjs:433`) — "coming soon" | ⚠️ partial (placeholder, not real map) |
| Celestial / sky tiles `:1677` | Sky briefing card exists (`.mjs:155`) | ✅ in briefing |

**Net:** of ~10 Focus cards, the real view realizes ~3 (weather, gear, sky) and **omits ~7** (score, insights, today's plan, day-dots, hydration, map-card, debrief).

---

## 4. Briefing cards (real strength)

The real view's **6 expandable briefing cards** (Weather/Lunar/Advisory/Sky/Trends/Pitches, `.mjs:70–232`) are a strong, faithful port of the mockup's briefing section (`:257`+). These are **better structured** than the mockup's inline overview.
- ⚠️ **DATA FIX:** cards hydrate from `draft.forecastSource` — when `'mock'` they show fake values (`atHydrateWeatherCard` `.mjs:829`, `atCardWeatherRange` heuristics `.mjs:721`). Per migration doc, **Live must be default**; mock fallbacks removed.

---

## 5. Inspector (right column)

| Element | Mockup | Real | Action |
|---|---|---|---|
| Journal input card | `.at-insp-journal-input` (`:382`) + mood radios | `at-insp-journal-card` (`.mjs:244`) + mood radios (great/good/okay/tired) | ✅ present (real adds "stoked"? no — mock has 4, real has 4: great/good/okay/tired). ✅ |
| Latest note card | `.at-latest-note` (`.mjs:264`) | ✅ |
| Gear checklist | `.gc-drawer` (mockup `:990`) | Gear **tab** (separate). Inspector gear checklist not in real | ⚠️ DECIDE: mockup shows gear checklist in inspector; real moved to Gear tab. |
| Map panel | `.map-panel` (`:1712`) | Map **tab** placeholder | ⚠️ |
| Hydration panel | `.hydration-panel` (`:1651`) | none | ⚠️ ADD |

**Verdict:** inspector is journal-only in real; mockup's inspector also held gear-checklist/map/hydration. The real view dispersed these to tabs.

---

## 6. Journal (full)

| Aspect | Mockup | Real | Action |
|---|---|---|---|
| Full journal panel | `.journal-panel` with day-nav, sections (`:396+`) | `AT_JOURNAL_CONTENT_TEMPLATE` (`.mjs:362`): mood row (5 moods incl. stoked), entries list, new-entry form | ✅ strong port. ⚠️ Mock moods = ? ; real has 5 (great/good/okay/tired/stoked) — verify mockup parity. |

---

## 7. Deploy / Ready state machine

| Mockup | Real | Action |
|---|---|---|
| `.deploy-btn` states: `pre-deploy`, `pre-deploy.locked`, `active`, `complete` (`:787–845`) | `at-ready-deploy` with `pre-deploy locked` + disabled (`.mjs:505`), "Complete all 6 checks to unlock" | ✅ state machine present in Ready tab. ⚠️ **VERIFY** all 4 visual states (locked glow, active pulse, complete) match mockup. |
| 6-check pre-deployment checklist | `AT_READY_CONTENT_TEMPLATE` 6 checks (`.mjs:461–495`: weather/gear/food/nav/permits/…) | ✅ present |

---

## 8. Motion / a11y / responsive

| Concern | Mockup | Real | Action |
|---|---|---|---|
| Animated weather/celestial icons | `:1445` keyframes | real has some (`.mjs` sparkline) | ⚠️ VERIFY parity |
| `prefers-reduced-motion` | not in mockup | not in real | ⚠️ ADD guard (AGENTS.md §6) |
| Landmarks | sections + rail | `role="region"`/`aria-labelledby` on cards + tabs (`role="tablist"`) | ✅ real is a11y-conscious |
| 44px targets | buttons sized | ✅ |
| Responsive | `@media` collapse (`:1218` Overview grid) | real uses shell responsive | ⚠️ VERIFY Overview/Focus grid responsive parity if added |

---

## 9. REMOVE / CHANGE in real code

1. **Mock fallbacks in briefing cards** — `atHydrateWeatherCard`/heuristics use `forecastSource:'mock'` fake data (`.mjs:724, 829, 871, 1112`). Make **Live default**; remove fake values.
2. **Hardcoded "⚡ Deployed" badge** (`.mjs:304`) — should reflect real trip state (Planning/Deployed/On Trail/Completed), not a constant.
3. **Map placeholder "coming soon"** (`.mjs:443`) — acceptable as defer, but mark explicitly.
4. **Architecture mismatch — RESOLVED: mockup wins.** The real's rail-tabs
   (Overview/Journal/Gear/Map/Ready) must be reverted to the mockup's single
   scrolling Overview: hero (score ring + stepper + warning teaser + deploy) →
   Focus card grid (Summary/Insights/Score/Today's Plan/day-dots/Hydration/Map/
   celestial) → debrief. Journal/Gear/Map/Hydration become cards/inspector panels
   inside the canvas, not top-level tabs. Do NOT update the mockup to match tabs.

## 10. ADD in real code (highest-impact gaps)

1. **Trip Score ring** (`.ov-score-ring`) — or documented defer.
2. **Horizontal progress stepper** (Weather→Gear→Start→On Trail→Summary) — or a tab-synced progress indicator.
3. **Hero warning teaser** → Insights.
4. **Focus grid cards**: Insights/Warnings, Today's Plan, Day-dots timer, Hydration card + panel, Trip Score widget, Map card (real thumbnail).
5. **Debrief/Summary card** (on completion).
6. **Hydration panel** (inspector or Focus card).
7. **`prefers-reduced-motion`** guard.
8. **Inspector gear-checklist / map** if those belong in the inspector per mockup (vs tabs).

## 11. Acceptance

- [ ] Navigation = single scrolling Overview (mockup wins); rail-tabs reverted.
- [ ] If Overview retained: score ring + stepper + warning teaser + deploy present.
- [ ] Focus cards realized (or explicitly deferred with rationale).
- [ ] Briefing cards use **live** data (no mock fallback).
- [ ] Trip-state badge reflects real state.
- [ ] Deploy state machine (locked/active/complete) matches mockup.
- [ ] Inspector parity (journal + hydration at minimum).
- [ ] `prefers-reduced-motion` guarded.
- [ ] `npm run build` regenerates `public/`; `ActiveTripView.tests.js` asserts live-default.
- [ ] CSS stays in `ActiveTripView.html` (no FOUC, no `public/` edits).

## 12. Cross-references
- Mockup: `proposal/active_trip_workspace_mockup.html` (line refs inline).
- Real: `src/views/ActiveTripView.mjs`, `src/views/ActiveTripView.html`.
- Data wiring + live-default rule: `src/views/ActiveTripView.migration.md`.
- Shell chrome (do not duplicate): `src/shell/chrome/{Topbar,Footer,Rail}.html`, `RailMounts.mjs`.
- Shared design language: `proposal/dashboard_mockup.html`, `proposal/trip_designer_mockup.html`.
