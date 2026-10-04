# Favourites Full Panel — UI/UX Audit

**Date:** 2026-08-28  
**Scope:** `src/panels/FavouritesPanel.mjs`, `src/panels/FavouritesPanel.css`, `src/views/widgets/FavouritesFullWidget.mjs`

---

## 1. Overall Assessment

The Favourites full panel (`FavouritesPanel.mjs`) is the most feature-complete panel in the codebase. It implements a full CRUD surface with grid/table views, category filtering, group-by, bulk selection, overflow menus, detail subpanels, edit forms, offline sync, and a polished visual layer. The component is functionally dense but remains navigable.

**Bottom line:** The UI is not "all good" — there are several medium-to-high UX issues, one critical issue, and a handful of inconsistencies that need fixing.

---

## 2. Critical Issues

### 2.1 Hero banner has duplicated content

In `_buildHeroHeader()` (`FavouritesPanel.mjs:606-609`), the hero banner is built by `_buildHero()` which renders **two identical `.fav-v2-hero-bar` divs** back-to-back (lines 583-598). The first bar contains stats + overflow menu; the second bar contains stats + header actions (Add / Map). Both show the exact same three stat pills (saved / nearest / categories), so the user sees duplicated stats on every mount.

**Fix:** The first bar should only contain the stats; the second bar should only contain the actions. Or collapse to a single bar with both stats and actions.

### 2.2 FavouritesFullWidget is non-interactive

`FavouritesFullWidget.mjs` renders a grid of tiles with no click handlers, no keyboard handlers, no filters, and no empty-state actions. It is a static read-only grid. The user cannot open a favourite, edit it, or do anything with it from this widget. This is a significant UX gap for a "Full" widget.

**Fix:** Wire card clicks to open the detail subpanel (or at least the panel). Add keyboard navigation.

---

## 3. High-Priority UX Issues

### 3.1 Card click target is the entire card, but checkbox appears on hover only

Grid cards have `tabindex="0"` and `role="button"`, but the custom checkbox (`.fav-v2-card-chk`) is hidden with `opacity:0; pointer-events:none` and only revealed on `:hover` or `:focus-within` (`FavouritesPanel.css:142-145`). On touch devices there is no hover, so the checkbox is **permanently hidden** — users can tap the card to open the detail subpanel but cannot select it for bulk actions.

**Fix:** Always show the checkbox on touch devices (media query `(hover: none)`) or use a long-press / dedicated selection mode. Alternatively, always show a small checkbox affordance on the left edge.

### 3.2 Card click uses `data-id` lookup through unsorted `_allPlaces`

In `mount()` (`FavouritesPanel.mjs:2590-2601`), card clicks look up the place by `data-id` through `_allPlaces || _loadFromLocal()`. The comment correctly notes that `data-fav-idx` is the sorted position and does not match the unsorted array. However, `_allPlaces` may be stale if the user just sorted or filtered, and the loop is O(n) per click. More importantly, if `_allPlaces` is `null` (loading), the lookup fails silently.

**Fix:** Store the place object reference (or a stable index) directly in a `data` attribute or a WeakMap at build time.

### 3.3 Overflow menu close logic leaks a document listener

In `_wireOverflowMenu()` (`FavouritesPanel.mjs:1123-1126`), a `document.addEventListener('click', closePopover)` is registered every time the panel mounts. The function references `popover` and `btn` from the closure, but **never removes the listener on unmount**. After N mounts, there are N document click listeners. The same pattern repeats in `_openDetailSubpanel()` (`FavouritesPanel.mjs:2018-2023`).

**Fix:** Store listener references on `slotEl` and remove them in `unmount()`.

### 3.4 No keyboard handler for grid/table card activation

Cards have `tabindex="0"` and `role="button"` but no `keydown` listener. Enter/Space on a focused card does nothing. Only mouse clicks open the detail subpanel.

**Fix:** Add a `keydown` handler in `mount()` that opens the detail subpanel on Enter/Space.

### 3.5 Edit-form Clear button is confusingly named "Clear" instead of "Reset"

The edit form (`_buildEditForm`, line 801) labels the secondary button `✕ Clear`. "Clear" is ambiguous — it sounds like "clear validation" or "clear form". The button actually resets the entire form to an empty state.

**Fix:** Rename to "Reset" or "Clear form".

### 3.6 "Recent" sort is based on `fav-` timestamp ID, not real recency

`_sortPlaces()` (`FavouritesPanel.mjs:516-520`) implements "recent" by parsing the numeric suffix of `id` (e.g. `fav-1690000000000`). This only works if IDs were generated with `Date.now()`. If a place is imported, duplicated, or its ID is changed server-side, the sort produces wrong results. There is no `createdAt` field on the model.

**Fix:** Add a `createdAt` field when saving and sort by that for "recent".

---

## 4. Medium-Priority Issues

### 4.1 Table view always groups by category, but the group-by toggle has no effect on table

