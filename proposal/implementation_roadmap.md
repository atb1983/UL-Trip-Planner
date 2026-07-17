# Implementation Roadmap — Workspace Redesign

**Status:** v10 · 2026-07-17 · Dashboard + Trip Designer + Active Trip fully functional. Real Leaflet maps, dead onboarding code removed, draft hydration confirmed.
**Owner:** Trip Dialed engineering

**Companion docs:** `AGENTS.md` (agent rules) · `ARCHITECTURE.md` (phase taxonomy + per-page audit) · 4 mockups in `proposal/`.

---

## 1. Done (shipped PRs — one-line summary each)

| PR | What shipped |
|---|---|
| P0.1–P0.3 | Design tokens (`theme.css` from `Theme.mjs`), alpha-tier tokens, dark-mode scaffold |
| P1.1–P1.9 | Shell (topbar + rail + footer + mode state machine), shell decommission, script-comment audit |
| P2.1–P2.11 | DashboardView (hero + 6 widgets + inspector cards + chrome parity + inspector-slot migration), UserStatsRepository, AchievementRepository |
| P3.1–P3.3 | TripDesignerView (4-section form + inspector live preview + preset chips + forecast source radio) |
| P4.1–P4.7 | ActiveTripView (6 briefing cards + real data hydration + sun-arc SVG + journal sidebar) |
| P5.1–P5.7 | InspectorSlot panel registry + 9 panel adapters + panel-to-rail wiring + panel-as-modal (`globalShowPanel`) |
| P6.0–P6.2 | WeatherProvider extraction + WeatherService constructor injection |
| P7.1–P7.8 | Component extractions (gearLibraryStore, gearImporter, inspirationWidget, FloatingWidget_Geometry) |
| P8.2 | Toast dedup + skeleton loader CSS |
| P7.8-cleanup | FloatingWidget.html dead code removal (208 lines) |

---

## 2. Remaining work — Dashboard + Trip Designer + Interaction

All items below are **not yet wired** or are **placeholder/console.warn**. Each is an actionable PR.

### Sprint D — Dashboard wiring gaps

| PR | Scope | Gap ref | Details |
|---|---|---|---|
| **D.9** | **Hero: collapse secondary meta chips into Details toggle** | UX1 | New PR — Collapse secondary meta chips (trips, level, home base, weather, sunrise, sync) into a `Details ▾/▴` toggle. Visible by default: Tracker online + total distance. Secondary chips live in `.hero-details-row` hidden until toggle. `aria-expanded` + `aria-hidden` wired. Reduces above-the-fold height ~40%. |
| **D.10** | **Hero: merge secondary actions into More-actions dropdown** | UX2 | New PR — Replace hero's 3-button row with single primary CTA (`🚀 PLAN NEW TRIP`) plus a `⋯` dropdown containing `Resume Draft` + `Import CSV`. Outside-click closes menu. `aria-haspopup` + `aria-expanded` wired. Eliminates choice paralysis. |
| **D.11** | **Widgets: merge RecentActivity into Trip History** | UX3 | New PR — Replace overlapping `RecentActivity` widget with a consolidated `Trip History` card showing mixed events (completed trips, drafts, favourites, gear updates) in one compact list. Eliminates duplication with `LastAdventure`. |

### Sprint P — Panel adapters (fix the delegation problem)

| PR | Scope | Gap ref | Details |
|---|---|---|---|
| **P.2** | **PreferencesPanel → inspector-native** | D8 | Already has `getMarkup()` that renders in the inspector slot. Low priority — works as-is. |

### Sprint A — Polish & cleanup

| PR | Scope | Details |
|---|---|---|
| **A.4** | **audit:god-files → 0 violations** | 5 files remain: all-gear-manager.html (4270L), Styles.html (3547L), server.js (3463L), logic-tuner.html (3318L), GearLogicManagerComponent.mjs (2932L). Each needs dedicated extraction PRs. |
| **A.5** | **Update ARCHITECTURE.md §11.1** | Update the status board with all roadmap PRs shipped. |

---

## 3. Trip Designer mockup gap analysis (2026-07-17)

Gap audit of `src/views/TripDesignerView.{mjs,html}` vs `proposal/trip_designer_mockup.html`.

### 3.1 Intentional deltas (documented, accepted)

| Gap | Mockup | Real code | Rationale |
|-----|--------|-----------|-----------|
| **Activity count** | 6 (Walk, Hike, Trail Run, Climb, Cycle, Ski Tour) | 4 (Walk, Hike, Run, Cycle) | Real code mirrors `UNIFIED_ACTIVITIES` in `src/utils/Config.mjs`. Trail Run / Climb / Ski Tour have no backend logic. TripDesignerView.mjs lines 156-164 explicitly document this. |
| **"Trail Run" label** | Trail Run | Run | Shortened to match canonical activity name in Config.mjs. |
| **Location input type** | `<div role="combobox">` with `.li-ico / .li-val / .li-check` children | `<input type="text">` | Native input chosen for accessibility + autofill support. Checkmark replaced by blur/enter validation. |
| **Crew weight display** | "Solo · 68 kg" | "Solo" (no weight) | Weight is shown separately in the inspector card ("Est. Carry Weight"), not inline in the crew picker. |
| **Topbar / Rail / Footer** | Mockup shows PRO badge, draft pill, Live indicator, specific rail icons, DRAFT MODE footer | Controlled by shell chrome (`ChromeMounts.mjs`, `RailMounts.mjs`), not TripDesignerView. TripDesignerView only owns the canvas + inspector. | Shell chrome is shared across all views; Trip Designer cannot unilaterally add topbar/rail/footer elements. |

