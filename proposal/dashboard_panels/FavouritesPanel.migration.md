# FavouritesPanel — Migration Companion (current → data-driven design)

> `src/panels/FavouritesPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`FavouritesPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders the user's saved places (favourite locations) in two modes:

- **Condensed** (`.sheet-condensed`): header bar (⭐ title + `<n> saved` green
  chip + ✕ close) + up to 4 `.fav-quick-card` items + footer "Open Full
  Favourites Panel" CTA.
- **Full-only** (`.sheet-full-only`): expanded list of up to 24 places (no cards,
  plain rows). This block is hidden in condensed/drawer mode.

Clicking a quick-card calls `window.globalSelectLocation(name, lat, lon)` (populates
the trip planner location input + triggers `globalRefreshMissionData`) then closes
the inspector. The footer CTA calls `window.globalOpenFavouritesPanelInline()`.
An optional `designingContext: true` prop prepends a purple "← Back to Trip
Designer" bar (T.15).

## 2. Current data source (the part that changes)

`_readPlaces()` (lines 49–72) is the **only** data entry point:

1. **Primary:** `window.FavoritePlacesRepository.getAll()` — the P5.x canonical
   repository (`src/repositories/FavoritePlacesRepository.mjs`).
2. **Fallback:** `localStorage['td_favourite_places']` — mirror written by the
   legacy `FloatingFavouriteLocations` widget + V2 panel.

Both reads are defensive (`try/catch`, never throws). The returned array items are
shaped as:

```
{ id | _id, name | locationName | city, region, country, lat:number, lon:number, icon?, tags?:string[] }
```

Helpers:
- `_thumbForPlace(p)` (93) — `p.icon` or `🏷️` if tags, else `📍`. Deliberately does
  NOT synthesize terrain emojis (no lying about trip profile).
- `_tagsForPlace(p)` (106) — first 3 tags, escaped. No faking when absent.
- `_locString(loc, lat, lon)` (264) — `"region, country"` → else `"lat°, lon°"` →
  else empty.
- `_savedCountLabel(count)` (81) — English-only `"<n> saved"`.

## 3. Mount contract (keep as-is)

Exposed on `window.FavouritesPanel` (line 381):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _favouritesPanelBuildBodyHtml(props), wires events
  unmount(),                // no-op (layout lives on inner .fav-panel-inner, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('favourites'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** `.fav-panel-inner`
so the flex-column (`height:100%`) layout still works and `InspectorSlot.unmountCurrent()`
resets innerHTML cleanly with no style leak to sibling panels.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`FavouritesPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.06)`,
explicit `padding:10px`) and has **no hover/focus states, no `.rail-sheet` chrome,
and no design tokens**. The migration must bring the panel in line with the
mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Condensed card spec (`.fav-quick-card`)
Mockup `dashboard_mockup.html:477-484`:
- Grid/gap: `.fav-quick-grid { display:flex; flex-direction:column; gap:10px; }`
- Card: `gap:12px; align-items:flex-start; padding:12px 14px;
  background:rgba(255,255,255,0.03); border:1px solid var(--border);
  border-radius:12px;` + `transition: all 0.15s ease;`
- **Hover (currently MISSING in .mjs):** `.fav-quick-card:hover {
  border-color:rgba(255,255,255,0.15); background:rgba(255,255,255,0.05); }`
- Thumb: `width:44px; height:44px; border-radius:10px; background:rgba(255,255,255,0.05);
  font-size:22px;` (mockup uses a neutral surface; the .mjs's purple/cyan gradient
  is a deviation — align to the mockup surface or keep gradient only if intended).
- Name: `font-weight:800; font-size:13px; color:var(--text-primary);`
- Loc: `font-size:11px; color:var(--text-secondary); margin-top:2px;`
- Tags: `display:flex; gap:4px; margin-top:6px; flex-wrap:wrap;`

