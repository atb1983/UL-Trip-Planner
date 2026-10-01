# DashboardView — Migration Companion (current → data-driven design)

> **Archived 2026-10-01**, moved here from `src/views/DashboardView.migration.md`. Same reasoning as
> the ActiveTripView companion: a migration note's reader is the person doing the migration, and
> this one named 14 repo paths of which 4 are already gone. Nothing referenced this file.

> `src/views/DashboardView.mjs` (+ `src/views/DashboardView.html`) as they exist
> today and how an AI agent should migrate the view to the shared preload-store
> model so it reads real, warmed data instead of re-fetching per mount.

## 1. What the view is

`DashboardView` is the **first screen after boot** — the shell's entry view.
It mounts into the shell `canvas` slot (`#shell-canvas`) via
`globalMountDashboardView` (line 451), registered at module init with
`globalShellRegistry.register('canvas', globalMountDashboardView)` (line 1048).
A copy of the **WelcomeHero** block also renders into the shell `header` slot
(`#shell-header`, grid-area `header`) via `DASHBOARD_HEADER_TEMPLATE` (lines
298, 493–505) — P2.12 hero-to-header split.

It is the screen the preload MUST be warm for: `preloadAppData()`
(`src/stores/appDataStore.mjs:57`) runs once at boot, before `globalMountShell()`
executes `globalShellRegistry.executeAll()`, so the hero chips, widgets, and
status badges paint with real data on first mount.

The view renders (per `HERO_TEMPLATE` lines 62–105 + `WIDGET_GRID_TEMPLATE`
lines 117–138 + widgets under `src/views/widgets/`):

- **WelcomeHero** — time-of-day greeting + sub-quote + 5 meta chips (tracker-online
  `.ok`, total-km, active-trip hidden chip) + primary "Plan new trip" CTA, hidden
  "Plan next trip" CTA, `⋯` More-actions menu (Resume / Import), and a Customize
  pill.
- **Canvas head** — title + 4 filter pills (all / cond / gear / activity) that
  toggle widget visibility by `data-widget-cat` (line 291, wired 855–885).
- **Widget grid** — 6 widgets across 3 rows:
  - Row 1: `QuickActionWidget` (`#slot-quick-action`), `TodayWeatherWidget`
    (`#slot-conditions`), `LastAdventureWidget` (`#slot-last-adventure`).
  - Row 2 (`.feature-row`): `InspirationWidget` (`#slot-inspiration`, featured
    span-2 feel), `LifetimeStatsWidget` (`#slot-stats`), `TripHistoryWidget`
    (`#slot-history`).
  - Row 3 (`.dashboard-trip-prep-row`, hidden unless active trip):
    `TripPrepWidget` (`#slot-trip-prep`) + `TripQuickWidget` (`#slot-trip-quick`).
  - Sponsor row: `SponsorWidget` (`#slot-sponsor`).
- **Status badges** — `dashboard-status-badges` toolbar (location / connection /
  data) rendered by `globalUpdateStatusBadges()` in `Onboarding/DashboardController.html`
  (Phase 103). NOT owned by this view, but the dashboard is their host surface.

The view also runs the active-trip context swap (lines 544–593): when an active
trip / draft exists it shows the trip-prep + trip-quick widgets, hides Last
Adventure, surfaces the hero trip-chip, and swaps the primary CTA to "Plan Next
Trip". Driven by `globalGetDesignerDraft()` + the `mock_scenario` localStorage
key (lines 550–553).

## 2. Current data source (the part that changes)

`DashboardView.mjs` reads data from several sources at mount / refresh time.
These are the lines that must move to `window.appDataStore`:

1. **Hero stats — `globalGetDashboardHeroStats()` (lines 383–400).**
   - Primary: `window.UserStatsRepository.get()` (now delegates the old
     localStorage-cascade internally; lines 387–397).
   - Shape consumed (subset extracted here, keep contract stable):
     `{ tripsCount:number, totalKm:number, level:string }`.
   - Fallback: hard-coded `defaults = { tripsCount:0, totalKm:0, level:'Scout' }`.
