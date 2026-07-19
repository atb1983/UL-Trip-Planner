# DiscoveryPanel — Migration Companion (current → data-driven design)

> `src/panels/DiscoveryPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`DiscoveryPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders the user's saved destinations (discovery/suggestions content)
in two modes:

- **Condensed** (`.sheet-condensed`): header (🧭 "Discovery" + subtitle) + a 3-stat
  row (Saved / Regions / Active) + up to 3 top `.disc-card` destinations + "Open
  Full Discovery" CTA.
- **Full-only** (`.sheet-full-only`): a category breakdown chip row + up to 24
  `.disc-card` destination feed + helper copy. This block is hidden in
  condensed/drawer mode.

Clicking a `.disc-card` calls `window.globalSelectLocation(name, lat, lon)`
(populates the trip planner location input + triggers `globalRefreshMissionData`)
then closes the inspector. The footer CTA (`#discovery-panel-open-full`) calls
`window.globalRightInspector.mountPanel('favourites')` to open the full feed in
the Favourites panel. The panel header/hero is currently a plain inline-styled
block — it does NOT carry the mockup's `.disc-hero` gradient or `.disc-map`.

## 2. Current data source (the part that changes)

`_readPlaces()` (lines 27–48) is the **only** data entry point:

1. **Primary:** `window.FavoritePlacesRepository.getAll()` — the P5.x canonical
   repository (`src/repositories/FavoritePlacesRepository.mjs`).
2. **Fallback:** `localStorage['td_favourite_places']` — mirror written by the
   legacy `FloatingFavouriteLocations` widget + V2 panel.

Both reads are defensive (`try/catch`, never throws). The returned array items are
shaped as:

```
{ id | _id, name | locationName | city, region, country, lat:number, lon:number, icon?, tags?:string[], category? }
```

Helpers:
- `_esc(s)` (17) — HTML-escape for all interpolated values (used in every builder).
- `_thumbForPlace(p)` (53) — `p.icon` (sliced to 2 chars) OR a **synthesized**
  terrain emoji from `p.tags` (mountain/lake/forest/beach/desert/park/city) OR
  `📍`. **Deviation vs FavouritesPanel:** this panel *does* synthesize terrain
  emojis from tags, while FavouritesPanel deliberately does not. Keep this
  behaviour but source the same real `icon`/`tags` from the store.
- `_placeCardHtml(p, index)` (73) — single destination card (see §4 for the
  mockup mismatch).

## 3. Mount contract (keep as-is)

Exposed on `window.DiscoveryPanel` (line 262):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildHtml(props), wires events
  unmount(),                // no-op (layout lives on inner wrapper, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('discovery'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the markup string
returned by `_buildHtml` (115) so `InspectorSlot.unmountCurrent()` resets
innerHTML cleanly with no style leak to sibling panels. The drawer chrome
(`.rail-sheet` / `.rail-sheet-head` / `.rail-sheet-close` / `.rail-sheet-full`) is
supplied by the shell, not by this panel — the panel only emits the body content.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`DiscoveryPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.025)`,
explicit `padding:10px`, hardcoded `#f8fafc`/`#94a3b8` colors) and has **no
hover/focus states, no `.rail-sheet` chrome, no `.disc-hero` gradient, and no
design tokens**. The migration must bring the panel in line with the mockup's
design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Card spec (`.disc-card`)
Mockup `dashboard_mockup.html:851-858`:
- List/gap: `.disc-list { display:flex; flex-direction:column; gap:8px; }`
- Card: `display:flex; gap:12px; align-items:center; padding:11px 13px;
  border-radius:12px; background:rgba(15,23,42,0.4); border:1px solid
  rgba(255,255,255,0.06); transition:all 0.15s ease;`
- **Hover (currently MISSING in .mjs):** `.disc-card:hover {
  border-color:rgba(6,182,212,0.30); transform:translateX(2px); }` — the current
  `.mjs` has only `transition:all .15s ease` and no hover rule.
- Thumb: `.disc-thumb { width:44px; height:44px; border-radius:10px; flex-shrink:0;
  display:flex; align-items:center; justify-content:center; font-size:22px;
  background:linear-gradient(135deg, rgba(6,182,212,0.20), rgba(167,139,250,0.18)); }`
  — the `.mjs` uses a 36px amber gradient (`rgba(245,158,11,...)`), a deviation;
  align to the mockup cyan/violet gradient OR keep amber only if intended.
- Name: `.disc-name { font-family:'Outfit'; font-weight:800; font-size:13px; }`
- Meta: `.disc-meta { font-size:10.5px; color:var(--text-tertiary); margin-top:2px; }`
- Tags: `.disc-tags { display:flex; gap:4px; margin-top:5px; flex-wrap:wrap; }` +
  `.disc-tag { font-size:8.5px; font-weight:800; letter-spacing:0.4px;
  text-transform:uppercase; padding:2px 6px; border-radius:4px;
  background:rgba(255,255,255,0.05); color:var(--text-secondary); }` — the `.mjs`
  uses pill-style `border-radius:999px` tags at 9px, a deviation; align to the
  mockup 4px uppercase tag style.
- Distance column: `.disc-dist` (`.d` accent `var(--accent)`, `.u` tertiary) —
  present in the mockup card but **absent** from the `.mjs` card builder; the mockup
  shows a `km` distance per POI. The `.mjs` has no distance field (it lacks
  geo-context). Adding it would require store/geo support — flag, do not invent.

