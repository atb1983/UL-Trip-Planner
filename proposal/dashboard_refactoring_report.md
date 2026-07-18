# Comprehensive Workspace Refactoring Report & Gap Analysis (v2)
**Target Mockup**: `proposal/dashboard_mockup.html` (single source of truth)
**Supporting Mockups**: `trip_designer_mockup.html`, `active_trip_workspace_mockup.html`, `panels_overview_mockup.html`

This v2 report supersedes the original 4-widget scope. The dashboard mockup has grown to a full workspace: **13 rail sheets, 5 dialogs/drawers, a scenario switcher, and a Basic/Pro onboarding flow**. This document re-scopes the gap analysis against the *current* mockup, adds the rail-sheet infrastructure work the v1 report omitted, and — most importantly — provides a **feature → real-module reuse map** so we exploit the ~70% of business logic that already exists instead of rebuilding it.

---

## 0. Key Finding: We Are Reskinning, Not Rebuilding

The single most important fact for planning: **the real app already has the rail → panel dispatch system the mockup needs.**

- `src/shell/chrome/RailMounts.mjs` defines the rail icons (`RAIL_PANEL_IDS = ['favourites', 'crew', 'map', 'celestial', 'lunar', 'trip-history', 'preferences', 'gear-optimizer']`) and dispatches clicks to `window.globalRightInspector.mountPanel(id)`.
- `src/shell/InspectorSlot.mjs` is the mount target.
- Panel adapters already exist for most sheets (`src/panels/*Panel.mjs`).

The mockup's "rail-sheet" (a slide-over drawer with a condensed summary + full-screen mode) is therefore **a new presentation for an existing mount mechanism**, not new plumbing. The migration is:
1. Teach the mount layer to render the sheet chrome (`condensed` + `full-only` + fullscreen toggle).
2. Port each panel's existing HTML builder into the mockup's markup/CSS.
3. Wire the interactive dialogs (gear add/edit, swap/tuner, rule editor) to the business logic that already backs them.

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

---

## 4. Refactoring Workflow (unchanged principles)

1. **Keep dashboard CSS local** to `views/DashboardView.html` `<style>`; shared tokens/keyframes go to `src/styles/Styles.html`. Avoid global bloat + FOUC.
2. **Never edit `public/`** — build outputs. Run `npm run build`, then `grep`/inspect `public/`.
3. **Reuse before rebuild** — every PR below names the existing module to extend.
4. **Test gates** — respect existing suites: `src/shell/shell.tests.js`, `src/panels/panel-content.tests.js`, `views/widgets/*.tests.js`, `repositories/*.tests.js`.

---

## 5. Re-Scoped PR Schedule

Sequential, each with an acceptance gate. **PR-S.\*** = structural (new), **PR-W.\*** = widgets (from v1), **PR-P.\*** = per-sheet, **PR-G.\*** = gear dialogs.

### `PR-S.1` — Theme tokens & keyframes
Port HSL glass tokens + `wx-*`/pulse/hover keyframes into `src/styles/Styles.html` + `views/DashboardView.html`.
**Gate**: background/gradients + hover lift match mockup on load.

### `PR-S.2` — Rail-sheet chrome + mount integration
Add shared sheet component (backdrop, panel, head, condensed body, full-only body, fullscreen toggle) that `globalRightInspector.mountPanel(id)` renders into. Centralize open/close + `Escape` precedence. Wire `data-sheet` triggers to existing `RAIL_PANEL_IDS`.
**Gate**: clicking each rail icon opens its sheet; fullscreen + Escape behave per mockup; existing `shell.tests.js` green.

### `PR-W.1` — Conditions sparkline + weather anims
Inline SVG sparkline + `wx-anim` mapping in `ConditionsWidget.mjs`.
**Gate**: widget matches mockup incl. sparkline + animated icon.

### `PR-W.2` — Lifetime mini trends + Inspiration hero
`.trend.up/.down` from `UserStatsRepository`; Inspiration radial-grid overlay + typography.
**Gate**: trends render with correct sign/color; inspiration matches.

### `PR-P.1` — Stats/Achievements sheet (`sheet-stats`)
Move Lifetime Stats + Achievements into the rail sheet; conic progress ring + earned/locked badge grid from `UserStatsRepository` + `AchievementRepository`.
**Gate**: `🏆` rail sheet matches mockup; ring shows dynamic %.

