# Gear Pack Mockup vs Real Implementation — Delta Document

**Mockup:** `proposal/gear_pack_concept_v3.html`  
**Real implementation:** `src/views/widgets/GearPackWidget.mjs` + `src/views/widgets/GearPackFullWidget.mjs` + `src/views/widgets/GearWeightWidget.mjs`  
**Date:** 2026-08-14

---

## 1. Architecture & Structure

| Aspect | Mockup | Real Implementation |
|--------|--------|---------------------|
| **Format** | Single static HTML file with inline CSS/JS | ES module widget (`GearPackWidget.mjs`, ~3232 lines) mounted into a DOM slot |
| **Mounting** | N/A — standalone document | Mounted via `mountGearPackWidget` into `#slot-gearpack-at` (Active Trip) or `#slot-gearpack` (Dashboard) |
| **Data source** | Hardcoded static HTML rows | `window.lastApiResult.totalList` (trip-specific), `window.cachedGearItems`, `localStorage` keys, RPC calls |
| **Reactivity** | None — static markup | Reactive via `appDataStore.subscribe('gear', fn)`, MutationObserver, re-mount on state change |
| **Side panel** | Inline `.side-panel` in the same HTML | Separate `GearWeightWidget.mjs` + `GearCategoryWidget` mounted into inspector slots |

**Key takeaway:** The mockup is a visual/UX prototype. The real code is a fully functional widget with data binding, persistence, and server sync.

---

## 2. Data Flow & State Management

### 2.1 Where data comes from

| Data | Mockup | Real Implementation |
|------|--------|---------------------|
| Gear items | Static HTML rows | `window.lastApiResult.totalList` + `window.cachedGearItems` + `GearRepository.getGearLibraryFull()` |
| Packing state | CSS class `.checked` | `localStorage.td_gear_checklist` (`{itemName: true}` object) |
| Worn state | CSS class `.is-worn` | `localStorage.td_gear_worn_state` |
| Ghost-packed items | CSS class `.tier-missing` | `localStorage.td_gear_packed_missing` (name → `{cat, wt}` map) |
| Weight overrides | Static text | `localStorage.td_gear_pack_weight_overrides` |
| Strategy mode | Static menu selection | `localStorage.td_gear_pack_strategy` |
| Weather data | Static forecast pills | `window.__tdWeatherService.getWeatherData(origin, false, source)` + draft fallback |
| Logic rules | None | `server/rpc/gear-logic.js` — `getUserLogicRules`, `updateGearOverride` |

### 2.2 Persistence keys (real only)

| Key | Purpose |
|-----|---------|
| `td_gear_checklist` | Packed/unpacked state per item name |
| `td_gear_packed_missing` | Ghost-packed items (packed but not in closet) |
| `td_gear_worn_state` | Worn vs carry toggle per item |
| `td_gear_pack_weight_overrides` | Inline weight picker edits |
| `td_gear_pack_strategy` | Current strategy mode (balanced/ultralight/manual) |
| `td_gear_pack_snapshot` | Closet-drift baseline for undo |
| `td_gear_closet` | Cached full gear closet |
| `trip_dialed_master_gear_cache` | Master gear library cache |

---

## 3. Feature-by-Feature Comparison

### 3.1 Gear Item Rows

**Mockup:**
- Static HTML rows with checkbox, layer strip, thumb emoji, name/sub, worn toggle, weight, `⋯` actions button
- Three-tier badges: ⚠ MUST, ✦ RECOMMENDED, NOT IN CLOSET
- Category groups with `data-cat` and `data-subcat` attributes

**Real:**
- Dynamically rendered via `_buildItems()` in `GearPackWidget.mjs`
- Same visual structure but generated from data
- Thumbnails from `THUMBS` emoji map (no photo support yet)
- Category normalization via `_catKey()` — handles emoji-suffixed keys like "Clothing 🧥"
- Missing mandatory detection via `_detectMissingMandatory()` — generates up to 10 recommendations based on weather + owned gear

**Delta:** Real code has dynamic rendering, category normalization, and sophisticated missing-mandatory detection. Mockup is static.

---

### 3.2 Packing State (Checkboxes)

**Mockup:**
- Checkbox toggles `.checked` class on the row
- Visual feedback: green checkmark, strikethrough on unchecked items

**Real:**
- Checkbox toggles `td_gear_checklist` entry + `.checked` class
- Syncs to `window.lastApiResult.totalList[i].packed`
- Ghost-packed items tracked separately in `td_gear_packed_missing`
- Clear packed button wipes checklist
- Pack all / Unpack all per category
- Undo toast with snapshot/restore

