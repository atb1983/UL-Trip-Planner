# MapPanel — Migration Companion (current → data-driven design)

> `src/panels/MapPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-reading per mount.

## 1. What the panel is

`MapPanel` is an **inspector-slot adapter** — it renders into the **right-side
inspector drawer** (`#shell-inspector`, a fixed 420px column in the shell grid
that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column;
the drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders a **map status card** showing the user's home location
coordinates plus a CTA to open the full-screen interactive map overlay
(`window.globalOpenMapView`). It currently does NOT embed a live map
(Mapbox/Leaflet) inside the drawer — only a textual status card with an
"Open Full Map" button that triggers the separate map view. If a live map were
embedded, the mockups (`proposal/panels_overview_mockup.html:91-109`) define a
`.map-frame` static representation with `.map-pin` markers, `.map-controls`,
`.map-search`, and `.map-attr` — but the drawer card itself stays textual.

Two display modes wrap the body:

- **Condensed** (`.sheet-condensed`): header (🗺️ + "Map" title + "Location
  overview" sub) + home-location line (📍 name + `lat, lon`) when set, or a
  "No home location set" empty state + "Open Full Map" CTA.
- **Full-only** (`.sheet-full-only`): expanded coordinate readout (6-decimal
  lat/lon) + copy explaining the interactive map. Hidden in condensed/drawer
  mode.

The CTA calls `window.globalOpenMapView(lat, lon, name)` (or no-arg) — the
real full map view. `getContent(props)` (A.1) returns the same body HTML so
`globalShowPanel('map')` opens a real summary card via shared-modal instead of
a stub.

## 2. Current data source (the part that changes)

`_mapPanelReadHome(props)` (lines 56–84) is the **only** data entry point:

1. **Primary (props override):** if `props.lat` + `props.lon` are numbers, use
   them directly (line 57).
2. **Canonical localStorage pair (Phase 104 PR-N contract):** `window.localStorage
   ['user_location_coords']` (JSON `{lat, lon}`) + `['user_location_name']`
   (string). Read first (lines 62–71).
3. **Legacy fallback:** `window.localStorage['td_home_location']` (JSON
   `{lat, lon, city, name}`) — cached legacy users only (lines 74–82).

All reads are defensive (`try/catch`, never throws). The resolved shape is:

```
{ lat: number|null, lon: number|null, name: string }
```

There is no repository/favourites read in this panel today — only the home
location localStorage pair. The `.mjs` also calls `window.MapService.close()`
on unmount (line 164) but never calls `MapService` open in-mount.

## 3. Mount contract (keep as-is)

Exposed on `window.MapPanel` (line 172):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildBodyHtml(props), wires CTA
  unmount(),                // calls window.MapService.close() if present
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('map'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the body HTML
returned by `_buildBodyHtml(props)` (lines 97–134) so the inspector drawer
layout still works and `InspectorSlot.unmountCurrent()` resets innerHTML cleanly
with no style leak to sibling panels.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`MapPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.06)`,
`#f8fafc`, `#94a3b8`, `#06b6d4`) and has **no `.rail-sheet` chrome, no hover
states, no design tokens, and no fullscreen toggle**. The migration must bring
the panel in line with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba/hex)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--accent)`, `var(--bg-*)`.
- The panel's hardcode `#f8fafc` should become `var(--text-primary)`, `#94a3b8`
  → `var(--text-secondary)`, and the cyan `#06b6d4`/`.08`/`.3` accents should
  reference `var(--accent)` so it follows the app theme automatically.

### 4.2 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:640-675`: the inspector drawer uses a
`.rail-sheet` wrapper with:
- Head: `.rail-sheet-head` (padding `16px 20px`, `border-bottom:1px solid
  var(--border)`) holding `.h` (title + `.sub`) and `.actions`.
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  `aria-label`).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates
  on `.rail-sheet.fullscreen`, `aria-label`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only`
  blocks (lines 97, 117) but **without the `.rail-sheet` wrapper or the
  fullscreen toggle**, so the full-only block is never shown and there is no
  expand control. Migration should wrap the body in `.rail-sheet` and add the
  `.rail-sheet-full` toggle so the condensed→fullscreen UX from the mockup
  actually works. See the live focus/keyboard JS at
  `dashboard_mockup.html:1174-1229` (`openSheet`/`closeSheet` — focus moves in
  on open, returns to `lastFocused` on close; Escape exits fullscreen then
  closes).

### 4.3 Map frame / markers (reference for any embedded map — currently NOT in drawer)
`proposal/panels_overview_mockup.html:91-109` (`.map-frame`, `.map-pin`,
`.map-controls`, `.map-search`, `.map-attr`, `.map-loc-bar`):
- `.map-frame { height:380px; border-radius:14px; overflow:hidden; background:#0b0f19; border:1px solid var(--border); }`
- `.map-pin .pin-dot` 28×28px circle, variants `.fav` (cyan→blue grad),
  `.trip` (green grad), `.hist` (amber grad), with a `.pin-label` (9px 700,
  padded chip).
- `.map-ctrl-btn` 36×36px, `border-radius:8px` (zoom/locate).
- `.map-search` input (left), `.map-attr` (© OpenStreetMap · Leaflet, bottom
  right), `.map-loc-bar` (lat/lon readout bar).
The drawer card itself stays textual (§1); this spec is for the full map view
and for parity if a live map is later embedded. The `MapPanel.mjs` drawer
should NOT rebuild this surface.

### 4.4 Home-location empty / set states (mockup parity)
`proposal/dashboard_mockup.html:2885-2935` shows the Set Home Base panel with a
`.loc-search`, `.loc-list` of `.loc-item` suggestions, and a
`.loc-map-placeholder` ("Click the map to drop a pin"). `MapPanel`'s empty
state ("No home location set. Set your location…") should align with this
language and link to the same home-location flow (the status badge already
triggers `globalRequestHomeLocation()` per Phase 104 PR-N).

### 4.5 Accessibility (from AGENTS.md §3/§6)
- The "Open Full Map" CTA is a `<button>` (line 111) — keep `aria-label`
  (e.g. "Open full interactive map").
- Close / fullscreen-toggle buttons need `aria-label` (see §4.2).
- Drawer open/close driven by `inspector-open` class on `globalRightInspector`
  — ensure focus moves into the drawer on open and returns to the rail trigger
  on close (mirror `dashboard_mockup.html:1184-1196`).
- Target sizing: 44×44px minimum hit area (CTA already satisfies via padding;
  ensure close/fullscreen buttons meet it — `.rail-sheet-close` is 30px, needs
  expansion to 44px or an inset expander).
- If a live map is ever embedded: `.map-frame` should carry `role="img"` +
  descriptive `aria-label` (mockup `panels_overview_mockup.html:578`:
  `"Map showing 4 saved locations and 1 active trip route in the Sierra Nevada
  region"`), and `.map-ctrl-btn` must keep `aria-label` (zoom in/out, my
  location).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
Step 1) instead of reading `localStorage` at mount time.