The overflow menu has a "Group by category" toggle (`FavouritesPanel.mjs:874`). In grid view this toggle collapses/expands category groups. In table view, `_buildFullView()` **always** groups rows by category (`FavouritesPanel.mjs:954-974`) and ignores the toggle. The toggle state is saved to `td_fav_group_by` but never read in table mode.

**Fix:** Either remove the toggle from the overflow menu in table mode, or implement group-by for tables.

### 4.2 The overflow menu contains a "Refresh" action but no visible sync indicator

When the user taps Refresh (`_wireOverflowMenu`, line 1160), it clears `_allPlaces` and remounts. There is no spinner, no disabled state, and no indication that a cloud fetch is in progress. If the RPC is slow the UI looks frozen.

**Fix:** Show a loading state on the refresh button while `_loadPlaces` is in flight.

### 4.3 Map button in header is hidden when `total === 0`

`_buildFullView()` (`FavouritesPanel.mjs:881`) only renders the Map button when `total > 0`. This is correct, but the same button should also be disabled (not hidden) in the no-home state so the user understands why they cannot map.

**Fix:** In the no-home empty state, show the Map button disabled with a tooltip "Set home base first".

### 4.4 Category chip filter state is not preserved across remounts

Category chip selection is purely in-memory (`_filterByCategory` toggles `display:none` on cards). When the panel remounts (e.g. after save, delete, or refresh), the active chip resets to "All". The user loses their filter.

**Fix:** Persist the active category to `localStorage` and restore it in `mount()`.

### 4.5 "Change category" bulk action does not preserve the bulk selection visually

After bulk category change (`FavouritesPanel.mjs:2793-2821`), the code calls `_deselectAll()` and remounts. The bulk bar disappears, which is correct. But the remount also re-renders all cards, causing a full layout flash. The user has no visual confirmation of which items were changed.

**Fix:** Keep the bulk bar visible for 1-2 seconds after the operation with a "Category updated" message before collapsing.

### 4.6 Duplicate detection fires for the user's own current edit

When editing an existing place, `_findDuplicate()` (`FavouritesPanel.mjs:75-91`) skips `excludeId` only on exact `id` match. If the user changes the name to match another existing place, or changes coords to match, the duplicate dialog fires. This is correct behavior, but the dialog copy says `"X already exists"` which is alarming when the user is actively editing X.

**Fix:** In the edit flow, pass `excludeId` and make the dialog copy contextual: `"Another location with this name/coords already exists"`.

### 4.7 Share button copies raw coordinates even when they are server-returned placeholders

`_sharePlace()` (`FavouritesPanel.mjs:2291-2327`) always includes lat/lon in the share text. If the user never validated the location, lat/lon are `0,0` (from `parseFloat('') || 0` in the save handler, line 1770-1771). The share text will show `(0.0000, 0.0000)` and link to the Gulf of Guinea.

**Fix:** Guard share text: only include coordinates if they are non-zero and non-null.

---

## 5. Low-Priority / Polish Issues

### 5.1 Hero stat values use emoji icons that may not align vertically

The hero stats (`FavouritesPanel.mjs:585-587`) prepend emoji (📍, 📐, 🏷️) inside `<span>` elements. Emoji rendering varies by platform and font, causing slight vertical misalignment across Windows / macOS / Android.

**Fix:** Use a fixed-width icon slot or SVG icons for stats.

### 5.2 Loading skeleton is generic

The skeleton (`FavouritesPanel.mjs:1007-1012`) shows a single spinner with "Loading your favourites…". For a panel this complex, a skeleton that mimics the actual card grid layout (3 shimmer rectangles) would feel faster.

### 5.3 The overflow popover has no escape-key handler

The overflow menu (`_wireOverflowMenu`) and the detail subpanel more menu (`_openDetailSubpanel`) both close on document click but not on `Escape` key.

**Fix:** Add `keydown` listener for `Escape` that hides the popover/menu.

### 5.4 No `aria-live` region for async status

Toasts are used for success/warning feedback, but there is no `aria-live="polite"` region for screen-reader users. Global toasts may or may not be announced depending on the app's toast implementation.

### 5.5 `_enrichWithWikiClient` makes unguarded `fetch` calls

`_enrichWithWikiClient` (`FavouritesPanel.mjs:1426-1441`) calls Wikipedia's API directly from the browser with `origin=*`. This is fine for Wikipedia, but the `fetch` has no timeout and no abort controller. A slow Wikipedia response blocks the validate button's loading state indefinitely.

**Fix:** Wrap the fetch in a timeout (e.g. `Promise.race` with `setTimeout`).

### 5.6 `_buildHtml` re-injects CSS on every mount

`_buildHtml()` (`FavouritesPanel.mjs:1004`) calls `_injectCss()` every time. The guard `_cssInjected` prevents double-injection, but the check still runs on every mount. This is a minor perf concern.