2. **Trip Designer draft — `globalGetDesignerDraft()` (lines 52–60) + inline reads
   at lines 163, 666, 752–758.** Reads `localStorage['td_shell_designer_draft']`
   (key pinned by TripDesignerView P4.1). Drives the Resume menu item + active-trip
   swap.
3. **Scenario flag — line 551–552.** `localStorage['mock_scenario'] || 'none'`.
   Demo-only state used for the active-trip context swap.
4. **Locale — `detectLocale()` (lines 322–349).** Reads `localStorage['td_locale']`
   + `navigator.language`. NOT data (a preference), but it currently reads
   localStorage directly — leave as-is or read from `userPreferencesStore`
   (`src/userPreferencesStore.js`) if that becomes the preference owner.
5. **Refresh path — `globalRefreshDashboardView()` (lines 997–1018) + the
   `globalShellMode.onChange` listener (lines 1077–1104).** Both call
   `window.UserStatsRepository.refresh()` and `window.AchievementRepository.refresh()`
   (lines 1006–1009, 1091–1099) directly, then re-mount.
6. **Widgets' own reads.** Each widget (under `src/views/widgets/`) currently reads    its own source (e.g. `TodayWeatherWidget` ← weather/localStorage,
   `LastAdventureWidget` ← `TripLogsRepository`, `LifetimeStatsWidget` ←
   `UserStatsRepository`, `SponsorWidget` ← sponsor data). Those are out of scope
   for THIS file but must be migrated in lockstep (see §7 cross-refs).

**Gap alert:** two reads deviate from the "no direct service at mount" rule the
migration establishes:
- `globalGetDashboardHeroStats()` (383) still owns the `UserStatsRepository.get()`
  call. Once the store preloads stats, the function should become a thin accessor
  over `window.appDataStore.getStats()`.
- `globalRefreshDashboardView()` / `onChange` call `UserStatsRepository.refresh()`
  + `AchievementRepository.refresh()` directly (1006, 1091, 1096). After migration,
  refresh should go through `appDataStore.refresh()` (which re-runs
  `preloadAppData()` and notifies subscribers).

## 3. Mount contract (keep as-is)

Exposed on `window` (lines 1033–1036):

```
window.globalMountDashboardView(canvasEl, props)   // fills canvasEl.innerHTML (+ #shell-header hero)
window.globalUnmountDashboardView(canvasEl)         // calls each widget.unmount, then canvasEl.innerHTML = ''
window.globalRefreshDashboardView(data)             // re-aggregates + re-mounts (hero + widgets)
window.globalGetDashboardHeroStats()                // { tripsCount, totalKm, level }
```

- `props` overrides (used by tests, do NOT remove): `dateHour`, `stats`, `locale`,
  `quickActionDrafts` (lines 449, 471–472, 752).
- **CSS placement:** all dashboard CSS lives in `src/views/DashboardView.html`
  (the `<style>` block, lines 32+). Keep it there — per AGENTS.md the dashboard
  CSS is NOT in `public/` to avoid FOUC, and the build pipeline inlines the
  include. Do NOT move it to an external sheet.
- **Canvas-slot registration:** `globalShellRegistry.register('canvas', ...)`
  (line 1048) at module init. Sibling views (TripDesignerView P3.1, ActiveTripView
  P4.1) `unregister('canvas')` before registering their own — the I.2 listener
  (1077–1104) re-registers dashboard on mode flip back to `'dashboard'`. Keep
  this registration + listener IDENTICAL.
- **Conventions (mirror `RailMounts.mjs`):** NO `import` statements (GAS
  include-pipeline gotcha), NO `export` statements (window-attached;
  `.tests.js` uses `vm.runInContext`). Keep.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. The dashboard chrome is the
reference surface for the whole app's design system; the migration must NOT
regress any of it.

### 4.1 Design tokens (from `proposal/dashboard_mockup.html` `:root`, lines 13–27)

- Surfaces: `--bg-dark` (`hsl(210,10%,8%)`), `--bg-mid`
  (`hsl(210,15%,12%)`), `--bg-card` (`hsl(210,12%,15%)`).
- Text: `--text-primary` (`#f8fafc`), `--text-secondary` (`#94a3b8`),
  `--text-tertiary` (`#64748b`).
