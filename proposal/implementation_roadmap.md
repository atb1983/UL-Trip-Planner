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
| **D.1** | **Topbar data → real sources** | D3, D4, D5 | ✅ Shipped 2026-07-17 — NOAA solar calculator for sunrise/sunset from `td_home_location` lat/lon. Temperature chip added (`#topbar-temp`, shows `—°` until `globalRefreshTopbarData()` called). Synced timestamp persisted to `td_last_weather_sync` localStorage, shows relative time. `globalRefreshTopbarData(cfg)` exposed on window for cross-module wiring. |
| **D.2** | **Topbar user → real auth** | D6 | ✅ Shipped 2026-07-17 — reads `window.currentUser.displayName` / `.email` first (auth system), falls back to `localStorage.td_user_profile`, then "Guest". |
| **D.3** | **Filter pills → functional filtering** | D2 | ✅ Shipped 2026-07-17 — Added `data-widget-cat` attributes to each widget slot in `WIDGET_GRID_TEMPLATE`. Filter pill click handler toggles `slot.style.display` based on category match. Categories: cond (weather, last-adventure), gear (quick-action, stats), activity (inspiration, stats, activity, last-adventure). "all" shows everything. |
| **D.4** | **Customize button → open panel** | D1 | ✅ Shipped 2026-07-17 — Calls `globalShowPanel('preferences', {section:'dashboard'})` first, falls back to `globalOpenPreferencesModal('general')`, then `globalOpenPreferencesInline('general')`. Test updated to verify primary + fallback paths. |
| **D.5** | **Dashboard active-trip indicator** | I1 | ✅ Shipped 2026-07-17 — When `globalGetDesignerDraft()` returns a draft, dynamically creates a cyan glassmorphic banner with trip name + "Resume Trip" CTA that calls `globalShellMode.set('deployed')`. CSS in DashboardView.html (animation + reduced-motion). i18n keys `dashboard.activeTrip.title/sub/cta` (en+es). |
| **D.6** | **Conditions widget → live weather** | D10 | ✅ Shipped 2026-07-17 — ConditionsWidget already fetches real weather via `API.rpc('getCurrentWeather')`. Added `globalRefreshTopbarData({temperature, syncTime})` call after weather renders so topbar temp chip + synced label show real data. |
| **D.7** | **LastAdventure widget → real trip data** | D11 | ✅ Shipped 2026-07-17 — `getRecentLog()` now tries `TripLogsRepository.getAll()` first (MongoDB-backed canonical source), sorts by timestamp descending, returns most recent. Falls back to localStorage cache. `.slice()` before sort to avoid mutating repo internals. |
| **D.8** | **Inspiration widget → server data** | D9 | ✅ Shipped 2026-07-17 — `InspirationService.getFeatured()` already wired (falls back to `CURATED_DEFAULT` for offline). CTA click now calls `globalShowPanel('favourites')` instead of console.info no-op. |

### Sprint T — Trip Designer wiring gaps

| PR | Scope | Gap ref | Details |
|---|---|---|---|
| **T.1** | **Location validation button** | T1 | ✅ Shipped 2026-07-17 — Explicit "✓ Validate" button on both origin + dest inputs. Blur handlers removed (user-requested: no autocomplete, only validate on explicit click). Enter key still works. Coordinates trigger reverse-geocode via `API.rpc('reverseGeocode')`; city names stored as-is. CSS in TripDesignerView.html. i18n `designer.where.validate` (en+es). Future: Nominatim autocomplete can layer on top. |
| **T.2** | **Crew config button → open crew editor** | T2 | ✅ Shipped 2026-07-17 — Calls `globalShowPanel('crew')` first, falls back to `globalMountCrewQuickEditor`, then `globalOpenCrewQuickEditor`. |
| **T.3** | **Favourites button → open favourites** | T3 | ✅ Shipped 2026-07-17 — Calls `tdOpenFavouriteLocations()` which chains through `globalShowPanel('favourites')` → `globalOpenFavouritesPanelInline`. |
| **T.4** | **Saved Drafts button → load draft** | T4 | ✅ Already implemented (P2.10) — `tdLoadMostRecentDraft(canvasEl)` reads from `localStorage[DESIGNER_DRAFT_KEY]`, parses, and populates all form fields without re-mount. |
| **T.5** | **Save as Preset → persist custom preset** | T5 | ✅ Already implemented — `tdSaveAsPreset(canvasEl)` validates origin is set, persists to `localStorage.td_shell_designer_presets` array with timestamp. |
| **T.6** | **Real forecast data in inspector** | T8 | ✅ Already wired — `tdFetchRealForecast` fires when `forecastSource === 'live'`, calls `API.rpc('getCurrentWeather')`, populates cells via `tdSetRealForecastCells`. Mock fallback via `tdInspSetFakeForecast`. |
| **T.7** | **Real weight estimate from gear closet** | T9 | ✅ Shipped 2026-07-17 — `tdInspRefreshWeight` shows heuristic immediately, then fire-and-forget async fetch from `GearRepository.getMasterGearValues()`. Sums all gear weights, overwrites with real kg when available. Race guard snapshots activity+duration to bail on stale callback. Error catch updates description text (no "Refining…" stuck state). |
| **T.8** | **Canvas map preview → real Leaflet map** | T6 | ✅ Shipped 2026-07-17 — `tdTryInitLeafletMap` initializes a real Leaflet map in `.td-insp-map` containers when origin has coordinates. Uses `window.L` (async-loaded). Caches map instance on container element. Read-only (no zoom/drag/touch). OSM tiles with attribution. Cleanup via `map.remove()` in unmount. |
| **T.9** | **Inspector map preview → real Leaflet map** | T7 | ✅ Shipped 2026-07-17 — Shares `tdTryInitLeafletMap` with T.8. Called from `tdRefreshInspector` for the inspector-side map card. |

