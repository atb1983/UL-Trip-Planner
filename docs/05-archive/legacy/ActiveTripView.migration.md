# ActiveTripView — Migration Companion (current → data-driven design)

> **Archived 2026-10-01**, moved here from `src/views/ActiveTripView.migration.md`. A migration note
> has exactly one reader — the person doing the migration — and that reader is gone: this file named
> 10 repo paths and **5 of them no longer exist**, which is how a finished migration becomes a
> document that quietly misleads. The rules it established that are still live live in
> `AGENTS.md` and in the source it describes. Nothing referenced this file.

> `src/views/ActiveTripView.mjs` + `src/views/ActiveTripView.html` as they exist
> today and how an AI agent should migrate the **Active Trip VIEW** to the shared
> preload-store model (`window.appDataStore` from `src/stores/appDataStore.mjs`)
> so it reads real, warmed data instead of re-reading repositories / localStorage /
> services at mount and instead of defaulting to `mock` fallbacks.

## 1. What the view is

`ActiveTripView` is the **deployed active-trip workspace** — the shell view that
mounts when `globalShellMode` flips to `'deployed'` (fired by TripDesignerView's
CREATE TRIP handler). It is a **full canvas view**, not an inspector adapter.

- Mounts into the shell **canvas** slot (`#shell-canvas`). It does NOT register via
  `globalShellRegistry` for its own slot — instead it renders directly into the
  canvas and explicitly **unregisters / clears the dashboard's canvas** first
  (`globalClearShellHeader()` + `globalShellMode.set('deployed')` in
  `globalMountActiveTripView`, `ActiveTripView.mjs:2172`).