- Accents: `--accent` (`#06b6d4`), `--accent-blue` (`#3b82f6`),
  `--accent-purple` (`#a78bfa`), `--accent-green` / `--success` (`#10b981`).
- Borders: `--border` (`rgba(255,255,255,0.08)`), `--border-strong`
  (`rgba(255,255,255,0.12)`).
- Radius: `--radius-xl` (~20px), `--radius-lg` (~16px).

`DashboardView.html` already references these via `var(--palette-success|...,
hex)` + `var(--glass-strong, ...)` with hex fallbacks so it renders before
`theme.css` loads (no FOUC, per the file header comment lines 22–26). No raw
`rgba` literals that bypass tokens. **Good — keep this.** The mockup itself uses
`var(--success)` / `var(--accent)` / `var(--accent-blue)` for the hero top-line
gradient (line 103) — align the `.dashboard-hero-card::before` to those exact
token names so a theme change propagates.

### 4.2 Hero block spec (`.dashboard-hero` / `.dashboard-hero-card`)

Mockup `dashboard_mockup.html:82–166` (`hero` / `hero-card`):

- `.hero` → `grid-area: header; padding: 14px 18px 16px 14px;` (matches
  `.dashboard-hero` line 37).
- `.hero-card` → glassmorphic gradient bg + `border:1px solid var(--border);
  border-radius: var(--radius-xl); padding: 22px 24px; box-shadow: 0 24px 60px
  rgba(0,0,0,.45); backdrop-filter: blur(16px);` (matches lines 40–55).
- Top-line gradient: `linear-gradient(90deg, var(--success) 0%, var(--accent) 50%,
  var(--accent-blue) 100%);` — `.dashboard-hero-card::before` currently uses
  `var(--palette-success)` etc. (line 63–65); keep visual, prefer the canonical
  `--success`/`--accent`/`--accent-blue` names.
- `h1` → `'Sora', 850 weight, 26px, letter-spacing:-0.3px` (lines 72–79).
- Greeting time-of-day classes: `dashboard-greeting-morning` / `-afternoon` /
  `-evening` (resolved by `resolveTimeOfDay()` lines 360–369) — keep the three
  palettes.

### 4.3 Chips (`.chip` / `.chip.ok`) — `dashboard_mockup.html:176–185`

- `.chip` → `padding:5px 11px; border-radius:20px; font-size:10.5px; font-weight:700;
  color:var(--text-secondary); border:1px solid var(--border);`.
- `.chip.ok` → `background:rgba(16,185,129,0.08); border-color:rgba(16,185,129,0.25);
  color:var(--success);` + `.dot` with glow `box-shadow:0 0 6px rgba(16,185,129,.6)`.
- `.chip .num` → `color:var(--accent); font-family:'Sora'; font-weight:850;
  font-size:11px;` (the total-km number).