### `PR-P.2` — Preferences + Favourites + Crew sheets
Reskin existing `PreferencesPanel`/`FavouritesPanel`/`CrewPanel` output into sheet markup; API-keys deep-link.
**Gate**: three sheets match mockup; deep-link opens API-keys section.

### `PR-P.3` — Celestial / Lunar / Skytime / History / Discovery / Profile / Set-Location
Reskin the remaining panels; wrap `SkyTimelineCard`, `UserProfile`, `LocationInput` where no panel adapter exists.
**Gate**: all remaining rail sheets open with real content.

### `PR-G.1` — Gear Closet master inventory
Extend `AllGearManager` output: base-weight summary strip, g/oz global toggle, list/grouped views, item detail drawer (`gc-drawer`).
**Gate**: table/list/grouped switch; unit toggle converts all weights; row → drawer.

### `PR-G.2` — Add/Edit gear dialog (`gc-dialog`)
Reskin `GearEditDialog.html` 3-step wizard to mockup; wire `detectRecommendations` (🪄), tag bubbles + `#ultralight`, save via `GearRepository`.
**Gate**: add/edit round-trips to storage; auto-detect populates fields.

### `PR-G.3` — Gear Optimizer table + swap + rule editor
Rules table from `GearLogicManagerComponent`; `go-swap` → `openLogicTunerModal`; `go-rule` v2 editor writes a rule row via `GearLogicService`.
**Gate**: swap saves an override; new/edit rule persists.

### `PR-S.3` — Scenarios, banners, Basic/Pro gating
Banner placement inside `.hero`; tier gating of `.pro-only` from preferences/`PLUGIN_TIERS`; onboarding persists tier.
**Gate**: switching tier hides/shows pro surfaces; banners render in-panel.

### `PR-Q.1` — Parity audit & quality gate
Side-by-side vs `dashboard_mockup.html`; sync margins/borders/fonts (`Outfit`, `Inter`)/hover states; verify all warning states.
**Gate**: `npm run build` + side-by-side parity across all 13 sheets, 5 dialogs, and every scenario.

---

## 6. Sprint Plan (PR ordering)

Six sprints, ordered by dependency. Each PR is small enough to review in one sitting. "Parallel" PRs within a sprint touch different files and can be worked simultaneously. Do **not** start a sprint until the previous sprint's **exit gate** is green.

### Dependency graph (why this order)
```
PR-S.1 (tokens)          ─┐
                          ├─► PR-S.2 (sheet chrome + mount) ─► every PR-P.* and PR-G.*
PR-S.1 ─► PR-W.1, PR-W.2  │
                          └─► PR-S.3 (scenarios/tier) needs sheets + widgets present
PR-P.* and PR-G.* ───────────────────────────────► PR-Q.1 (final parity)
```
- `PR-S.2` is the **critical path**: 8 sheet PRs + 3 gear PRs all depend on the sheet-chrome/mount mechanism.
- Widgets (`PR-W.*`) only depend on tokens, so they run in parallel with `PR-S.2`.
- `PR-S.3` (scenarios/tier gating) must come after sheets + pro-only widgets exist to gate them.
- `PR-Q.1` is always last.

---

### Sprint 1 — Foundation [COMPLETED] *(blocking; do first, mostly serial)*
**Goal:** land the design tokens and the rail-sheet mount mechanism everything else builds on.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-S.1` — Theme tokens & keyframes | — | — | Completed |
| `PR-S.2` — Rail-sheet chrome + mount integration | `PR-S.1` | — | Completed |

**Exit gate:** every rail icon opens an (empty but styled) sheet; fullscreen + `Escape` precedence correct; `src/shell/shell.tests.js` green; tokens match on load.
**Risk:** highest-risk sprint (touches shell). Resolve §7 Q1 before starting `PR-S.2`.

---

### Sprint 2 — Widgets & inspector polish [COMPLETED] *(parallel with Sprint 3)*
**Goal:** bring the always-visible canvas/inspector up to mockup fidelity. Independent of sheet content, so it can overlap Sprint 3.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-W.1` — Conditions sparkline + weather anims | `PR-S.1` | ✅ with `PR-W.2` | Completed |
| `PR-W.2` — Lifetime mini trends + Inspiration hero | `PR-S.1` | ✅ with `PR-W.1` | Completed |

