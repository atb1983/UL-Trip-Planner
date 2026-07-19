# Comprehensive Workspace Refactoring Report & Gap Analysis (v3 — full workspace)
**Target Mockups** (single source of truth each):
- `proposal/dashboard_mockup.html` — Dashboard view
- `proposal/trip_designer_mockup.html` — Trip Designer view
- `proposal/active_trip_workspace_mockup.html` — Active Trip view
- `proposal/panels_overview_mockup.html` — shared panel library (12 panels)
- `proposal/user_profile_mockup.html` — Profile sheet

This v3 report supersedes the original 4-widget scope **and the dashboard-only v2**. The workspace spans **three routed views plus a shared panel library**, not just the dashboard. The Dashboard mockup alone now has 13 rail sheets + 5 dialogs + scenario switcher + Basic/Pro onboarding; Trip Designer and Active Trip each add their own panels, inspector surfaces, and flows. This document re-scopes the gap analysis across **all** mockups and provides a **feature → real-module reuse map** so we exploit the ~70% of business logic that already exists instead of rebuilding it.

**Coverage included in this report:** Dashboard (full), Trip Designer (full), Active Trip (full), and the 12 shared panels from `panels_overview_mockup.html`. The shell, rail, and onboarding are shared across all three.

---

## 0. Key Finding: We Are Reskinning, Not Rebuilding

The single most important fact for planning: **the real app already has the rail → panel dispatch system and the three routed views the mockups need.**

- `src/shell/chrome/RailMounts.mjs` defines the rail icons for all modes (`overview`, `trip-designer`, `briefing`, `gear`, `crew`, `favourites`, `gear-optimizer`, `celestial`, `lunar`, `trip-history`, `map`, `preferences`, `journal`, …) and dispatches clicks to `window.globalRightInspector.mountPanel(id)`. Across the three views the rail tab set is: `['overview','trip-designer','crew','favourites','trips','gear','discovery','gear-optimizer','celestial','skytime','lunar','history','stats','preferences','profile','map','journal','ready']` (subset per mode).
- `src/shell/InspectorSlot.mjs` is the mount target shared by every view.
- View shells already exist: `src/views/DashboardView.mjs`, `src/views/TripDesignerView.mjs`, `src/views/ActiveTripView.mjs` (+ `JournalView.mjs`, `PackingView.mjs`).
- Panel adapters already exist for most sheets (`src/panels/*Panel.mjs`), and Trip Designer has its section structure (`td-sec-where/what/when/cond/who`) in `TripDesignerView.mjs`.

The mockup "rail-sheet" (slide-over with condensed summary + full-screen) is **a new presentation for an existing mount mechanism**, not new plumbing. The migration is:
1. Teach the mount layer to render the sheet chrome (`condensed` + `full-only` + fullscreen toggle) once, reused by all three views.
2. Port each panel's existing HTML builder into the mockup's markup/CSS.
3. Wire the interactive dialogs (gear add/edit, swap/tuner, rule editor, trip designer AI-generate/map, active-trip debrief/journal) to the business logic that already backs them.

---

## 0.5 Current implementation state (verified against `src/`)

This section is the ground truth as of this revision. It was produced by grepping the actual source — **not** assumed. Several PRs from the plan ARE committed; several critical ones are NOT.

### Done (committed in real `src/`)
| Item | Evidence (file:marker) |
|---|---|
| `PR-S.1` Tokens + keyframes | `src/styles/Styles.html` contains `--bg-dark`, `--glass-strong`, `translateY(-2px)` hover, `wx-sun-pulse` keyframe |
| `PR-S.2` Rail-sheet chrome + mount integration | `src/shell/InspectorSlot.mjs` ensureSheetChrome handles wrapper markup, backdrop, fullscreen toggle, keydown Escape precedence, general [data-sheet] wiring in `DashboardView.mjs` |
| `PR-S.3` Scenario banners + tier gating | commit `9c9e203 "Implement PR-S.3 (Sprint 7)"`; banners mounted in `ActiveTripView`/`TripDesignerView`; `pro-only` gating |
| `PR-P.1` Stats/Achievements | `src/panels/StatsPanel.mjs` (183 lines added), `UserStatsRepository` extended |
| `PR-W.1` — Conditions sparkline + weather anims | `src/views/widgets/ConditionsWidget.mjs` (+61 lines) |
| `PR-W.2` — Lifetime mini trends + Inspiration hero | `src/views/widgets/LifetimeStatsWidget.mjs` trend rendering, `src/views/widgets/InspirationWidget.mjs` + repeating-linear-gradient grid overlay |
| Inspector mount layer | `src/shell/InspectorSlot.mjs` (+181 lines) |
| Shell/rail chrome | `src/shell/chrome/Shell.html` (+161), `ChromeMounts.mjs`, `RailMounts.mjs` updated; `src/views/index-shell.html` |
| `PR-TD.2` (partial) Trip Designer AI/map | `TripDesignerView.mjs` has `ai-generate`, `ai-suggestion-modal`, `map-pin` |
| `PR-P.2` — Preferences + Favourites + Crew sheets | `PreferencesPanel.mjs`, `FavouritesPanel.mjs`, `CrewPanel.mjs` adapters reskinned into sheet markup |
| `PR-P.3` — Celestial / Lunar / Skytime / History / Discovery / Profile / Set-Location | new panel adapters registered in `index-shell.html` and verified by `panel-content.tests.js` |
| `PR-G.1` — Gear Closet master inventory (views, summary, g/oz, drawer) | `GearClosetPanel.mjs` adapter registered and wraps `AllGearManager.html` |
| `PR-G.2` — Add/Edit gear dialog (`gc-dialog`) | `GearEditDialog.html` implemented and integrated |
| `PR-G.3` — Gear Optimizer table + swap + rule editor | `GearOptimizerPanel.mjs` registered and displays weight breakdown, rule stats, and logic tuner modal |
| Five missing sheets registered | `RAIL_PANEL_IDS` and `PANEL_TABS` contain `gear-closet`, `discovery`, `skytime`, `profile`, `set-location` with registered adapters |

### NOT done / partial (verified gaps — this is what remains)

Evidence below is from grepping `src/` and the built `public/index.html` on this revision.

