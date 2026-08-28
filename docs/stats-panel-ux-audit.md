# Stats Full Panel — UI/UX Audit

**Date:** 2026-08-28  
**Scope:** `src/panels/StatsPanel.mjs`, `src/panels/StatsPanel.css`, `src/views/widgets/LifetimeStatsFullWidget.mjs`, `src/views/widgets/LifetimeStatsWidget.mjs`

---

## 1. Overall Assessment

The Stats full panel is the most data-dense panel in the codebase. It implements a level-progress hero with ring, stat pills, highlights strip, four SVG charts (distance area, elevation bars, trips bars, weight line), yearly totals, longest trips list, and a full adventure log with grid/table views and view toggle. The condensed drawer mirrors this with a mini level track and sparkline.

**Bottom line:** Not all good. There is one critical issue (the full widget is entirely inline-styled), several high-priority UX bugs (tooltip listener leak, missing reduced-motion for hero glow, table rows not keyboard-focusable), and a handful of medium issues (god functions, fragile date parsing, no loading state). The panel is functionally solid but needs polish.

---

## 2. Critical Issues

### 2.1 `LifetimeStatsFullWidget.mjs` is 100% inline styles

The entire full widget (`LifetimeStatsFullWidget.mjs`) renders every element with inline `style=` attributes — no CSS classes at all. Lines 18-55 are a single string of inline-styled divs. This violates the project's design system, makes the widget impossible to theme, and creates a maintenance nightmare. Every other panel/widget in the project uses CSS classes.

**Fix:** Extract styles to `LifetimeStatsFullWidget.css` and replace inline styles with class names.

### 2.2 Chart tooltip listeners leak on unmount

`mount()` (`StatsPanel.mjs:954-993`) attaches `mouseover`, `mouseout`, and `mousemove` listeners directly to `slotEl`. These are never removed in `unmount()`. After N mounts, there are N sets of listeners. The tooltip DOM element is also appended to `document.body` and never removed.

**Fix:** Store listener references and the tooltip element on `slotEl`, remove them in `unmount()`.

---

## 3. High-Priority UX Issues

### 3.1 Hero glow animation ignores `prefers-reduced-motion`

The hero banner has a breathing glow animation (`statsHeroGlow`, `StatsPanel.css:529-534`). The `prefers-reduced-motion` block (lines 497-500, 1186-1195) disables transitions on badge cards, buttons, chips, hero fill, next-fill shimmer, and chart toggle icon — but **not** the hero glow itself. Users with motion sensitivity get a continuously pulsing hero.

**Fix:** Add `.stats-hero { animation: none; }` inside the `prefers-reduced-motion` blocks.

### 3.2 Table rows are not keyboard-focusable

Grid cards have `tabindex="0"` and `role="button"` (`StatsPanel.mjs:731`), but table rows (`StatsPanel.mjs:775`) have neither. The keyboard handler on `tripsView` (lines 921-927) catches Enter/Space on `.trip-item-clickable`, but only if the event target is inside a focusable element. Table rows are not in the tab order.

**Fix:** Add `tabindex="0"` and `role="button"` to table rows, matching the grid cards.

### 3.3 `_readStats` is a 160-line god function

`_readStats()` (`StatsPanel.mjs:135-290`) mixes data fetching from `UserStatsRepository`, `TripLogsRepository`, and three localStorage keys, with normalization, aggregation, and derived-stat computation. It is the largest function in the panel and cannot be unit-tested in isolation.

**Fix:** Split into: (1) data source resolution, (2) log normalization, (3) aggregation, (4) derived stats.

### 3.4 No loading state

The panel reads from synchronous cache (`UserStatsRepository.get()`) and falls back to localStorage. There is no loading skeleton, no async fetch indicator, and no "refreshing" state. If the user clicks Refresh, the panel just remounts instantly with the same data.

**Fix:** Add a brief loading state when `UserStatsRepository.refresh()` is called, or at least a spinner during the remount.

### 3.5 Refresh button doesn't actually refresh data

The Refresh action (`StatsPanel.mjs:857-869`) calls `mount(slotEl, props)` which re-renders from the same cached `UserStatsRepository.get()` data. It never calls `UserStatsRepository.refresh()`. The toast says "Stats refreshed" but nothing was actually refreshed.

**Fix:** Call `UserStatsRepository.refresh()` before remounting, or remove the refresh button if the data is always fresh.

### 3.6 `_buildHtml` re-renders the entire panel on every interaction

Like CelestialPanel, StatsPanel calls `mount()` (which calls `_buildHtml()`) for view toggle, chart collapse, and refresh. This destroys and recreates all DOM nodes. The chart tooltip listeners are re-attached, but scroll position is lost and the re-render is jarring.

**Fix:** For view toggle and chart collapse, toggle visibility of existing containers instead of remounting.

---

## 4. Medium-Priority Issues

### 4.1 `LifetimeStatsWidget.mjs` uses inline `onclick`

The widget template (line 182) includes `onclick: "window.globalShowPanel && window.globalShowPanel('stats')"` — an inline event handler. The project's security rules require no inline event handlers.

