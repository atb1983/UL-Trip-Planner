# GearOptimizerPanel — Migration Companion (current → data-driven design)

> `src/panels/GearOptimizerPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`GearOptimizerPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.

The panel renders **gear closet stats** (not a full rules editor):
- **Item count**, **total weight** (kg), and a **category breakdown** (top 6
  categories with per-category item counts).
- A "Gear Optimizer" header with the subtitle "Pack weight analysis · Enter full
  screen to view rules table".
- An empty-state ("No gear in your closet yet.") when the library is empty.
- A fullscreen-only block (`.sheet-full-only`) showing a **Rules Engine Table**
  which lazy-loads its HTML from the server (`window.API.rpc('getGearLogicHtml', …)`).

**Note from the file header (A.6 closeout, lines 15–22):** the inspector slot
IS the full view. Gear Optimizer has NO separate full-view destination, so there
is deliberately **no "Open Full Optimizer" CTA** (calling `globalShowPanel`
`'gear-optimizer'` would loop back to the same panel). This differs from
FavouritesPanel, which keeps a footer CTA.

An optional `designingContext: true` prop (set by `RailMounts.mjs` designing-mode
handler) prepends a **purple "← Back to Trip Designer" bar** (T.15, lines 44–47)
that closes the inspector and flips `globalShellMode` back to `'designing'`.

## 2. Current data source (the part that changes)

The stats are computed inline inside `_gearOptimizerPanelBuildBodyHtml()`
(lines 49–68). The **only** data entry point is:

1. **Primary:** `window.GearRepository.getAll()` (lines 53–56) — the P4 canonical
   repository (`src/repositories/GearRepository.mjs`).
2. **No localStorage fallback** — the try/catch at lines 53–68 simply leaves
   `totalItems = 0` on any failure (rendering the empty-state).

**Gap alert:** the current `.mjs` calls `repo.getAll()` **synchronously** (line 56)
and reads `.length` / `.weight` / `.category` off each row. But the real
`GearRepository.getAll()` is **async** in `GearRepository.mjs` (the repo exposes
`getGearLibraryFull()` at line 236, an async `await`-based reader). Reading it
synchronously at mount time yields a Promise, not an array, so the stats are
computed from a non-array and fall through to the empty-state. This is the core
bug the data-driven migration fixes: the store warms the library **once, async, at
boot**, and the panel reads the resolved array.

**Item shape** consumed by the panel (from the stats loop, lines 59–65):
```
{ weight:number, category:string }   // line 61–64
```
The migration should consume the normalized library shape returned by
`GearRepository.getGearLibraryFull()` (lines 262–296 of `GearRepository.mjs`),
which shapes each item as:
```
{ item|name, weight:number, category:string, brand, description, tags:string[],
  markedAsWeightType, isWorn, isConsumable, unit, … }
```
Helpers used by the builder:
- `_escG(str)` (referenced at line 85) — HTML-escapes category labels.
- `totalWeight / 1000` → kg (line 78), `.toFixed(1)`.
- Category tally via `categories[cat] = (categories[cat]||0) + 1` (line 64);
  `cat = item.category || 'Other'` (line 63).

## 3. Mount contract (keep as-is)

Exposed on `window.GearOptimizerPanel` (lines 172–178):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _gearOptimizerPanelBuildBodyHtml(props), wires events
  unmount(),                // no-op (layout lives on inner markup, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('gear-optimizer'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the returned
HTML (lines 96–119) so the flex-column layout still works and
`InspectorSlot.unmountCurrent()` resets innerHTML cleanly with no style leak to
sibling panels. The fullscreen-only block's async `getGearLogicHtml` RPC is wired
in `gearOptimizerPanelMount` (lines 147–166) and must stay unchanged.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`GearOptimizerPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.06)`,
explicit `padding:12px 20px`, literal `#94a3b8` / `#f8fafc` text colors) and has
**no hover/focus states, no `.rail-sheet` chrome, and no design tokens**. The
migration must bring the panel in line with the mockup's design system, not just
rewire the data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set (and the `.rail-sheet`
rules at lines 640–675):
- Surfaces: `var(--border)`, `var(--border-soft)` (already referenced at line 113),
  `var(--text-primary)`, `var(--text-secondary)`, `var(--text-tertiary)`,
  `var(--accent)` (cyan `#06b6d4`), `var(--critical)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:3777-3786` shows the **full Gear Optimizer sheet**
