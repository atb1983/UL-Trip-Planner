# TripDesignerView — Migration Companion (current → data-driven design)

> `src/views/TripDesignerView.mjs` (paired with `src/views/TripDesignerView.html`)
> as it exists today and how an AI agent should migrate it to the shared
> preload store `window.appDataStore` (`src/stores/appDataStore.mjs`) so it reads
> real, warmed data instead of re-fetching per mount / defaulting to synthetic
> mock data.

## 1. What the view is

`TripDesignerView` is a full **canvas-slot view** — the trip-designing workspace.
It mounts into the shell's `#shell-canvas` container (NOT the 420px inspector
drawer) when `globalShellMode` flips to `'designing'`. Per the registry's
single-owner contract, `DashboardView` owns the canvas by default; this view
does **not** call `globalShellRegistry.register('canvas')` directly — it is wired
through the `shellMode.onChange('designing')` listener (`:3194-3213`) which mounts
its content and clears the canvas on mode leave. The legacy "unregister the
dashboard then register" flow described in the file header (`:19-26`) is superseded
by the P2.10 mode-change wiring; the view is a secondary canvas owner reached via
mode change, not a registry race.

The view renders a **2-column layout** inside `.tripdesigner-view` (`:610`):
- **Header card** (`HEADER_TEMPLATE`, `:55`) — title, draft pill, live trip-preview
  sentence (`#trip-preview`, `aria-live="polite"`), status strip (`#td-strip`) with
  8 `.td-chip` completion indicators + progress bar (`#td-progress-bar`) + `X/6`
  counter, quick-presets (`#td-presets`), and the CREATE TRIP / Dashboard / ⋯
  actions.
- **Left column** (`.td-canvas-forms`) — 5 form sections: What (`#td-sec-what`,
  activity + custom intensity pack), Where (`#td-sec-where`, origin + optional
  destination), Who (`#td-sec-who`, crew avatars), When (`#td-sec-when`, start
  date + duration slider), Conditions (`#td-sec-cond`, forecast source radios
  live/mock).
- **Vertical rail** (`.td-rail`, `RAIL_STEPS_TEMPLATE` `:576`) — 5 `.td-rail-step`
  indicators (What/Where/Who/When/Cond) with active/completed/incomplete states;
  click/Enter jumps to the section.
- **Right column** (`.td-canvas-side`, sticky) — `MAP_PREVIEW_CANVAS_PLACEHOLDER`
  (`:486`) + `TRIP_SUMMARY_CANVAS_PLACEHOLDER` (`:516`) with the readiness ring
  (`.td-readiness` / `#td-readiness-ring` / `.td-ring`, conic-gradient).

### Completion / progress model
- **Required fields (6):** `origin`, `activity`, `crew`, `startDate`,
  `durationDays`, `forecastSource` (`REQUIRED_FIELDS`, `:656`). `destination` is
  optional. The status strip shows `0/6 … REQ'D · 1 OPTIONAL` (`:93`).
- `tdRequiredComplete(state)` (`:784`) counts filled required fields; `tdAllRequiredComplete`
  gates the CREATE TRIP button (`aria-disabled`, `:69`).
- The **readiness ring** (`tdRefreshReadinessRing`, `:2109`) drives a
  `conic-gradient` via `--ring-pct` / `--ring-color`: 0%→`#64748b`, 1–49%→`#f59e0b`,
  50–84%→`#3b82f6`, 85–99%→`#10b981`, 100%→`#10b981` + stronger glow. This matches
  the mockup token set (`:682`).

### `forecastSource: 'live' | 'mock'`
- The Conditions section (`CONDITIONS_TEMPLATE`, `:296`) renders two radio options:
  `data-forecast="live"` (OpenWeather) and `data-forecast="mock"` (synthetic
  simulator). Selecting one sets `state.forecastSource` and calls
  `tdSetWeatherService(source)` (`:1693`, `:1707`), which instantiates
  `window.__tdWeatherService` from `OpenWeatherMapProvider` / `MockWeatherProvider`.
- **`mock` is the problem default.** see §2 / §5.

### Designer draft state
- Form state lives on `window.__tripDesignerState` (`tdGetState`, `:747`), shape
  `{ origin, destination, activity, intensity, crew, startDate, durationDays,
  forecastSource, customActivityName, customIntensity, completeFields }`.
- Drafts persist to `localStorage[td_shell_designer_draft]` on CREATE TRIP
  (`:960`) and load back via `tdLoadMostRecentDraft` (`:3007`, `localStorage`
  read at `:3014`). The canonical key is pinned on `window.__tdDesignerDraftKey`
  (`:670`) so `ActiveTripView` can adopt it.
