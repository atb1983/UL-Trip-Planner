# WidgetsPanel Audit
**File:** `src/components/WidgetsPanel.html`
**Reference:** `src/panels/WidgetPanel.mjs`, `src/views/DashboardView.mjs`, `proposal/dashboard_mockup.html`
**Date:** 2026-07-24

---

## Critical Bugs

### B1: Two Incompatible Widget Catalogues Writing to the Same localStorage Key
**Files:** `src/components/WidgetsPanel.html` vs `src/panels/WidgetPanel.mjs`

There are two separate widget catalogues that both read/write `td_widget_visibility`:

| System | Widget IDs Example | Writes `w-*`? | Reads `w-*`? |
|---|---|---|---|
| **WidgetPanel.mjs** | `w-conditions`, `w-gear` | ✅ Yes | ✅ Yes (with fallback to `slot-*`) |
| **WidgetsPanel.html** | `slot-conditions`, `slot-gear-checklist` | ❌ No | ❌ No |

**Impact:**
- If a user hides a widget via WidgetPanel, then opens WidgetsPanel, the widget appears **visible** because WidgetsPanel only checks its own `slot-*` keys.
- If a user hides a widget via WidgetPanel, then WidgetPanel re-reads storage, it reads the stale `w-*` key (still `true`) and shows the widget as **active** even though the dashboard hides it.
- The two systems can overwrite each other's state, causing invisible sync bugs.

**Root cause:** Neither system normalizes to a single ID scheme. WidgetPanel.mjs has a `_widgetIdToSlotId()` converter but only uses it one way. WidgetsPanel.html has no converter at all.

### B2: `td_widget_placement` Feature is Completely Dead Code
**Files:** `src/components/WidgetsPanel.html:1047-1209`

`td_widget_placement` is written by `_savePlace()` and read by `_loadPlace()` / `_migratePlace()` in WidgetsPanel.html, but **no other code in the entire codebase reads this key**. A grep across all `.mjs`, `.html`, and `.js` files confirms zero consumers outside WidgetsPanel.html itself.

**Impact:** The placement UI (Dashboard/Workspace toggle buttons) gives users the impression they're controlling where widgets appear, but the setting has zero effect on the dashboard or any other view.

### B3: `_migratePlace` Loses `'always'` Semantics
**File:** `src/components/WidgetsPanel.html:1131-1136`

```js
function _migratePlace(old) {
  if (old === 'trip' || old === 'workspace') return { dashboard: false, workspace: true };
  if (old === 'no-trip') return { dashboard: true, workspace: false };
  // 'always' or unknown → default
  return { dashboard: true, workspace: false };
}
```

`'always'` maps to `{ dashboard: true, workspace: false }` — the **same** as `'no-trip'`. A widget that was set to appear everywhere now only appears on the dashboard. The `'workspace'` value also maps to the same object as `'trip'`, conflating two distinct concepts.

---

## UX Issues

### UX1: Placement UI Collapses 4 States into 2
The old placement system had 4 values (`always`, `trip`, `no-trip`, `workspace`). The current UI only shows 2 toggle buttons (Dashboard / Workspace). Users with existing `'always'` settings silently lose the workspace placement after migration.

### UX2: No "Show on Both" Option
There's no way for a user to explicitly set a widget to appear on **both** dashboard and workspace. The closest is `'always'` in the old format, but the migration maps it to dashboard-only, and the new UI has no "Both" button.

### UX3: Font Mismatch — `'Sora'` Instead of `'Outfit'`
**File:** `src/components/WidgetsPanel.html:43`

```css
font-family: 'Sora', sans-serif;
```

The project standard for headings is `'Outfit', sans-serif` (see AGENTS.md §PROJECT UI STYLE). `'Sora'` is not a self-hosted font in this project and will fall back to system fonts.

### UX4: Preview Sidebar Takes Up Space When Empty
**File:** `src/components/WidgetsPanel.html:612-638`

The preview sidebar (`.wg-preview`) is always rendered and takes `width: 200px` + padding. When no widget is hovered/clicked, it shows a placeholder that still consumes horizontal space. On screens between 800px–1000px, this reduces the gallery area unnecessarily.

### UX5: Placement Toggle Has No Visual "Both Active" State
When a widget is set to appear on both dashboard and workspace, both buttons should show active. But because `'always'` migrates to dashboard-only, and the UI only has binary toggles, there's no way to visually represent "both active."

### UX6: No Real Widget Previews
The current preview sidebar shows **static category-based mockups** (e.g., all "cond" widgets show the same fake weather card). There's no per-widget dummy data preview, so users can't see what the widget actually looks like before enabling it.

### UX7: No Plugin Grouping
Widgets can only be grouped by category (Conditions, Gear, Activity, Trip, System) or viewed as a flat table. There's no way to see **which widgets belong to which plugin**, making it hard to understand plugin coverage or find all widgets from a single plugin.

### UX8: Cards Are Visually Flat
All widget cards share the same layout (icon + name + toggle). There's no visual differentiation between widget types (grid vs floating), no size indicator, and no hint of the widget's actual appearance. The `accent` color is only used as a 15%-opacity icon background, which is barely visible.