is wrapped in `.rail-sheet` with:
- `.rail-sheet-head` (line 3780): title `🎯 Gear Optimizer` + `sub` "18 rules
  active", a `.rail-sheet-full` fullscreen toggle (line 3783, `aria-label="Toggle
  full screen"`, icon rotates on `.fullscreen`), and a `.rail-sheet-close` (line
  3784, `aria-label="Close Gear Optimizer"`).
- `.rail-sheet-close` / `.rail-sheet-full` (lines 656–659): `background:
  rgba(255,255,255,0.06); border:1px solid var(--border); color:
  var(--text-secondary); height:30px; border-radius:8px;` + hover
  (`color:var(--text-primary); border-color:rgba(255,255,255,0.18)`).
- **Condensed vs fullscreen switching** (lines 673–675):
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`

**Gap alert:** the current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only`
blocks (lines 96, 106) but **without the `.rail-sheet` wrapper or the fullscreen
toggle button**, so the full-only Rules Engine block is never shown and there is no
expand control. Migration should, like FavouritesPanel, wrap the body in
`.rail-sheet` and add the `.rail-sheet-full` toggle so the condensed→fullscreen UX
from the mockup actually works. (The actual full-screen rules table markup/JS in
`dashboard_mockup.html:3777-4210` is the **destination** surface — the panel's
`.sheet-full-only` block lazy-loads equivalent HTML via `getGearLogicHtml`; the
panel migration should NOT rebuild the full table, only provide the chrome + switch.)

### 4.3 Condensed stats spec
Mockup `dashboard_mockup.html:3808-3831` (`.sheet-condensed` of the real sheet)
uses a `mini-stats` / `mini-section` / `mini-row` system (Rules, Firing now,
Adjusted; rule match-rate bars; firing-on-next-trip list). The current `.mjs`
condensed block (lines 96–103) instead shows a simpler **Items / Total Weight /
category breakdown** — this is the panel's own stat surface, consistent with its
file-header purpose ("item count, total weight, and category breakdown"). The
migration should **keep the panel's item/weight/category stats** (that is the
panel's contract) but adopt the mockup's **visual tokens** (surface borders,
`var(--text-secondary)` labels, `var(--text-primary)` values, 20px/12px padding
density) and add **row hover** to the category breakdown lines.

### 4.4 Stat chips / rules-engine tokens (full-only block)
When rendering the `.sheet-full-only` Rules Engine area, the mockup defines the
`.go-*` design system (`dashboard_mockup.html:735-821`):
- `.go-hint` (735): `font-size:11px; color:var(--text-secondary);
  background:rgba(6,182,212,0.06); border:1px solid rgba(6,182,212,0.18);
  border-radius:10px; padding:8px 12px;`
- `.go-table-wrap` (737): `border:1px solid var(--border); border-radius:16px;
  background:rgba(255,255,255,0.02); box-shadow:0 8px 28px rgba(0,0,0,0.18);`
- `.go-table tbody tr:hover` (747): `background:rgba(6,182,212,0.07);`
- `.go-act` / `.go-temp` / `.go-loadout` (749–759): pill chips per activity/temp/
  loadout, each `border-radius:999px; font-weight:800; font-size:11-12px;`
- `.go-view` / `.go-view.on` (771–774): view-switch tabs (table/digest/grouped).
- Target sizing: `.go-ic` is `32px` (desktop) / `28px` (mobile, line 799/821) —
  satisfies the 44×44px hit-area guideline with padding.

**Gap alert:** the current `.mjs` full-only block (lines 106–119) is a placeholder
spinner ("Fetching rules configuration from server…") inside a generic bordered
box — it does not use the `.go-*` tokens. Once `getGearLogicHtml` returns mockup-
aligned HTML, the loaded markup will carry the tokens; the panel's job is to supply
the `.rail-sheet` chrome + `.sheet-full-only` switch so that markup renders in the
right place.

### 4.5 Accessibility (from AGENTS.md §3/§6)
- Close / fullscreen-toggle buttons need `aria-label` (the mockup provides them at
  lines 3783–3784).