- Crew list reads `localStorage['crew_explorers_list']` (`tdRenderCrewMembers`,
  `:1394`) with a hardcoded fallback of two members (`alex`/`sam`) when absent.

## 2. Current data source (the part that changes)

The view reads data from **four different places at mount/runtime**, none of which
is the warmed store:

1. **`window.GearRepository.getMasterGearValues()`** (async) — used in
   `tdInspRefreshWeight` (`:2568-2570`) to overwrite the heuristic carry-weight
   with the real sum of the user's gear closet. Returns a Promise; the `.then`
   writes the real `kg` into the Est. Carry Weight card.
2. **`window.ClimateTrendsRepository.get({region, month})`** (sync) — used in
   `tdRefreshTrendsAndChips` (`:1791`, `:1853`) for the 8-Year Climate Trends box
   and the temp quick-chip. Read live on every completion refresh.
3. **`window.__tdWeatherService`** (set by `tdSetWeatherService`, `:1707`) — the
   weather provider instance driving the Forecast Glance. Source of truth for the
   instance; `ActiveTripView` reads it at mount.
4. **`localStorage`** — draft (`td_shell_designer_draft`, `:960`/`:3014`),
   crew (`crew_explorers_list`, `:1394`), saved presets (`TD_PRESETS_KEY`,
   `:3124`), and API keys (`td_api_keys` / `openweather_key`, `:2647`/`:2654`).

**Hardcoded defaults (no store):**
- `tdDefaultStartISO()` (`:905`) — next-Friday 06:00, hardcoded `2026-08-14` fallback.
- `PRESETS` (`:730`) — fixed form seeds; `dayhike` → `forecastSource:'mock'`,
  others → `'live'`.
- Crew fallback members (`:1403`) — hardcoded `alex`/`sam` avatars.

### Gap alert — `forecastSource: 'mock'` is the DEFAULT
- **Default state:** `tdGetState()` seeds `forecastSource: ''` (`:758`), so no
  source is selected — but the **`dayhike` preset defaults to `'mock'`** (`:731`),
  and the Forecast Glance falls back to `tdInspSetFakeForecast` (`:2436`,
  pseudo-random `tdPseudoHash`/`tdPseudoTime` values) whenever `forecastSource`
  is `'mock'` OR `'live'`-without-a-resolved RPC. So synthetic/placeholder numbers
  are the **default visible forecast**; real `getCurrentWeather` RPC only overlays
  when available (`:2235-2236`, `:2392`).
- The mockup's design target is **live weather** ("Real weather for your dates from
  OpenWeather", `CONDITIONS_TEMPLATE` `:310`). `mock` is explicitly framed as a
  "Test your kit against a synthetic scenario" sandbox (`:316`). **The migration
  must make `forecastSource: 'live'` the default and stop pre-seeding `'mock'` in
  presets / falling back to fake numbers.**

### State shape the view renders from
Everything renders from `window.__tripDesignerState` + the four live reads above.
`designerState`/`state` is the same singleton; no other cache exists in the view.

## 3. Mount contract (keep as-is)

Exposed on `window` (`:3164-3178`):
```
window.globalMountTripDesignerView(canvasEl, props)   // renders + wires the form
window.globalUnmountTripDesignerView(canvasEl)         // clears innerHTML, destroys Leaflet maps
window.globalApplyTripDesignerViewI18n = tdApplyI18n   // (note: actually window.globalApplyTripDesignerI18n, :3168)
window.__tripDesignerReady = true                      // boot flag
window.TripDesignerView = { resetDraft(canvasEl) }     // T.12 canvas-header Reset CTA
```
- **Mode-change subscription:** `window.globalShellMode.onChange` (`:3194`) —
  mount on `'designing'`, clear canvas + re-mount DashboardView on other modes.
  Keep identical.
- **Canvas-slot ownership:** reached via mode change, NOT a direct
  `globalShellRegistry.register('canvas')`. The header comment's unregister-first
  pattern (`:19-26`) is historical; do not reintroduce a registry race.
- **CSS placement:** all styling lives in `TripDesignerView.html` (kept there to
  avoid FOUC — per AGENTS.md dashboard.css_location constraint). The `.mjs` only
  sets inline `style` for runtime-driven values (progress width, ring color, slider
  fill). **Do NOT move CSS out of the `.html` file.**
- **Leaflet / i18n / inspector:** real Leaflet map init (`tdTryInitLeafletMap`,
  `:2601`) and the i18n walker (`tdApplyI18n`, `:769`) stay. The inspector drawer
  is intentionally not used here (canvas-side preview cards replace it, `:884-893`).