- Renders a **Mission Overview** composed of three regions:
  - **Left rail / canvas tabs** — `AT_RAIL_TABS_TEMPLATE` (`ActiveTripView.mjs:341`):
    Overview · Journal · Gear · Map · Ready. These are horizontal pill tabs
    inside the canvas (a deviation from the mockup's vertical `.rail` icons — see §4).
  - **Middle briefing workspace** — `AT_BRIEFING_TEMPLATE` (`:231`): a 2-column
    grid of **6 expandable briefing cards** (`#at-briefing-grid`). Persisted expand
    state via `localStorage['td_active_trip_briefing_expanded']`
    (`atReadBriefingState` `:530`, `atWriteBriefingState` `:542`). Default:
    Weather + Lunar expanded, others collapsed.
  - **Right inspector** — `AT_JOURNAL_SIDEBAR_TEMPLATE` (`:243`) mounted into
    `#shell-inspector` via `globalRightInspector.setContent/open()`
    (`globalActiveTripOnModeChange` `:2060`). This is the **persistent journal
    sidebar** (Quick Add Note + Latest Note). It MUST also carry the Gear + Journal
    inspector panels (per the project constraints — see §3/§4).
- **No fixed linear steps.** Users can edit gear, write journal, or check the ready
  list at any time via the rail tabs / inspector (matches the active-trip flow model
  in project memory).
- A `AT_STICKY_CTA_TEMPLATE` (`:278`) toolbar (Mark Complete / Open Journal /
  Share) and `AT_OVERVIEW_TEMPLATE` (`:290`) mission-hero both render inside the
  canvas content wrapper.

### 1.1 The 6 briefing cards (hydrated from the draft)

| Card (data-card-id) | Template | Hydrator | Live-source seam | Mock/heuristic fallback |
| --- | --- | --- | --- | --- |
| Weather (`weather`) | `AT_CARD_WEATHER` `:69` | `atHydrateWeatherCard` `:829` | `window.__tdWeatherService.getWeatherData()` `:834` | deterministic temp/wind/rain from `intensity` `:864` |
| Lunar (`lunar`) | `AT_CARD_LUNAR` `:105` | `atHydrateLunarCard` `:940` | `window.EnvironmentUtils.calculateMoonPhase()` `:917` | hand-rolled synodic approximation `:930` |
| Advisory (`advisory`) | `AT_CARD_ADVISORY` `:132` | `atHydrateAdvisoryCard` `:1645` | `window.LogisticsEvaluator.prepare()` `:1587` | intensity/month/crew heuristics `:1618` |
| Sky (`sky`) | `AT_CARD_SKY` `:154` | `atHydrateSkyCard` `:1066` | (none) | `AT_SUN_TIMES` month table `:672` |
| Trends (`trends`) | `AT_CARD_TRENDS` `:178` | `atHydrateTrendsCard` `:1674` | `window.ClimateTrendsRepository.get()` `:1695` | 8-point stub synthesis `:1708` |
| Pitches (`pitches`) | `AT_CARD_PITCHES` `:209` | `atHydratePitchesCard` `:1825` | `window.CURATED_LOCATIONS` (bootstrapped) `:1746` | ranked pool by elevation/distance `:1769` |

### 1.2 Pitch-pool bootstrap

`atBootstrapPitchPool()` (`:1746`) seeds `window.CURATED_LOCATIONS` with 6
camp-sites (name/lat/lon/elevationFt/shelter/icon) **once** at `atInit()`
(`:2155`) if the array is absent. `atDerivePitches()` (`:1769`) ranks them by
combined elevation-match (60%) + distance-from-origin (40%) and returns up to 3.
This is the only "bootstrap" the view performs today; under the data-driven design
it should be replaced by a store-backed curated-locations accessor (see §5).

## 2. Current data source (the part that changes)

Data is read from **many sources at mount time**, with heavy `mock` / deterministic
fallback. Every consumer funnels through `atReadTripDraft()`
(`ActiveTripView.mjs:657`) which reads the trip-designer draft from
`localStorage['td_shell_designer_draft']` (`AT_DRAFT_KEY`, `:35`).

Direct reads that the migration must replace:

1. **Gear (packing panel)** — `atReadGearItems()` (`:1343`) calls
   `window.GearRepository.getAll()` directly. The `async` repository is read
   **synchronously** (`var all = repo.getAll(); if (Array.isArray(all)) …`) —
   same race flagged in `GearClosetPanel.migration.md` §2 (resolves to a Promise
   → empty gear list).
2. **Weather (live forecast)** — `atHydrateWeatherCard` (`:834`) and
   `atRenderWeatherSparkline` (`:742`) call
   `window.__tdWeatherService.getWeatherData(origin, false, forecastSource)`. If that
   service is absent (test sandbox / pre-load race), they drop to heuristics.
3. **Trip draft / state** — `localStorage['td_shell_designer_draft']`
   (`:657`), `localStorage['td_active_trip_briefing_expanded']` (`:530`),
   `localStorage['td_active_trip_rail_tab']` (`:1133`),
   `localStorage['td_active_trip_journal']` (`:1324` / `AT_JOURNAL_KEY` `:37`),
   `localStorage['td_at_ready_checks']` (`:1514`), mood keys, mission-lock keys.
4. **Service seams (live, conditional)** — `window.EnvironmentUtils`
   (lunar, `:917`), `window.LogisticsEvaluator` (advisory, `:1587`),
   `window.ClimateTrendsRepository` (trends, `:1695`),
   `window.CURATED_LOCATIONS` (pitches, `:1746`).

### 2.1 The `mock` fallbacks (CRITICAL — flag for migration)

The view **defaults the rendered weather to plausible-but-fake values** whenever
`draft.forecastSource === 'mock'` OR when the live service is absent. Lines where
`mock` / heuristic synthesis stands in for live data:

- `atRenderWeatherSparkline` `:724-739` — `var forecast = draft.forecastSource || 'live'; var isLive = forecast !== 'mock';` then **synthesizes** 4-day
  high/low arrays that differ by `isLive` (`+3/+5/+1/-2` vs `+1/+2/+3/0`).
  When the `window.__tdWeatherService` call fails/throws (`:759`), it silently
  **falls through to the fake trend**.
- `atHydrateWeatherCard` `:864-888` — when no live data, derives
  `wind = (forecast === 'mock') ? 18 : 32;` `:871` and
  `rain = (forecast === 'mock') ? 10 : 30;` `:872`, plus `uv` from
  `AT_UV_BY_MONTH` `:678`, `sun` from `AT_SUN_TIMES` `:672`. These are
  **deterministic heuristics, NOT observations**.
- `atHydrateOverview` `:1112-1128` — same `mock ? 18 : 32` wind / `mock ? 10 : 30`
  rain split, and the Forecast metric is labeled `📡 Live` vs `🧪 Mock`
  (`:1128`).
- `atHydrateHeaderFromDraft` `:2110-2111` — strip forecast chip reads
  `live`/`mock`/`—`.
- `atDeriveAdvisories` `:1618` — intensity/month/crew heuristics produce a
  3-bullet advisory list that **looks authoritative but is synthetic**
  (e.g. "High winds likely at summit", "Bear canister required").
- `atHydrateTrendsCard` `:1708` — when `ClimateTrendsRepository` is unwired,
  returns a **padded 8-point stub** (`deltaC: 1.7` for every year) so the
  bar chart fills with fake-but-flat data.
- `atDerivePitches` `:1769` — ranks **seeded fake campsites**
  (`atBootstrapPitchPool` `:1746`), not real geography.

**Gap alert:** the mockup's intent (`proposal/active_trip_workspace_mockup.html`)
is **real data** — the `.trip-weather`, `.ov-metric-value`, `.advice-item`,
`.at-trend-bars` blocks are designed around live observations. The `.mjs` currently
**defaults to fake/heuristic data** and treats `live` as the opt-in. The migration
(§5) must **invert this**: LIVE is the default; `mock` becomes an explicit
test/sandbox toggle only.

## 3. Mount contract (keep as-is)

Exposed on `window` at `ActiveTripView.mjs:2245` (R5 bi-directional binding +
`atInit()` `:2315`):

```
window.globalMountActiveTripView(canvasEl, props)   // :2172 — clears dashboard header, sets mode 'deployed'
window.globalActiveTripOnModeChange(mode)           // :1991 — the canvas renderer (mode 'deployed')
window.atHydrateHeaderFromDraft(canvas)            // :2073
window.atInit()                                    // :2155
// + the full family of at* helpers (atToggleBriefingCard, atHydrateBriefingCards,
//   atHydrateWeatherCard/LunarCard/SkyCard/AdvisoryCard/TrendsCard/PitchesCard,
//   atReadTripDraft, atComputeLunarPhase, atRenderSunArcSVG, atHydratePackingPanel,
//   atWire* handlers, atRenderLatestNote, atWireStickyCtaBar, …)
```

- **CSS placement:** all view styles live in `ActiveTripView.html` (NOT inlined,
  NOT external). **Keep them there** — per the dashboard css-location constraint,
  view CSS stays in the view HTML to avoid FOUC. Do not move to `public/` or a
  shared sheet.
- **Canvas-slot registration:** the view renders into `#shell-canvas` by
  overwriting `canvas.innerHTML = AT_CANVAS_TEMPLATE` (`globalActiveTripOnModeChange`
  `:2017`). It clears the dashboard hero first (`globalClearShellHeader()`
  `:2179`). At non-`deployed` modes it empties the canvas + closes the inspector
  (`:2008-2013`).
- **Inspector-always-open rule (project constraint — DO NOT break):** the right
  inspector MUST always have a panel open, default **Briefing**. `globalActiveTripOnModeChange`
  opens `AT_JOURNAL_SIDEBAR_TEMPLATE` in `#shell-inspector` (`:2060`). The Gear
  and Journal panels are **right-side inspector panels** and MUST NOT overwrite the
  middle briefing workspace (project constraint `active_trip_workspace.panel_layout`).
- **Mode-change subscription:** `atInit()` registers `globalShellMode.onChange(globalActiveTripOnModeChange)`
  (`:2162`) and re-fires it with the current mode (`:2166`). Keep identical.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockup is `proposal/active_trip_workspace_mockup.html`. **Gap alerts** below
flag where the `.mjs` hardcodes raw values or lacks the mockup's states.

### 4.1 Design tokens (mockup `:root`, lines 16–34)

The mockup defines tokens; the `.mjs` must consume them, not literals:
- `--border`, `--border-strong`, `--glass`, `--glass-strong`
- `--text-primary` (`#f8fafc`), `--text-secondary`, `--text-tertiary`
- `--accent` (`#06b6d4`), `--accent-blue` (`#3b82f6`), `--accent-purple`
  (`#a78bfa`), `--success` (`#10b981`), `--warning`-ish (`--accent`/amber)
- `--radius`, `--radius-lg`, `--radius-xl`; `--shadow-card`, `--shadow-hover`

**Gap alert (raw rgba/hex in .mjs):** the SVGs and inline styles hardcode
`#06b6d4` / `#64748b` / `#fbbf24` / `#f59e0b` / `#f97316` / `#ef4444` and
`rgba(6,182,212,…)`, `rgba(251,191,36,…)`, `rgba(255,255,255,0.03)` etc.:
`ActiveTripView.mjs:797, 815, 816, 820, 821, 1036–1050, 1310, 1314`. The
journal-entry inline style (`:1310`) and several empty-state `<p>` styles
(`:390, 424, 444, 508`) also inline `color:var(--text-tertiary,#64748b)`.
Prefer the tokens; the `#64748b` fallback is acceptable only because the mockup
itself uses that literal as a fallback (`:1314`).

### 4.2 Layout grid (mockup `:62` / `.trip-header` `:80` / `.canvas` `:215` / `.briefing-grid` `:227`)

- Mockup shell grid: `"topbar topbar" / "rail canvas inspector"` — a **vertical
  left `.rail`** of 40×40 icon buttons (`--radius:10px`, hover/active states
  `:196-202`) + middle `.canvas` (padding `14px`) + right `.inspector`
  (`grid-area: inspector; padding:14px 14px 14px 6px; display:flex;
  flex-direction:column; gap:12px;` `:309`).
- **Gap alert (rail vs tabs):** the `.mjs` renders the rail as **horizontal pill
  tabs inside the canvas** (`AT_RAIL_TABS_TEMPLATE` `:341`, `.at-rail-tab`),
  NOT the mockup's vertical `.rail-icon` column. This is an existing deviation —
  preserve it (the task says preserve the real app, not re-skin to the mockup's
  exact rail shape) but keep the **inspector-always-open + middle-workspace-not-
  overwritten** rules absolute.
- `.briefing-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; }`
  (mockup `:227`) — the `.mjs` `.at-briefing-grid` must keep the 2-col / 12px-
  gap grid. `.card` (mockup `:229-243`): `background:rgba(15,23,42,0.4);
  border:1px solid rgba(255,255,255,0.08); border-radius:var(--radius-lg);
  padding:16px;` + `.card:hover { transform:translateY(-2px); border-color:
  rgba(6,182,212,0.25); box-shadow:var(--shadow-hover); }` (`:241`).
- **Gap alert (hover/active missing in .mjs):** `.at-card` has **no `:hover`
  lift** and **no `:focus-visible` ring**; only `.expanded:hover` is neutralized
  (`:243`). Add the `translateY(-2px)` + accent border + `:focus-visible` ring
  (mirror `.gear .cb:focus-visible` `:346` → `outline:2px solid var(--accent);
  outline-offset:2px;`).

### 4.3 Briefing card states (mockup `.card` `:241-243` / `.card.expanded` `:243`)

- Collapsed `.card` vs `.card.expanded` (border-bottom on `h3`, `:248`).
- `aria-expanded` toggling + delegated click/keydown already implemented
  (`atWireBriefingCardHandlers` `:613`, `:626`). Keep identical.

### 4.4 Inspector panels + `.rail-sheet` / `.sheet-condensed` / `.sheet-full-only`

**Gap alert:** the mockup's inspector uses a `.rail-sheet` wrapper with
`.rail-sheet-close` (`:161-168`), a fullscreen toggle (`.rail-sheet-full`),
and the condensed/fullscreen switch
(`.sheet-full-only{display:none}`,
`.rail-sheet.fullscreen .sheet-condensed{display:none}`,
`.rail-sheet.fullscreen .sheet-full-only{display:block}` — see
`FavouritesPanel.migration.md` §4.3 / `GearClosetPanel.migration.md` §4.3).
The `.mjs` mounts `AT_JOURNAL_SIDEBAR_TEMPLATE` directly into `#shell-inspector`
**without** a `.rail-sheet` wrapper, so the Gear / Journal inspector panels
(designed with `.sheet-condensed`/`.sheet-full-only`) cannot switch to their
full-only view. Per the dashboard constraint `dashboard_mockup.gear_optimizer_
table_scope`, the **Gear Optimizer full-only table must stay inside the fullscreen
sheet** — the migration must wrap the inspector content in `.rail-sheet` and
preserve the switching.

### 4.5 Visual states — banners, gear checklist, journal, map

- **Banners:** `globalRenderScenarioBanners(canvas, '.at-trip-card', 'deployed')`
  (`:2019`) renders scenario banners on the trip card. Keep.
- **Gear checklist (`:407` `AT_PACKING_TEMPLATE`):** items grouped by category
  with `role="checkbox"` `.at-gear-cb` (`:1400`). Mockup `.gear .cb:focus-
  visible` `:346` and `.gear.checked .cb` `:344` use `--success`. Keep the
  focus-visible rule.
- **Journal:** canvas-side `AT_JOURNAL_CONTENT_TEMPLATE` (`:362`) + inspector
  sidebar `AT_JOURNAL_SIDEBAR_TEMPLATE` (`:243`). Mood radiogroups
  (`role="radio"`, `aria-checked`) already present — keep.
- **Map:** `AT_MAP_CONTENT_TEMPLATE` (`:433`) placeholder; "Open in Full Map View"
  mounts `map` panel via `globalRightInspector.mountPanel('map')` (`:1450`). Keep.
- **Ready checklist (`:453`):** 6 checks + locked deploy button
  (`atRefreshReadyProgress` `:1464`). Keep progress `0/6` → unlock logic.

### 4.6 Accessibility (AGENTS.md §3/§6)

- **Inspector always open** (project constraint) — default Briefing; never blank.
  Keep `globalActiveTripOnModeChange` opening the inspector (`:2060`).
- **44×44px targets:** mockup `.rail-icon` is 40×40 (`:196` — **Gap alert:**
  that is below the 44px minimum; widen/pad per WCAG 2.5.5). The `.at-rail-tab`
  pills and CTA buttons must meet 44px. The inspector close/fullscreen buttons
  (to be added per §4.4) must be ≥44px.
- **Focus management:** focus moves into inspector on open (the Journal CTA already
  focuses `#at-journal-input` `:1968`); ensure it returns to trigger on close.
- **Reduced motion:** respect `@media (prefers-reduced-motion: reduce)`. The
  sparkline/sun-arc animations + `ov-score-pulse`/`pulse` keyframes (mockup
  `:368, :1179`) must be disabled under reduced-motion. The `.mjs` SVGs are
  static (fine) but any CSS transform on `.at-card:hover` (§4.2) must be wrapped.
- **Semantics:** `role="region"` + `aria-labelledby` on each `.at-card`
  (`:70` etc.) — keep. `aria-live` for async journal updates — the `.mjs`
  updates `#at-latest-note-body` directly (`:1880`); consider adding
  `aria-live="polite"` to the latest-note container.

## 5. Migration to the data-driven design

Goal: consume the warmed `window.appDataStore` instead of reading
`GearRepository` / `localStorage` / services at mount and instead of defaulting to
`mock`.

### 5.1 Replace the direct reads

- **Gear (packing panel):** delete `atReadGearItems()`'s `window.GearRepository.getAll()`
  call (`:1343-1353`). New `atReadGearItems()` returns
  `window.appDataStore.getGearLibrary()` (synchronous — the store resolves the
  `async` `GearRepository.getAll()` once during `preloadAppData()` and caches the
  array). Same defensive shape (array; `[]` on miss). Share the accessor with
  `GearClosetPanel` (`getGearLibrary()` / `getGearCloset()`).
- **Trip draft / trips:** replace `atReadTripDraft()`'s `localStorage[AT_DRAFT_KEY]`
  read (`:657`) with `window.appDataStore.getActiveTripDraft()` (or
  `getTrips()` + active selection). The store preloads the designer draft once at
  boot. Keep `AT_DRAFT_KEY` as the **fallback only** (defensive try/catch).
- **Weather:** `atHydrateWeatherCard` (`:834`) + `atRenderWeatherSparkline`
  (`:742`) read `window.appDataStore.getForecast(origin)` instead of
  `window.__tdWeatherService.getWeatherData(...)`. The store calls
  `WeatherService`/`__tdWeatherService` once at boot. Drop the per-mount service
  probing.
- **Lunar / Advisory / Trends / Pitches:** read from `appDataStore` accessors
  (`getLunarPhase(startDate)`, `getAdvisories(draft)`, `getClimateTrends(ctx)`,
  `getCuratedLocations()`) instead of probing `window.EnvironmentUtils` /
  `LogisticsEvaluator` / `ClimateTrendsRepository` / `window.CURATED_LOCATIONS`
  at mount. The store owns those service seams + bootstrap.

### 5.2 Invert the LIVE/MOCK default (the key behavioral change)

- **LIVE is the default.** In `atHydrateWeatherCard` (`:864`),
  `atRenderWeatherSparkline` (`:724`), `atHydrateOverview` (`:1112`), and
  `atHydrateHeaderFromDraft` (`:2110`), stop deriving `wind/rain` from
  `(forecast === 'mock') ? 18 : 32`. Instead: when `getForecast()` returns no
  data, render an explicit **"Live forecast unavailable" empty state** (not silent
  fake numbers).
- **`mock` becomes an explicit test/sandbox toggle only.** e.g.
  `appDataStore.isSandbox()` / `draft.forecastSource === 'mock'` is honored **only**
  when the user explicitly opted into sandbox mode. Remove `mock` from the default
  code path. The Forecast metric chip (`:1128`) should read `📡 Live` by default
  and `🧪 Sandbox` only when toggled.
- **Trends stub (`:1708`) and advisory heuristics (`:1618`) and pitches pool
  (`:1746`):** these become sandbox-only. In live mode the store supplies real
  `ClimateTrendsRepository` results / `LogisticsEvaluator` advisories / real
  curated locations; when the store has none, show an honest empty state, never a
  padded/synthetic fill.

### 5.3 Keep everything else IDENTICAL

- All **template constants** (`AT_*_TEMPLATE`, `AT_CANVAS_TEMPLATE` `:514`)
  — unchanged.
- **Markup builders** + event wiring (`atWireBriefingCardHandlers` `:613`,
  `atWireRailTabs` `:1189`, `atWireMoodButtons` `:1212`, `atWireJournalEntryForm`
  `:1273`, `atWirePackingPanel` `:1407`, `atWireMapPanel` `:1445`,
  `atWireReadyChecklist` `:1487`, `atWireJournalSidebar` `:1895`,
  `atWireStickyCtaBar` `:1919`) — unchanged.
- **`globalMountActiveTripView` / `globalActiveTripOnModeChange`** canvas-slot
  registration + dashboard-clear + inspector-open (`:2060`) — unchanged.
- **Inspector-always-open + Gear/Journal-layout rules** (§3) — unchanged.
- **Mode-change subscription** (`atInit` `:2162`) — unchanged.
- Per-card **`data-bind` hydrate functions** keep their signatures; only the source
  of the values they write changes (§5.1–5.2).

### 5.4 Refresh wiring via store subscribe

- When the store's gear/forecast/trip-draft change (user imports gear, forecast
  refreshes, draft updates), `appDataStore.subscribe()` should call
  `atHydratePackingPanel` / `atHydrateWeatherCard` / `atHydrateBriefingCards` if
  the view is the active `'deployed'` canvas. No per-mount re-fetch.