- The `.mjs` `HERO_TEMPLATE` (lines 70–82) already emits `.dashboard-chip.ok` /
  `.dashboard-chip` with a `.dot` and `[data-bind="total-km"]`. **Gap alert:**
  the `.dashboard-chip` class names differ from the mockup's `.chip` but the
  CSS in `DashboardView.html` defines `.dashboard-chip` — keep the view's own
  class names (don't rename to `.chip`, that would break the existing CSS); just
  ensure the visual tokens match.

### 4.4 Scenario / state switching — `dashboard_mockup.html:487–504`

The mockup drives four dashboard states via a `demo-scenario` dropdown + body
classes:

- `welcome` / default — plain hero, no history.
- `new-user` — onboarding empty-states (QuickAction CTA emphasised).
- `active-trip` — `.dashboard-view.active-trip` shows trip-prep widgets +
  hero trip-chip; hides `.last-trip-chip` redundancy (line 260). The `.mjs`
  replicates this via `atActive` (lines 553–593) — keep.
- `has-history` — `.dashboard-view.has-history` reveals last-adventure data +
  last-trip-chip (lines 255–256, 504).

**Gap alert:** the `.mjs` drives the active-trip swap off `mock_scenario`
localStorage + `globalGetDesignerDraft()` (551–553), while the mockup uses a
`SCENARIO_CLASSES` array + `scenario-select`/`go-scenario-select` demo control
(`dashboard_mockup.html:2078–2259`). The production path should key off REAL
active-trip state from `appDataStore.getActiveTrip()` (or the trip logs), not
just the `mock_scenario` demo flag — see §5.1. Keep the `atActive` visual result
identical.

### 4.5 Rail-sheet / condensed vs fullscreen (inspector chrome)

`dashboard_mockup.html:640–675` (`.rail-sheet`, `.sheet-condensed`,
`.sheet-full-only`): the inspector drawer wraps panels in `.rail-sheet` with a
`.rail-sheet-close` (30px) + `.rail-sheet-full` toggle; `.sheet-full-only` is
hidden unless `.rail-sheet.fullscreen`. **Note:** this chrome applies to the
INSPECTOR panels (Preferences, Favourites, Gear Closet, etc.), NOT to the
dashboard canvas itself. The dashboard view does not render a `.rail-sheet`; it
only triggers panels via `globalShowPanel` / `globalRightInspector.mountPanel`
(lines 893–937). Keep that boundary — do not wrap dashboard widgets in
`.rail-sheet`.

### 4.6 Status badges (48×48px — Phase 103, DO NOT REGRESS)

The `dashboard-status-badges` toolbar (location / connection / data) is rendered
by `globalUpdateStatusBadges()` in `Onboarding/DashboardController.html`. Per
**Phase 103 PR-N**, the badges were DOUBLED from 24×24px to **48×48px**
(icon font 13→26px, border-radius 6→10px, box-shadow 0 4px 12px, hover scale
1.05). The `.custom-tooltip` structural fix (Phase 103) requires every tooltip to
carry `display:block; box-sizing:border-box;` (visual styling stays in
`Styles.html:190`). **Gap alert / keep:** the migration of `DashboardView.mjs`
must not touch badge sizing/tooltip logic, but if any status-badge markup is
ever emitted from the dashboard, it MUST follow the 48px badge + `.custom-tooltip`
structural rule. The `scripts/audit-dashboard-ux.mjs` `SMALL_INTERACTIVE_SELECTORS`
whitelist enforces the `-2px` hit-area expander and will fail CI otherwise.

### 4.7 Accessibility (from AGENTS.md §3/§6)

- Hero `<h1 id="dashboard-hero-heading">` is the single page h1 (line 67) — keep.
- Decorative emoji spans use `aria-hidden="true"` (line 66, 75) — keep.
- Hero meta group has `role="group" aria-label="Trip status chips"` (line 69).
- Action buttons carry `aria-label` (lines 86–101) — keep; the `⋯` button uses
  `aria-haspopup="menu" aria-expanded` (line 95).
- Dropdown follows WAI-ARIA menu pattern (D.10 IIFE lines 152–290): keyboard
  activation steals focus, outside-click + Tab/Escape/Arrow/Home/End close.
- Canvas head / widget grid are `<section>`/`<div>` landmarks; ensure a
  `.skip-link` is present at the app shell level (shell owns it, not this view).
- Target sizing: all buttons ≥ 44×44px. The hero primary CTA + filter pills +
  `⋯` button meet it; **Gap alert:** the `.rail-sheet-close`/`.rail-sheet-full` in
  the inspector (30px, mockup line 656) are below 44px — that is a known mockup
  deviation owned by the inspector chrome, not this view. The dashboard's own
  buttons are fine.
- Reduced motion: `prefers-reduced-motion: reduce` must disable hero/tooltip
  transitions — ensure `DashboardView.html` transitions are wrapped (the
  float-widget/tooltip animations elsewhere already respect it; verify the hero
  `::before`/hover transitions do too).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore` instead of reading
`UserStatsRepository` / `localStorage` / `AchievementRepository` at mount time,
while keeping the rendered UI/UX byte-for-byte identical.

### 5.1 Replace the data reads

- **Hero stats:** `globalGetDashboardHeroStats()` (383) → read
  `window.appDataStore.getStats()`. Keep returning `{ tripsCount, totalKm, level }`
  with the same defaults on miss. The store must preload stats during
  `preloadAppData()` (see 5.1.e).
- **Active-trip / draft state:** replace the `mock_scenario` localStorage read
  (551–552) + `globalGetDesignerDraft()` localStorage read with a store accessor:
  `window.appDataStore.getActiveTrip()` (real active trip) and/or
  `window.appDataStore.getDraft('designer')` (the warmed designer draft). Keep the
  `atActive` boolean result and the exact DOM swap it drives.
  - `globalGetDesignerDraft()` (52–60) can remain as a thin wrapper that reads the
    store's draft cache, OR be deleted in favour of a direct store call. Either
    way it must NOT read `localStorage` directly post-migration.
- **Refresh path:** `globalRefreshDashboardView()` (997) + the `onChange` listener
  (1077) → call `window.appDataStore.refresh()` (which re-runs `preloadAppData()`
  and notifies subscribers) instead of `UserStatsRepository.refresh()` /
  `AchievementRepository.refresh()` directly. Let the store's `subscribe()` drive
  re-render (5.3).
- **Locale:** leave `detectLocale()` as-is (preference, not core data) unless
  `userPreferencesStore` becomes the owner — out of scope for this file.

- **Store accessors to add/use in `src/stores/appDataStore.mjs`** (name sensibly):
  - `getStats()` — `{ tripsCount, totalKm, level }` (from `UserStatsRepository`).
  - `getActiveTrip()` — current active trip object or `null` (from trip logs /
    `TripLogsRepository`).
  - `getDraft(kind)` — designer draft object (was `td_shell_designer_draft`).
  - `getTrips()` / `getTripLogs()` — used by `LastAdventureWidget`
    (`#slot-last-adventure`) and `TripHistoryWidget` (`#slot-history`).
  - `getGearLibrary()` — used by `SponsorWidget`/widgets (shared with
    `GearClosetPanel`, see `GearClosetPanel.migration.md` §5.1).
  - `getWeather()` — used by `TodayWeatherWidget` (`#slot-todayweather`).
  - `getAchievements()` — used by stats widgets / the `onChange` refresh.
  - The store already preloads **favourites** (`preloadAppData` lines 57–87 +
    `getFavourites()` 97+). **Extend `preloadAppData()`** to also warm the above
    collections once at boot, so the dashboard's first paint is data-complete.

### 5.2 Keep everything else identical

- `HERO_TEMPLATE`, `WIDGET_GRID_TEMPLATE`, `DASHBOARD_HEADER_TEMPLATE`,
  `DASHBOARD_CANVAS_TEMPLATE`, `DASHBOARD_TEMPLATE` (62–300) — **unchanged**.
- `applyI18n()` (403), `resolveTimeOfDay()` (360), the D.10 dropdown IIFE (152),
  filter-pill wiring (855), Customize wiring (889), `[data-sheet]` wiring (904) —
  **unchanged**.
- Widget orchestration calls (760–846) — **unchanged** (widgets migrate
  independently; they should also read from `appDataStore`, see §7).
- `mount` / `unmount` / `refresh` / `getContent`-equivalent contract + canvas-slot
  registration + I.2 `onChange` re-register listener — **unchanged**.

### 5.3 Refresh wiring

- Register a subscriber in `appDataStore.subscribe(fn)` (store line 115) that calls
  `globalRefreshDashboardView()` (or `globalMountDashboardView`) when the store's
  dashboard-relevant collections change (user adds a trip, edits gear, etc.). This
  replaces the per-mount `UserStatsRepository.refresh()` calls.
- `globalRefreshDashboardView(data)` keeps its `data.stats` override path (1012)
  for callers that pass explicit data, but the primary trigger becomes the store
  `subscribe` notify.
- No per-mount re-fetch — the store resolves everything once at boot.

### 5.4 What NOT to do

- Do NOT edit `public/` — it is a build artifact (AGENTS.md CRITICAL). Edit
  `src/views/DashboardView.mjs` / `src/views/DashboardView.html`; run
  `npm run build` to regenerate.
- Do NOT move dashboard CSS out of `DashboardView.html` into an external sheet or
  into `public/` — FOUC + build-pipeline constraint (AGENTS.md §1, Phase 102).
- Do NOT add `import` / `export` statements — GAS include-pipeline gotcha. Access
  the store via `window.appDataStore`.
- Do NOT synthesize data — the store carries the real stats / trips / gear /
  weather from repositories; never fabricate counts, distances, or levels.
- Do NOT regress the 48×48px status badges or the `.custom-tooltip` structural fix
  (Phase 103) — those live in `Onboarding/DashboardController.html` + `Styles.html`,
  but any dashboard-emitted badge/tooltip must follow them, and CI
  (`scripts/audit-dashboard-ux.mjs`) will fail otherwise.
- Do NOT wrap dashboard canvas widgets in `.rail-sheet` — that chrome is for the
  inspector panels only.

## 6. Acceptance for the migration

- [ ] `globalGetDashboardHeroStats()` reads from `window.appDataStore.getStats()`;
      no `UserStatsRepository.get()` call in the view.
- [ ] Active-trip / draft detection uses `appDataStore.getActiveTrip()` /
      `getDraft()` (no direct `localStorage['mock_scenario']` /
      `td_shell_designer_draft` reads in the view).
- [ ] `preloadAppData()` in `appDataStore` warms stats + trips + gear + weather +
      achievements + draft once at boot (favourites already warmed).
- [ ] `globalRefreshDashboardView()` + the `onChange` listener call
      `appDataStore.refresh()` (no direct `UserStatsRepository.refresh()` /
      `AchievementRepository.refresh()`).
- [ ] Store `subscribe()` drives dashboard re-render on data change; no per-mount
      re-fetch.
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), hero gradient +
      chips + 3 time-of-day palettes intact, scenario states (welcome / new-user /
      active-trip / has-history) behave identically, 48px status badges + tooltip
      structural fix untouched, a11y (h1, aria-labels, group, menu pattern, ≥44px
      targets) intact.
