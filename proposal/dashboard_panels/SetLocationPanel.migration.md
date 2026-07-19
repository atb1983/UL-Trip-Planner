# SetLocationPanel — Migration Companion (current → data-driven design)

> `src/panels/SetLocationPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`SetLocationPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel lets the user set / search / confirm the trip **home base location**
that powers sunrise/sunset, weather, lunar phase, and nearby-trailhead features.

It has two modes:

- **Condensed** (`.sheet-condensed`): a status chip (`#10b981` "Location set" +
  home name + coords, OR a "No home location set" empty state) + a single
  `#set-location-open-full` CTA ("Set Location" / "Change Location").
- **Full-only** (`.sheet-full-only`): expanded readout of lat/lon (6-dp) + the
  explanatory copy about what the home base powers. This block is hidden in
  condensed/drawer mode.

The CTA calls `window.globalRequestHomeLocation()` (the canonical Phase 104 PR-N
geolocation prompt) and falls back to mounting the Map panel if that function is
absent. The panel does NOT itself render the search/suggestion UI from the
mockup's `sheet-set-location` sheet (see §4 — that is a separate surface the
dashboard renders); `SetLocationPanel.mjs` is the lighter inspector-adapter view.

## 2. Current data source (the part that changes)

`_readHome()` (lines 26–56) is the **only** data entry point:

1. **Primary (canonical Phase 104 PR-N keys):**
   - `localStorage['user_location_coords']` — JSON `{ lat:number, lon:number }`.
   - `localStorage['user_location_name']` — string.
2. **Fallback (legacy):** `localStorage['td_home_location']` — JSON
   `{ lat:number, lon?:number, city?:string, name?:string }`.

Both reads are defensive (`try/catch`, never throws). The returned object is
shaped as:

```
{ lat: number | null, lon: number | null, name: string }
```

There is **no repository and no `window` service read** today — the panel reads
raw `localStorage` directly and owns the coordinate-resolution logic (mirroring
`ChromeMounts._resolveHomeCoords()` + `MapPanel._mapPanelReadHome()`, per the file
header at lines 3–11). For the data-driven migration, the home location should be
warmed into `window.appDataStore` once at boot (alongside favourites / places),
and this panel should stop touching `localStorage` itself.

## 3. Mount contract (keep as-is)

Exposed on `window.SetLocationPanel` (line 167):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildHtml(props), wires CTA
  unmount(),                // no-op (layout lives on inner HTML, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('setLocation'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the returned
string so `InspectorSlot.unmountCurrent()` resets innerHTML cleanly with no style
leak to sibling panels. The current `.mjs` does **not** wrap the body in a
`.rail-sheet` chrome (no close / fullscreen-toggle buttons) — see §4.3 for the gap.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`SetLocationPanel.mjs` hardcodes raw inline styles (e.g. `#f8fafc`, `#94a3b8`,
`rgba(255,255,255,.06)`, `rgba(6,182,212,.08)`) and has **no hover/focus states,
no `.rail-sheet` chrome, and no design tokens**. The migration must bring the
panel in line with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw hex/rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.
- `#f8fafc` → `var(--text-primary)`; `#94a3b8` → `var(--text-secondary)`;
  `#64748b` → `var(--text-tertiary)`; `#10b981` → `var(--success)`;
  `#06b6d4` → `var(--accent)`.

### 4.2 Status chip (currently inline in `.mjs`)
Mockup `dashboard_mockup.html:176-185` (`.chip` + `.chip.ok`): green `--success`
bg/border/text with a `.dot` (glow). The `.mjs` (lines 71–78) inlines a green chip
with a manual dot — keep the visual but prefer the shared `.chip.ok` class so it
stays consistent with other dashboard chips.