## 4. UI/UX specification (from the mockups — MUST be preserved)

Source: `proposal/trip_designer_mockup.html`. **Gap alert:** the `.mjs` hardcodes
raw rgba/hex in several places (e.g. `rgba(255,255,255,0.05)`, `#34d399`,
`#fbbf24`, `#f87171`, `#a78bfa`) and some inline-build strings (crew avatars
`:1431-1435`). The migration must align to the mockup's token system, not just
rewire data.

### 4.1 Design tokens (use these, not raw rgba/hex)
From `proposal/trip_designer_mockup.html` `:root` (`:11-32`):
- `--accent: #06b6d4`, `--accent-blue: #3b82f6`, `--accent-purple: #a78bfa`
- `--success: #10b981`, `--warning: #f59e0b`, `--critical` (red)
- `--radius: 12px`, `--radius-lg: 16px`, `--radius-xl: 20px`, `--radius-sm: 8px`
- `--border`, `--border-strong`, `--bg-dark`, `--bg-mid`
- `--text-primary`, `--text-secondary`, `--text-tertiary`
The view's hardcoded `#34d399`/`#fbbf24`/`#f87171` (intensity dots, `:223-225`)
map to `--success`/`--warning`/red; `#a78bfa` → `--accent-purple`.

### 4.2 Header card + strip
- `proposal/trip_designer_mockup.html:81-154` — `.designer-card` `border-radius:
  var(--radius-xl)`, padding `14px 22px`, gradient `::before` (`:95-104`).
- Status strip `.chip` (`:133-141`): `.chip.complete` → `rgba(16,185,129,0.08)`
  bg, `--success` border/text; `.chip.incomplete` → `--warning`. The `.mjs` emits
  `.td-chip.complete/.incomplete` (`:1959`) — keep the visual mapping.
- Progress bar `.progress .bar` (`:153`) uses `linear-gradient(90deg, var(--accent)
  0%, var(--accent-blue) 100%)` with glow. The `.mjs` sets `#td-progress-bar`
  width only (`:1987`); its gradient must come from CSS, not inline.

### 4.3 Readiness ring
- `proposal/trip_designer_mockup.html:677-693` — `.td-ring` conic-gradient via
  `--ring-pct` / `--ring-color`, inner cutout `::before`, drop-shadow glow,
  `.rv b` 18px `--text-primary`, `.td-lead` 14px `--success`. The `.mjs`
  (`tdRefreshReadinessRing`, `:2109`) already sets `--ring-pct`/`--ring-color`
  with the mockup's exact thresholds (gray/amber/blue/green) — **preserve byte-for-
  byte**. Gap alert: the `.mjs` sets `leadColor` via inline `style.color`
  (`'var(--td-success)'` etc.) — these `--td-*` custom props must exist in
  `TripDesignerView.html` (or migrate to `--success`/`--warning`/`--text-tertiary`).

### 4.4 Rail steps
- `proposal/trip_designer_mockup.html:336-373` — `.rail-step` 36px circle,
  `.rail-step.active` (--accent glow + left accent), `.rail-step.completed`
  (--success), `.rail-step.incomplete` (--warning), `.rail-path.completed` gradient.
  `.rail-step:hover` background `rgba(255,255,255,0.05)` (`:342`). The `.mjs`
  `tdRefreshRailSteps` (`:1128`) flips `.active/.completed/.incomplete` + sets
  `aria-current="step"` on the first incomplete — keep. **Gap alert:** the `.mjs`
  `RAIL_STEPS_TEMPLATE` (`:576`) has no `:hover`/`:focus-visible` styling in markup;
  ensure the `.rail-step` hover (mockup `:342`) is present in `TripDesignerView.html`.

### 4.5 Conditions (live / mock) selector
- `proposal/trip_designer_mockup.html:411-422` — `.radio-grid` 2-col, `.radio-opt`
  `border-radius:10px`, hover `border-color: rgba(255,255,255,0.15)` (`:417`),
  `.plugin-badge` (`:422`). The `.mjs` `CONDITIONS_TEMPLATE` (`:296`) matches.
  **Gap alert (design-target vs current):** the mockup presents **Live** as the
  primary, real option; the current code's `dayhike` preset + fake-forecast
  fallback make `mock`/synthetic the de-facto default. Migration must flip the
  default to `live` (see §5).

