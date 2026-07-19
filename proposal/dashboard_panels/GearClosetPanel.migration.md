# GearClosetPanel — Migration Companion (current → data-driven design)

> `src/panels/GearClosetPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`GearClosetPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders the user's gear closet inventory summary in two modes:

- **Condensed** (`.sheet-condensed`): header (📦 title + `<n> items · <weight>`
  sub-line) + a 4-up Pack/Worn/Consumable/Total weight breakdown strip
  (`.gc-summary`) + a "Top Categories" list (first 5 categories with % counts)
  + a "Open Full Gear Closet" CTA button. An empty-closet state shows a 📦
  message instead.
- **Full-only** (`.sheet-full-only`): expanded 2-col Items/Total-Weight + Pack/Worn
  stat cards, and the **complete** category distribution list (all categories with
  % bars), plus a hint paragraph. This block is hidden in condensed/drawer mode.

Clicking the CTA (`#gear-closet-panel-open-full`) calls
`window.globalOpenGearClosetInline()` (launches the full inventory surface with
table/filters/editing). The data is the same source as `GearOptimizerPanel`
(`window.GearRepository.getAll()`).

## 2. Current data source (the part that changes)

`_readItems()` (lines 23–33) is the **only** data entry point:

1. **Primary:** `window.GearRepository.getAll()` — the canonical gear repository
   (`src/repositories/GearRepository.mjs`). The function is `async` but the panel
   calls it synchronously and treats the resolved value as an array (see Gap alert
   below).
2. **Fallback:** defensive `try/catch` returns `[]` on any failure — there is no
   secondary source (unlike FavouritesPanel, there is no `localStorage` mirror).

Both reads are defensive (`try/catch`, never throws). The returned array items are
shaped as (fields actually consumed by `_buildHtml`):

```
{
  weight:number,                 // grams; non-finite/non-number → treated as 0
  category:string,               // defaults to 'Other' when blank
  isWorn:boolean,               // worn weight bucket
  isConsumable:boolean,         // consumable weight bucket
  markedAsWeightType:number      // 1 = worn, 2 = consumable (alt bucket flag)
}
```

Bucket logic (lines 53–55): `isWorn === true` OR `markedAsWeightType === 1`
→ wornWeight; `isConsumable === true` OR `markedAsWeightType === 2` →
consumableWeight; else → packWeight.

Helpers:
- `_esc(s)` (17) — HTML-escape (names/categories are user data).
- `_fmtWeight(g)` (36) — `g` for <1000, else `(g/1000).toFixed(1) + ' kg'`.
- `_buildHtml(props)` (41) — pure render from the items array; aggregates weight
  totals + category counts, then emits both condensed + full-only blocks.

**Gap alert:** `_readItems()` calls the `async` `GearRepository.getAll()`
synchronously (line 28 `var all = repo.getAll();`) and immediately treats the
return as an array. If `getAll()` ever returns a Promise, `Array.isArray(all)`
is `false` and the panel silently renders empty. The migration to the warmed
`appDataStore` removes this race entirely: the store resolves the promise once at
boot and exposes a synchronous accessor.

## 3. Mount contract (keep as-is)

Exposed on `window.GearClosetPanel` (line 189):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildHtml(props), wires CTA click
  unmount: function() {},   // no-op (layout lives on inner wrapper, torn down with innerHTML)
  refresh: mount,           // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('gearCloset'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers are emitted **inside** `_buildHtml`
directly (the panel currently does NOT wrap them in an inner `.gc-panel-inner` or a
`.rail-sheet` — see Gap alert in §4.3). `InspectorSlot.unmountCurrent()` resets the
slot innerHTML cleanly with no style leak to sibling panels.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`GearClosetPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,0.06)`,
`color:#f8fafc`, `color:#94a3b8`, explicit `padding:16px 20px`) and uses a small
set of raw hex literals for weights (`#a78bfa` worn, `#f59e0b` consumable,
`#06b6d4` total). It has **no hover/focus states, no `.rail-sheet` chrome, and no
design tokens** for the drawer wrapper. The migration must bring the panel in line
with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba/hex)

From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces/borders: `var(--border)`, `var(--border-strong)`, `var(--bg-mid)`,
  `var(--bg-dark)`.
- Text: `var(--text-primary)`, `var(--text-secondary)`, `var(--text-tertiary)`.
- Accents: `var(--accent)` (cyan `#06b6d4`), `var(--accent-purple)`
  (`#a78bfa`), `var(--warning)` (`#f59e0b`), `var(--success)` (`#10b6d4`-green).