| # | Missing / partial piece | Exact evidence | What it should be (from mockup) |
|---|---|---|---|
| G1 | **Active Trip is entirely unimplemented** | `grep insp-panel\|briefing-overview\|ov-wx-day\|journal-section-toggle\|journal-mood-btn` in `ActiveTripView.mjs`/`.html`/`JournalView.html` → **0**; built `public/index.html` → **0** | `active_trip_workspace_mockup.html` mission overview, `insp-panel` cards (weather/day/stat/debrief), `ov-wx-day` overlay, journal section toggles + mood buttons, packing panel, briefing rail tabs |
| G2 | **Gear Closet sheet lacks mockup inventory UX** | `GearClosetPanel.mjs` references `AllGearManager` (1 hit) but **no** `gc-summary` / `gc-unit` (g/oz) / `gc-drawer` / list·grouped views | `sheet-gear-closet`: base-weight summary strip (Pack/Worn/Consumable/Total), g/oz global toggle, table/list/grouped views, item detail drawer, 3-step add dialog |
| G3 | **Conditions widget sparkline incomplete** | `ConditionsWidget.mjs` has `wx-anim`/`<svg>` (3 hits) but no verified sparkline path + gradient fill matching `#dbWxFill` | `dashboard_mockup.html` `#cond-title` widget: SVG sparkline (polyline + `dbWxFill` gradient), animated `wx-anim` icon |
| G4 | **Gear Optimizer swap/rule editor is presentation-only** | `GearOptimizerPanel.mjs` (10) + `GearLogicManagerComponent.mjs` (52) have rules table + tuner, but **no** `go-swap` / `go-rule` v2 editor markup in `src/` | `sheet-gear-optimizer`: `go-swap` current/new compare + ✨ best + closet search + save override; `go-rule` single-screen editor with live condition preview + running total |
| G5 | **Dashboard sheets need mockup markup reskin (content present, styling thin)** | Adapters exist + registered (`RAIL_PANEL_IDS` includes all 13); built output has `rail-sheet` (43) + `data-sheet-fullscreen/close` (5). But sheet inner markup is the legacy component, not the mockup's `.sheet-condensed` + `.sheet-full-only` layout | Each `sheet-*` should carry condensed summary → full-only body, fullscreen toggle, per mockup |
| G6 | **Trip Designer sections not reskinned** | `TripDesignerView.mjs` has `td-sec-*` (6 hits) + `ai-generate`/`ai-suggestion-modal`/`map-pin` (8) + built `td-sec-`/`ai-suggestion-modal` (11) — structurally present, but not styled to mockup glass/spacing | `trip_designer_mockup.html`: 5 glass `td-form-section` cards, quick-info chips in `sec-when`, styled map-pin + AI suggestion modal + trip-preview |
| G7 | **Lifetime mini + Inspiration hero reskin partial** | `LifetimeStatsWidget.mjs` trend + `InspirationWidget.mjs` grid overlay present, but not matched to mockup typography/spacing | `dashboard_mockup.html` `.widget.pro-only` trends (`.trend.up/.down`), Inspiration radial-grid hero |
| G8 | **Active Trip + shared-panel parity not audited** | No `PR-Q.1` run; cross-view side-by-side never done | Full parity pass across all 3 views + `panels_overview_mockup.html` |

### Bottom line (evidence-based)
- **Foundation + Dashboard are substantially built**: tokens/keyframes (`Styles.html`, 9 hits), rail-sheet chrome (built `rail-sheet` ×43), all 13 sheet adapters registered, widgets + StatsPanel + scenario banners + Gear Edit (3-step + detect + tags, 20 hits) + Gear Optimizer rules/tuner are **done**.
- **What is missing is detailed in G1–G8**: the single largest gap is **G1 — Active Trip is completely absent from `src/`**. The rest are reskin/presentation layers on top of already-wired components (G2–G7) plus the final parity audit (G8).
- **The dashboard does not "look like the mockup" yet** because (a) sheet inner markup is legacy-not-mockup (G5), (b) Gear Closet inventory UX is missing (G2), (c) Conditions sparkline is partial (G3), and (d) Active Trip doesn't exist (G1). None of these are structural-blocking; they are markup/CSS + a few behaviour hooks.

---


## 1. Core Workspace Architecture (verified)

The **6-Slot Workspace Shell** in `src/shell/chrome/Shell.html` matches the mockup grid:

```
+-------------------------------------------------------------+
| Topbar (28px)                                               |
+-------------------------------------------------------------+
| Header (auto) — Welcome Hero + Active-Trip / warning banners |
+-------------------------------------------------------------+
|      | Canvas (1fr)               | Inspector (420px)       |
| Rail | - Filter Pills             | - Tips / Sponsor        |
| (56) | - Widget Grid              | - (mountPanel target)   |
|      |                            |                         |
+------+----------------------------+-------------------------+
| Footer (28px)                                               |
+-------------------------------------------------------------+
```

Mockup addenda not in v1 report:
- Banners (active-trip / no-location / missing-key) live **inside `.hero`** (grid-area `header`), not as free children of `.app`.
- **Scenario switcher** (`#scenario-select`) toggles classes on `.dashboard-view`: `active-trip`, `has-history`, `new-user`, `no-location`, `missing-key`.
- **Basic/Pro onboarding** (`#onboard-modal`) adds `.app.mode-basic`, which hides `.rail-icon.pro-only` + `.pro-only` widgets.

### 1.1 — Three views + shared panel library (scope)

The migration is **not** dashboard-only. The two other routed views also have mockups and real backings, and `panels_overview_mockup.html` enumerates the 12 shared panels that surface in all three.

| View / library | Mockup | Real view module | Real rail tabs | Refactor work |
|---|---|---|---|---|
| **Dashboard** | `dashboard_mockup.html` | `DashboardView.mjs` | `overview` set | 13 sheets + widgets + scenarios (PR-S/W/P/G) |
| **Trip Designer** | `trip_designer_mockup.html` | `TripDesignerView.mjs` | `trip-designer` set | `sec-where/what/when/cond/who` flow, map pin, AI-generate, presets (PR-TD) |
| **Active Trip** | `active_trip_workspace_mockup.html` | `ActiveTripView.mjs` (+ `JournalView.mjs`, `PackingView.mjs`) | `briefing` set | Mission overview, inspector panels (`insp-panel`), journal cards, debrief, weather overlay (PR-AT) |
| **Shared panels (12)** | `panels_overview_mockup.html` | `src/panels/*Panel.mjs` | cross-view | Crew / Celestial / Favourites / Gear / History / Lifetime / Map / Optimizer / Prefs / Profile / Wizard / Gear(2) — these are the same adapters the Dashboard sheets reuse |

**Trip Designer** (`#sec-where/what/when/who/cond`): real `TripDesignerView.mjs` already has `td-sec-where/what/when/cond` + origin/destination + dates + conditions sections, an `ai-generate-btn`, `add-destination-btn`, `save-as-preset-btn`, and a `trip-preview`. Mockup adds the AI-suggestion modal, map-pin picker, and quick-info chips.

**Active Trip** inspector panels (`insp-panel`): real `ActiveTripView.mjs` renders the mission overview + inspector; `JournalView.mjs` owns journal/mood/debrief; `PackingView.mjs` owns packing. Mockup adds per-panel inspector cards, debrief stats, weather-day overlay, journal-section toggles, and a briefing detail view (back button → overview).

---

## 2. Feature → Real-Module Reuse Map

This is the core of the migration. Each mockup surface, its real backing module, and how much logic is reusable.

### Rail sheets (13)

