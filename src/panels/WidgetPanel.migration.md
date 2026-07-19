# WidgetPanel — Migration Companion (current → data-driven design)

> `src/panels/WidgetPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching (or hardcoding) per mount.

## 1. What the panel is

`WidgetPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel is a gallery listing of the **dashboard widgets** currently mounted in
the app — it aggregates several mini-widgets into one condensed drawer view and
offers a CTA to open the full widget catalogue
(`window.globalOpenWidgetsPanelInline()`).

- **Condensed** (`.sheet-condensed`): header (🧩 title "Widget Gallery" + "Dashboard
  widgets" sub) + up to 4 active-widget rows (emoji + name + desc + green "Active"
  chip) + footer "Open Widget Gallery" CTA button.
- **Full-only** (`.sheet-full-only`): expanded list of all widget rows (no 4-item
  cap) + a prose explainer ("Widgets are individual dashboard cards…"). This block
  is hidden in condensed/drawer mode.

The footer CTA calls `window.globalOpenWidgetsPanelInline()` (loads the real full
view via `WidgetsPanel.html`). The panel itself does NOT read live widget data
today — it hardcodes the list (see §2).

## 2. Current data source (the part that changes)

`_widgetPanelBuildBodyHtml(props)` (lines 28–78) is the **only** data entry point.
Today it declares a **hardcoded** array literal (lines 29–36):

```
[
  { emoji: '⚡', name: 'Quick Actions', desc: 'Plan trip + Import CSV' },
  { emoji: '🌡️', name: 'Conditions', desc: 'Weather at home location' },
  { emoji: '🥾', name: 'Last Adventure', desc: 'Most recent trip' },
  { emoji: '✨', name: 'Inspiration', desc: 'Featured trail recommendation' },
  { emoji: '📊', name: 'Lifetime Stats', desc: 'Distance, elevation, weight' },
  { emoji: '📋', name: 'Recent Activity', desc: 'Activity feed' },
]
```

There is **no repository, no localStorage, no window service, no API call** —
the widget catalogue is statically baked into the `.mjs`. The shape is a flat
object `{ emoji:string, name:string, desc:string }` with a hardcoded `"Active"`
status for every row. This is a fidelity gap: the real catalogue is dynamic (the
mockup `panels_overview_mockup.html` shows per-widget on/off toggles via
`.widget-switch[aria-checked]`), but the panel cannot reflect that without live
data.

Helpers:
- None beyond the inline loop builders (44–51 condensed, 64–71 full-only). Rows
  render `emoji`, `name`, `desc`, and a literal green "Active" span.

## 3. Mount contract (keep as-is)

Exposed on `window.WidgetPanel` (line 116):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _widgetPanelBuildBodyHtml(props), wires #widget-panel-open-full click
  unmount(),                // no-op (layout lives on inner wrapper, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('widgets'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the HTML returned
by `_widgetPanelBuildBodyHtml` so `InspectorSlot.unmountCurrent()` resets
innerHTML cleanly with no style leak to sibling panels. The builder emits the
condensed/full-only blocks but, like `FavouritesPanel`, **without a `.rail-sheet`
wrapper or the `.rail-sheet-full` toggle** (see §4.3).

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`WidgetPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.04)`,
explicit `padding:8px 0`, literal `#f8fafc` / `#94a3b8` / `#22c55e`) and has **no
hover/focus states, no `.rail-sheet` chrome, and no design tokens**. The migration
must bring the panel in line with the mockup's design system, not just rewire the
data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Widget row spec (condensed + full-only)
Mockup `dashboard_mockup.html:235-293` (`.widget` grid) + `panels_overview_mockup.html:172-183`
(`.widget-row` / `.widget-icon`):
- Row: `display:flex; align-items:center; gap:10px;` (current) — align gap to
  mockup `gap:16px` for the full catalogue feel; `padding` currently `8px 0` →
  mockup `.widget-row` uses `padding:14px 18px; border-radius:12px;
  background:rgba(15,23,42,0.4); border:1px solid rgba(255,255,255,0.06);`.
- **Hover (currently MISSING in .mjs):** `.widget-row:hover {
  border-color:rgba(16,185,129,0.3); background:rgba(15,23,42,0.55); }`
  (`panels_overview_mockup.html:174`). Apply the equivalent to the panel rows.
- Icon: `.widget-icon { width:40px; height:40px; border-radius:10px;
  background:rgba(255,255,255,0.05); font-size:20px; }`
  (`panels_overview_mockup.html:175`). The current `font-size:16px` emoji span
  should be wrapped in a token-styled icon surface.
- Name: `font-weight:700; font-size:14px; color:#f8fafc;` →
  `var(--text-primary)` (`panels_overview_mockup.html:177`).