### 4.3 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:640-675` + `2874-2883`: the inspector drawer uses a
`.rail-sheet` wrapper with:
- Head: `.rail-sheet-head` (`padding:16px 20px; border-bottom:1px solid var(--border)`)
  with title `.h` (font 16px/800) + `.sub` (11px/600 `--text-secondary`).
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, `--text-secondary`).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label + icon;
  `.fs-ico` rotates 180° on `.rail-sheet.fullscreen`; `.fs-exit-label` shown on
  fullscreen; the toggle itself hidden on fullscreen).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper or the close/fullscreen-toggle buttons**,
  so the full-only block is never shown and there is no expand control. Migration
  should wrap the body in `.rail-sheet` and add `.rail-sheet-close` +
  `.rail-sheet-full` so the condensed→fullscreen UX from the mockup actually works.

### 4.4 The full Set-location sheet (UX reference, separate surface)
`proposal/dashboard_mockup.html:2874-2941` is the **full Set-location sheet** (the
dashboard renders this directly, NOT via `SetLocationPanel.mjs`). The mockup's
search/location UI that `SetLocationPanel.mjs` should harmonize with:
- Search field `.loc-search` (`dashboard_mockup.html:613`): `display:flex;
  gap:8px; background:rgba(255,255,255,0.04); border:1px solid var(--border);
  border-radius:10px; padding:10px 12px;`; input `.loc-search-input` (flex:1,
  transparent, `color:var(--text-primary)`, 13px, `::placeholder` =
  `var(--text-tertiary)`).
- "Use my location" button `.loc-use-me` (`:617`): full-width, `padding:10px 12px`,
  `border-radius:10px`, `color:var(--accent)`, `background:rgba(6,182,212,0.08)`,
  `border:1px solid rgba(6,182,212,0.22)`; hover `.loc-use-me:hover {
  background:rgba(6,182,212,0.14); }` (`:618`).
- Result list `.loc-list` (`:619`): `display:flex; flex-direction:column; gap:8px;`.
- Result row `.loc-item` (`:620`): `display:flex; gap:12px; width:100%; text-align:left;
  padding:10px 12px; border-radius:10px; background:rgba(255,255,255,0.03);
  border:1px solid var(--border); transition:all 0.15s ease;` + **hover**
  `.loc-item:hover { border-color:rgba(6,182,212,0.35); background:rgba(255,255,255,0.05); }`
  (`:621`).
- `.loc-item-ico` (`:622`): `34×34px; border-radius:8px; background:rgba(255,255,255,0.05);
  font-size:17px; flex-shrink:0;`.
- `.loc-item-name` (`:624`): `font-weight:800; font-size:12px; color:var(--text-primary);`.
- `.loc-item-meta` (`:625`): `font-size:10.5px; color:var(--text-secondary); margin-top:2px;`.
- `.loc-item-add` (`:626`): uppercase 10px 800 accent pill.
- `.loc-map-placeholder` (`:627`): dashed map drop-zone, `min-height:180px`.

This is the destination of a future "Open full location picker" CTA. The migration
of `SetLocationPanel.mjs` should NOT rebuild this surface, but its condensed/full
view tokens + structure must stay visually compatible with it.

### 4.5 Search input in other panels (harmonization reference)
For focus-ring consistency, mirror the `.gc-search:focus` state
(`dashboard_mockup.html:812`): `border-color:rgba(6,182,212,0.5); box-shadow:0 0 0
3px rgba(6,182,212,0.12);`. If `SetLocationPanel.mjs` ever gains a search input, it
must use this focus treatment — the current `.mjs` has no `<input>` at all.

### 4.6 Accessibility (from AGENTS.md §3/§6)
- CTA (`#set-location-open-full`, line 98) is a `<button>` — keep `aria-label`
  (e.g. "Set home base location" / "Change home base location").
- If a search input is added, it needs a real `<label>`/aria-label (mockup uses
  `aria-label="Search location"` — `dashboard_mockup.html:2889`).
- Result rows (`.loc-item`) are `<button>` with `data-set-home` — keep accessible names.
- Close / fullscreen-toggle buttons (added in §4.3) need `aria-label`.
- Drawer open/close is driven by `inspector-open` on `globalRightInspector` —
  ensure focus moves into the drawer on open and returns to the rail trigger on
  close.