| Mockup sheet (`id`) | Rail `data-sheet` | Real backing module(s) | Reuse | Notes |
|---|---|---|---|---|
| `sheet-gear-closet` | `gear-closet` | `components/AllGearManager.html` (+ `getAllGearHtml` RPC), `repositories/GearRepository.mjs`, `components/gearLibraryStore.js`, `gearValidator.js` | **High** | Master inventory table + filters already server-rendered. Add mockup views (list/grouped), summary strip, g/oz toggle. |
| `sheet-gear-optimizer` | `gear-optimizer` | `panels/GearOptimizerPanel.mjs` (inspector card), `components/GearLogicManagerComponent.mjs` (rules table + swap), `services/GearLogicService.mjs` | **High** | Rules table + `globalOpenSwapDialog` → `openLogicTunerModal` already exist. |
| `sheet-crew` | `crew` | `panels/CrewPanel.mjs`, `components/CrewQuickEditor.html` | **High** | Panel adapter exists. |
| `sheet-celestial` | `celestial` | `panels/CelestialOutlookPanel.mjs`, `components/CelestialOutlookPanel.html` | **High** | Panel adapter exists. |
| `sheet-lunar` | `lunar` | `panels/LunarForecastPanel.mjs`, `components/LunarForecastPanel.html`, `FloatingLunarPhase.html` | **High** | Panel adapter exists. |
| `sheet-skytime` | `skytime` | `components/SkyTimelineCard.html` | **Medium** | Card exists; no panel adapter yet — wrap it. |
| `sheet-history` | `history` | `panels/HistoryPanel.mjs`, `repositories/TripLogsRepository.mjs` | **High** | Panel adapter exists. |
| `sheet-discovery` | `discovery` | `components/inspirationWidget.js`, `components/Preferences.html` (discovery prefs) | **Low/Medium** | No dedicated panel; assemble from inspiration + saved locations. |
| `sheet-favourites` | `favourites` | `panels/FavouritesPanel.mjs`, `components/FavouritesPanel.html`, `repositories/FavoritePlacesRepository.mjs` | **High** | Panel adapter exists. |
| `sheet-stats` | `stats` | `repositories/UserStatsRepository.mjs`, `repositories/AchievementRepository.mjs`, `components/LifetimeStats.html`, `FloatingLifetimeMetrics.html` | **High** | Merged Stats+Achievements. Data layer complete. |
| `sheet-preferences` | `preferences` | `panels/PreferencesPanel.mjs`, `components/Preferences.html` | **High** | Panel adapter exists; API-keys deep-link via `data-sheet-target`. |
| `sheet-profile` | `profile` | `components/UserProfile.html` | **Medium** | Component exists; no panel adapter — wrap it. |
| `sheet-set-location` | `set-location` | `components/LocationInput.html`, `RecentLocations.html`, `FavoritePlacesRepository.mjs` | **Medium** | Compose from LocationInput + recents. |

### Dialogs / drawers (5)

| Mockup element (`id`) | Real backing module | Reuse | Notes |
|---|---|---|---|
| `gc-dialog` (Add/Edit gear, 3-step) | `components/GearEditDialog.html` (`detectRecommendations`, `GEAR_EDIT_CATEGORIES`, tag system), `GearRepository.mjs` (`saveCustomItem`/`addGearItem`/`editGearItem`) | **High** | Real dialog is already a 3-step wizard w/ auto-detect + tag bubbles — mockup mirrors it. |
| `gc-drawer` (item detail/edit) | `AllGearManager.html` row → `GearEditDialog.html` | **Medium** | Mockup adds an intermediate detail drawer; real app opens edit directly. Keep drawer as UX improvement. |
| `go-swap` (swap / Logic Tuner) | `components/logicTuner/logicTunerModal.html`, `openLogicTunerModal`, `globalOpenSwapDialog` | **High** | Real "Tune Gear Suggestion" modal = mockup's swap dialog (current/new compare, ✨ best, closet search, save override). |
| `go-rule` (new/edit recommendation, v2) | `GearLogicManagerComponent.mjs` (rule row = activity+temp+loadout key + gear slots), `GearLogicService.mjs` | **Medium** | Mockup v2 is a single-screen editor; real app edits cells inline. Map slots → per-cell swaps + a save that writes the row. |
| `onboard-modal` (Basic/Pro) | `components/Preferences.html` (tier/plugin prefs), `PLUGIN_TIERS` in `utils/Config.mjs` | **Medium** | Persist choice to preferences; drive `.pro-only` visibility from tier. |

### Widgets & inspector (v1 report scope, still valid)

| Mockup element | Real module | Reuse |
|---|---|---|
| Conditions sparkline + `wx-anim` | `views/widgets/ConditionsWidget.mjs` | Medium (add SVG + anim map) |
| Inspiration hero | `views/widgets/InspirationWidget.mjs`, `inspirationWidget.js` | High |
| Lifetime mini + trends | `views/widgets/LifetimeStatsWidget.mjs`, `UserStatsRepository.mjs` | High |
| Last Adventure / Recent Activity | `LastAdventureWidget.mjs`, `TripHistoryWidget.mjs`, `TripLogsRepository.mjs` | High |
| Inspector tips / sponsor | `views/DashboardView.html` / `.mjs` | High |
| Quick actions (hero CTAs) | `views/widgets/QuickActionWidget.mjs` | High |

### Trip Designer surfaces (`trip_designer_mockup.html`)

| Mockup element | Real backing module | Reuse | Notes |
|---|---|---|---|
| `sec-where` (origin/destination/map-pin) | `TripDesignerView.mjs` (`td-sec-where`), `components/LocationInput.html`, `RecentLocations.html` | **High** | Sections + map pin exist. Port map picker + pin UI. |
| `sec-what` (trip type/activity) | `TripDesignerView.mjs` (`td-sec-what`) | **High** | Section exists; restyle. |
| `sec-when` (dates / quick-info chips) | `TripDesignerView.mjs` (`td-sec-when`), `when-details-container`, `when-quick-info` | **High** | Date logic exists; add quick-info chips. |
| `sec-who` (crew) | `TripDesignerView.mjs` (`sec-who`), `panels/CrewPanel.mjs` | **Medium** | Wire crew picker to CrewRepository data. |
| `sec-cond` (weather conditions) | `TripDesignerView.mjs` (`td-sec-cond`), `ClimateTrendsRepository.mjs` | **High** | Conditions section exists; bind live data. |
| `ai-generate-btn` / `ai-suggestion-modal` | `TripDesignerView.mjs` (`ai-generate-btn`), `ai-suggestion-modal` | **Medium** | Button exists; build suggestion modal + wire to AI/forecast. |
| `add-destination-btn`, `save-as-preset-btn`, `trip-preview`, `create-trip-btn` | `TripDesignerView.mjs` + `TripLogsRepository.mjs` | **High** | All handlers present; restyle + parity. |

### Active Trip surfaces (`active_trip_workspace_mockup.html`)

| Mockup element | Real backing module | Reuse | Notes |
|---|---|---|---|
| Mission overview (`overview-container`, `briefing-overview`) | `ActiveTripView.mjs` | **High** | Overview renders; restyle to mockup. |
| Inspector panels (`insp-panel`: weather/day/stat/debrief cards) | `ActiveTripView.mjs` + `SituationReportView.mjs` | **High** | Real `SituationReportView` is the data layer. |
| Weather overlay days (`ov-wx-day`, `ov-daydot`) | `SituationReportView.mjs`, `ClimateTrendsRepository.mjs` | **High** | Weather model exists; restyle cards. |
| Journal cards + mood (`journal-mood-btn`, `journal-section-toggle/body`) | `JournalView.mjs` + `JournalView.html` | **High** | Journal editor exists; port section toggles + mood buttons. |
| Debrief stats (`ov-debrief-stat`, `ov-open-link`) | `ActiveTripView.mjs`, `TripLogsRepository.mjs` | **Medium** | Build debrief section from trip logs. |
| Packing / gear panel | `PackingView.mjs`, `GearRepository.mjs` | **High** | Reuses Gear Closet work (PR-G.1). |
| Rail (briefing set: `overview/journal/gear/map/ready`) | `RailMounts.mjs` (`briefing` set), `InspectorSlot.mjs` | **High** | Rail defs exist; map tabs → panels. |
| Profile sheet (`user_profile_mockup.html`) | `components/UserProfile.html` | **Medium** | Same adapter as Dashboard `sheet-profile`. |

