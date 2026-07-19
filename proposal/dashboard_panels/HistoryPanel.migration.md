# HistoryPanel — Migration Companion (current → data-driven design)

> `src/panels/HistoryPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`HistoryPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕. The panel renders the
user's **trip history / past trip logs** in two modes:

- **Condensed** (`.sheet-condensed`): header bar (📜 title + "Past trips and
  logs" subtitle) + up to 4 past-trip rows (name + `📅 date · km`) + empty-state
  if none.
- **Full-only** (`.sheet-full-only`): expanded list of up to 20 past trips (name
  + date/km), with an empty-state describing what history captures. This block is
  hidden in condensed/drawer mode.

Unlike the other 7 panel adapters, HistoryPanel has **no separate full-view
destination** — the inspector slot IS the full view, so there is no "Open Full
History" CTA (a CTA calling `globalShowPanel('trip-history')` would loop back to
the same panel). The condensed/full split is driven purely by the `.rail-sheet`
fullscreen toggle, not by a navigation jump.

The panel is opened from the shell rail (`rail-icon[data-sheet="history"]`) and
from the dashboard "📋 Review trip log" banner button
(`dashboard_mockup.html:2355`).

## 2. Current data source (the part that changes)

`_historyPanelReadTrips()` (lines 48–74) is the **only** data entry point:

1. **Primary:** `window.TripLogsRepository.getAll()` — the P5 canonical
   repository (`src/repositories/TripLogsRepository.mjs`). Returns an array sorted
   newest-first by `timestamp` (server-side). The panel re-sorts defensively by
   `endTs || startTs || date` (ascending order recomputed in-page, see note §5.1).
2. **Fallback:** `localStorage['trip_dialed_pastLogs_cache']` — mirror written by
   pre-Repository code. Used only when the repository returns nothing.

Both reads are defensive (`try/catch`, never throws). The returned array items
are shaped as:

```
{ id | _id, name | locationName, endTs | startTs | date:number,
  km | distanceKm:number, (mockup also shows region, crew, elevation, hours) }
```

Helpers:
- `_formatWhenH(ts)` (34) — converts a numeric `ts` (seconds if `>1e11`, else ms)
  to `"Mon D, YYYY"`. Defensive on invalid input.
- `_escH(s)` (29) — HTML-escape for names/strings (no faking; safe render).
- Item `name` resolves `t.name || t.locationName || 'Trip'`; distance resolves
  `t.km ?? t.distanceKm`; date resolves `t.endTs || t.startTs || t.date`.

Note: the mockup's full view shows far richer history items — `history-loc`
(region + crew), `history-stats-mini` (📏 km, ⛰️ elevation, ⏱️ hours), and a
`history-date` day/month tile. The current `.mjs` only renders name + date + km.
The migration should expand the item shape to surface these fields when present
(see §4.2 / §4.3).

## 3. Mount contract (keep as-is)

Exposed on `window.HistoryPanel` (line 166):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _historyPanelBuildBodyHtml(props), wires events
  unmount(),                // no-op (layout lives on inner .rail-sheet / inner wrapper, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('trip-history'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the panel body
so the flex-column (`height:100%`) layout still works and `InspectorSlot.unmountCurrent()`
resets innerHTML cleanly with no style leak to sibling panels.

> **Adapter pattern note:** the reference `FavouritesPanel.mjs` wraps both
> sheets inside a `.fav-panel-inner` and relies on the shell's `.rail-sheet`
> chrome. `HistoryPanel.mjs` currently emits `.sheet-condensed` /
> `.sheet-full-only` **without** the `.rail-sheet` wrapper or the close /
> fullscreen-toggle buttons. The mockup (`dashboard_mockup.html:3573-3582`)
> supplies the `.rail-sheet` chrome with `.rail-sheet-full`, `.rail-sheet-close`,
> and `data-sheet-fullscreen` / `data-sheet-close` handlers — the migration
> should wrap the body in `.rail-sheet` so the condensed→fullscreen UX works
> (see §4.3 gap alert).

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`HistoryPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.06)`,
explicit `padding:10px`, literal `#f8fafc` / `#94a3b8`) and has **no hover/focus
states, no `.rail-sheet` chrome, no `.history-trip` date tiles, and no design
tokens**. The migration must bring the panel in line with the mockup's design
system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--accent)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.
- Accent is cyan `var(--accent)` / `#06b6d4` (history date tiles, stat values,
  hover border). The mockup's raw `rgba(6,182,212,…)` and `#06b6d4` are the accent
  — prefer `var(--accent)`.