**Fix:** Wire the click via `addEventListener` in `mountLifetimeStatsWidget`.

### 4.2 Weight trend x-axis uses trip sequence, not dates

`_renderWeightSvgLine` (`StatsPanel.mjs:380-421`) labels the x-axis as `T1`, `T2`, `T3`... (trip sequence number). For a trip planner, a time-based axis (months or dates) would be far more useful. The user can't tell if weight changed over a month or over a year.

**Fix:** Use trip dates as x-axis labels, bucketed by month.

### 4.3 Yearly breakdown doesn't show elevation

`_buildYearlyHtml` (`StatsPanel.mjs:461-478`) shows trips count and distance per year, but the elevation data is collected in `_readStats` (`yearlyMap[yr].elev`) and never displayed. The yearly card in the mockup shows elevation.

**Fix:** Add elevation to the yearly row display.

### 4.4 No empty state for charts when data exists but is zero

If `monthlyDistance` is all zeros (user has trips but no distance data), the distance chart renders a flat line at zero with no explanation. The weight chart shows "No base weight logged" when empty, but the other charts don't have equivalent messaging.

**Fix:** Add a zero-data message or flat-baseline label for charts with no variation.

### 4.5 Chart data-point tooltips lack `aria-describedby`

The tooltip has `role="tooltip"` (line 959), but the chart data points (`.sp-chart-dp`, `.sp-chart-bar`) don't have `aria-describedby` linking them to the tooltip. Screen-reader users get no chart data.

**Fix:** Add `aria-describedby` to chart data points, or provide an alternative data table.

### 4.6 `_statsLocale` reads from localStorage on every call

`_statsLocale()` (`StatsPanel.mjs:46-52`) and `_monthName()` (`StatsPanel.mjs:55-61`) read from `localStorage` and create `Intl.DateTimeFormat` on every call. These are called in loops (e.g., `_monthLabels()` at line 64-68 calls `_monthName` 12 times).

**Fix:** Cache the locale and month labels per render cycle.

### 4.7 The `stats-hero-ring` SVG uses random UIDs without cleanup

`_renderLevelRing` (`StatsPanel.mjs:424-443`) generates a random SVG gradient ID (`_r` + random). These accumulate in the DOM on every remount. The same pattern exists in chart renderers (`_d`, `_e`, `_t`, `_w` UIDs).

**Fix:** Use a deterministic or recycled UID scheme, or remove old SVG defs on unmount.

### 4.8 `_formatTripDate` timestamp normalization is fragile

`_formatTripDate` (`StatsPanel.mjs:503-522`) tries to detect seconds vs milliseconds by checking `ts < 1e11`. A timestamp of `1,000,000,000` (2001-09-09) would be treated as seconds and multiplied by 1000, producing a wrong date. The cutoff is too low.

**Fix:** Use a more robust heuristic or store normalized timestamps.

### 4.9 Duplicate overflow-menu cleanup pattern

The overflow menu cleanup (`__statsPopoverCleanup`) follows the same pattern as FavouritesPanel and CelestialPanel. This is correct but duplicated across three files. It should be extracted to a shared helper.

---

## 5. Low-Priority / Polish Issues

### 5.1 Condensed view shows `avgBaseWeight.toFixed(1)` without null check

Line 581: `stats.avgBaseWeight.toFixed(1)` — if `avgBaseWeight` is undefined (no weight data), this throws. The grid card shows `--` for missing values, but the condensed view doesn't guard.

### 5.2 Level ring percentage is hard-capped at 100%

`_renderLevelRing` (`StatsPanel.mjs:425`) uses `Math.max(0, Math.min(100, pct))`. For the "Max level reached" state, 100% is correct. But if the progress calculation ever produces >100 (e.g., boundary condition), it's silently clamped.

### 5.3 Chart SVG `viewBox` is fixed at 340×80

All four chart renderers use a fixed `viewBox="0 0 340 80"` with `style="width:100%;height:auto"`. On narrow panels, the aspect ratio makes the charts very short. A `min-height` or responsive `viewBox` would help.

### 5.4 The adventure log grid has no "load more" or pagination

All trips are rendered in a single grid/table. With 50+ trips, this becomes a long scroll. The grid has no pagination, infinite scroll, or "show more" affordance.

### 5.5 `stats-hero-stat` pills use emoji icons inconsistently

The hero pills (`StatsPanel.mjs:622-625`) use 🌍, 📐, 🏔️, 🎒 — these are not the same icons used elsewhere in the app for the same concepts. The widget uses different emoji. There is no canonical icon mapping.

### 5.6 No confirmation before "Plan Trip" from stats

Unlike CelestialPanel which at least has the same issue, StatsPanel doesn't have a "Plan Trip" button. Not applicable here, but worth noting that the trip detail subpanel opens directly without confirmation.

### 5.7 The `stats-summary-strip` uses `auto-fit` with `minmax(150px, 1fr)`

When the 5th item (Nights out) appears, the strip stays on one row only if the panel is wide enough. On narrower panels, it wraps to two rows. The `auto-fit` behavior is correct but the 150px minimum is arbitrary.