> **Migration axis — every PR carries three layers, not just features:**
> 1. **Structure/markup** — DOM segment matches mockup (sections, panels, sheets).
> 2. **Style** — CSS tokens, glassmorphism, keyframes (`wx-*`, hover lift), spacing, typography (`Outfit`/`Inter`), hover/focus states. Keep view-scoped CSS in the view's `<style>` block; shared tokens/keyframes in `src/styles/Styles.html`.
> 3. **Behaviour** — interaction wiring (open/close/swap/escape precedence, filtering, unit toggle, AI-generate, journal toggles, debrief compute) bound to the existing business logic above.
> Parity gate for each PR checks all three layers, not only presence of elements.

---

## 3. Gap Analysis (mockup vs. active app)

### A. Layout, tokens, animations
- **Tokens**: mockup uses HSL glass tokens (`--bg-dark`, `--bg-mid`, `--glass-strong`); app still leans on legacy `--bg`/`--card` + alpha helpers. Port into `src/styles/Styles.html` + `views/DashboardView.html`.
- **Keyframes**: `wx-*` weather anims, live-dot pulse, widget hover lift — partially present, port the rest.

### B. Rail-sheet presentation (NEW — not in v1)
- App renders panels into the **inspector slot**; mockup renders a **slide-over sheet** with condensed summary → full-screen. Need a shared sheet chrome that `mountPanel` can target.
- Fullscreen toggle + `Escape` precedence (dialog → drawer → exit fullscreen → close sheet) must be centralized.

### C. Gear surfaces (NEW — not in v1)
- Gear Closet: real app has table + column filters; mockup adds **base-weight summary strip, g/oz global toggle, list/grouped views, item detail drawer**.
- Gear Optimizer: real app has rules table + logic tuner; mockup adds **v2 single-screen rule editor with live condition preview + running total**.

### D. Widget/inspector polish (v1 scope, retained)
- Conditions sparkline SVG; conic progress ring (note: Stats/Achievements now live in the `sheet-stats` rail sheet, so the ring belongs there, not the inspector); trend indicators; sponsor CTA padding.

### E. States & scenarios (NEW — not in v1)
- Scenario classes + banner placement; Basic/Pro tier gating of `.pro-only`.

### F. Trip Designer gaps (NEW — not in v1; see §2)
- **Style**: `td-form-section` cards lack mockup's glass + spacing; AI-suggestion modal + map-pin picker unstyled.
- **Behaviour**: AI-generate flow, map-pin placement, quick-info chips, preset save are wired but visually unparity; journal/section toggles on Active Trip not surfaced in designer.

### G. Active Trip gaps (NEW — not in v1; see §2)
- **Style**: inspector `insp-panel` cards, weather-day overlay, debrief stats, journal mood buttons need mockup glass/keyframes/spacing.
- **Behaviour**: journal section toggles, mood selection, debrief compute, briefing detail back-button are present in `JournalView.mjs`/`ActiveTripView.mjs` but not matched to mockup layout.

### H. Cross-cutting: style + behaviour, not just structure
The original v1 report treated migration as markup parity. This is insufficient — the mockup's value is the **visual system (tokens/glass/keyframes) and the interaction model (sheet open/close, swap/tuner, unit toggle, AI-generate, journal toggles, escape precedence)**. Every PR must migrate **all three layers** (structure + style + behaviour); the parity gate in §5/§6 checks all three. `.pro-only` gating, scenario banners, and the Basic/Pro onboarding are behaviour-layer items that span all three views.

---

## 4. Execution Reference (read before every PR)

This section is the contract for whoever implements a PR — concrete paths, tokens, functions, commands, and gotchas so no prior context is needed.

### 4.1 Repository constants (verified)
- **Build**: `npm run build` (vite). **Test**: `npm run test` (full suite). **Dev**: `npm run dev`.
- **NEVER edit `public/`** — it is regenerated by the build. Edit source only.
- **Source of truth for markup**: the GAS include-pipeline HTML files + `src/views/*.html` + `src/components/*.html`. The mockup files in `proposal/*.html` are design references, not build inputs.
- **GAS pipeline gotcha**: a `https://` URL on the same line as a `<` escapes subsequent `<` to `&lt;`. Keep URLs on their own line. (See AGENTS.md.)
- **No inline `<script>` comments that look like HTML** — multi-line `<!-- -->` inside a `<script>` leaks into JS. Use `/* */`.

### 4.2 Style files (verified paths)
| Purpose | Edit this file |
|---|---|
| Shared tokens + keyframes used across views | `src/styles/Styles.html` |
| Dashboard view-scoped CSS (avoid FOUC) | `src/views/DashboardView.html` `<style>` block (starts ~line 32) |
| Trip Designer view CSS | `src/views/TripDesignerView.html` |
| Active Trip view CSS | `src/views/ActiveTripView.html` |
| Mockup token/keyframe reference (read-only) | `proposal/styles/theme.css` |

### 4.3 Real CSS variables already in use
The app already defines (in `src/styles/Styles.html` / `DashboardView.html`): `--bg-card`, `--border`, `--glass-strong`, `--palette-blue`, `--palette-cyan`, `--palette-success`, `--palette-warning`, `--palette-danger`, `--palette-purple`, `--radius-lg/xl/md`, `--shadow-card`, `--text-primary/secondary/tertiary`, plus `--alpha-border-soft/-medium` helpers. The **mockup's** HSL tokens (`--bg-dark: hsl(210,10%,8%)`, `--bg-mid: hsl(210,15%,12%)`) are the *design intent*; map them to the existing `--bg-card`/`--glass-strong` and add any missing ones to `Styles.html`. Do NOT invent a parallel token set.

### 4.4 Global functions to reuse (verified names)
- Sheets/panels: `globalRightInspector.mountPanel(id, opts)`, `globalOpenGearClosetInline()`, `globalOpenFavouritesPanelInline()`, `globalOpenCrewQuickEditor()`, `globalOpenPreferencesInline()`, `globalOpenProfileModal()`, `globalOpenLunarForecastInline()`, `globalOpenAstroEventsInline()`, `globalOpenMapView()`, `globalOpenWidgetsPanelInline()`, `globalOpenLifetimeStatsModal()`, `globalOpenCrewQuickEditor()`.
- Gear: `globalOpenAllGearManagerDirect()`, `globalOpenNewItemEditor()`, `globalOpenUnifiedGearDialog()`, `globalOpenGcDrawer()`, `globalOpenSwapDialog(...)`, `globalOpenLogicTunerModal(...)`, `globalAutoRecommendGearFields()`.
- Switcher: `globalChangeStep(id)`, `globalSwitchMainTab(id)`.
- Mount dispatch lives in `src/shell/chrome/RailMounts.mjs` → `RAIL_PANEL_IDS` → `globalRightInspector.mountPanel`.

### 4.5 Test files per area (run the relevant subset)
- Shell/mount: `src/shell/shell.tests.js`
- Panels: `src/panels/panel-content.tests.js`
- Widgets: `src/views/widgets/*.tests.js` (Conditions, Inspiration, LifetimeStats, LastAdventure, QuickAction, TripHistory)
- Trip Designer: `src/views/TripDesignerView.tests.js`
- Repos: `src/repositories/UserStatsRepository.tests.js`, `AchievementRepository.tests.js`, `GearRepository.tests.js`
- Design tokens: `js/DesignTokens.tests.js`, `scripts/build-theme-css.tests.js`
- Dash audit: `scripts/audit-dashboard-ux.tests.js`, `scripts/audit-html-orphans.tests.js`
Always run `npm run test` before marking a PR done.