### 5.1 Replace the data read
- Delete the `localStorage` fallback logic in `_mapPanelReadHome()` (the
  canonical `user_location_coords` / `user_location_name` reads AND the legacy
  `td_home_location` read — lines 62–82).
- New `_mapPanelReadHome(props)` returns `window.appDataStore.getMapData()`
  (the store key for the home-location/map collection). Keep the same defensive
  shape (`{ lat, lon, name }`, `null` coords on miss) and keep the `props`
  override (lines 57–59) so `globalShowPanel('map', {lat,lon,name})` still works.
- The store must populate the map/home-location data during `preloadAppData()`
  by reading the canonical `user_location_coords` + `user_location_name`
  localStorage pair once (and the legacy `td_home_location` as fallback). The
  panel no longer owns that read.
- `getMapData()` likely reuses the same home-location shape the favourites/places
  store already tracks; do NOT synthesize coordinates — the store carries the
  real values from `localStorage`.

### 5.2 Keep everything else identical
- Markup builder `_buildBodyHtml(props)` (93) — **unchanged** (modulo token
  swap per §4.1). It renders purely from the `home` object; swapping the source
  is invisible.
- Event wiring (CTA → `globalOpenMapView`) — **unchanged** (lines 143–159).
- `unmount()` `MapService.close()` — **unchanged** (162–168).
- `.sheet-condensed` / `.sheet-full-only` split + `getContent` — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's home-location changes (user sets a new home base), the
  store's `subscribe()` should call the panel's `refresh()` if it is the
  currently mounted inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is
  inlined, not bundled). Access the store via `window.appDataStore`.
- Do NOT synthesize coordinates/names — the store carries real values from the
  canonical localStorage pair (and legacy fallback); the panel must never fake
  the home location.
- Do NOT add an external `.rail-sheet` stylesheet of its own — the drawer chrome
  is provided by the shell's shared `.rail-sheet` system (the panel only emits
  `.sheet-condensed` / `.sheet-full-only` content + optionally a header).

## 6. Acceptance for the migration

- [ ] `_mapPanelReadHome()` reads from `window.appDataStore.getMapData()`; no
      `localStorage` reads (`user_location_coords` / `user_location_name` /
      `td_home_location`) remain in the panel.
- [ ] `preloadAppData()` in `appDataStore` reads the home-location pair once
      (canonical keys + legacy fallback) and exposes `getMapData()`.
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba/hex), drawer
      wrapped in `.rail-sheet` with working fullscreen toggle +
      `.sheet-condensed`/`.sheet-full-only` switch, CTA keeps `aria-label`.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] "Open Full Map" CTA + empty/set states + `getContent('map')` still work;
      `props` lat/lon override still honored.
- [ ] Panel tests still pass; add a store-backed test asserting the panel
      renders from `appDataStore.getMapData()`.

## 7. Cross-references
- Repository: home-location contract from Phase 104 PR-N
  (`globalRequestHomeLocation` / `globalHandleLocationBadgeClick` in
  `Onboarding/Client_Onboarding.html`); map view opener `window.globalOpenMapView`
  (`Component_MapView.html:1039`).
- Store: `src/stores/appDataStore.mjs`.
- Sibling panels following the same adapter pattern: `GearClosetPanel.mjs`,
  `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`, `PreferencesPanel.mjs`,
  `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`, `WidgetPanel.mjs`,
  `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`, `DiscoveryPanel.mjs`,
  `HistoryPanel.mjs`, `SetLocationPanel.mjs`, `FavouritesPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (`.rail-sheet` chrome
  `:640-675`, focus JS `:1174-1229`, Set Home Base `:2885-2935`),
  `proposal/panels_overview_mockup.html` (`.map-*` frame/pins `:91-109`, map
  region `:567-618`).