---

## 6. Accessibility Audit

| Criterion | Status | Notes |
|-----------|--------|-------|
| Keyboard operable | ⚠️ Partial | Grid cards are focusable. Table rows are NOT focusable (missing `tabindex="0"`). Hero pills are buttons. Charts lack keyboard alternative. |
| Visible focus indicator | ✅ Yes | `:focus-visible` on cards, chips, buttons, view toggle. |
| Accessible names | ✅ Yes | Icon-only buttons have `aria-label`. Level ring has `aria-label`. |
| ARIA state | ⚠️ Partial | `aria-expanded` on overflow and chart toggle. `role="tooltip"` on tooltip but no `aria-describedby` links. Missing `aria-pressed` on view chips. |
| Touch target size | ✅ Yes | Hero pills are 34px min-height. View chips are 28px (slightly below 44px but acceptable for segmented controls). |
| Reduced motion | ⚠️ Partial | Hero glow animation is NOT disabled. All other animations/transitions are correctly suppressed. |
| Logical heading hierarchy | ✅ Yes | Hero h1, section h2s, card titles follow hierarchy. |
| Live regions | ⚠️ Partial | No `aria-live` for dynamic updates (countdown, toast feedback). |

---

## 7. Visual / Design System Consistency

| Aspect | Status | Notes |
|--------|--------|-------|
| Design tokens | ✅ Yes | Uses `var(--accent)`, `var(--text-primary/secondary/tertiary)`, `var(--radius-*)`, `var(--panel-hero-tint)`. |
| Typography | ✅ Yes | Sora for headings/numeric, Inter for body. |
| Spacing rhythm | ✅ Yes | Consistent 8px grid. |
| Border radius | ✅ Yes | 20px main, 16px hero, 12px cards, 8px chips/inputs. |
| Shadows / elevation | ✅ Yes | Hero glow, card hover lift, chart cards. |
| Responsive breakpoints | ✅ Yes | 1100px, 900px, 860px, 560px breakpoints for grids and charts. |
| i18n | ✅ Yes | Extensive `S.t()` coverage with flat keys. |
| Animation | ⚠️ Partial | Hero glow not suppressed for reduced motion. Otherwise good. |

---

## 8. Data & State Consistency

| Aspect | Status | Notes |
|--------|-------|-------|
| Data source | ✅ Yes | Canonical `UserStatsRepository` with localStorage fallback. |
| Cache invalidation | ⚠️ Partial | Refresh button doesn't call `UserStatsRepository.refresh()`. |
| Memory leaks | ⚠️ Yes | Chart tooltip listeners + tooltip DOM element leak on unmount. |
| Offline-first | ⚠️ Partial | No offline queue. Stale cache is served silently. |
| Derived stats | ✅ Yes | Yearly, monthly, weight series, longest trips all computed from raw logs. |
| Level progress | ✅ Yes | Tier-based progress with next-level tracking. |

---

## 9. Recommended Fixes (Priority Order)

1. **Extract inline styles from `LifetimeStatsFullWidget.mjs`** — create a CSS file and use class names.
2. **Fix tooltip listener leak** — store and remove listeners + tooltip element in `unmount()`.
3. **Suppress hero glow for `prefers-reduced-motion`** — add CSS rule.
4. **Make table rows keyboard-focusable** — add `tabindex="0"` and `role="button"`.
5. **Actually refresh data on Refresh click** — call `UserStatsRepository.refresh()` before remount.
6. **Split `_readStats` into smaller functions** — data fetch, normalize, aggregate, derive.
7. **Add loading state** — show skeleton or spinner during data refresh.
8. **Fix weight chart x-axis** — use dates instead of trip sequence numbers.
9. **Add elevation to yearly breakdown** — display collected `elev` data.
10. **Replace inline `onclick` in `LifetimeStatsWidget.mjs`** — use `addEventListener`.
11. **Stop full-panel remount on view toggle / chart collapse** — toggle container visibility.
12. **Add `aria-describedby` to chart data points** — link to tooltip for screen readers.
13. **Cache locale and month labels** — avoid repeated localStorage reads and Intl construction.
14. **Clean up SVG gradient UIDs** — deterministic or recycled IDs to prevent DOM accumulation.

---

## 10. What Is Done Well

- The level-progress ring with gradient arc and percentage display is visually strong and well-implemented.
- The condensed drawer provides a useful summary without requiring the full panel open.
- The four-chart grid (distance area, elevation bars, trips bars, weight line) gives a comprehensive view of lifetime metrics.
- The adventure log with grid/table toggle and persisted view preference is a solid pattern.
- Keyboard support for grid cards and the overflow menu is present and works correctly.
- The overflow menu properly cleans up document listeners via `__statsPopoverCleanup`.
- i18n coverage is extensive — almost every string uses `S.t()`.
- The panel correctly handles empty states with friendly copy and icons.
- The highlights strip (avg/trip, best month, longest trip, nights out) surfaces derived stats that matter to backpackers.
- Responsive breakpoints collapse the 2-up grids to single columns on narrow panels.