### 5.5 What NOT to do

- Do NOT move the view CSS out of `ActiveTripView.html` (FOUC constraint). Do
  convert raw rgba/hex literals (§4.1) to design tokens where the mockup defines
  one — that is a UI/UX fix, not an external-sheet move.
- Do NOT add `import` / `export` statements — GAS include-pipeline gotcha (the file
  is inlined, not bundled). Access the store via `window.appDataStore`.
- Do NOT synthesize data in live mode (the §2.1 heuristic fallbacks become
  sandbox-only / empty-state). Never fabricate wind/rain/temps/advisories/trends.
- Do NOT edit `public/` — it is a build artifact. Edit `ActiveTripView.mjs` /
  `ActiveTripView.html`; verify with `npm run build` + grep.
- Do NOT break the inspector-always-open rule or let Gear/Journal panels overwrite
  the middle briefing workspace.

## 6. Active Trip parity additions

The deployed hero now owns only the three mandatory phases. Gear and Journal are cross-phase tools exposed by `sc-gear` and `sc-journal`; their panels continue to be mounted by the existing side-inspector owners. The Gear Pack surface also owns `td_gear_used_state`, which records used/unused state only for packed items once the trip is live. ActiveTripView consumes that state for the Wrap dead-weight audit and persists a completed snapshot under `td_active_trip_dead_weight_audit` after the normal active-trip teardown.