---

## Improvements & Suggestions

### I1: Real Per-Widget Previews with Dummy Data
Replace the generic category-based previews with **per-widget dummy data renderers**. Each widget type gets its own realistic preview function that renders sample data matching the widget's actual output.

**Example preview data:**

| Widget | Dummy Data |
|---|---|
| Conditions | `22°C · Partly Cloudy · Wind 12 km/h · Rain 5%` |
| Lifetime Stats | `42 trips · 1,247 km · 18,500 m elevation` |
| Gear Checklist | `8/12 packed · 2.4 kg base weight` |
| Inspiration | `Featured: Pacific Crest Trail Section J` |
| Map | Mini route preview with distance marker |
| Timer | `⏱️ 04:32:15` |

**Implementation:** Add a `_WIDGET_PREVIEWS` map at module scope:

```js
var _WIDGET_PREVIEWS = {
  'slot-conditions': function(w) {
    return '<div class="wg-pv-real">'
      + '<div class="wg-pv-temp" style="color:' + w.accent + '">' + w.icon + ' 22°C</div>'
      + '<div class="wg-pv-grid">'
      + '<div class="wg-pv-cell"><span class="k">Wind</span><span class="v">12 km/h</span></div>'
      + '<div class="wg-pv-cell"><span class="k">Rain</span><span class="v">5%</span></div>'
      + '<div class="wg-pv-cell"><span class="k">UV</span><span class="v">3</span></div>'
      + '<div class="wg-pv-cell"><span class="k">Humidity</span><span class="v">45%</span></div>'
      + '</div></div>';
  },
  'slot-stats': function(w) { /* ... */ },
  // ... per widget
};
```

### I2: Group by Plugin
Add a **"Plugin"** grouping option alongside the existing Category/Type/Status/None options. This groups widgets by their `pluginId`, making it obvious which widgets belong to which plugin and whether a plugin provides multiple widgets.

**New group-by select option:**
```html
<option value="plugin">Plugin 🔌</option>
```

**Group header example:**
```
🔌 Weather Plugin (3 widgets)
  ☀️ Weather Outlook
  🌡️ Current Conditions
  🌙 Lunar Phase
```

**Implementation:** Add a `_groupByPlugin()` function that builds a plugin-name map from `window.globalGetPluginCatalog()` (or a local fallback map for the preview).

### I3: Make Cards More Visual
Current cards are text-heavy and visually flat. Enhance them with:

1. **Widget type badge** — already exists (`.wg-type-badge`) but should be more prominent: add a colored left border or top accent strip matching the widget's `accent` color.
2. **Mini widget thumbnail** — a 40×40px "screenshot" area showing a tiny version of the widget with dummy data.
3. **Hover lift** — already exists (`translateY(-1px)`), but add a subtle glow matching the widget's accent color.
4. **Status indicator** — a small dot (green/gray) showing whether the widget is currently active on the dashboard.

**CSS additions:**
```css
.wg-card {
  border-top: 3px solid var(--card-accent, rgba(255,255,255,0.08));
}
.wg-card:hover {
  box-shadow: 0 4px 20px rgba(0,0,0,0.2), 0 0 0 1px var(--card-accent, rgba(255,255,255,0.12));
}
```

### I4: UI/UX Placement Review

**Current layout:**
```
[Toolbar: search | Show All | Hide All | Reset | Grid/Table toggle]
[Category chips: All | Conditions | Gear | Activity | Trip | System]
[Gallery main (flex:1) | Preview sidebar (200px)]
[Footer: count | Saved badge]
```

**Issues:**
- Preview sidebar is always rendered, wasting 200px even when empty
- Gallery grid is 3 columns — fine on desktop but cramped on laptop screens with the preview sidebar
- No clear visual hierarchy between grid and table views
- The "Inspect" button inline on each card is cramped

**Recommended layout:**
```
[Toolbar: search | Show All | Hide All | Reset | Grid/Table toggle | Group by: ▼]
[Category chips: All | Conditions | Gear | Activity | Trip | System]
[Gallery main (flex:1)]
  └─ Grid cards with improved visual treatment
  └─ OR Table rows with plugin/category grouping
[Preview panel — overlay/modal on click, not persistent sidebar]
[Footer: X/Y visible | Saved badge]
```

### I5: Add Widget Size Indicator
Show whether a widget is **Full** (takes a 2×2 grid slot) or **Mini** (1×1) in the dashboard. This helps users understand the layout impact of enabling a widget.

**Implementation:** Add a `size` field to the `WIDGETS` array (`'full'` | `'mini'`) and show a small badge on cards.

### I6: Add Plugin Dependencies Warning
If a plugin provides multiple widgets, and the user disables the plugin, show a warning in the preview: "This widget is part of the Weather plugin (3 widgets). Disabling the plugin hides all of them."

### I7: Improve Table View
The current table view is functional but basic. Add:
- **Plugin column** — shows which plugin owns the widget
- **Size column** — Full/Mini indicator
- **Actions column** — combined toggle + inspect in one cell
- **Row hover glow** — matching the widget's accent color