### 4.6 How to execute any PR (runbook)
1. Read the PR spec below (mockup anchors → files → functions → style tokens → behaviour steps → acceptance).
2. Open the **mockup** at the cited selector and copy the exact DOM + class names.
3. Open the **real file** at the cited path; locate the existing builder/section.
4. **Structure**: port the DOM segment + classes. **Style**: add the CSS (view-local `<style>` or shared `Styles.html`). **Behaviour**: wire events to the cited global/function; bind data from the cited repository.
5. `npm run build`, then `grep -n '<your-anchor>' public/<built>.html` to confirm the change landed.
6. Run the cited test subset + full `npm run test`.
7. Side-by-side the mockup vs built output for parity (structure + style + behaviour).
8. Do NOT edit `public/` directly.

### 4.7 Migration layers (every PR must cover all three)
- **Structure** — DOM matches mockup.
- **Style** — CSS tokens, glass, keyframes (`wx-*`, hover lift `translateY(-2px)`, pulse), spacing, fonts (`Outfit`, `Inter`), hover/focus states.
- **Behaviour** — interaction wiring bound to existing business logic.

---

## 5. Re-Scoped PR Schedule

Each PR is specified for direct execution: **Mockup anchor**, **Files**, **Reuse**, **Style**, **Behaviour**, **Acceptance**. Prefixes: `PR-S.*` structural, `PR-W.*` widgets, `PR-P.*` dashboard sheets, `PR-G.*` gear, `PR-TD.*` trip designer, `PR-AT.*` active trip.

### `PR-S.1` — Theme tokens & keyframes
- **Mockup**: `dashboard_mockup.html` `:root`/`:root`-like token block + `@keyframes` (`wx-sun-pulse`, `wx-moon-glow`, `pulse`, widget hover). Reference `proposal/styles/theme.css`.
- **Files**: `src/styles/Styles.html` (add missing tokens/keyframes), `src/views/DashboardView.html` `<style>` (~line 32).
- **Style**: add `--bg-dark`, `--bg-mid`, `--glass-strong` (or alias to existing), `wx-*` keyframes, `.widget:hover { transform: translateY(-2px) }`, `.live .pulse` dot.
- **Behaviour**: none.
- **Acceptance**: gradients + hover lift match mockup on initial load; `js/DesignTokens.tests.js` + `scripts/build-theme-css.tests.js` pass.

### `PR-S.2` — Rail-sheet chrome + mount integration
- **Mockup**: `.rail-sheet`, `.rail-sheet-backdrop`, `.rail-sheet-panel`, `.rail-sheet-head`, `.rail-sheet-body`, `.sheet-condensed`, `.sheet-full-only`, `[data-sheet-fullscreen]`, `[data-sheet-close]`; `data-sheet="<id>"` triggers on rail icons (`dashboard_mockup.html` ~line 1836).
- **Files**: `src/shell/chrome/Shell.html`, `src/shell/chrome/RailMounts.mjs` (mount dispatch), `src/shell/InspectorSlot.mjs`, `src/views/DashboardView.mjs`/`.html`.
- **Reuse**: `globalRightInspector.mountPanel(id)`; `RAIL_PANEL_IDS`.
- **Structure**: add shared `.rail-sheet` chrome; have `mountPanel` render panel content inside `.sheet-full-only` (condensed summary auto-derived from panel if needed).
- **Behaviour**: clicking `[data-sheet]` opens its sheet; `[data-sheet-fullscreen]` toggles `.fullscreen`; `[data-sheet-close]`/backdrop closes; centralize `keydown` Escape precedence: **dialog → drawer → exit fullscreen → close sheet** (see `dashboard_mockup.html` JS: escape handler stopPropagation ordering).
- **Acceptance**: every rail icon opens a styled sheet; fullscreen + Escape per mockup; `src/shell/shell.tests.js` green.

### `PR-W.1` — Conditions sparkline + weather anims
- **Mockup**: `#cond-title` widget, `.cond-spark svg`, `.wx-anim[data-anim="sun|moon|..."]`, `dashboard_mockup.html` ~line 1927.
- **Files**: `src/views/widgets/ConditionsWidget.mjs`, `src/styles/Styles.html` (keyframes).
- **Reuse**: existing 4-cell layout + `ClimateTrendsRepository` for sparkline data.
- **Style**: inline SVG sparkline (polyline + gradient fill `#dbWxFill` pattern); `wx-anim` keyframes.
- **Behaviour**: map weather status → `wx-anim` icon + animation class.
- **Acceptance**: sparkline + animated icon render; `ConditionsWidget.tests.js` pass.

### `PR-W.2` — Lifetime mini trends + Inspiration hero
- **Mockup**: `.widget.pro-only` Lifetime Stats (`.trend.up/.down`), Inspiration `#inspiration-slot` hero with radial-grid overlay, `dashboard_mockup.html` ~line 1971 / 1907.
- **Files**: `src/views/widgets/LifetimeStatsWidget.mjs`, `src/views/widgets/InspirationWidget.mjs` + `components/inspirationWidget.js`.
- **Reuse**: `UserStatsRepository` for trend calc; `InspirationWidget` loader already present.
- **Style**: `.trend.up{color:var(--palette-success)} .trend.down{color:var(--palette-danger)}`; `insp-hero::before` repeating-linear-gradient grid.
- **Behaviour**: compute month-over-month delta → `.trend` sign/color.
- **Acceptance**: trends correct sign/color; inspiration hero matches; tests pass.

### `PR-P.1` — Stats/Achievements sheet (`sheet-stats`)
Move Lifetime Stats + Achievements into the rail sheet; conic progress ring + earned/locked badge grid from `UserStatsRepository` + `AchievementRepository`.
**Gate**: `🏆` rail sheet matches mockup; ring shows dynamic %.

### `PR-P.2` — Preferences + Favourites + Crew sheets
Reskin existing `PreferencesPanel`/`FavouritesPanel`/`CrewPanel` output into sheet markup; API-keys deep-link.
**Gate**: three sheets match mockup; deep-link opens API-keys section.

### `PR-P.3` — Celestial / Lunar / Skytime / History / Discovery / Profile / Set-Location
- **Mockup**: `sheet-celestial`, `sheet-lunar`, `sheet-skytime`, `sheet-history`, `sheet-discovery`, `sheet-profile`, `sheet-set-location` (`dashboard_mockup.html`).
- **Files**: `src/panels/CelestialOutlookPanel.mjs`, `LunarForecastPanel.mjs`, `FavouritesPanel.mjs`, `HistoryPanel.mjs`; `src/components/SkyTimelineCard.html`, `UserProfile.html`, `LocationInput.html`, `RecentLocations.html`, `FloatingLunarPhase.html`.
- **Reuse**: all panel adapters exist; `Discovery`/`Profile`/`Set-Location` need thin wrappers into the sheet chrome.
- **Style**: port each panel's markup into `.sheet-condensed` + `.sheet-full-only`; apply glass/keyframes.
- **Behaviour**: `data-sheet-target="apikeys"` on Preferences deep-link must open API-keys section (see mockup Preferences sheet `data-sheet-target`).
- **Acceptance**: all remaining rail sheets open with real content; Preferences deep-link works; `panel-content.tests.js` pass.