### Sprint I — Interaction gaps (Dashboard ↔ Trip Designer ↔ Active Trip)

| PR | Scope | Gap ref | Details |
|---|---|---|---|
| **I.1** | **Resume Design flow** | I2 | ✅ Already implemented (P2.10) — Resume button reads draft from localStorage, populates `__tripDesignerState`, calls `shellMode.set('designing')` with stale-mode guard. |
| **I.2** | **Active Trip → Dashboard round-trip** | I3 | ✅ Shipped 2026-07-17 — Added `globalShellMode.onChange` listener in DashboardView auto-registration section. When mode changes to `'dashboard'`, defers re-mount via `setTimeout(fn, 0)` to run AFTER ActiveTripView's canvas-clear listener. Re-registers canvas slot, refreshes `UserStatsRepository` + `AchievementRepository` from MongoDB, re-mounts dashboard with fresh stats. |
| **I.3** | **Draft hydration improvements** | I3 | ✅ Already implemented — `draft.crew`, `draft.activity`, `draft.destination` all flow to briefing cards via `atHydrateBriefingCards`, `atHydrateHeaderFromDraft`, and `atHydrateAdvisoryCard`. |

### Sprint P — Panel adapters (fix the delegation problem)

| PR | Scope | Gap ref | Details |
|---|---|---|---|
| **P.1** | **Panel adapters render in inspector slot** | D7 | ✅ Shipped 2026-07-17 — All 8 non-Preferences panel adapters rewritten to render real content in the inspector slot instead of delegating to broken old inline functions (which open in the permanently hidden #setup-view). Each panel reads from canonical data sources (Repositories, localStorage, computed values), renders a rich status card with real data, and adds an 'Open Full Panel' CTA that calls `globalShowPanel()` (shared-modal) with fallback to old inline functions. XSS-safe `_esc()` functions on all user data. Code review fixes: canonical crew key (`crew_explorers_list`), XSS escaping in GearOptimizer/Map/Celestial panels, LunarForecastPanel next-full-moon calculation fixed. Files: all 8 `src/panels/*.mjs`. |
| **P.2** | **PreferencesPanel → inspector-native** | D8 | Already has `getMarkup()` that renders in the inspector slot. Low priority — works as-is. |

### Sprint A — Polish & cleanup

| PR | Scope | Details |
|---|---|---|
| **A.1** | **A11y sweep** | ✅ Partial 2026-07-17 — Skip link added as first focusable element in TripDesignerView (`<a class="td-skip-link" href="#td-sec-where">`). CSS: hidden off-screen, visible on `:focus-visible`. i18n `designer.a11y.skipLink` (en+es). `aria-live="polite"` on status strip already. `prefers-reduced-motion` already covers all transitions. Remaining: focus trap for shared-modals (handled by shared-modal system), WCAG AA contrast audit. |
| **A.2** | **Dead onboarding code removal** | ✅ Partial 2026-07-17 — Removed dead `globalChangeStep` if-block from `index-shell.html` (lines 752-760) + orphaned closing brace fix. Removed dead `globalChangeStep` fallback from `GearOptimizerPanel.mjs`. `#setup-view` HTML preserved (onboarding components still included). Remaining: 22 files still reference `globalChangeStep`/`setup-view` in comments or dead fallback paths. |
| **A.3** | **SHELL v2 badge removal** | ✅ Shipped 2026-07-17 — Removed `topbar-shell-version` div from ChromeMounts.mjs. |
| **A.4** | **audit:god-files → 0 violations** | 5 files remain: all-gear-manager.html (4270L), Styles.html (3547L), server.js (3463L), logic-tuner.html (3318L), GearLogicManagerComponent.mjs (2932L). Each needs dedicated extraction PRs. |
| **A.5** | **Update ARCHITECTURE.md §11.1** | Update the status board with all roadmap PRs shipped. |

---

## 3. Priority order (recommended)

1. ✅ D.1–D.8 — Dashboard fully wired
2. ✅ T.1–T.9 — Trip Designer fully wired (validate buttons, crew/favourites/drafts/preset, real forecast + weight, real Leaflet maps)
3. ✅ P.1 — Panel adapters render in inspector slot
4. ✅ I.1–I.3 — Dashboard↔Designer↔ActiveTrip round-trip + draft hydration
5. ✅ A.1 partial — Skip link + aria-live + reduced-motion
6. ✅ A.2 partial — Dead `globalChangeStep` removed from index-shell.html + GearOptimizerPanel
7. ✅ A.3 — SHELL v2 badge removed
8. **A.1** — Remaining: focus trap + WCAG AA contrast audit
9. **A.2** — Remaining: 22 files still reference dead onboarding code in comments/fallbacks
10. **A.4** — audit:god-files → 0 violations
11. **A.5** — Update ARCHITECTURE.md §11.1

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