The Journal finish reminder is an inline, skippable hero nudge. It must not be converted into a completion gate or a second Journal store. Tool routing passes `{ tool: true }` so opening Gear or Journal never changes the current phase or applies the old six-node layout.

## 7. Acceptance for the migration

- [ ] Gear reads from `window.appDataStore.getGearLibrary()` — no
      `window.GearRepository.getAll()` call in the view; synchronous (no Promise
      race).
- [ ] Trip draft reads from `window.appDataStore.getActiveTripDraft()` (localStorage
      is fallback only).
- [ ] Weather reads from `window.appDataStore.getForecast(origin)`; no per-mount
      `window.__tdWeatherService` probe.
- [ ] LIVE is the default; `mock` is honored only when an explicit sandbox toggle
      is set. No silent fake `wind/rain/temp`/`advisory`/`trend` fills in live mode
      (honest empty states instead).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba/hex where a token
      exists), `.at-card:hover` lift + `:focus-visible` ring present, inspector
      wrapped in `.rail-sheet` with working `.sheet-condensed`/`.sheet-full-only`
      switch, Gear-Optimizer full-only table stays inside the fullscreen sheet.
- [ ] **Inspector-always-open rule preserved** (default Briefing, never blank) and
      **middle briefing workspace NOT overwritten** by Gear/Journal panels.