- Target sizing: 44×44px minimum hit area (the CTA height is ~36px after padding —
  ensure it meets 44px; close/fullscreen buttons are 30px and must be enlarged to
  ≥44px per WCAG 2.5.5).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `localStorage` at mount time.

### 5.1 Replace the data read
- Delete the `localStorage` read + `JSON.parse` + legacy `td_home_location` fallback
  logic in `_readHome()` (lines 26–56).
- New `_readHome()` returns `window.appDataStore.getHomeLocation()` (the store's
  warmed home-base object, shape `{ lat, lon, name }`; `null`/`null` on miss). The
  name "getLocations()" is reserved for the favourites/places collection — use a
  distinct `getHomeLocation()` accessor for the single home base.
- The store must populate the home location during `preloadAppData()` by reading
  the canonical `user_location_coords` / `user_location_name` (and legacy
  `td_home_location`) keys **once**. The panel no longer owns that read.

### 5.2 Keep everything else identical
- Markup builder `_buildHtml` (58) — **unchanged structure**; only the data source
  of `home` swaps. Rendered output for the same input data must be equivalent.
- Event wiring (CTA → `window.globalRequestHomeLocation()` → fallback
  `globalRightInspector.mountPanel('map')`) — **unchanged** (lines 141–156).
- `.sheet-condensed` / `.sheet-full-only` split — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's home location changes (user sets/changes it via geolocation or
  map), the store's `subscribe()` should call the panel's `refresh()` if it is the
  currently mounted inspector panel. No per-mount re-fetch / no `localStorage`
  touch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT re-introduce `localStorage` reads in the panel — the store owns the
  canonical keys; the panel reads `window.appDataStore` only.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT rebuild the full `sheet-set-location` search/suggestion surface inside
  this panel — that is the dashboard's separate `.rail-sheet` (§4.4). This panel
  stays the lighter adapter view.

## 6. Acceptance for the migration

- [ ] `_readHome()` reads from `window.appDataStore.getHomeLocation()`, no
      `localStorage` reads in the panel.
- [ ] `preloadAppData()` in `appDataStore` reads the canonical
      `user_location_coords` / `user_location_name` (+ legacy `td_home_location`)
      keys once and exposes them via `getHomeLocation()`.
- [ ] Mockup UI/UX preserved: design tokens used (not raw `#f8fafc`/`rgba(...)`),
      status chip uses shared `.chip.ok` class, drawer wrapped in `.rail-sheet`
      with working close + fullscreen toggle + `.sheet-condensed`/`.sheet-full-only`
      switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] CTA → `globalRequestHomeLocation()` + map fallback still works.
- [ ] a11y: CTA + (new) close/fullscreen buttons have `aria-label`; 44px targets met.
- [ ] `panel-content.tests.js` (SetLocationPanel) still passes; add a store-backed
      test asserting the panel renders from `appDataStore.getHomeLocation()`.

## 7. Cross-references
- Repository / source of canonical keys: the same localStorage keys are resolved by
  `ChromeMounts._resolveHomeCoords()` and `MapPanel._mapPanelReadHome()` (see
  `SetLocationPanel.mjs:22-25`).
- Related repo: `src/repositories/FavoritePlacesRepository.mjs` (favourites/places
  collection — used by `getLocations()` elsewhere; distinct from `getHomeLocation()`).
- Store: `src/stores/appDataStore.mjs`.
- Geolocation handler reused by this panel: `globalRequestHomeLocation()`
  (Phase 104 PR-N, `Onboarding/Client_Onboarding.html`).
- Sibling panels following the same adapter pattern: `GearClosetPanel.mjs`,
  `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`, `PreferencesPanel.mjs`,
  `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`, `WidgetPanel.mjs`,
  `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`, `DiscoveryPanel.mjs`,
  `HistoryPanel.mjs`, `FavouritesPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (set-location sheet
  `2874-2941`, search tokens `613-628`, drawer chrome `640-675`, status chip
  `176-185`, focus ring `812`), `proposal/panels_overview_mockup.html` (map search
  `102-109`, fav search `113`), `proposal/trip_designer_mockup.html` (location
  input `.location-input` `425-435`, actions `296-304`).
