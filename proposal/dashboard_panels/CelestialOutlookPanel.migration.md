# CelestialOutlookPanel — Migration Companion (current → data-driven design)

> `src/panels/CelestialOutlookPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`CelestialOutlookPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / rail-trigger.
The panel renders an astronomical events summary (sunrise, sunset, golden hour,
moon phase when available) plus a CTA that opens the full celestial dialog.

Two modes:

- **Condensed** (`.sheet-condensed`): header (🌌 icon + "Celestial Outlook" title +
  "Astronomical events" subtitle) + up to 4 `<rows>` (Sunrise / Sunset / Golden Hour
  / Moon Phase) + "Open Full Outlook" CTA. When no data is present, an empty-state
  prompt ("Set your home location to see sunrise, sunset, and celestial events.")
  replaces the rows.
- **Full-only** (`.sheet-full-only`): same header (relabelled "Full astronomical
  view — expanded mode") + all rows + a descriptive paragraph pointing at the
  complete celestial dialog. This block is hidden in condensed/drawer mode.

The CTA calls `window.globalOpenAstroEventsInline()` (A.7 — the real full-view
opener; the previous `globalShowPanel('celestial')` self-loop is dead code). The
panel is registered under the `celestial` sheet id (see
`dashboard_mockup.html:2393` rail trigger `data-sheet="celestial"`).

## 2. Current data source (the part that changes)

`_celestialPanelBuildBodyHtml(props)` (lines 29–103) is the **only** data entry
point; its inline data-read block (lines 31–49) does two reads:

1. **Primary:** `window.AstroEventsService.getSunTimes()` (lines 33–37) — the
   canonical astro service. Returns a shape `{ sunrise, sunset, goldenHour,
   moonPhase }` (string values). `getSunTimes` is not defined in the repo source
   tree — it is provided by the GAS build / runtime `AstroEventsService` surface
   (mirrored by the test mock at `panel-content.tests.js:99`).
2. **Fallback:** `localStorage['td_astro_events']` (lines 39–49) — JSON mirror
   written by the legacy astro pipeline. Merged only for fields the service did
   not supply (defensive `if (!sunrise && data.sunrise)` style).

Both reads are defensive (`try/catch`, never throws). The resulting fields feed a
`rows` array of `[label, value]` pairs, shaped as:

```
{ sunrise:string, sunset:string, goldenHour:string, moonPhase:string }
```

Helpers:
- `_escCele(s)` (17) — HTML-escape for all interpolated values/labels. Never
  synthesize; the value shown is exactly what the service/localStorage returned.
- The data shape is intentionally flat (4 optional fields); there is no event
  list, no moon-calendar, no timeline in this panel — those live in the full
  dialog (`AstroEventsDialog.html`) and the `panels_overview_mockup.html` Celestial
  page (§4.5).

## 3. Mount contract (keep as-is)

Exposed on `window.CelestialOutlookPanel` (line 133):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _celestialPanelBuildBodyHtml(props), wires CTA
  unmount(),                // no-op (layout lives on inner .sheet-* blocks, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('celestial'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the panel body so
`InspectorSlot.unmountCurrent()` resets innerHTML cleanly with no style leak to
sibling panels. (Note: the .mjs does NOT currently wrap body in `.rail-sheet` /
`.rail-sheet-panel` / `.rail-sheet-head` — see §4.3 gap.)

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`CelestialOutlookPanel.mjs` hardcodes raw inline styles (e.g. `#f8fafc`, `#94a3b8`,
rgba borders, explicit `padding:16px 20px`) and has **no hover/focus states, no
`.rail-sheet` chrome, and no design tokens**. The migration must bring the panel in
line with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw hex/rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--accent)` (`#06b6d4` cyan), `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.
- The cyan accent (`#06b6d4`) and violet (`#8b5cf6`) used in `.cel-*` styles map to
  `var(--accent)` and the `--card-accent: #8b5cf6` set on `#ov-celestial-card`
  (`active_trip_workspace_mockup.html:1082`).