- [ ] Rendered markup byte-for-byte equivalent for the same input data; `props`
      test overrides still work.
- [ ] `DashboardView.tests.js` + `src/views/widgets/*.tests.js` pass; add a
      store-backed test asserting the view renders from `appDataStore` (e.g.
      `appDataStore.getStats()` feeds the hero `total-km` bind).
- [ ] `npm run build` regenerates `public/`; grep confirms the edit marker landed.

## 7. Cross-references

- Repositories: `src/repositories/UserStatsRepository.mjs`,
  `src/repositories/TripLogsRepository.mjs`, `src/repositories/GearRepository.mjs`,
  `src/repositories/AchievementRepository.mjs`,
  `src/repositories/FavoritePlacesRepository.mjs`.
- Store: `src/stores/appDataStore.mjs` (`preloadAppData()` 57, `getFavourites()`
  97, `subscribe()` 115, `refresh()` 120; add `getStats` / `getActiveTrip` /
  `getDraft` / `getTrips` / `getGearLibrary` / `getWeather` / `getAchievements`).
- Preference store: `src/userPreferencesStore.js` (locale owner candidate).
- Status-badge logic: `Onboarding/DashboardController.html`
  (`globalUpdateStatusBadges`, Phase 103 — 48px badges + data badge).
- Tooltip CSS: `Styles.html:190` + Phase 103 structural fix.
- Sibling views: `src/views/TripDesignerView.mjs` (P3.1, unregisters `canvas`),
  `src/views/ActiveTripView.mjs` (P4.1, unregisters `canvas`).
- Widgets (migrate in lockstep): `src/views/widgets/QuickActionWidget.mjs`,
  `TodayWeatherWidget.mjs`, `LastAdventureWidget.mjs`, `InspirationWidget.mjs`,
  `LifetimeStatsWidget.mjs`, `TripHistoryWidget.mjs`, `SponsorWidget.mjs`,
  `TripPrepWidget.mjs`, `TripQuickWidget.mjs`.
- Panel migration companions (shared store pattern): `src/panels/*.migration.md`
  (`FavouritesPanel.migration.md`, `GearClosetPanel.migration.md`, etc.).
- Mockup reference: `proposal/dashboard_mockup.html` (the visual source of truth —
  tokens lines 13–27, hero 82–166, chips 176–185, scenario states 487–504,
  `.rail-sheet` 640–675, demo controller 2070–2259).