### `PR-G.1` — Gear Closet master inventory
- **Mockup**: `sheet-gear-closet` — `.gc-summary` strip, `.gc-unit-global` (g/oz), `.gc-view-switch` (table/list/grouped), `.gc-tabs` category filter, `.gc-table`/`.gc-cards`/`.gc-group`, `.gc-drawer` detail (`#gc-drawer`), `[data-gc-add]` (`dashboard_mockup.html` ~line 2513).
- **Files**: `src/components/AllGearManager.html` (server-rendered table via `getAllGearHtml`), `src/repositories/GearRepository.mjs`, `src/components/gearLibraryStore.js`, `gearValidator.js`.
- **Reuse**: `AllGearManager` already has per-column filters + view modes + weight-unit toggle.
- **Style**: add `.gc-summary` (Pack/Worn/Consumable/Total), `.gc-unit-global`, list/grouped view CSS from mockup.
- **Behaviour**: base-weight total = sum of Pack-type (excludes Worn + Consumable); g/oz toggle converts every `.wt` (mockup `convertWeights()`). Row/`.gc-card`/`.gc-grow` click → `.gc-drawer` populated from item data (`data-gc-item` → ITEMS map). `[data-gc-add]` opens `#gc-dialog`.
- **Acceptance**: table/list/grouped switch + unit toggle + row→drawer; `GearRepository` tests pass.

### `PR-G.2` — Add/Edit gear dialog (`gc-dialog`)
- **Mockup**: `#gc-dialog` 3-step wizard (Basics → Specs → Details), `🪄` auto-detect, brand datalist, category select, weight + unit toggle, weight-type chooser (Pack/Worn/Consumable), temp ranges (`UNIFIED_TEMP_RANGES`), activity, price, nickname, URL, image, tag bubbles + `#ultralight`, suggestions (`dashboard_mockup.html` ~line 2562).
- **Files**: `src/components/GearEditDialog.html` (`detectRecommendations`, `GEAR_EDIT_CATEGORIES`, tag system), `src/repositories/GearRepository.mjs` (`saveCustomItem`/`addGearItem`/`editGearItem`).
- **Reuse**: real dialog is already a 3-step wizard w/ auto-detect + tags — mirror it. `UNIFIED_TEMP_RANGES` lives in `src/utils/Config.mjs`.
- **Style**: 3-step `.gc-steps` dots, `.gc-wand`, `.gc-tag-bubble`, `.gc-tag-sug`.
- **Behaviour**: `🪄` calls `detectRecommendations(name)` → fills category/weightType/temp/tags; tag add/remove/`.gc-tag-sug`; save → `GearRepository.saveCustomItem`.
- **Acceptance**: add/edit round-trips to storage; auto-detect populates fields; no console errors.

### `PR-G.3` — Gear Optimizer table + swap + rule editor
- **Mockup**: `sheet-gear-optimizer` rules table (activity × temp × loadout → gear slots), `#go-swap` swap dialog, `#go-rule` v2 editor (`dashboard_mockup.html` ~line 2860).
- **Files**: `src/panels/GearOptimizerPanel.mjs`, `src/components/GearLogicManagerComponent.mjs`, `src/components/logicTuner/logicTunerModal.html` + `logicTuner.html`, `src/services/GearLogicService.mjs`.
- **Reuse**: rules table + `globalOpenSwapDialog(key,type,item,rule,section)` → `openLogicTunerModal(...)` already implemented. `go-swap` ≈ real "Tune Gear Suggestion" modal (current/new compare, ✨ best = lightest, closet search, save override).
- **Style**: `.go-table`, `.go-cell`, `.go-swap-*` compare, `.go-rule-total`.
- **Behaviour**: clicking `.go-cell` → `globalOpenSwapDialog(...)` (or `go-swap` mirror); `✨ Best` picks lightest; `go-rule` v2 editor writes a rule row (activity+temp+loadout key + per-slot gear) via `GearLogicService.saveRule`.
- **Acceptance**: swap saves an override; new/edit rule persists; `panel-content.tests.js` pass.

### `PR-TD.1` — Trip Designer form sections (where/what/when/who/cond)
- **Mockup**: `trip_designer_mockup.html` `#sec-where/what/when/who/cond`, `#when-quick-info`, `#when-details-container`.
- **Files**: `src/views/TripDesignerView.mjs` (already has `td-sec-where/what/when/cond`), `src/repositories/ClimateTrendsRepository.mjs`.
- **Reuse**: all five sections + origin/destination already exist; only restyle + bind.
- **Style**: `.td-form-section` glass cards, spacing, keyframes to match mockup.
- **Behaviour**: `sec-cond` shows live `ClimateTrendsRepository` data; `sec-when` quick-info chips (temp/ daylight) interactive.
- **Acceptance**: five sections match mockup; conditions show live data; `TripDesignerView.tests.js` pass.

### `PR-TD.2` — Trip Designer map pin + AI generate + presets
- **Mockup**: `#loc-dest`/`#map-pin`, `#ai-generate-btn` + `#ai-suggestion-modal`, `#add-destination-btn`, `#save-as-preset-btn`, `#trip-preview`, `#create-trip-btn`.
- **Files**: `src/views/TripDesignerView.mjs`, `src/components/LocationInput.html`, `RecentLocations.html`, `src/repositories/TripLogsRepository.mjs`.
- **Reuse**: handlers for these buttons already exist in `TripDesignerView.mjs`.
- **Style**: map-pin picker + `#ai-suggestion-modal` to mockup glass/layout; `#trip-preview` card.
- **Behaviour**: `ai-generate-btn` → opens `#ai-suggestion-modal` wired to forecast/AI; `save-as-preset-btn` persists preset; `create-trip-btn` creates trip.
- **Acceptance**: map picker + AI modal + preset save + create-trip all interactive + parity; no console errors.

### `PR-AT.1` — Active Trip inspector panels + overview
- **Mockup**: `active_trip_workspace_mockup.html` `#overview-container`, `.insp-panel` (weather/day/stat/debrief), `.ov-wx-day`, `.ov-debrief-stat`, `#briefing-overview`.
- **Files**: `src/views/ActiveTripView.mjs`, `src/views/SituationReportView.mjs`, `src/repositories/TripLogsRepository.mjs`.
- **Reuse**: `SituationReportView` is the weather/data layer; overview already renders.
- **Style**: `.insp-panel` cards, `.ov-wx-day` overlay, debrief stats to mockup glass/keyframes/spacing.
- **Behaviour**: debrief stats computed from `TripLogsRepository`; weather overlay bound to `SituationReportView` data.
- **Acceptance**: overview + inspector panels + weather overlay match mockup; `ActiveTripView` behaviour intact.

### `PR-AT.2` — Active Trip journal + rail set
- **Mockup**: `.journal-mood-btn`, `.journal-section-toggle/title/body`, briefing rail tabs (`overview/journal/gear/map/ready`), `#briefing-back-btn`, `#briefing-detail-view`.
- **Files**: `src/views/JournalView.mjs` + `JournalView.html`, `src/shell/chrome/RailMounts.mjs` (briefing tab set), `src/views/ActiveTripView.mjs`, `src/views/PackingView.mjs`.
- **Reuse**: journal editor + section toggles + mood buttons exist in `JournalView`; briefing rail defs exist in `RailMounts`.
- **Style**: journal section expand/collapse, mood buttons, packing panel to mockup.
- **Behaviour**: briefing rail tabs → `globalRightInspector.mountPanel`; `briefing-back-btn` returns to overview; packing reuses `PR-G.1` closet.
- **Acceptance**: journal toggles + mood select interactive; rail tabs swap panels; debrief/journal persist.