### 4.3 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:638-675`: the inspector drawer uses a `.rail-sheet`
wrapper with:
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates on
  `.rail-sheet.fullscreen`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper or the fullscreen toggle button**, so
  the full-only block is never shown and there is no expand control. Migration
  should wrap the body in `.rail-sheet` and add the `.rail-sheet-full` toggle so
  the condensed→fullscreen UX from the mockup actually works.

### 4.4 Status chip (`.chip.ok`)
Mockup `dashboard_mockup.html:176-185`: `.chip` base + `.chip.ok` (green
`--success` bg/border/text, a `.dot` with glow). The `.mjs` inlines a green chip
with a manual dot — keep the visual but prefer the shared `.chip.ok` class so it
stays consistent with other dashboard chips.

### 4.5 Full favourites view (UX reference, separate surface)
`proposal/panels_overview_mockup.html:112-120, 637-680` shows the **full
favourites panel** (not the drawer): a search toolbar (`.fav-search`) + 2-col grid
(`.fav-grid`) of `.fav-card` with 72px thumbs, region line, and tags. This is the
destination of the footer "Open Full Favourites Panel" CTA
(`globalOpenFavouritesPanelInline`). The migration of `FavouritesPanel.mjs` should
NOT rebuild this — it is a separate surface — but the condensed drawer's data
shape and tag/thumb rules must stay compatible with it.

### 4.6 Accessibility (from AGENTS.md §3/§6)
- Cards are `<button>` (already correct) — keep `aria-label` = name + location.
- Close / fullscreen-toggle buttons need `aria-label`.
- Drawer open/close already driven by `inspector-open` class on
  `globalRightInspector` — ensure focus moves into the drawer on open and returns
  to the rail trigger on close.
- Target sizing: 44×44px minimum hit area (thumb + card already satisfy; ensure
  close/fullscreen buttons meet it).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `FavoritePlacesRepository` / localStorage at mount time.

### 5.1 Replace the data read
- Delete the `FavoritePlacesRepository` + `localStorage` fallback logic in
  `_readPlaces()`.
- New `_readPlaces()` returns `window.appDataStore.getFavourites()` (or
  `getProfile()`-adjacent — favourites are a saved-places collection, NOT trips).
  Keep the same defensive shape (array of the object above; empty array on miss).
- The store must populate favourites during `preloadAppData()` by calling
  `FavoritePlacesRepository.getAll()` once. The panel no longer owns that fetch.

### 5.2 Keep everything else identical
- Markup builder `_favouritesPanelBuildBodyHtml` (123) — **unchanged**. It already
  renders purely from the `places` array; swapping the source is invisible.
- Event wiring (close, back-to-designer, quick-card `globalSelectLocation`, footer
  `globalOpenFavouritesPanelInline`) — **unchanged**.
- `designingContext` bar, `.sheet-condensed` / `.sheet-full-only` split — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's favourites change (user adds/removes a place), the store's
  `subscribe()` should call the panel's `refresh()` if it is the currently mounted
  inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize thumbnails/tags (the `_thumbForPlace` / `_tagsForPlace` "don't
  fake" rule stays — the store carries real `icon`/`tags` from the repository).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.

## 6. Acceptance for the migration

- [ ] `_readPlaces()` reads from `window.appDataStore`, no `FavoritePlacesRepository`
      / `localStorage` fallback in the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches favourites once (via
      `FavoritePlacesRepository.getAll()`).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), `.fav-quick-card`
      hover state present, drawer wrapped in `.rail-sheet` with working
      fullscreen toggle + `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] Quick-card select + footer CTA + close + back-to-designer still work.
- [ ] `panel-content.tests.js` (FavouritesPanel) still passes; add a store-backed
      test asserting the panel renders from `appDataStore.getFavourites()`.

## 7. Cross-references
- Repository: `src/repositories/FavoritePlacesRepository.mjs`
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `GearClosetPanel.mjs`,
  `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`, `PreferencesPanel.mjs`,
  `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`, `WidgetPanel.mjs`,
  `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`, `DiscoveryPanel.mjs`,
  `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (favourites chrome),
  `proposal/panels_overview_mockup.html`.