### 5.7 The detail subpanel's "Plan trip" button has no confirmation

Clicking "Plan trip" immediately switches shell mode to `designing` and pre-populates fields. If the user clicks accidentally, they are ejected from the Favourites panel with no way back except the back button.

**Fix:** Add a confirmation step or at least a toast that says "Opening Trip Designer…" before the mode switch.

---

## 6. Accessibility Audit

| Criterion | Status | Notes |
|-----------|--------|-------|
| Keyboard operable | ⚠️ Partial | Hero home pill has keydown handler; grid cards do not. Overflow menu and more-menu lack Escape handling. |
| Visible focus indicator | ✅ Yes | `:focus-visible` rules exist for chips, group headers, overflow items, hero home. |
| Accessible names | ✅ Yes | Icon-only buttons have `aria-label`. Cards have `aria-label="View <name>"`. |
| ARIA state | ⚠️ Partial | `aria-expanded` is set on group headers and overflow button, but not consistently maintained after collapse state restoration. `role="menuitemradio"` is used for sort options but the parent `role="menu"` lacks `aria-orientation`. |
| Touch target size | ⚠️ Partial | Checkbox is 22×22px (below 44×44px minimum). Chips appear to meet the target but need measurement. |
| Reduced motion | ✅ Yes | `@media (prefers-reduced-motion: reduce)` disables card animation, hero glow, and chip hover lift. |
| Logical heading hierarchy | ✅ Yes | Hero title, empty-state h3, and edit-form labels follow a sane hierarchy. |
| Live regions | ⚠️ Partial | No `aria-live` for async updates. Toasts are the only feedback channel. |
| Color-only communication | ✅ Yes | Status is conveyed via icon + text, not color alone. |

---

## 7. Visual / Design System Consistency

| Aspect | Status | Notes |
|--------|--------|-------|
| Design tokens | ✅ Yes | Uses `var(--accent)`, `var(--text-primary/secondary/tertiary)`, `var(--radius-*)`, `var(--panel-hero-tint)`. |
| Typography | ✅ Yes | Sora for headings/numeric emphasis, Inter for body. |
| Spacing rhythm | ✅ Yes | Consistent 8px grid: gaps, padding, margins. |
| Border radius | ✅ Yes | `var(--radius-lg,16px)` for hero, `var(--radius-sm,8px)` for chips/inputs. |
| Shadows / elevation | ✅ Yes | Hero glow, card hover lift, bulk bar backdrop blur. |
| Responsive breakpoints | ✅ Yes | Grid collapses 3→2→1 columns. Hero map tile stacks at 680px. |
| i18n | ⚠️ Partial | Most strings use `S.t()` with flat keys, but several user-facing strings are hardcoded in English (e.g. "Delete", "Clear", "Save anyway", "Change category…", "Set home →"). |

---

## 8. Data & State Consistency

| Aspect | Status | Notes |
|--------|--------|-------|
| Offline-first | ✅ Yes | Local-first with pending sync queue and retry-on-reconnect. |
| Deduplication | ✅ Yes | `_findDuplicate` checks name + coords. |
| Cache invalidation | ✅ Yes | `_invalidateFavouriteCaches()` clears inspiration widget cache after mutations. |
| Stale-callback guards | ✅ Yes | `slotEl.isConnected` checks prevent updates on unmounted panels. |
| Memory leaks | ⚠️ Partial | Document click listeners for overflow/more menus are never removed in `unmount()`. Window resize listener is stored on `slotEl._onResize` but not removed. |
| Pending sync persistence | ✅ Yes | `td_fav_pending_sync` survives page reloads. |

---

## 9. Recommended Fixes (Priority Order)

1. **Fix duplicated hero stats bars** — collapse to a single bar.
2. **Make FavouritesFullWidget interactive** — add click/keyboard handlers.
3. **Fix touch-device checkbox visibility** — always-show checkbox on `(hover: none)`.
4. **Remove leaked document listeners** — track and remove in `unmount()`.
5. **Add keyboard activation for cards** — Enter/Space opens detail.
6. **Persist active category chip** across remounts.
7. **Guard share coordinates** — don't share (0,0) placeholder coords.
8. **Add `aria-live` region** for async feedback.
9. **Replace hardcoded strings** with `S.t()` i18n calls.
10. **Add skeleton shimmer** to loading state.

---

## 10. What Is Done Well

- The offline-first sync model with pending queues and retry-on-reconnect is robust.
- The edit form's two-step validation (locate → details) is a clear, progressive disclosure pattern.
- The overflow menu cleanly separates view toggle, sort, group-by, and refresh without cluttering the main toolbar.
- The detail subpanel is rich without being overwhelming: stats, map preview, wiki, notes, and contextual actions.
- Reduced-motion support is already implemented.
- XSS escaping is consistent (`_esc`, `_escUrl` used throughout).
- The panel contract (`mount`, `unmount`, `refresh`) is correctly implemented.