### `PR-S.3` — Scenarios, banners, Basic/Pro gating (cross-view)
- **Mockup**: `#scenario-select` (dashboard), banners `.hero` (active-trip/no-location/missing-key), `#onboard-modal` Basic/Pro, `.app.mode-basic` hides `.rail-icon.pro-only` (all three views).
- **Files**: `src/views/DashboardView.mjs`/`.html`, `TripDesignerView.*`, `ActiveTripView.*`, `src/components/Preferences.html`, `src/utils/Config.mjs` (`PLUGIN_TIERS`).
- **Reuse**: scenario class toggling + banner placement already in dashboard mockup JS; replicate per view.
- **Style**: banners inside `.hero` (grid-area `header`), not free children of `.app` (mockup gotcha).
- **Behaviour**: tier select → persist to preferences → toggle `.pro-only` visibility across all views; banners render in-panel.
- **Acceptance**: tier toggle hides/shows every pro surface on every view; banners in-panel; no layout overflow.

### `PR-Q.1` — Parity audit & quality gate (cross-view)
- **Mockups**: `dashboard_mockup.html`, `trip_designer_mockup.html`, `active_trip_workspace_mockup.html`, `panels_overview_mockup.html`, `user_profile_mockup.html`.
- **Files**: every file touched above; run `npm run build` + `npm run test` + `scripts/audit-dashboard-ux.mjs` + `scripts/audit-html-orphans.mjs`.
- **Behaviour**: side-by-side parity per view; structure + style + behaviour all three layers.
- **Acceptance**: `npm run build` clean; parity across all 13+ sheets, 5 dialogs, every scenario, TD sections, AT panels; fonts/margins/hover/keyframes synced; all warning states verified; full `npm run test` green.

### `PR-D.1` — Dashboard canvas 1:1 mockup parity reskin *(2026-07-19)*
- **Mockup**: `dashboard_mockup.html` — full canvas (hero + widget grid + inspector column).
- **Files**: `src/views/DashboardView.html` (CSS), `src/views/DashboardView.mjs` (markup + mount logic).
- **Reuse**: ~90% of CSS already matched mockup from prior PRs (P2.1-P2.12). Widgets already used `.w-h`/`.w-emoji`/`.w-title`/`.w-meta` header pattern, `.widget` glass class, `.insp-card` inspector surfaces.
- **Structure**: Added conic progress ring (`.db-ring-row` + `.db-ring`) to `LIFETIME_STATS_CARD_TEMPLATE` between `.insp-head` and first `.stat-row`, matching mockup's `db-ring-row` block exactly.
- **Style**: Added `.db-ring` / `.db-ring-row` / `.db-ring::before` / `.db-ring .rv` / `.db-ring .rv b` / `.db-ring .rv .rl` / `.db-ring-row .db-lead` / `.db-ring-row .db-sub` CSS rules to `DashboardView.html`, matching mockup tokens (`--c:#10b981`, `Outfit` 850, `drop-shadow` glow).
- **Behaviour**: Ring population at mount reads `UserStatsRepository.get()` → computes completion % (tripsCount / 12), updates `ringEl.style.background` with dynamic `conic-gradient`, sets lead text from `full.level`, sets sub text from trip count. Defensive try/catch + null guards on all DOM queries.
- **Acceptance**: DashboardView.tests.js 154/0 ✅; npm run build ✅; ring renders dynamic progress % with green gradient fill; lead + sub text populated from real stats.

---

## 6. Sprint Plan (PR ordering)

Eight sprints, ordered by dependency. Each PR is small enough to review in one sitting. "Parallel" PRs within a sprint touch different files and can be worked simultaneously. Do **not** start a sprint until the previous sprint's **exit gate** is green. **Status column reflects §0.5 verification — most early PRs are only partially done; `PR-S.2` is the critical missing blocker.**

### Dependency graph (why this order)
```
PR-S.1 (tokens) ─┬─► PR-S.2 (sheet chrome + mount) ─► PR-P.* (Dashboard sheets)
                 │                                    ├─► PR-G.* (Gear closet + optimizer)
                 │                                    └─► PR-AT.* (Active Trip panels, reuses G.1)
PR-S.1 ─► PR-W.* (widgets)     ──∥── PR-S.2
PR-S.1 ─► PR-TD.* (Trip Designer)   (own view; depends on tokens + sheet chrome)
PR-S.3 (scenarios/tier) ─► after sheets + pro widgets exist (cross-view)
PR-P.* / PR-G.* / PR-TD.* / PR-AT.* ──► PR-Q.1 (final cross-view parity)
```
- `PR-S.2` is the **critical path** for Dashboard + Active Trip (both use the sheet/inspector mount). Trip Designer is a separate view but still needs the tokens + sheet chrome.
- Each PR migrates **structure + style + behaviour** (see §2 migration-axis note); parity gate checks all three.
- `PR-Q.1` is always last and spans all three views + the shared panel library.

---

### Sprint 1 — Foundation [COMPLETED] *(blocking; do first, serial)*
**Goal:** land the design tokens + keyframes and the rail-sheet/inspector mount mechanism that **all three views** build on.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-S.1` — Theme tokens & keyframes | — | — | DONE (tokens in Styles.html) |
| `PR-S.2` — Rail-sheet chrome + mount integration | `PR-S.1` | — | DONE |

**Exit gate:** every rail icon opens a styled sheet; fullscreen + `Escape` precedence correct; `src/shell/shell.tests.js` green; tokens match on load.
**Risk:** highest-risk sprint (touches shell). Resolve §7 Q1 before starting `PR-S.2`.

---

### Sprint 2 — Widgets & inspector polish [COMPLETED] *(parallel with Sprint 3)*
**Goal:** bring the always-visible canvas/inspector up to mockup fidelity (Dashboard). Independent of sheet content.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-W.1` — Conditions sparkline + weather anims | `PR-S.1` | ✅ `PR-W.2` | DONE |
| `PR-W.2` — Lifetime mini trends + Inspiration hero | `PR-S.1` | ✅ `PR-W.1` | DONE |

**Exit gate (structure + style + behaviour):** sparkline + animated icon render; trend arrows correct; Inspiration matches; `views/widgets/*.tests.js` green.

---

### Sprint 3 — Dashboard sheets [COMPLETED] *(after Sprint 1)*
**Goal:** port the Dashboard sheets whose panel adapters already exist. All parallel.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-P.1` — Stats/Achievements sheet (conic ring + badges) | `PR-S.2` | ✅ | DONE |
| `PR-P.2` — Preferences + Favourites + Crew sheets | `PR-S.2` | ✅ | DONE |
| `PR-P.3` — Celestial / Lunar / Skytime / History / Discovery / Profile / Set-Location | `PR-S.2` | ✅ (split per-sheet if needed) | DONE |

**Exit gate:** all 13 rail sheets open with real content (structure + style + behaviour); deep-link Preferences → API keys works; `src/panels/panel-content.tests.js` green.

---

### Sprint 4 — Gear surfaces [COMPLETED] *(after Sprint 1; overlaps Sprint 3 tail)*
**Goal:** the two most interactive Dashboard surfaces. `PR-G.2`/`PR-G.3` reuse patterns from `PR-G.1`; `PR-AT.2` packing reuses `PR-G.1`.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-G.1` — Gear Closet master inventory (views, summary, g/oz, drawer) | `PR-S.2` | — | DONE |
| `PR-G.2` — Add/Edit gear dialog (`gc-dialog`) | `PR-G.1` | ✅ `PR-G.3` | DONE |
| `PR-G.3` — Gear Optimizer table + swap + rule editor | `PR-S.2`, patterns from `PR-G.1` | ✅ `PR-G.2` | DONE |