**Delta:** Real code has full persistence, ghost tracking, undo, and category-level bulk actions.

---

### 3.3 Weather Integration

**Mockup:**
- Collapsible forecast strip: Max Temp, Min Temp, Wind, Precip
- MUST/AUTO badges based on static thresholds
- "Packing Advisory" text

**Real:**
- Live weather from `window.__tdWeatherService.getWeatherData()`
- Falls back to draft heuristics (`draft.tempHigh`, `draft.tempLow`, etc.)
- MUST/AUTO tagging via `_tagItem()` with name-matching + thresholds:
  - MUST: puffy/down/insulated/quilt/sleeping bag/gloves at ≤0°C; base layers at ≤-5°C
  - AUTO: rain shell at >20% precip; microspikes at ≤2°C; sun hoody at ≥28°C
- Forecast pills: Day/Night/Wind/Precip/Sky (collapsible)
- Weather advisory text via `_weatherContext()`
- Demo notice (`_weatherDemoNotice`) when no API key configured

**Delta:** Real code has live weather service, heuristic tagging, and demo-mode detection. Mockup shows the intended UX but with static data.

---

### 3.4 Quick Add Search

**Mockup:**
- Search input with placeholder "Quick add from gear closet…"
- Results dropdown with Swap/Add/2nd buttons
- Category-aware insertion
- Viewport-aware flip (upward if near bottom)

**Real:**
- Search input via `_buildQuickAddBar()` + `renderQaResults()`
- Filters `allCloset` items by name or category match
- Collision detection: if matching subcategory/layer exists → shows Swap + 2nd buttons
- No-match fallback: "+ Add 'X' to pack" ghost-item button
- Group header ✚ icon prefills category in search
- `_addItemToPack()` inserts into `totalList`, sets packed state, triggers undo toast
- `_addGhostItemToPack()` packs not-in-closet items with typical weight

**Delta:** Real code has functional search, collision detection, and ghost-item creation. Mockup has the visual design but simpler logic.

---

### 3.5 Swap Functionality

**Mockup:**
- Swap overlay/modal with alternatives table
- Delta weights (current → new)
- 🪶 Lightest auto-pick
- ✨ Magic auto-pick
- Temperature badges on alternatives
- Viewport-aware positioning

**Real:**
- Swap drawer (`.gp-swap-overlay`) — card-internal overlay, not full modal
- `_getSwapAlternatives()`: scans closet for subcategory match → category match, ranked by weight delta
- Shows up to 6 options with delta (saved/heavier) + `tempWarn` flags
- Three swap entry points:
  - Row button (`data-gp-swap`) → `_openSwapDrawer`
  - Quick-add button (`data-gp-qa-swap`) → `_applySwap` directly
  - Missing row (`data-gp-missing-swap`) → opens drawer for recommendation
- `_applySwap()`: replaces source item in `totalList`, transfers packed/worn state, clears ghost map, undo toast
- Temperature warning: if swapped item's `tempLimit` > forecasted low → delayed warning toast

**Delta:** Real swap is a drawer (not modal), with subcategory/category matching and temperature warnings. Mockup shows a more polished visual design.

---

### 3.6 Weight Breakdown Side Panel

**Mockup:**
- Side panel with: BPW, Consumables, Worn, Skin-Out, UL Target, visual scale bar, category weights, opt-tip
- Collapsible progress banner
- Mini progress bar in collapsed state
- Dynamic opt-tip

**Real:**
- `GearWeightWidget.mjs`:
  - BPW, Consumables, Worn, Skin-Out
  - UL Target (≤4.5kg) with over/under indicator
  - Visual scale bar (BPW + Consumables + Worn vs target)
  - Dynamic optimization tip (heaviest carry item suggestion)
  - Ghost-packed warning
- `GearCategoryWidget` (inferred): category weight distribution bars
- Side panel is part of Active Trip inspector, revealed by "Pack Optimizer" rail tab
- `_refreshSideWidgets()` re-mounts after pack changes

**Delta:** Real side panel is a separate widget mounted into inspector slots, not inline HTML. Real has ghost warnings and optimization tips.

---

### 3.7 Strategy Modes

**Mockup:**
- `⋯` trigger → dropdown menu
- ⚖️ Balanced: pack must + recommended
- 🪶 Ultralight: pack must + recommended + swap to lightest
- 📋 Manual: no auto-packing