### 4.6 Forecast Glance cells + Map Preview
- `proposal/trip_designer_mockup.html:621-637` — `.forecast-glance` grid,
  `.forecast-cell .fc-v` 16px `--accent`. The `.mjs` `FORECAST_GLANCE_TEMPLATE`
  (`:400`) + `tdInspSetFakeForecast` (`:2436`) must keep the 6-cell layout
  (high/low/wind/rain/sunrise/sunset). **Gap alert:** when no real RPC resolves,
  the `.mjs` shows pseudo-random values — acceptable only as a transient
  placeholder, NOT the persistent default once `live` is the default source.

### 4.7 Accessibility (from AGENTS.md §3/§6)
- Skip link `.td-skip-link` (`:612`) present as first focusable — keep.
- Rail steps are `role="button" tabindex="0"` with `aria-label` (`:578-606`) —
  ensure `:focus-visible` ring (mockup `:646` `outline: 2px solid var(--accent)`).
- Activity grid + forecast radios are `role="radiogroup"`/`role="radio"` with
  `aria-checked` — keep; add `.radio-opt:focus-visible`/`hover` if missing.
- Status strip is `role="group"` with `aria-label` (`:82`); progress label is
  `role="status" aria-live="polite"` (`:93`). Keep.
- Target sizing: 44×44px min hit area — location action buttons (`:437` 44px),
  crew avatars (`:476` 48px), duration slider (`:512` 44px) already satisfy; the
  `td-more-btn` / preset chips must also meet it.

## 5. Migration to the data-driven design

Goal: consume the warmed `window.appDataStore` instead of reading
`GearRepository` / `ClimateTrendsRepository` / `localStorage` per mount, and make
**live data the default** instead of mock/synthetic.

### 5.1 Replace the direct reads with store accessors
- **Gear weight:** replace `window.GearRepository.getMasterGearValues()` (`:2568`)
  with `window.appDataStore.getGearLibrary()` (synchronous, warmed once at boot).
  The store resolves the `async` repository during `preloadAppData()`; the view
  never sees a Promise. Same defensive shape (array; sum `weight`).
- **Climate trends:** replace `window.ClimateTrendsRepository.get(...)` (`:1791`,
  `:1853`) with `window.appDataStore.getClimateTrends(region, month)` (or
  `getTrends()` returning the full map). The store populates it at boot.
- **Trips / drafts:** draft load/save (`tdLoadMostRecentDraft` `:3014`,
  CREATE TRIP `:960`) should read/write through `window.appDataStore.getTrips()` /
  `appDataStore.saveTripDraft(draft)` — the store mirrors the canonical
  `TripLogsRepository` (saved trips + drafts). Keep the `localStorage` key pin
  (`__tdDesignerDraftKey`) for `ActiveTripView` cross-compat, but the view's own
  read/write goes through the store.
- **Crew:** replace `localStorage['crew_explorers_list']` (`:1394`) with
  `window.appDataStore.getCrew()` (warmed from the crew repository); the fallback
  `alex`/`sam` list becomes the store's default when empty.
- **Forecast:** the Forecast Glance still calls the live RPC
  (`tdFetchRealForecast`, `:2392`) — that is fine, but it must now be the
  **default path** when `state.forecastSource === 'live'`. The store can also
  expose `getForecast(origin, source)` as a preloaded cache; use it to populate
  the glance immediately without the pseudo-random fallback.

### 5.2 Make `forecastSource: 'live'` the DEFAULT
- `tdGetState()` seed (`:758`): keep `forecastSource: ''` is acceptable only if the
  UI prompts selection — but **stop pre-seeding `'mock'`**. Change the `dayhike`
  preset (`:731`) from `forecastSource: 'mock'` to `forecastSource: 'live'`.
- `tdWireConditions` (`:1680`) + `tdSetupAiModal` (`:1557`) + `tdApplyPreset`
  (`:2708`): ensure any auto-fill sets `'live'` unless the user explicitly picks
  Mock. Mock remains an **explicit scenario-sandbox toggle only** (`data-forecast="mock"`),
  never the default.
- `tdInspSetFakeForecast` (`:2436`) stays, but is now reached ONLY when the user
  selects Mock intentionally — not as the fallback for an unresolved live RPC.

### 5.3 Keep everything else identical
- Markup builders (`HEADER_TEMPLATE`, `WHERE_TEMPLATE`, `WHAT_TEMPLATE`,
  `WHO_TEMPLATE`, `WHEN_TEMPLATE`, `CONDITIONS_TEMPLATE`, `RAIL_STEPS_TEMPLATE`,
  `TRIPDESIGNER_TEMPLATE`, inspector/canvas placeholders) — **unchanged**.
- Event wiring (`tdWireHeader`/`Where`/`What`/`Who`/`When`/`Conditions`/`RailSteps`)
  — **unchanged**.
