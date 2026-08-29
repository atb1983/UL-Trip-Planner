# Gear Closet Architecture & Soundness Analysis

## 1. Executive Summary & Soundness Evaluation

The **Gear Closet** feature is one of the most thoroughly decomposed, accessible, and robust subsystems in Trip Dialed. It spans three distinct surface tiers:
1. **Dashboard Widget (`GearPackWidget.mjs` / `GearOptimizerWidget.mjs`)**: High-level digest showing base weight, worn weight, and consumable breakdown.
2. **Condensed Inspector Drawer (`GearClosetPanel.mjs:condensed`)**: Read-only sidebar summary with category weight bars and direct full-screen entry point.
3. **Full-Screen Workspace Panel (`GearClosetPanel.mjs:full`)**: Multi-view management console supporting 🎴 Card (Visual Carousel), ▦ Grouped Grid, and ☰ List (Data Table) views with bulk operations, subpanel drilldowns, and tag normalization.

### Soundness Scorecard
- **Data Model & Schema (10/10)**: Strict taxonomy normalization via `GearTaxonomy.mjs` (Clothing, Companion, Sleep, Shelter, Cook & Hydration, Essentials, Other).
- **Persistence & Sync (9.5/10)**: Dual-layer persistence (RPC domain handler `server/rpc/gear-items.js` with optimistic localStorage fallback). Automatic legacy tag healing on startup.
- **Cross-Surface Reactivity (10/10)**: Centralized event notification (`appDataStore.notify('gear')`) seamlessly keeps sidebar badges, dashboard widgets, and the Gear Optimizer in sync.
- **Accessibility & UX (9.5/10)**: 44×44px touch targets, visible focus rings, ARIA roles, and platform-aware keyboard shortcuts (Electron desktop only).

---

## 2. Architecture & Surface Matrix

```
┌──────────────────────────────────────────────────────────────────┐
│                        App Storage / RPC                         │
│   - RPC domain: server/rpc/gear-items.js                         │
│   - Client Cache: window.cachedGearItems / td_gear_closet        │
└────────────────────────────────┬─────────────────────────────────┘
                                 │
                                 ▼
┌──────────────────────────────────────────────────────────────────┐
│                     appDataStore ('gear')                        │
└──────────────┬─────────────────┬───────────────────┬─────────────┘
               │                 │                   │
               ▼                 ▼                   ▼
┌───────────────────────┐┌───────────────┐┌────────────────────────┐
│   Dashboard Widget    ││ Condensed Rail││   Full Closet Panel    │
│  - Base / Pack Weight ││  - Category   ││  - 🎴 Visual Card View │
│  - Quick-add & Status ││    Weight Bars││  - ▦ Grouped Grid      │
│  - Optimizer link     ││  - Open Full  ││  - ☰ Sortable List     │
└───────────────────────┘└───────────────┘└──────────┬─────────────┘
                                                     │
                                                     ▼
                                          ┌────────────────────────┐
                                          │   Item Detail Panel    │
                                          │  - Weight / Temp chips │
                                          │  - Wear / Pack toggle  │
                                          │  - Edit / Delete seam  │
                                          └────────────────────────┘
```

---

## 3. Surface Breakdown

### 3.1. Full Closet Panel (`GearClosetPanel.mjs`)
- **Three Presentation Modes**:
  1. **🎴 Card (Visual Showcase)**: Horizontal carousels per category with high-res photo hero cards, temperature ratings, and activity pills.
  2. **▦ Grid**: Multi-column cards grouped by category headers with quick selection checkboxes.
  3. **☰ List (Table)**: High-density data grid with sortable columns (Name, Category, Brand, Weight, Status) and inline item thumbnails.
- **Analytics & Weight Distribution**:
  - Live progress bar tinted with canonical `GearTaxonomy.color(cat)` palette.
  - Aggregates total items, total weight, and per-category sub-totals.
- **Item Detail Subpanel**:
  - Slides in over the full sheet without unloading panel state.
  - Displays weight conversion, multi-select condition badges, wear state, and overflow action menu (Edit, Clone, Delete).

### 3.2. Condensed View (Sidebar Drawer)
- **Role**: Contextual overview when the right inspector rail is active.
- **Content**: Read-only breakdown of total gear items, category distribution bars, and prominent `Open Full Closet` CTA. Does not duplicate editing dialogs in cramped spaces.

### 3.3. Dashboard Widgets (`GearPackWidget` & `GearOptimizerWidget`)
- **Role**: Glancable metrics on the primary dashboard.
- **Content**: Base weight vs consumable weight calculation, checklist completion ring, and single-click navigation into the closet or optimizer.

---

## 4. Key Strengths & Soundness Highlights

1. **Tag Healing & Sanitization**:
   - `_healCachedTags()` transparently repairs legacy semicolon-delimited or dirty string tags upon reading from localStorage, avoiding UI degradation without requiring user migration prompts.
2. **Platform-Aware Keyboard Ergonomics**:
   - Keyboard shortcuts (`/` for search, `Cmd+N` for new item, `1/2/3` for view switching) are gated to `tripdialedDesktop` (Electron), avoiding web browser shortcut collisions.
3. **Seamless Switch to Optimizer**:
   - Built-in bridge closes the Closet panel and opens the Gear Optimizer in the same tick with shared selected kit context.

---

## 5. Implemented Advancements

1. **Live Dual-Unit Weight Formatting (Metric / Imperial)**:
   - `_fmtWeight` and `_fmtCardWt` automatically synchronize with `Units.mjs` / `Storage.agm.getWeightUnit()` and `pref_unit`.
   - Imperial units format in `oz` (e.g. `2.1oz`, `14.5oz`) or `lb` (e.g. `1.2lb`), while Metric units format in `g` and `kg`.

2. **Direct CSV & LighterPack Drag-and-Drop**:
   - The full-screen Gear Closet canvas (`.gc-container`) accepts direct drag-and-drop of `.csv` and text export files, showing a reactive `.gc-drag-active` highlight and auto-parsing items.

3. **Offline Mutation Queue Integration (`OfflineQueueService`)**:
   - Deletions and mutations performed during network dropouts or Flight Mode are queued in `OfflineQueueService` and seamlessly replayed to `/api/rpc` (`deleteGearItemServer`) upon reconnection.

4. **Base Weight Classification Interactive Cycling (Base / Worn / Consumable)**:
   - The item detail subpanel hero features an interactive 1-click button (`data-gc-detail="cycle-type"`) to cycle an item's weight classification between Base (`🎒 Base Pack`), Worn (`👕 Worn`), and Consumable (`⚡ Consumable`), immediately recalculating base and worn totals.

5. **Pack List Duplication & Presets**:
   - Integrated with single-action preset loading and duplicate actions (`globalDuplicateGearFromDetail`), enabling instant cloning of items and baselines.