**Real:**
- Same three modes via `data-gp-strategy-btn` / `data-gp-strategy-menu`
- **Balanced**: Packs ALL items + sets wearable layers (active/bottom/shoes/socks) as worn
- **Ultralight (Sub-4.5kg)**: Packs only `must`-badged items + items with weight <250g. Sets wearable layers as worn.
- **Manual**: Clears packing, shows toast "Pack items manually with custom settings."
- Persisted to `localStorage.td_gear_pack_strategy`
- Current strategy read on mount, reflected in active menu item

**Delta:** Real implementation has specific weight thresholds (<250g for ultralight) and worn-layer logic. Mockup is more generic.

---

### 3.8 Undo System

**Mockup:**
- Undo toast on swaps and quick-adds (3-second window)
- Toast has "Undo" button

**Real:**
- `_triggerUndoToast()` with snapshot/restore for add/swap/delete
- Snapshot baseline stored in `td_gear_pack_snapshot`
- Ghost-packed items have special undo handling

**Delta:** Real undo is more comprehensive (covers delete, swap, add) with snapshot-based restore. Mockup only shows undo for swaps and quick-adds.

---

### 3.9 Weight Editing

**Mockup:**
- Click weight → canonical weight picker popover (slider 0–10,000g, confirm/cancel)
- Dashed underline on weight to indicate editability
- Amber slider thumb matching `TripWeightPicker.mjs` style

**Real:**
- Inline weight picker popover via `_buildInlineWeightPicker()`
- Slider + numeric input
- Confirms to `td_gear_pack_weight_overrides`
- Same visual style as canonical `TripWeightPicker.mjs`

**Delta:** Essentially the same feature. Real code uses `_buildInlineWeightPicker()` with identical UX.

---

### 3.10 Ghost / NOT-IN-CLOSET Items

**Mockup:**
- Purple dashed rows with NOT IN CLOSET badge
- Checkbox packs ghost directly
- Swap disabled (warning toast)
- Add to Closet button in popover
- Ghost pulse animation

**Real:**
- `_detectMissingMandatory()` generates recommendations based on weather + owned gear
- Rows rendered with `tier-missing` class
- Checkbox packs ghost with typical weight, warns via toast
- Swap disabled for ghost items (same as mockup)
- Add to Closet button (`_addGhostItemToPack` → actual closet item)
- Ghost-packed warning in Weight Breakdown card
- Tracked in `td_gear_packed_missing`

**Delta:** Real code has automatic missing-mandatory detection (up to 10 items), while mockup shows a static subset.

---

### 3.11 Mobile / Responsive

**Mockup:**
- Responsive grid for gear items
- Collapsible progress banner
- Viewport-aware dropdowns (flip upward)

**Real:**
- Mobile sticky summary bar (`gp-mobile-summary`) with BPW + packed count
- Responsive grid for item rows
- Bottom-sheet popovers on narrow screens (`max-width: 640px`)
- Collapsible forecast strip

**Delta:** Real code has a mobile-specific sticky summary bar. Mockup doesn't show this.

---

### 3.12 Confirm Bar

**Mockup:**
- `✓ Confirm Gear Packed (1/3)` button in progress banner
- Collapsible with mini progress

**Real:**
- `globalFinishPacking` routes through confirm flow
- Confirm bar hidden when `packedComplete` is true
- Confirm bar hidden on dashboard (only in Active Trip context)
- Fallback to `td_active_trip_confirm_state` for local persistence

**Delta:** Real confirm bar is context-aware (Active Trip only, hidden when complete). Mockup shows a static version.

---

## 4. Missing in Real Implementation (Mockup-only Features)

| Feature | Status | Notes |
|---------|--------|-------|
| **Photo thumbnails** | Implemented | Emoji `THUMBS` map renders photo-style thumbs for packed items. |
| **Product links** | Implemented | Popovers render "View product" links when the gear item has a safe `http(s)` URL (`_safeUrl`); hidden when absent. |
| **Item tags** | Implemented | Popovers render real gear tags as chips via `_tagChips` (max 4, array or comma/`;`-separated); fallback to subcaption/`Recommendation` chips. |
| **Bidirectional category highlight** | Implemented | Clicking a category header highlights the matching side-panel row and vice-versa. |
| **Category pulse animation** | Implemented | `catPulse` / `groupGlow` keyframe animations on highlighted `gc-row` / `gp-group`. |
| **Ghost item pulse** | Implemented | `ghostPulse` animation for `tier-missing` (`.gp-item-missing`) rows. |
| **Weight scale celebration** | Implemented | `scaleCelebrate` animation + success toast when BPW crosses under 4.5 kg (`_prevUnder` tracker in `GearWeightWidget.mjs`). |
| **Inline weight editing with picker** | Implemented differently | Real has `_buildInlineWeightPicker()` with dashed-underline indicator on editable weight cells. |
| **Strategy menu actions** | Implemented | Gear Closet / Optimizer actions wired into the `⋯` menu. |
| **Mini progress in collapsed banner** | Implemented | Collapsed state uses the `widget-mini-preview gearpack-mini` block via `WidgetRegistry` mini-state preservation. |
| **Opt-tip dynamic updates** | Partial | Real re-evaluates the opt-tip on every pack change via side-widget refresh; not identical to mockup's continuous re-evaluation. |