- Desc: `font-size:11px; color:#94a3b8; margin-top:2px;` →
  `var(--text-secondary)` (`panels_overview_mockup.html:178`).
- Status: current uses a literal green `Active` span (`#22c55e`). Prefer the
  shared `.chip.ok` class (`dashboard_mockup.html:176-185`) so the active marker
  stays consistent with other dashboard chips; when the store carries a real
  per-widget `active` flag, render the chip only when active.

### 4.3 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:640-675`: the inspector drawer uses a `.rail-sheet`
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
  the condensed→fullscreen UX from the mockup actually works (mirrors
  FavouritesPanel §4.3).

### 4.4 Widget grid / cards reference (separate surface)
Mockup `dashboard_mockup.html:232-256` (`.widget-grid` 3-col `gap:12px`, `.widget`
radius/padding, `.widget:hover { transform:translateY(-2px); }`) and
`panels_overview_mockup.html:343-352` (`.widget-cards` grid, `.widget-card`
`border-radius:14px; padding:14px;`, `.widget-card:hover { transform:translateY(-2px); }`)
define the **dashboard / gallery card** look — a separate surface from this drawer.
The migration of `WidgetPanel.mjs` should NOT rebuild those; it lists active
widgets as rows. But row hover/icon/name/desc tokens must stay visually compatible
with the card system.

### 4.5 Accessibility (from AGENTS.md §3/§6)
- Rows are currently plain `<div>`s. If they become interactive (toggle), make them
  `<button>` or `role="switch"` with `aria-checked` + `aria-label` like
  `panels_overview_mockup.html:940` (`.widget-switch[role=switch]`).
- Footer CTA `#widget-panel-open-full` is a `<button>` (already correct) — keep
  `aria-label` describing the action.
- Close / fullscreen-toggle buttons (added per §4.3) need `aria-label`.
- Drawer open/close driven by `inspector-open` class on `globalRightInspector` —
  ensure focus moves into the drawer on open and returns to the rail trigger on
  close.
- Target sizing: 44×44px minimum hit area (CTA + any toggle/close/fullscreen
  buttons must satisfy; the 40px icon surface should not be the only hit target).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of hardcoding the widget array at mount time.

### 5.1 Replace the data read
- Delete the hardcoded `widgets` array literal in `_widgetPanelBuildBodyHtml()`
  (lines 29–36).
- New `_widgetPanelBuildBodyHtml()` reads `window.appDataStore.getWidgets()` and
  maps each entry to `{ emoji, name, desc, active }`. Keep the same defensive shape
  (array of `{ emoji, name, desc }`; empty array on miss → renders empty
  condensed/full lists, no crash).
- The store must populate widgets during `preloadAppData()` by reading the real
  widget registry / user-enabled-widget set once (the source the mockup's
  `.widget-switch[aria-checked]` reflects). The panel no longer owns that source.

### 5.2 Keep everything else identical
- Markup builder `_widgetPanelBuildBodyHtml` (28) — **structure unchanged**; it
  renders purely from the `widgets` array, so swapping the source is invisible
  (aside from honoring a real `active` flag for the status chip).
- Event wiring (footer CTA → `window.globalOpenWidgetsPanelInline`) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's widget set changes (user enables/disables a widget), the
  store's `subscribe()` should call the panel's `refresh()` if it is the currently
  mounted inspector panel. No per-mount re-read of the source.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize widget data (no faking `active`/emoji/desc — the store carries
  the real registry from the source the mockup's toggles reflect).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.

## 6. Acceptance for the migration

- [ ] `_widgetPanelBuildBodyHtml()` reads from `window.appDataStore.getWidgets()`;
  no hardcoded widget array literal in the panel.
- [ ] `preloadAppData()` in `appDataStore` populates the widget registry once (from
  the real widget source the mockup toggles reflect).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), widget-row hover
  state present, drawer wrapped in `.rail-sheet` with working fullscreen toggle +
  `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup equivalent for the same input data (status chip reflects real
  `active` flag where available).
- [ ] Footer CTA + close + fullscreen toggle still work.
- [ ] `shell.tests.js` (WidgetPanel) still passes; add a store-backed test asserting
  the panel renders rows from `appDataStore.getWidgets()`.

## 7. Cross-references
- Store: `src/stores/appDataStore.mjs`
- Full-view opener: `window.globalOpenWidgetsPanelInline()` (renders via
  `WidgetsPanel.html`; the drawer CTA target).
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (`.widget` grid, `.rail-sheet`
  chrome, `.chip.ok`), `proposal/panels_overview_mockup.html` (`.widget-row`,
  `.widget-icon`, `.widget-switch` toggle catalogue, `.widget-card`).