### 3.2 Missing features (not yet implemented)

| # | Gap | Mockup spec | Real code status | Recommended PR |
|---|-----|-------------|------------------|----------------|
| G1 | **Progress indicator** | Simple progress bar with text (already in mockup via `.strip-progress`) — section badges + trip summary handle detailed status | **Mockup updated** — simplified to progress bar + text, reducing visual noise | T.10 — Progress indicator integration (simplified from full chip strip) |
| G2 | **Quick presets row** | 5 presets: Day Hike, Weekend, Backcountry Loop, Thru-hike Section, Custom (active). Clicking presets fills form + fires `aria-pressed`. | **Missing entirely** — no preset chips rendered, no `tdPresetClick` handler. | T.11 — Quick preset chips |
| G3 | **Quick-actions buttons order** | Favourites, Saved Drafts, Save as Preset, Clear all, CREATE TRIP | **Partially present** — buttons exist but order may differ; Clear all and Save as Preset lack click handlers (T.4/T.5 wired for drafts/presets but not Clear all). | T.12 — Wire Clear all + reorder QA buttons |
| G4 | **Inspector: Forecast Glance context hint** | "Sat cold snap to -4°C — your kit will auto-flag a 20°F quilt..." | **Missing** — `tdInspSetFakeForecast` + `tdSetRealForecastCells` populate numeric cells but emit no context hint. | T.13 — Forecast context hint |
| G5 | **Inspector: Est. Carry Weight bar** | Gradient bar (Base → UL 5kg → Heavy) with threshold markers | **Missing** — weight is shown as text + description, no visual gradient bar. | T.14 — Carry weight gradient bar |
| G6 | **Rail: Favourites / Gear Closet / Crew tabs** | 4 rail icons (Trip Designer, Favourites, Gear Closet, Crew) + Back to Dashboard | **Partially present** — Trip Designer rail tab exists; Favourites/Gear Closet/Crew tabs are in the shell rail but not wired to open their respective panels from Trip Designer context. | T.15 — Rail tab context wiring |
| G7 | **Date/time auto-fill** | "⛅ Sunrise 06:20 · sunset 19:46 (auto)" hint below date input | **Missing** — date input has no auto-computed sunrise/sunset hint. NOAA solar calculator exists in DashboardView but not reused here. | T.16 — Sunrise/sunset hint in date field |

### 3.3 Parity summary

- **Mockup fidelity**: ~70% (core 4-section form + inspector cards + validation + real data wired)
- **Remaining gaps**: 7 items (G1–G7), estimated 3–5 PRs
- **Blocking issues**: None — all gaps are additive enhancements

## 3. Priority order (recommended)

1. ✅ D.1–D.8 — Dashboard fully wired
2. **D.9** — Hero: collapse secondary meta chips into Details toggle
3. **D.10** — Hero: merge secondary actions into More-actions dropdown
4. **D.11** — Widgets: merge RecentActivity into Trip History
5. ✅ T.1–T.9 — Trip Designer fully wired (validate buttons, crew/favourites/drafts/preset, real forecast + weight, real Leaflet maps)
6. ✅ P.1 — Panel adapters render in inspector slot
7. ✅ I.1–I.3 — Dashboard↔Designer↔ActiveTrip round-trip + draft hydration
8. ✅ A.1 partial — Skip link + aria-live + reduced-motion
9. ✅ A.2 partial — Dead `globalChangeStep` removed from index-shell.html + GearOptimizerPanel
10. ✅ A.3 — SHELL v2 badge removed
11. **T.10** — Status strip completion UI (G1)
12. **T.11** — Quick preset chips (G2)
13. **T.12** — Wire Clear all + reorder QA buttons (G3)
14. **T.13** — Forecast context hint (G4)
15. **T.14** — Carry weight gradient bar (G5)
16. **T.15** — Rail tab context wiring (G6)
17. **T.16** — Sunrise/sunset hint in date field (G7)
18. **T.17** — Clickable summary rows (mockup spec) — `data-jump-to` on inspector summary rows → smooth scroll to form section + focus first input
19. **T.18** — Trip preview sentence (mockup spec) — live sentence under header title updated on field changes
20. **T.19** — Header More dropdown (mockup spec) — ⋯ button toggles dropdown with outside-click close
21. **T.20** — Crew avatar enhancement (mockup spec) — Visual avatars for crew members that are tappable to open crew editor
22. **A.1** — Remaining: focus trap + WCAG AA contrast audit
23. **A.2** — Remaining: 22 files still reference dead onboarding code in comments/fallbacks
24. **A.4** — audit:god-files → 0 violations
25. **A.5** — Update ARCHITECTURE.md §11.1

---

## 4. End-to-end success criterion

*A user can: open the app → see real data on the dashboard → click a rail tab and see the panel content in the inspector slot → fill the Trip Designer form with autocomplete locations → see real weather forecast and gear weight → CREATE TRIP → see the active trip on the dashboard → resume the trip → go back to the dashboard with updated stats. All through the new shell, with zero `console.warn` placeholders.*

---

## 5. Rules (carried forward from v7)

- **AGENTS.md wins** where rules conflict.
- **Build pipeline unchanged.** GAS `<?!= include('X'); ?>` + Vite + `server/build-legacy-pipeline.js`.
- **No `public/` edits.** Source files only.
- **No `import`/`export`** in GAS include-pipeline files.
- **Inline i18nDict** (flat keys, en + es). Externalized i18n is deferred.
- **Tests added for behavior changes.** Each PR adds test groups to the matching `.tests.js` file.