The panel must reference these tokens instead of copying literal colors, so it
follows the app theme (and any future light/dark adaptation) automatically. The
current hardcoded `#f8fafc`/`#94a3b8`/`#a78bfa`/`#f59e0b`/`#06b6d4` map
directly onto `var(--text-primary)` / `var(--text-secondary)` /
`var(--accent-purple)` / `var(--warning)` / `var(--accent)`.

### 4.2 Summary strip (`.gc-summary`) — design reference

Mockup `dashboard_mockup.html:962-967` (`.gc-summary` / `.gc-sum-cell`):
- `.gc-summary { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; }`
  (matches the panel's inline `grid-template-columns:1fr 1fr 1fr 1fr; gap:8px`).
- `.gc-sum-cell { background:rgba(0,0,0,0.22); border:1px solid var(--border);
  border-radius:12px; padding:10px 12px; display:flex; flex-direction:column; gap:3px; }`
- `.gc-sum-cell.total` gets a cyan→green gradient + accent border — the panel
  currently inlines a flat `#06b6d4` total value; prefer the shared token/gradient.
- Stat label `.gc-sum-k` uses `color:var(--text-tertiary); letter-spacing:.5px;
  text-transform:uppercase;` (the `.mjs` inlines `color:var(--text-tertiary,#64748b)`
  — drop the raw fallback once tokens are guaranteed).
- Value `.gc-sum-v { font-family:'Outfit'; font-weight:850; font-size:17px; }`.

**Gap alert (hover/focus missing):** the mockup `.gc-summary` cells have no hover,
but the panel's CTA button and any future interactive cells need `:hover` +
`:focus-visible` states (the `.mjs` CTA has none — see §4.3/§4.6).

### 4.3 Drawer chrome (`.rail-sheet`) — currently absent in the panel

Mockup `dashboard_mockup.html:640-675`: the inspector drawer uses a `.rail-sheet`
wrapper with:
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  hover → `color:var(--text-primary); border-color:rgba(255,255,255,0.18)` at
  line 659).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates on
  `.rail-sheet.fullscreen`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`

**Gap alert:** the current `.mjs` already emits `.sheet-condensed` /
`.sheet-full-only` blocks but **without the `.rail-sheet` wrapper or the
fullscreen toggle button**, so the full-only block is never shown and there is no
expand control. Migration should wrap the body in `.rail-sheet` and add the
`.rail-sheet-full` toggle so the condensed→fullscreen UX from the mockup actually
works (consistent with `FavouritesPanel.migration.md` §4.3).

### 4.4 Full gear closet view (UX reference, separate surface)

`proposal/panels_overview_mockup.html` + `dashboard_mockup.html:918-980` show the
**full gear closet panel** (not the drawer): a toolbar (`.gc-toolbar` with
`.gc-search` + `.gc-tabs` / `.gc-view-switch`), a master `.gc-table` of
`.gc-row` items with `.gc-cat-tag` chips and `.gc-wt-badge.pack/.worn/.consumable`,
plus `.gc-cards` list. This is the destination of the "Open Full Gear Closet" CTA
(`globalOpenGearClosetInline`). The migration of `GearClosetPanel.mjs` should NOT
rebuild this — it is a separate surface — but the condensed drawer's weight-bucket
colors (pack=accent, worn=accent-purple, consumable=warning, total=accent) must
stay consistent with the `.gc-wt-badge` palette in the full view.

### 4.5 Category distribution styling (from mockup)

Mockup `dashboard_mockup.html:973-980` (`.gc-cards` / `.gc-card`):
- `.gc-card { ... border:1px solid rgba(255,255,255,0.06); border-radius:12px;
  padding:12px 14px; transition:all 0.15s ease; }`
- `.gc-card:hover { border-color:rgba(6,182,212,0.35); background:rgba(15,23,42,0.6); }`
  — the panel's category rows currently have **no hover**; if the condensed list
  migrates to `.gc-card` styling, the hover must come with it.
- The full-only category bars (`.mjs` line 144) use `rgba(6,182,212,0.4)` — prefer
  `var(--accent)`-derived via `rgba(6,182,212,0.4)` or a token.

### 4.6 Accessibility (from AGENTS.md §3/§6)

- The condensed CTA is already a `<button type="button">` (line 114) — good. Add a
  descriptive `aria-label` (e.g. "Open full gear closet inventory").
- Close / fullscreen-toggle buttons (to be added per §4.3) need `aria-label`.
- Drawer open/close already driven by `inspector-open` class on
  `globalRightInspector` — ensure focus moves into the drawer on open and returns to
  the rail trigger on close.
- Target sizing: 44×44px minimum hit area. The CTA (`padding:10px` + text) and any
  added close/fullscreen buttons must meet it (the mockup `.rail-sheet-close`
  is 30px wide/30px tall — **Gap alert:** that is below the 44px minimum; widen or
  pad to satisfy WCAG 2.5.5).
- The CTA currently has no `:focus-visible` ring — add one.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `GearRepository` at mount time.

### 5.1 Replace the data read

- Delete the `GearRepository.getAll()` logic in `_readItems()` (lines 23–33).
- New `_readItems()` returns `window.appDataStore.getGearLibrary()` (synchronous
  accessor — the store resolves the `async` `GearRepository.getAll()` once during
  `preloadAppData()` and caches the array, so the panel never sees a Promise).
  Keep the same defensive shape (array of the object above; empty array on miss).
  - Naming note: `getGearLibrary()` is the sensible name (the store comments refer
    to the "gear library"; `GearOptimizerPanel` will share the same accessor). If
    the store instead exposes `getGearCloset()`, use that — it must return the same
    warmed array.
- The store must populate the gear library during `preloadAppData()` by calling
  `GearRepository.getAll()` once (the store already does `repo.getAll()` at lines
  64–77 of `src/stores/appDataStore.mjs`). The panel no longer owns that fetch.

### 5.2 Keep everything else identical

- Markup builder `_buildHtml` (41) — **unchanged**. It already renders purely from
  the `items` array; swapping the source is invisible.
- Event wiring (CTA → `globalOpenGearClosetInline`) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split — **unchanged** (but see §4.3 for the
  optional `.rail-sheet` wrapper that should be added for the fullscreen toggle).
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring

- When the store's gear library changes (user imports/edits/deletes gear), the
  store's `subscribe()` should call the panel's `refresh()` if it is the currently
  mounted inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do

- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels). Do convert raw rgba/hex
  literals to design tokens (see §4.1) — that is a UI/UX fix, not an external-sheet
  move.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT synthesize data — the store carries the real gear array from the
  repository; never fabricate weights/categories/counts.
- Do NOT create a separate external sheet/overlay for the closet — the drawer (inspector
  slot) is the only mount surface for this panel; the full inventory is a different
  surface launched by the CTA.

## 6. Acceptance for the migration

- [ ] `_readItems()` reads from `window.appDataStore.getGearLibrary()` (or
      `getGearCloset()`), no `GearRepository.getAll()` call in the panel.
- [ ] The synchronous race is gone — panel never receives a Promise from the store.
- [ ] `preloadAppData()` in `appDataStore` fetches the gear library once (via
      `GearRepository.getAll()` at `src/stores/appDataStore.mjs:64-77`).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba/hex), weight-bucket
      colors align to `--accent`/`--accent-purple`/`--warning`, drawer wrapped in
      `.rail-sheet` with working fullscreen toggle + `.sheet-condensed`/`.sheet-full-only`
      switch (if added), CTA has hover + `:focus-visible` + `aria-label`.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] CTA → `globalOpenGearClosetInline()` + close + fullscreen toggle still work.
- [ ] `GearClosetPanel.tests.js` passes; add a store-backed test asserting the panel
      renders from `appDataStore.getGearLibrary()`.

## 7. Cross-references

- Repository: `src/repositories/GearRepository.mjs` (`getAll()` is `async`, lines
  resolved inside `appDataStore` preload).
- Store: `src/stores/appDataStore.mjs` (`preloadAppData()` fetch at lines 64–77;
  accessor to add: `getGearLibrary()` / `getGearCloset()`).
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`, `PreferencesPanel.mjs`,
  `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`, `WidgetPanel.mjs`,
  `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`, `DiscoveryPanel.mjs`,
  `HistoryPanel.mjs`, `SetLocationPanel.mjs`, and `GearClosetPanel.mjs` (this file).
- Mockup reference: `proposal/dashboard_mockup.html` (`.rail-sheet` chrome
  lines 640–675; `.gc-summary` 962–967; `.gc-card` 973–980; full gear closet
  918–958), `proposal/panels_overview_mockup.html` (full gear closet panel
  reference), 