### 4.2 Condensed rows spec (current `.mjs` rows)
Mockup `dashboard_mockup.html:3603-3607` (`.mini-row` / `.mini-list`, the
condensed "Recent trips" section):
- Row: `display:flex;` with a `.ava` day-tile (cyan-tinted, `background:rgba(6,182,212,0.15); color:var(--accent)`), a `.mr-body` (title + sub), and a `.mr-val` (km).
- Title: `font-weight:700; font-size:13px; color:var(--text-primary);`
- Sub: `font-size:11px; color:var(--text-secondary);`
- The current `.mjs` renders a simpler stacked row (name line + `📅 date · km`
  line). Migration should align to the `.mini-row` styling: day-tile avatar,
  title/sub, km value, and add a hover state (`background` lift + accent border,
  mirroring `.history-trip:hover` below).

### 4.3 Full view spec (`.history-trip` / `.history-list`)
Mockup `dashboard_mockup.html:1135-1150` and `:3640-3669`:
- List: `.history-list { display:flex; flex-direction:column; gap:10px; margin-top:18px; }`
- Trip row: `.history-trip { display:grid; grid-template-columns:auto 1fr auto; gap:18px; padding:14px 18px; border-radius:12px; background:rgba(15,23,42,0.4); border:1px solid rgba(255,255,255,0.06); align-items:center; transition:all 0.2s ease; }`
- **Hover (currently MISSING in .mjs):** `.history-trip:hover { transform:translateX(2px); border-color:rgba(6,182,212,0.3); background:rgba(15,23,42,0.5); }`
- Date tile: `.history-date { display:flex; flex-direction:column; align-items:center; min-width:56px; padding:8px 6px; border-radius:8px; background:rgba(6,182,212,0.10); border:1px solid rgba(6,182,212,0.2); }`
  - `.history-date-d { font-weight:800; font-size:18px; color:#06b6d4; line-height:1; }` (the trip's day-of-month)
  - `.history-date-m { font-size:9px; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.8px; margin-top:4px; font-weight:700; }` (month abbreviation)
- Info: `.history-info { min-width:0; }`, `.history-name { font-weight:700; font-size:14px; color:var(--text-primary); }`, `.history-loc { font-size:11px; color:var(--text-secondary); margin-top:3px; }`
- Stats: `.history-stats-mini { display:flex; gap:14px; font-size:11px; color:#cbd5e1; }`, `.history-stat { display:flex; align-items:center; gap:4px; }`
  (mockup shows 📏 km, ⛰️ elevation, ⏱️ hours).
- The current `.mjs` full view renders a plain `flex` row (name left, `date · km`
  right) — it does NOT use the `.history-trip` grid/date-tile/stats layout.
  Migration should adopt the mockup row so history reads consistently with the
  dashboard's history panel.

### 4.4 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:3573-3582`: the inspector drawer uses a
`.rail-sheet` wrapper with:
- Close button: `.rail-sheet-close` (with `data-sheet-close`,
  `aria-label="Close Trip History"`).
- Fullscreen toggle: `.rail-sheet-full` (`data-sheet-fullscreen`, uppercase label,
  icon rotates on `.rail-sheet.fullscreen`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper or the close/fullscreen toggle
  buttons**, so the full-only block is never shown and there is no expand control.
  Migration should wrap the body in `.rail-sheet` and add the `.rail-sheet-full`
  toggle + `.rail-sheet-close` so the condensed→fullscreen UX from the mockup
  actually works.

### 4.5 Lifetime stats + empty state (UX reference, full view only)
Mockup `dashboard_mockup.html:3626-3631` (`.history-stats` / `.stat-tile`) shows a
4-tile lifetime summary (Total Trips, Distance, Elevation, Time Out). The current
`.mjs` does NOT render these. The migration of `HistoryPanel.mjs` should keep the
focus on the trip list (the stat tiles are a dashboard-context enrichment), but
the store should expose enough aggregate data (total count, total km, etc.) so a
future enhancement can render them — do not block stat computation behind a
per-mount fetch.

Empty state — mockup `:3612-3617` (`.sheet-empty-state` "No trips logged yet")
vs current `.mjs` "No trips recorded yet." Keep the `.mjs`'s concise empty copy
but prefer the mockup's `.sheet-empty-state` styling container.

### 4.6 Accessibility (from AGENTS.md §3/§6)
- Trip rows should be `<button>` or keyboard-activatable (`role="listitem"` rows
  in a `role="list"`), each with a descriptive `aria-label` (name + date + km).
- Close / fullscreen-toggle buttons need `aria-label` (mockup already supplies
  `aria-label="Close Trip History"` and `aria-label="Toggle full screen"`).
- The `.rail-sheet` is `role="dialog"` with `aria-label="Trip History"` and
  `aria-hidden` toggled by the shell — ensure focus moves into the drawer on open
  and returns to the rail trigger on close.
- Target sizing: 44×44px minimum hit area (ensure close/fullscreen/date tiles
  meet it).

### 4.7 Shared-repository note
`HistoryPanel` and the dashboard / trip-designer **share** `TripLogsRepository`
for trip history. The preload store should fetch trip history **once** via
`TripLogsRepository.getAll()` (or its `getTrips()`-adjacent equivalent that powers
the dashboard's `.has-history` widget and the trip-designer past-trips list) and
expose it through `window.appDataStore.getTripHistory()`. The panel, dashboard,
and designer all read the same warmed array — no second fetch.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `TripLogsRepository` / localStorage at mount time.

### 5.1 Replace the data read
- Delete the `TripLogsRepository` + `localStorage` fallback logic in
  `_historyPanelReadTrips()`.
- New `_historyPanelReadTrips()` returns `window.appDataStore.getTripHistory()`
  (or the store's trips accessor that already combines the draft + history per
  
  list — history is the *completed/past* logs collection). Keep the same defensive
  shape (array; empty array on miss).
- The store must populate trip history during `preloadAppData()` by calling
  `TripLogsRepository.getAll()` once (newest-first). The panel no longer owns that
  fetch, and the defensive re-sort in `_historyPanelReadTrips` (lines 56–58) can be
  dropped since the store returns an already-ordered array.
- The `localStorage['trip_dialed_pastLogs_cache']` fallback is removed — the store
  is the single source of truth for warmed history.

### 5.2 Keep everything else identical
- Markup builder `_historyPanelBuildBodyHtml` (83) — **rewire the data source
  only**. The builder already renders purely from the `trips` array; swapping the
  source is invisible. Optionally enrich the rows to the mockup's
  `.history-trip` / `.mini-row` shape (§4.2/§4.3) — that is a UI-alignment change,
  not a data change.
- Event wiring (the close / fullscreen toggle driven by the shell's
  `data-sheet-close` / `data-sheet-fullscreen`) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split — **unchanged** (but now correctly
  toggled by the added `.rail-sheet` chrome).
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's trip history changes (user logs/completes a trip), the store's
  `subscribe()` should call the panel's `refresh()` if it is the currently mounted
  inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize stats/crew/elevation (the panel should render only fields the
  store actually carries; no faking trip profile or log contents).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT invent a separate external sheet or a `globalOpenPastTripsInline` opener —
  HistoryPanel is itself the full view (no CTA loop, per §1).

## 6. Acceptance for the migration

- [ ] `_historyPanelReadTrips()` reads from `window.appDataStore`, no
      `TripLogsRepository` / `localStorage` fallback in the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches trip history once (via
      `TripLogsRepository.getAll()`); dashboard + trip-designer reuse the same array.
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), `.history-trip`
      / `.mini-row` hover state present, drawer wrapped in `.rail-sheet` with
      working fullscreen toggle + `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data (data
      rewrite only; UI-alignment changes are additive and covered by §4 gaps).
- [ ] Close + fullscreen toggle still work; no CTA loop.
- [ ] `panel-content.tests.js` (HistoryPanel) still passes; add a store-backed
      test asserting the panel renders from `appDataStore.getTripHistory()`.

## 7. Cross-references
- Repository: `src/repositories/TripLogsRepository.mjs`
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `SetLocationPanel.mjs`, `HistoryPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (history chrome at 1133–1151,
  3573–3672), `proposal/panels_overview_mockup.html` (past-trips panel at 1133–1170),
  `proposal/dashboard_panels/history.html` (standalone history rail-sheet).