- `tdRefreshCompletion` / `tdRefreshReadinessRing` / `tdRefreshTripSummary` /
  `tdRefreshRailSteps` / `tdScheduleInspectorRefresh` — **unchanged**.
- `globalMountTripDesignerView` / `globalUnmountTripDesignerView` /
  `window.TripDesignerView.resetDraft` — **unchanged**.
- `globalShellMode.onChange('designing')` wiring (`:3194`) — **unchanged**.
- CSS stays in `TripDesignerView.html` — **unchanged** (no FOUC).
- Canvas-slot ownership via mode change — **unchanged**.

### 5.4 Refresh wiring
- When the store's gear / trips / crew / trends change, `appDataStore.subscribe()`
  should trigger `tdScheduleInspectorRefresh(canvasEl)` (or a targeted
  `tdInspRefreshWeight` / `tdRefreshTrendsAndChips`) if the view is currently
  mounted — no per-mount re-fetch.

### 5.5 What NOT to do
- Do NOT add `import` statements — GAS include-pipeline gotcha (file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT move CSS into an external sheet — keep it in `TripDesignerView.html`.
- Do NOT synthesize data — the store carries the real gear array, crew, trips, and
  trends; never fabricate weights/counts/forecasts.
- Do NOT default to `mock` — keep Mock only as the explicit sandbox toggle.
- Do NOT edit `public/` — source is the `.mjs` + `.html`; regenerate via
  `npm run build`.
- Do NOT change the markup/data-bind contract — tests assert on these selectors.

## 6. Acceptance for the migration

- [ ] `tdInspRefreshWeight` reads `window.appDataStore.getGearLibrary()` (no
      `GearRepository.getMasterGearValues()` in the view).
- [ ] `tdRefreshTrendsAndChips` reads `window.appDataStore.getClimateTrends(...)` /
      `getTrends()` (no `ClimateTrendsRepository.get` in the view).
- [ ] Draft load/save + crew list go through the store (`getTrips`/`saveTripDraft`/
      `getCrew`); `localStorage` only used for the cross-view key pin.
- [ ] `forecastSource: 'live'` is the effective default — `dayhike` preset no
      longer seeds `'mock'`; fake forecast only renders when Mock is explicitly
      selected.
- [ ] `preloadAppData()` in `appDataStore` warms gear library, trips/drafts,
      crew, climate trends, and forecast once at boot.
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba/hex where avoidable),
      readiness ring thresholds identical, rail-step + radio hover/focus states
      present, 6-cell forecast glance layout unchanged, skip link + ARIA intact.
- [ ] Rendered markup byte-for-byte equivalent for the same input state.
- [ ] Mount/unmount/refresh + `shellMode.onChange` wiring + canvas-slot ownership
      unchanged; CSS still in `TripDesignerView.html`.
- [ ] `npm run build` regenerates `public/`; grep confirms the edit landed.
- [ ] `src/views/TripDesignerView.tests.js` passes; extend it to assert the view
      renders the carry-weight / trends / draft FROM `appDataStore` accessors
      (seed the store, not placeholders) and that selecting a preset no longer
      defaults `forecastSource` to `'mock'`.

## 7. Cross-references

- View source: `src/views/TripDesignerView.mjs`, `src/views/TripDesignerView.html`
- Store: `src/stores/appDataStore.mjs` (`preloadAppData`, accessors
  `getGearLibrary`, `getTrips`, `saveTripDraft`, `getCrew`, `getClimateTrends`,
  `getForecast`, `subscribe`)
- Repositories the store wraps: `src/repositories/GearRepository.mjs`
  (`getMasterGearValues`, async), `ClimateTrendsRepository.mjs` (`get`),
  `TripLogsRepository.mjs` (saved trips/drafts), crew repository
  (`src/repositories/*` — confirm canonical name).
- Weather: `WeatherService` + `OpenWeatherMapProvider` / `MockWeatherProvider`
  (instance on `window.__tdWeatherService`, `:1707`).
- Sibling views: `src/views/DashboardView.mjs` (default canvas owner + boot flag
  `window.__tripDesignerReady`), `src/views/ActiveTripView.mjs` (adopts
  `__tdDesignerDraftKey` + reads `__tdWeatherService` at mount).
- Panel companions sharing the gear source: `GearClosetPanel.migration.md`,
  `GearOptimizerPanel.migration.md` (both migrate to `getGearLibrary`).
- Mockup (visual source of truth): `proposal/trip_designer_mockup.html`
  (designer-card `:81`, strip/chips `:133`, readiness ring `:677`, rail `:336`,
  conditions `:411`, forecast glance `:621`, inspector `:560`).