**Exit gate:** Conditions sparkline + animated icon render; trend arrows correct sign/color; Inspiration matches; `views/widgets/*.tests.js` green.

---

### Sprint 3 — High-reuse sheets [COMPLETED] *(after Sprint 1)*
**Goal:** port the sheets whose panel adapters already exist (fastest wins, ~High reuse). All parallel — different panels.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-P.1` — Stats/Achievements sheet (conic ring + badges) | `PR-S.2` | ✅ | Completed |
| `PR-P.2` — Preferences + Favourites + Crew sheets | `PR-S.2` | ✅ | Completed |
| `PR-P.3` — Celestial / Lunar / Skytime / History / Discovery / Profile / Set-Location | `PR-S.2` | ✅ (split per-sheet if needed) | Completed |

**Exit gate:** all 13 rail sheets open with real content; deep-link to Preferences → API keys works; `src/panels/panel-content.tests.js` green.
**Note:** `PR-P.3` bundles the medium/low-reuse sheets — split into sub-PRs (e.g., `PR-P.3a` Celestial/Lunar/Skytime, `PR-P.3b` History/Discovery, `PR-P.3c` Profile/Set-Location) if review size grows.

---

### Sprint 4 — Gear surfaces *(after Sprint 1; can overlap Sprint 3 tail)*
**Goal:** the two most interactive surfaces. Sequential within the sprint because `PR-G.2`/`PR-G.3` reuse dialog patterns from `PR-G.1`.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-G.1` — Gear Closet master inventory (views, summary, g/oz, drawer) | `PR-S.2` | — | Completed |
| `PR-G.2` — Add/Edit gear dialog (`gc-dialog`) | `PR-G.1` | ✅ with `PR-G.3` | Completed |
| `PR-G.3` — Gear Optimizer table + swap + rule editor | `PR-S.2`, (patterns from `PR-G.1`) | ✅ with `PR-G.2` | Completed |

**Exit gate:** closet view switch + unit toggle + row→drawer; add/edit round-trips via `GearRepository`; swap saves an override via `openLogicTunerModal`; rule editor persists via `GearLogicService`.

---

### Sprint 5 — States & gating *(after Sprints 3 & 4)*
**Goal:** wire the cross-cutting states that reference sheets + pro-only widgets.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-S.3` — Scenarios, banners, Basic/Pro gating | sheets (S3) + pro widgets (S2/S4) | — | Pending |

**Exit gate:** scenario switcher reproduces active-trip / no-location / missing-key / new-user; tier toggle hides/shows every `.pro-only` surface; banners render inside `.hero`.

---

### Sprint 6 — Parity & hardening *(last)*
**Goal:** exact visual parity + build verification.

| PR | Depends on | Parallel? | Status |
|---|---|---|---|
| `PR-Q.1` — Parity audit & quality gate | everything | — | Pending |

**Exit gate:** `npm run build` clean; side-by-side parity across all 13 sheets, 5 dialogs, and every scenario; fonts/margins/hover states synced.

---

### At-a-glance timeline
```
Sprint 1  ██ Foundation        PR-S.1 → PR-S.2            (serial, blocking)
Sprint 2  ██ Widgets           PR-W.1 ∥ PR-W.2            (∥ with Sprint 3)
Sprint 3  ███ Reuse sheets     PR-P.1 ∥ PR-P.2 ∥ PR-P.3
Sprint 4  ███ Gear             PR-G.1 → (PR-G.2 ∥ PR-G.3)
Sprint 5  █ States             PR-S.3
Sprint 6  █ Parity             PR-Q.1
```
Sequential critical path: **S.1 → S.2 → (P.* / G.*) → S.3 → Q.1**. Sprints 2 & 3 overlap; Sprint 4 may overlap the tail of Sprint 3.

---

## 7. Open Questions Before Execution
1. **Sheet vs inspector**: confirm rail sheets are slide-overs (mockup) rather than inspector-slot content (current app). This is the biggest UX decision and drives `PR-S.2`.
2. **Discovery / Profile / Set-Location**: no dedicated panel adapters — build thin adapters or compose inline?
3. **Onboarding persistence**: store tier in preferences (`Preferences.html`) vs a new key?
4. **Item detail drawer**: keep the mockup's extra drawer step, or open edit directly like the current app?
</content>
</invoke>