### 4.2 Condensed row spec (`.cel-panel-row` — currently inline)
Mockup `dashboard_mockup.html` rail pattern + `panels_overview_mockup.html:186-199`:
- Drawer body uses `.rail-sheet-body { flex:1; overflow-y:auto; padding:18px 20px 28px; }`
  (`dashboard_mockup.html:662`). The .mjs hardcodes `padding:8px 20px` per-row block
  — align to the rail-sheet body rhythm.
- Row: `display:flex; justify-content:space-between; padding:6px 0;
  border-bottom:1px solid rgba(255,255,255,.04);` key label
  `font-size:12px; color:var(--text-secondary);` value
  `font-size:13px; font-weight:600; color:var(--text-primary);`.
- Header title `font-size:14px;font-weight:800;color:var(--text-primary);` and
  subtitle `font-size:11px;color:var(--text-secondary);` (the .mjs hardcodes
  `#f8fafc` / `#94a3b8`).
- CTA (`.mjs "Open Full Outlook"` button) should mirror the accent outline button:
  `border:1px solid rgba(6,182,212,.3); border-radius:8px; background:rgba(6,182,212,.08);
  color:var(--accent); font-size:12px; font-weight:700;` — currently inline but the
  colors are correct; convert to `var(--accent)` and add a hover state.

### 4.3 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:640-675`: the inspector drawer uses a `.rail-sheet`
wrapper with:
- `.rail-sheet-panel` (`role="document"`), `.rail-sheet-backdrop` (closes on
  `data-sheet-close`), `.rail-sheet-head` (`display:flex; padding:16px 20px;
  border-bottom:1px solid var(--border)`).
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  `aria-label`).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates on
  `.rail-sheet.fullscreen`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper or the fullscreen toggle button**, so the
  full-only block is never shown and there is no expand control. Migration should
  wrap the body in `.rail-sheet` (with `.rail-sheet-head` carrying the 🌌 title +
  `.rail-sheet-close` + `.rail-sheet-full`) so the condensed→fullscreen UX from the
  mockup actually works. (Compare `dashboard_mockup.html:2803-2873` Favourites
  sheet for the exact chrome skeleton to replicate.)

### 4.4 Empty state
`.mjs` lines 69–72 / 95–100 emit a centered prompt ("Set your home location to…")
when no astro data exists. Keep this; style it with `color:var(--text-secondary)`
(not `#94a3b8`) and the same `padding` rhythm as the rows block.

### 4.5 Celestial / astro event UI (reference — separate surface)
The full celestial experience is defined elsewhere and must NOT be rebuilt here:
- `proposal/panels_overview_mockup.html:1020-1068` — the **full Celestial Outlook
  page**: `.cel-filters` chip group (All / Sun / Moon / Meteors / Eclipses),
  `.cel-timeline` with type-variant `.cel-event` (`.meteor` / `.eclipse` /
  `.equinox`), each event carrying `.cel-event-date` / `.cel-event-name` /
  `.cel-event-desc` and a colored dot via `::before`. Colors: cyan `#06b6d4`
  (default/sun), violet `#a78bfa` (meteor), amber `#f59e0b` (eclipse), green
  `#10b981` (equinox).
- `proposal/active_trip_workspace_mockup.html:2252-2276` — the Mission Overview
  `#ov-celestial-card` with `.ov-tile` Lunar / Sun / Celestial chips (animated
  `wx-anim` icons) and an "Open sky details" link (`showPanel('celestial')`).
- `dashboard_mockup.html:2247` — sunrise example `☀️ 6:20 sunrise` in the home
  banner; `:2393` — the `🌌 Celestial Outlook` rail trigger.
The migration of `CelestialOutlookPanel.mjs` should NOT rebuild these surfaces — it
is the condensed-drawer adapter — but its label strings (Sunrise / Sunset / Golden
Hour / Moon Phase) and accent color must stay consistent with them.

### 4.6 Accessibility (from AGENTS.md §3/§6)
- CTA button is `<button type="button">` (already correct) — keep `aria-label`
  (e.g. "Open full Celestial Outlook").