---

## 5. Missing in Mockup (Real-only Features)

| Feature | Status | Notes |
|---------|--------|-------|
| **Missing mandatory detection** | Not in mockup | Real generates up to 10 mandatory recommendations based on weather + owned gear. |
| **Undo system** | Partial | Mockup shows undo for swaps/adds; real covers delete/swap/add with snapshots. |
| **Ghost-packed tracking** | Not in mockup | Real tracks `td_gear_packed_missing` with name→{cat, wt} map. |
| **Category normalization** | Not in mockup | Real handles emoji-suffixed category keys like "Clothing 🧥". |
| **Worn state persistence** | Not in mockup | Real persists worn/carry toggle per item. |
| **Strategy persistence** | Not in mockup | Real saves strategy to `td_gear_pack_strategy`. |
| **Mobile sticky summary** | Not in mockup | Real has `gp-mobile-summary` bar. |
| **Confirm bar context awareness** | Not in mockup | Real hides confirm when packedComplete or on dashboard. |
| **Demo weather notice** | Not in mockup | Real shows yellow banner when weather plugin lacks API key. |
| **Temperature warnings on swap** | Not in mockup | Real warns if swapped item's tempLimit > forecasted low. |
| **RPC layer** | Not in mockup | Real uses `server/rpc/gear-items.js` + `gear-logic.js` for persistence. |
| **Reactive store** | Not in mockup | Real uses `appDataStore.subscribe('gear', fn)` for live updates. |

---

## 6. Implementation Complexity Comparison

| Metric | Mockup | Real |
|--------|--------|------|
| **Lines of code** | ~4560 (HTML + CSS + JS) | ~3232 (GearPackWidget.mjs alone) + ~500+ (GearWeightWidget) + ~200+ (tests) |
| **Data binding** | None | Reactive store + localStorage + RPC |
| **Persistence** | None | 8+ localStorage keys + MongoDB dual-write |
| **Test coverage** | None | 5 test files covering widget, weight, repository, RPC handlers |
| **Accessibility** | ARIA roles, focus management | Same + keyboard handlers, aria-live regions, screen reader announcements |
| **Error handling** | Basic | Comprehensive: fallbacks for missing weather, missing gear, API failures |

---

## 7. Recommendations for Mockup → Real Alignment

1. **Photo thumbnails**: Implemented via emoji `THUMBS` map (see §4). Optionally support real `data-photo` image URLs later.
2. **Bidirectional category highlight**: Implemented — group header ↔ side-panel row highlight bridge with `catPulse` / `groupGlow` animations.
3. **Weight scale celebration**: Implemented — `scaleCelebrate` animation + toast on BPW crossing under 4.5 kg.
4. **Ghost pulse animation**: Implemented — `ghostPulse` CSS animation on `tier-missing` rows.
5. **Strategy menu actions**: Implemented — Gear Closet / Optimizer actions wired into the `⋯` menu.
6. **Collapsible progress banner with mini state**: Implemented — collapsed state uses the `widget-mini-preview gearpack-mini` block.
7. **Inline weight picker indicator**: Implemented — dashed underline on editable weight cells.

---

## 8. Conclusion

The mockup at `proposal/gear_pack_concept_v3.html` is a **visual and UX reference** that demonstrates the intended design direction. The real implementation in `src/views/widgets/GearPackWidget.mjs` is a **fully functional, data-bound, persistent widget** that implements the core features (checkboxes, weights, categories, weather, quick-add, swap, strategy modes, undo) with real data flows.

The mockup is more visually polished (animations, photo thumbnails, product links, bidirectional highlights), while the real code is more functionally robust (persistence, RPC, reactive store, missing-mandatory detection, error handling).

**Primary gaps to close if aligning mockup → real:**
1. Photo thumbnails
2. Bidirectional category highlight animation
3. Ghost pulse animation
4. Weight scale celebration
5. Dashed underline on editable weights