- Drawer open/close is driven by the `inspector-open` class on `globalRightInspector`
  — ensure focus moves into the drawer on open and returns to the rail trigger on
  close.
- Target sizing: 44×44px minimum hit area (ensure close/fullscreen buttons meet
  it — mockup `.rail-sheet-close`/`.rail-sheet-full` are 30px tall, so add
  vertical padding or min-height to reach 44px).
- The purple "Back to Trip Designer" CTA (line 46) should be a `<button>` with a
  descriptive `aria-label` (it currently is a `<button>` but lacks one).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `GearRepository` synchronously at mount time.

### 5.1 Replace the data read
- Delete the `window.GearRepository.getAll()` synchronous read block in
  `_gearOptimizerPanelBuildBodyHtml()` (lines 53–68).
- New stats source: `window.appDataStore.getGearLibrary()` — returns the resolved
  gear-library array (normalized shape from `GearRepository.getGearLibraryFull()`,
  see §2). Keep the same defensive shape (array; empty array on miss → empty-state).
- The store must populate the gear library during `preloadAppData()` by calling
  `GearRepository.getGearLibraryFull()` once (async, awaiting it properly). The
  panel no longer owns that fetch. This extends the store's current favourites-only
  scope (see `src/stores/appDataStore.mjs:5-6`) with a parallel `_gearLibrary`
  field + `getGearLibrary()` getter + `refresh()` invalidation, mirroring
  `getFavourites()` / `_favourites` exactly.

### 5.2 Keep everything else identical
- Markup builder `_gearOptimizerPanelBuildBodyHtml` (line 43) — **unchanged** logic
  (it renders purely from the `totalItems`/`categories` aggregates; swapping the
  source is invisible). The design-token / hover / `.rail-sheet` cosmetic upgrades
  in §4 are additive and must not alter the computed stats.
- Event wiring (T.15 back-to-designer bar at lines 133–145; async
  `getGearLogicHtml` RPC at lines 147–166) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split (lines 96, 106) — **unchanged**
  (add the `.rail-sheet` wrapper around them per §4.2, but the inner blocks stay).
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.
- No "Open Full Optimizer" CTA is added (A.6 closeout, §1).

### 5.3 Refresh wiring
- When the store's gear library changes (user adds/edits/removes a closet item),
  the store's `subscribe()` should call the panel's `refresh()` if it is the
  currently mounted inspector panel. No per-mount re-fetch — `getGearLibrary()`
  returns the cached, already-resolved array synchronously.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize stats — the store carries the real library from
  `GearRepository.getGearLibraryFull()`; the panel only aggregates weight/category.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT rebuild the full Rules Engine table in this panel — `getGearLogicHtml`
  already lazy-loads that surface; the panel supplies chrome + the
  `.sheet-full-only` switch only.

## 6. Acceptance for the migration

- [ ] Stats source reads from `window.appDataStore.getGearLibrary()`, no
      `GearRepository.getAll()` synchronous read in the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches the gear library once (via
      `GearRepository.getGearLibraryFull()`, awaited async) and exposes
      `getGearLibrary()`.
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), category rows get
      hover state, panel wrapped in `.rail-sheet` with working fullscreen toggle +
      `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data (stats
      values unchanged).
- [ ] T.15 back-to-designer bar + close + fullscreen toggle still work;
      `getGearLogicHtml` RPC still loads in the full-only block.
- [ ] `panel-content.tests.js` (GearOptimizerPanel) still passes; add a store-
      backed test asserting the panel renders stats from
      `appDataStore.getGearLibrary()`.

## 7. Cross-references
- Repository: `src/repositories/GearRepository.mjs` (`getGearLibraryFull()` at line
  236; `getAll` synchronous call is the legacy anti-pattern the migration removes).
- Store: `src/stores/appDataStore.mjs` (favourites-only today; gear-library
  extension to be added —  Step 1).
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
  (GearOptimizerPanel shares the gear source with `GearClosetPanel`.)
- Mockup reference: `proposal/dashboard_mockup.html` (Gear Optimizer sheet chrome
  at 3777–4210, `.rail-sheet` tokens at 640–675, `.go-*` tokens at 735–821),
  `proposal/panels_overview_mockup.html`.