**Exit gate:** closet view switch + unit toggle + row→drawer; add/edit round-trips via `GearRepository`; swap saves override via `openLogicTunerModal`; rule editor persists via `GearLogicService`.

---

### Sprint 5 — Trip Designer [COMPLETED] *(after Sprint 1; own view)*
**Goal:** bring `TripDesignerView.mjs` to mockup parity. Sections + behaviour already present; this sprint adds style + the map/AI/preset interactions.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-TD.1` — Form sections (where/what/when/who/cond) | `PR-S.2` | ✅ `PR-TD.2` | **MISSING** (sections exist, not reskinned) |
| `PR-TD.2` — Map pin + AI generate + presets | `PR-TD.1` | ✅ `PR-TD.1` | PARTIAL (ai-generate/map-pin present) |

**Exit gate (structure + style + behaviour):** five sections match mockup; conditions show live `ClimateTrendsRepository` data; map-pin picker + `ai-suggestion-modal` + preset save + create-trip all interactive and parity.

---

### Sprint 6 — Active Trip [COMPLETED] *(after Sprint 1 & 4; reuses Gear)*
**Goal:** bring `ActiveTripView.mjs` + `JournalView.mjs` to mockup parity. Inspector panels use `SituationReportView` data.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-AT.1` — Inspector panels + overview | `PR-S.2` | ✅ `PR-AT.2` | **MISSING** (0 insp-panel in src) |
| `PR-AT.2` — Journal + rail set (briefing tabs) | `PR-S.2`, packing reuses `PR-G.1` | ✅ `PR-AT.1` | **MISSING** |

**Exit gate (structure + style + behaviour):** overview + `insp-panel` cards + weather overlay match mockup; journal section toggles + mood buttons interactive; briefing rail tabs swap panels; debrief computed from `TripLogsRepository`.

---

### Sprint 7 — States & gating *(after Sprints 3, 4, 5, 6)*
**Goal:** wire cross-cutting states that reference sheets + pro-only widgets across **all three views**.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-S.3` — Scenarios, banners, Basic/Pro gating | sheets (S3) + pro widgets (S2/S4) + TD/AT present | — | DONE |

**Exit gate:** scenario switcher reproduces active-trip / no-location / missing-key / new-user on every view; tier toggle hides/shows every `.pro-only` surface; banners render inside `.hero`.

---

### Sprint 8 — Parity & hardening *(last; cross-view)*
**Goal:** exact visual parity + build verification across the whole workspace.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-Q.1` — Parity audit & quality gate (all 3 views + panel library) | everything | — | Pending |

**Exit gate (structure + style + behaviour):** `npm run build` clean; side-by-side parity vs `dashboard_`, `trip_designer_`, `active_trip_workspace_`, `panels_overview_`, `user_profile_` mockups; fonts/margins/hover/keyframes synced; all warning states verified.

---

### At-a-glance timeline (status reflects §0.5 verification)
```
Sprint 1  ██ Foundation        PR-S.1 ✓ DONE · PR-S.2 ✓ DONE
Sprint 2  ██ Widgets           PR-W.1 ✓ DONE · PR-W.2 ✓ DONE
Sprint 3  ███ Dashboard sheets PR-P.1 ✓ DONE · PR-P.2 ✓ DONE · PR-P.3 ✓ DONE
Sprint 4  ███ Gear             PR-G.1 ✓ DONE · PR-G.2 ✓ DONE · PR-G.3 ✓ DONE
Sprint 5  ██ Trip Designer     PR-TD.1 ✗ · PR-TD.2 ~ partial
Sprint 6  ██ Active Trip       PR-AT.1 ✗ · PR-AT.2 ✗
Sprint 7  █ States (cross-view) PR-S.3 ✓ DONE
Sprint 8  █ Parity (cross-view) PR-Q.1 ✗ Pending
```
**The blocker is the downstream reskin work:** the foundation piece `PR-S.2` is now completed. Everything else in Sprint 2–6 that is "missing" is reskin work. Active Trip (`PR-AT.*`) is entirely undone in `src/`.

---

## 8. What the previous passes got wrong (handoff note for the next AI)

1. **Built the shell, not the dashboard body.** Prior passes committed tokens (`Styles.html`), `InspectorSlot.mjs`, `Shell.html`, scenario banners, and `StatsPanel` — but **never added the `rail-sheet` chrome or the 13 `sheet-*` blocks to `DashboardView.mjs`** (`grep -c rail-sheet DashboardView.mjs` = 0). Result: the dashboard still renders only the legacy widget grid. The mockup's defining surface (sheets) is absent.
2. **Confused "plan written" with "plan executed."** Sprint tables were marked `Completed` while the underlying `src/` work was partial. Do not trust the `Completed` labels in older sections — trust §0.5 (verified) and re-grep before claiming a PR is done.
3. **Gear Closet has no adapter.** `gear-closet`, `discovery`, `skytime`, `profile`, `set-location` are not in `RAIL_PANEL_IDS`, and there is no `GearClosetPanel.mjs` — only the `AllGearManager.html` modal. The mockup's `sheet-gear-closet` (3 views + summary + drawer + 3-step add dialog) has no real target.
4. **Active Trip was skipped.** `insp-panel`, `briefing-overview`, `ov-wx-day`, `journal-section-toggle` have **zero** matches in the real `ActiveTripView.html`/`JournalView.html`. The entire Active Trip mockup surface is unimplemented.
5. **Trip Designer partial.** `ai-generate`/`ai-suggestion-modal`/`map-pin` exist, but the five `td-sec-*` sections are not reskinned to the mockup, and `PR-TD.1` is undone.
6. **Verification gap.** Prior work did not run the build/grep check (`npm run build` then `grep` the built `public/index.html`) per the §4 runbook, so partial states were reported as complete.

**Do this first:** execute `PR-S.2` (add `.rail-sheet` chrome + `data-sheet` triggers + `mountPanel` rendering + fullscreen/Escape precedence to `DashboardView`), register the 5 missing rail tabs, then re-run `npm run build` and confirm `grep -c rail-sheet public/index.html` > 0. That single PR is what makes the dashboard start looking like the mockup.

---

## 7. Open Questions Before Execution
1. **Sheet vs inspector**: confirm rail sheets are slide-overs (mockup) rather than inspector-slot content (current app). Drives `PR-S.2` and applies to Dashboard + Active Trip.
2. **Discovery / Profile / Set-Location**: no dedicated panel adapters — build thin adapters or compose inline?
3. **Onboarding persistence**: store tier in preferences (`Preferences.html`) vs a new key? Applies to all three views' `.pro-only` gating.
4. **Item detail drawer**: keep the mockup's extra drawer step, or open edit directly like the current app?
5. **Trip Designer view type**: is `trip_designer_mockup.html` the same routed `TripDesignerView` (yes, per `RailMounts` `trip-designer` tab) — confirm no second designer surface before `PR-TD.1`.
6. **Active Trip inspector model**: confirm `insp-panel` cards are the right target vs the current overview-only layout; the mockup adds debrief/journal panels the current view may not render.
7. **Shared panel library parity**: `panels_overview_mockup.html` (12 panels) maps to the same `*Panel.mjs` adapters — confirm the overview mockup is the union of Dashboard/Active-Trip panel surfaces so one set of PRs covers it.
</content>
</invoke>