- Close / fullscreen-toggle buttons added in §4.3 need `aria-label`.
- Drawer open/close already driven by `inspector-open` class on
  `globalRightInspector` — ensure focus moves into the drawer on open and returns
  to the rail trigger on close.
- Target sizing: 44×44px minimum hit area (ensure the close/fullscreen buttons and
  CTA meet it; the rail trigger `dashboard_mockup.html:2393` already is a
  `role="button"` 44px tile).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of calling `AstroEventsService.getSunTimes()` / reading
`localStorage['td_astro_events']` at mount time.

### 5.1 Replace the data read
- Delete the `AstroEventsService.getSunTimes()` + `localStorage['td_astro_events']`
  fallback logic inside `_celestialPanelBuildBodyHtml()` (lines 31–49).
- New read returns `window.appDataStore.getCelestial()` (proposed store method —
  mirror `getFavourites()`; see §7 + appDataStore.mjs pattern). Keep the same
  defensive shape (`{ sunrise, sunset, goldenHour, moonPhase }`; all fields null on
  miss → empty-state path).
- The store must populate celestial data during `preloadAppData()` by calling
  `AstroEventsService.getSunTimes()` once (and mirroring into the `td_astro_events`
  localStorage shape for legacy parity). The panel no longer owns that fetch.

### 5.2 Keep everything else identical
- Markup builder `_celestialPanelBuildBodyHtml` (29) — **unchanged** beyond the
  data source: it already renders purely from the `rows` array; swapping the source
  is invisible.
- Event wiring (the `#celestial-panel-open-full` → `globalOpenAstroEventsInline`
  click handler in `celestialPanelMount`, lines 113–126) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split + empty-state copy — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's celestial data changes (home location set/updated), the store's
  `subscribe()` should call the panel's `refresh()` if it is the currently mounted
  inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize sunrise/sunset/moon-phase values — the store carries the real
  service output; the panel only escapes and renders.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT rebuild the full celestial timeline/events UI here (§4.5 surfaces) — that
  is a separate view.

## 6. Acceptance for the migration

- [ ] `_celestialPanelBuildBodyHtml()` reads from `window.appDataStore`, no
      `AstroEventsService.getSunTimes()` / `localStorage['td_astro_events']` read in
      the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches celestial data once (via
      `AstroEventsService.getSunTimes()`), exposed as `getCelestial()`.
- [ ] Mockup UI/UX preserved: design tokens used (not raw `#f8fafc`/`#94a3b8`),
      `.rail-sheet` chrome with working close + fullscreen toggle +
      `.sheet-condensed`/`.sheet-full-only` switch, CTA hover state present.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] CTA `globalOpenAstroEventsInline` + close + fullscreen still work.
- [ ] `panel-content.tests.js` (CelestialOutlookPanel) still passes; add a
      store-backed test asserting the panel renders from `appDataStore.getCelestial()`.
- [ ] Empty-state path still renders when the store returns all-null fields.

## 7. Cross-references
- Service: `src/services/AstroEventsService.mjs` (`getSunTimes()` surface; full
  `fetchEvents()` at line 162).
- Sibling reference: `src/panels/SkytimePanel.mjs` (identical
  `AstroEventsService.getSunTimes()` → `td_astro_events` read pattern, lines 44–74)
  — migrate both together.
- Store: `src/stores/appDataStore.mjs` (to be extended with `getCelestial()`;
  `getFavourites()` pattern at lines 97–106).
- Sibling panels following the same adapter pattern: `GearClosetPanel.mjs`,
  `GearOptimizerPanel.mjs`, `FavouritesPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`,
  `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`,
  `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (rail trigger `:2393`,
  `.rail-sheet` chrome `:640-675`, favourites sheet skeleton `:2803-2873`),
  `proposal/panels_overview_mockup.html` (full Celestial page `:1020-1068`,
  `.cel-*` tokens `:186-199`), `proposal/active_trip_workspace_mockup.html`
  (`#ov-celestial-card` `:2252-2276`, `--card-accent` `:1082`).
- Plan: 