- [ ] Rendered markup byte-for-byte equivalent for the same input data (data source
      swap is invisible).
- [ ] Mount/unmount/refresh, canvas-slot registration, dashboard-clear, mode-change
      subscription, and all event wiring unchanged and still working.
- [ ] `npm run build` regenerates `public/` from source; grep confirms the change
      landed; `ActiveTripView.tests.js` passes (add store-backed tests asserting the
      view hydrates from `appDataStore` in live mode, and that `mock` is sandbox-only).

## 8. Cross-references

- Repositories: `src/repositories/GearRepository.mjs` (`getAll()` async),
  `src/repositories/ClimateTrendsRepository.mjs` (deterministic synthesis today).
- Services (seams today probed on `window`): `WeatherService` /
  `window.__tdWeatherService.getWeatherData()`, `EnvironmentUtils.calculateMoonPhase()`,
  `LogisticsEvaluator.prepare()`, `window.CURATED_LOCATIONS`.
- Store: `src/stores/appDataStore.mjs` (`preloadAppData()` fetches gear/forecast/
  trips once; accessors to add: `getGearLibrary()`, `getActiveTripDraft()`,
  `getForecast(origin)`, `getLunarPhase(startDate)`, `getAdvisories(draft)`,
  `getClimateTrends(ctx)`, `getCuratedLocations()`, `isSandbox()`).
- Sibling views: `src/views/DashboardView.mjs` (+ `DashboardView.html`,
  `globalClearShellHeader`), `src/views/TripDesignerView.mjs` (draft author /
  `AT_DRAFT_KEY` pinning, `globalShellMode` CREATE TRIP).
- Panel companions: `src/panels/GearClosetPanel.migration.md` (shared
  `getGearLibrary()` source), `src/panels/GearOptimizerPanel.migration.md`
  (full-only table scope), `FavouritesPanel.migration.md` (`.rail-sheet` /
  `.sheet-condensed`/`.sheet-full-only` switch reference).
- Mockup (visual source of truth): `proposal/active_trip_workspace_mockup.html`
  (layout grid `:62`/`:227`, briefing cards `:229`, inspector `.rail-sheet`
  `:161`, gear `.cb:focus-visible` `:346`, tokens `:16-34`, reduced-motion
  keyframes `:368/:1179`).