### 4.3 Hero (`.disc-hero`) — currently absent in the panel
Mockup `dashboard_mockup.html:847`, `4315-4321`:
- `.disc-hero { display:flex; align-items:center; gap:12px; padding:12px 14px;
  border-radius:12px; background:linear-gradient(135deg, rgba(16,185,129,0.10),
  rgba(6,182,212,0.06)); border:1px solid rgba(16,185,129,0.22); margin-bottom:14px; }`
  with a `.pin` (24px) + a title + "N spots within M km" sub-line.
- The `.mjs` emits a plain header (`🧭 Discovery` + "Explore destinations and
  recommendations") instead of the `.disc-hero`. Migration should wrap the header
  in `.disc-hero` to match the mockup; the "N spots / radius" copy needs geo
  context not currently in the store — render the title but keep the sub-line
  generic if geo is unavailable.

### 4.4 Map (`.disc-map`) — full-only mockup chrome
Mockup `dashboard_mockup.html:862-866`, `4337-4345`: the full-only view has a
`200px` `.disc-map` (grid-bg + terrain radial gradients + `.me` "you are here" +
`.poi` markers) and a `.disc-radius` chip row (Trailheads/Camps/Water/Peaks,
"Radius: 30 km"). The current `.mjs` full-only view has **no map and no radius
chips** — it is a category-breakdown + card feed. The map is a separate surface
requiring geo data; the migration of `DiscoveryPanel.mjs` should NOT rebuild the
map but the body must stay compatible if a later PR adds it.

### 4.5 Drawer chrome (`.rail-sheet`) — supplied by shell
Mockup `dashboard_mockup.html:640-675`, `4302-4311`: the inspector drawer uses a
`.rail-sheet` wrapper with `.rail-sheet-head` (`.h` title + `.sub`), a close
button `.rail-sheet-close` (30px, `border-radius:8px`, secondary text, with
`:hover` to `--text-primary`), and a fullscreen toggle `.rail-sheet-full`
(uppercase 10px 800 label, icon rotates on `.rail-sheet.fullscreen`).
- `.sheet-full-only { display:none; }` by default.
- `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
- `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks;
the `.rail-sheet` wrapper + fullscreen toggle are provided by the shell's
`InspectorSlot`, so the condensed→fullscreen switch already works in the shell
even though the panel markup lacks it.

### 4.6 Accessibility (from AGENTS.md §3/§6)
- Cards are `<button>` (already correct) — keep `aria-label` = name + location
  (the `.mjs` sets `aria-label="name"` at line 92; ideal is name + loc — flag).
- Drawer open/close driven by `inspector-open` class on `globalRightInspector` —
  ensure focus moves into the drawer on open and returns to the rail trigger on
  close.
- Target sizing: 44×44px minimum hit area (the 36px thumb + card already satisfy;
  ensure any close/fullscreen buttons in shell meet it).
- Active states (`:focus-visible`) must be styled for the cards once hover is added.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `FavoritePlacesRepository` / localStorage at mount time.

### 5.1 Replace the data read
- Delete the `FavoritePlacesRepository` + `localStorage` fallback logic in
  `_readPlaces()`.
- New `_readPlaces()` returns `window.appDataStore.getDiscovery()` (or
  `getFavourites()`-adjacent — discovery renders the saved-places collection, NOT
  trips). Keep the same defensive shape (array of the object in §2; empty array on
  miss).
- The store must populate discovery/favourites during `preloadAppData()` by calling
  `FavoritePlacesRepository.getAll()` once. The panel no longer owns that fetch.

### 5.2 Keep everything else identical
- Markup builder `_buildHtml` (115) + `_placeCardHtml` (73) — **unchanged** logic;
  it already renders purely from the `places` array. Swapping the source is
  invisible to the builder.
- Event wiring (card `globalSelectLocation` + close, CTA
  `globalRightInspector.mountPanel('favourites')`) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split + `mount` / `unmount` / `refresh` /
  `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's favourites/discovery change (user adds/removes a place), the
  store's `subscribe()` should call the panel's `refresh()` if it is the currently
  mounted inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize thumbnails/tags beyond what `_thumbForPlace` already does — the
  store carries real `icon`/`tags` from the repository; keep the terrain-emoji
  synthesis only as a fallback (current behaviour), do not invent new fake geo
  data (distances/map/radius) the store does not provide.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.

## 6. Acceptance for the migration

- [ ] `_readPlaces()` reads from `window.appDataStore`, no `FavoritePlacesRepository`
      / `localStorage` fallback in the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches favourites/discovery once (via
      `FavoritePlacesRepository.getAll()`).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), `.disc-card` hover
      state present (`.disc-hero` gradient header wrapped, card radius 12px / gap
      8px / cyan-hover), drawer uses `.rail-sheet` chrome with working
      fullscreen toggle + `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] Card select (`globalSelectLocation`) + CTA (`mountPanel('favourites')`) + close
      still work.
- [ ] `panel-content.tests.js` (DiscoveryPanel) still passes; add a store-backed test
      asserting the panel renders from `appDataStore.getDiscovery()`.

## 7. Cross-references
- Repository: `src/repositories/FavoritePlacesRepository.mjs`
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`,
  `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`,
  `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (`.disc-*` styles @ 846–866;
  discovery `.rail-sheet` @ 4302–4364; `.rail-sheet` chrome @ 640–675),
  `proposal/panels_overview_mockup.html`.