### I8: Add Drag-and-Drop Reordering (Future)
The mockup implies a customizable layout, but the current implementation only supports hide/show. Add drag-and-drop reordering as a future enhancement, with placement persisted to `td_widget_order`.

---

## Recommendations (Updated)

### R1: Unify Widget ID Schemes
Pick a single ID scheme (`slot-*` or `w-*`) and update both systems to use it. The dashboard already uses `slot-*` IDs, so WidgetPanel.mjs's `_widgetIdToSlotId()` should be the canonical direction. WidgetsPanel.html should also translate `w-*` → `slot-*` when reading/writing `td_widget_visibility`.

### R2: Either Consume or Remove `td_widget_placement`
If placement is a desired feature, wire it into `DashboardView.mjs` so widgets with `workspace: true` appear in the active trip workspace. If not, remove the placement UI from WidgetsPanel.html to avoid user confusion.

### R3: Fix `_migratePlace` Again
```js
function _migratePlace(old) {
  if (old === 'always') return { dashboard: true, workspace: true };
  if (old === 'trip' || old === 'workspace') return { dashboard: false, workspace: true };
  if (old === 'no-trip') return { dashboard: true, workspace: false };
  return { dashboard: true, workspace: false };
}
```

### R4: Replace `'Sora'` with `'Outfit'`
Change all `'Sora', sans-serif` references in WidgetsPanel.html to `'Outfit', sans-serif` to match the project's heading font.

### R5: Add a "Both" Placement Option
If placement is kept, add a third button/toggle for "Both" (dashboard + workspace) so users can explicitly set that state.

### R6: Collapse Preview Sidebar When Inactive
Start the preview sidebar with `display: none` (or `max-width: 0`) when no widget is pinned, and only show it on hover/click. This gives the gallery more breathing room.

### R7: Add Real Widget Previews (I1)
Implement per-widget dummy data previews instead of generic category-based mockups. See I1 above for the approach.

### R8: Add Plugin Grouping (I2)
Add "Plugin" as a group-by option in the table view, using the widget's `pluginId` to group and label sections.

### R9: Improve Card Visuals (I3)
Add accent-colored top borders, mini thumbnails, and hover glows to make cards more visually distinct.

### R10: Redesign Preview as Overlay (I4)
Replace the persistent 200px preview sidebar with a click-triggered overlay/modal that shows the full widget preview with dummy data. This maximizes gallery space.

### R11: Add Tests
There are currently **zero tests** for WidgetsPanel.html. Add a test file covering:
- Visibility toggle persistence
- Placement toggle persistence
- Search/filter functionality
- View toggle (grid ↔ table)
- Bulk actions (Show All / Hide All / Reset)
- Plugin grouping
- Widget preview rendering

---

## Completed Items

### UX6: Real Widget Previews with Dummy Data (I1)
**Status:** ✅ Fixed — added `_WIDGET_PREVIEWS` per-widget preview map with realistic dummy data for 10 widget types. Preview now opens in a click-triggered overlay modal instead of a persistent sidebar.

### UX7: Plugin Grouping (I2)
**Status:** ✅ Fixed — added "Group: Plugin" option to the view toolbar. Grid and table views can now group widgets by `pluginId` with plugin name headers.

### UX3: Font Mismatch — `'Sora'` → `'Outfit'`
**Status:** ✅ Fixed — all `'Sora', sans-serif` references in WidgetsPanel.html replaced with `'Outfit', sans-serif` (card names, empty title, grid section heads, preview names, preview stats, table group heads).

### UX4: Preview Sidebar Replaced with Overlay Modal (I4)
**Status:** ✅ Fixed — removed the always-rendered 200px `.wg-preview` sidebar. Replaced with a `.wg-preview-overlay` modal that opens on widget click and closes via backdrop or ✕ button.

### UX8: Visual Card Improvements (I3)
**Status:** ✅ Fixed — cards now have accent-colored top border (`--card-accent`), stronger hover glow, icon box-shadow, and grid cards use `--card-accent` inline style.

### UX9: Table View Plugin + Size Columns (I7)
**Status:** ✅ Fixed — table view now shows Plugin column and Size column (Full/Mini badges). Sortable by pluginId.

### UX10: Canonical Toggle Switches (pref-switch pattern)
**Status:** ✅ Fixed — `.wg-card-toggle` now matches the canonical `.pref-switch` from Preferences.html: 44×24px pill track, ✓ glyph on ON state, proper focus ring, same colors. Table view uses the same size. Removed the old 36×20 / 32×18 non-canonical toggles.

### UX11: Removed Redundant Inspect Button
**Status:** ✅ Fixed — removed inline `🔍 Inspect` button from grid cards. The preview modal (opened by clicking the card) replaces its functionality.

### UX12: Consistent Toolbar Button Heights
**Status:** ✅ Fixed — all toolbar buttons now use `height: 36px` with consistent padding. View toggle is a fixed 36×36 square. Group-by select also uses 36px height.
