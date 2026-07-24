# Dashboard Audit
**File:** `src/views/DashboardView.mjs` + `src/views/DashboardView.html`
**Reference:** `proposal/dashboard_mockup.html`
**Date:** 2026-07-24

---

## Completed Easy Wins (2026-07-24)

| Item | Description | Status |
|---|---|---|
| B1 | Removed duplicate Customize button wiring in `globalMountDashboardView` — `globalUpdateCanvasTools` already wires it | ✅ Fixed |
| B2 | Removed duplicate `mountProfile` call from `globalMountDashboardView` — `globalArrangeDashboardWidgets` handles it | ✅ Fixed |
| B3 | `_slotHasVisibleWidget` now excludes collapsed widgets (`data-widget-state="mini"`) from section counts | ✅ Fixed |
| B4 | Filter pill click handler now recalculates section count badges after filtering | ✅ Fixed |
| B5 | Fixed `resumeCta` → `resumeCta2` variable reference in Resume CTA click handler | ✅ Fixed |
| B6 | Removed dead ternary in sunrise calculation — both branches returned identical values | ✅ Fixed |
| B7 | Added `aria-live="polite"` to the dashboard hero `<section>` for screen reader state announcements | ✅ Fixed |
| B10 | `globalGetDesignerDraft` now accepts drafts with `destination` or `durationDays` (not just `origin`/`activity`) | ✅ Fixed |
| UX8 | Active trip hero no longer strips time-of-day gradient class — preserves the morning/afternoon/evening gradient | ✅ Fixed |
| B9 | Draft staleness: `globalGetDesignerDraft()` now rejects drafts where the trip ended more than 30 days ago (B9 closure) | ✅ Fixed (2026-07-24) |
| B11 | `applyI18n` regex made case-insensitive: `[a-z0-9]+` → `[a-zA-Z][a-zA-Z0-9]*` in DashboardView.mjs + all 16 widget files | ✅ Fixed (2026-07-24) |
| B13 | Widget action menu attach loop now skips hidden/empty slots (`display:none` or empty `innerHTML`) | ✅ Fixed (2026-07-24) |
| UX10 | New-user sub-quote moved from hardcoded JS to template default via `data-i18n`; JS setter only overrides when dict value is non-empty | ✅ Fixed (2026-07-24) |
| UX9 | Resume Draft dropdown item `hidden` state pre-computed at IIFE init (not just on `open()`) — no discoverability gap | ✅ Fixed (2026-07-24) |
| UX6 | `@media (hover: none)` rule added for `.wam-trigger` + `.wam-collapse-btn` — controls always visible on touch devices | ✅ Fixed (2026-07-24) |
| UX7 | Canvas title changed from empty (redundant "Dashboard") to contextual "Overview" | ✅ Fixed (2026-07-24) |
| B12 | Empty state added for fully-depleted dashboard — shows `📭` + message + "Manage Widgets" button when all widgets hidden | ✅ Fixed (2026-07-24) |
| B8 | `globalRefreshDashboardView` now preserves `scrollY` via `requestAnimationFrame` restore after re-mount | ✅ Fixed (2026-07-24) |
| B11 | CI audit script `scripts/audit-dashboard-ux.mjs` TARGET_FILES referenced stale path. Fixed path; later **fully ported** to guard the new workspace shell (src/shell/) with 3 new a11y/palette checks (Phase 106 PR-N shell-port). Removed from then **re-added** to `npm run check:all`. | ✅ Fixed (2026-07-24) |
| Phase 106 PR-N | Audit script fully ported to the new workspace shell. 3 new checks: (1) no orphan `outline:none` without `:focus-visible`, (2) rail tabs maintain 44×44px, (3) no legacy flat-UI palette in shell chrome. Scans `src/shell/chrome/{Shell,Topbar,Rail,Footer}.html`. 15 new unit tests. | ✅ Fixed (2026-07-24) |

---

## 1. Architecture & Flow

### 1.1 Mount Contract
`globalMountDashboardView(canvasEl, props)` fills `canvasEl.innerHTML` with the concatenated `DASHBOARD_TEMPLATE` (hero + canvas head + widget grid + welcome container). It then mutates the post-render DOM to apply time-of-day gradients, hero stats, active-trip context, and wires all interactive elements.

### 1.2 Dashboard Profiles
Three profiles determine which widgets appear in the Focus section:

| Profile | Trigger | Focus Widgets |
|---|---|---|
| `at-dashboard-welcome` | 0 trips, no active draft | Conditions + Inspiration |
| `at-dashboard-returning` | >0 trips, no active draft | Conditions + Inspiration + LastAdventure + LifetimeStats + Tips + TripHistory |
| `at-dashboard-active` | active draft exists | Conditions + LastAdventure + LifetimeStats + Inspiration + Tips + TripHistory + TripPrep + TripQuick + Skyline + UserLocation + Map + Pitch |

Profile registration reads `WIDGET_FOCUS_MAP` (generated from `fixtures/plugin-surfaces.json5`) via `_registerDashboardProfiles()` at module init. Widgets not in the profile are cleared from the DOM and moved to the "Everything else" secondary grid.

### 1.3 Hero States
The hero adapts to three contexts:
- **Welcome** (new user): "GOOD MORNING/SCOUT" + new-user chip + "Plan Your First Trip" CTA
- **Returning**: time-of-day gradient greeting + last-trip chip + completed count + "Plan New Trip" CTA
- **Active trip**: "DAY X OF Y · DESTINATION" + active-trip chips (duration, gear) + "Resume Trip" + warning-styled "Plan New Trip"

### 1.4 Widget Orchestration
1. `mountProfile(focusGrid, profileName)` — mounts only profile widgets into the focus grid
2. `mountSlots(focusGrid)` + `mountSlots(secGrid)` — mounts ALL widget slots
3. `globalArrangeDashboardWidgets()` — moves non-focus widgets to secondary grid, applies visibility overrides, wires collapse handlers, counts widgets

### 1.5 Data Flow
- Hero stats: `UserStatsRepository.get()` → `{tripsCount, totalKm, level}`
- Active trip detection: `globalGetDesignerDraft()` reads `localStorage.td_shell_designer_draft`
- Last trip chip: reads `localStorage.trip_dialed_pastLogs_cache` directly
- Widget data: each widget self-fetches via its own mount function

---

## 2. Bugs & Issues

### B1: Duplicate Customize Button Wiring (cosmetic)
**Files:** `DashboardView.mjs:1084-1110` and `DashboardView.mjs:1848-1874`
Both `globalUpdateCanvasTools()` and `globalMountDashboardView()` wire the `#dashboard-btn-customize` click handler. The second is guarded by `getAttribute('data-dw-customize-wired')` and the first by `dataset.dwCustomizeWired` — both check the same underlying attribute, so the second is a no-op. Not a functional bug, but dead code that should be removed.

**Status:** ✅ Fixed — duplicate Customize button wiring removed from `globalMountDashboardView`; the wiring in `globalUpdateCanvasTools` (lines 1085-1086) is the single canonical path.

### B2: Double `mountProfile` Call (performance + potential double-mount)
**File:** `DashboardView.mjs:1809` and `DashboardView.mjs:562`
`mountProfile()` is called in `globalMountDashboardView()` (line 1809) AND again in `globalArrangeDashboardWidgets()` (line 562). The second call runs `unmount` + clears `innerHTML` for non-profile widgets, then re-mounts profile widgets. This means profile widgets may be mounted twice on initial load, wasting CPU and potentially causing duplicate event listeners or flicker.

**Fix:** Remove the `mountProfile` call from `globalMountDashboardView()` and let `globalArrangeDashboardWidgets()` handle it exclusively.

**Status:** ✅ Fixed — duplicate `mountProfile` call removed from `globalMountDashboardView`; `globalArrangeDashboardWidgets` is the single canonical mounting path.

### B3: Section Counts Don't Reflect Collapse State
**File:** `DashboardView.mjs:651-663`
The Focus/Everything else count badges (`dw-focus-count`, `dw-secondary-count`) are computed by `_slotHasVisibleWidget()` which only checks if the slot has a `.widget` child and it's not `display:none`. When a widget is collapsed (`data-widget-state="mini"`), its `.widget` element is still present and visible (only children are hidden), so it still counts. The counts should decrease when widgets are collapsed.

**Status:** ✅ Fixed — `_slotHasVisibleWidget` now checks `data-widget-state="mini"` on the `.widget` element; collapsed widgets are excluded from section counts.

### B4: Filter Pills Don't Update Section Counts
**File:** `DashboardView.mjs:1128-1158`
When a filter pill is clicked, slots are hidden via `display:none` but the section count badges are not recalculated. The counts remain showing the pre-filter totals, which is misleading.

**Status:** ✅ Fixed — filter pill click handler now recalculates `dw-focus-count` and `dw-secondary-count` after applying the filter.

### B5: Resume CTA Click Handler Uses Wrong Variable (cosmetic)
**File:** `DashboardView.mjs:1674-1677`
```js
const resumeCta2 = heroRoot.querySelector('#dashboard-btn-resume-trip');
if (resumeCta2 && typeof resumeCta2.addEventListener === 'function') {
  resumeCta.addEventListener('click', function () {  // BUG: uses resumeCta, not resumeCta2
```
Both variables reference the same element, so it works by coincidence, but the code is confusing and fragile.

**Status:** ✅ Fixed — changed `resumeCta.addEventListener` to `resumeCta2.addEventListener`.

### B6: `buildActiveTripHero` Sunrise Calculation Has Dead Code
**File:** `DashboardView.mjs:209`
```js
const until = (sr - nowMin) <= nowMin + (1440 - ss) ? (sr - nowMin) : (sr - nowMin);
```
Both branches return the same value. The condition is meaningless.

**Status:** ✅ Fixed — removed the dead ternary; simplified to `var until = sr - nowMin;`.

### B7: No `aria-live` for Dynamic Hero Updates
**File:** `DashboardView.mjs:1445-1597`
When the hero switches between states (welcome → returning → active), the greeting, chips, and CTAs change dynamically. There's no `aria-live` region to announce these changes to screen readers. A user navigating with a screen reader won't know the primary CTA changed from "Plan New Trip" to "Resume Trip".

**Status:** ✅ Fixed — added `aria-live="polite"` to the `<section class="dashboard-hero">` element so screen readers announce state transitions.

### B8: `globalRefreshDashboardView` Loses All UI State
**File:** `DashboardView.mjs:1966-1987`
A full re-mount clears `innerHTML`, which destroys:
- Collapsed section state (visual only; collapse state is restored from localStorage after)
- Scroll position (resets to top) — **FIXED:** scrollY captured and restored via rAF
- Any open dropdowns/modals
- Filter pill state (reset to "All")

### B9: Draft Staleness Not Checked
**File:** `DashboardView.mjs:54-62`
~~`globalGetDesignerDraft()` returns any draft with `origin` or `activity` fields, regardless of age.~~ **FIXED:** Now rejects drafts where `startDate + durationDays + 30d < now`. Drafts without `startDate`/`durationDays` are kept (can't determine staleness).

### B10: `globalGetDesignerDraft` Rejects Valid Drafts
**File:** `DashboardView.mjs:60`
```js
return (draft && typeof draft === 'object' && (draft.origin || draft.activity)) ? draft : null;
```
A draft with only `destination` or `durationDays` (no origin/activity) is rejected. This could drop legitimate drafts.

**Status:** ✅ Fixed — `globalGetDesignerDraft` now also accepts drafts with `destination` or `durationDays`.

### B11: `applyI18n` Regex is Fragile
**File:** `DashboardView.mjs:1290-1306` + all 16 widget files

The i18n regex only matches lowercase tag names. If a widget uses uppercase tags (e.g., `<SPAN>`), i18n won't apply.

**Status:** ✅ Fixed — changed `[a-z0-9]+` → `[a-zA-Z][a-zA-Z0-9]*` in DashboardView.mjs + all 16 widget files.

### B12: No Empty State for Fully-Depleted Dashboard
~~When all widgets are hidden (all plugins disabled + all user-hidden), the canvas shows only the hero and an empty "Dashboard" title.~~ **FIXED:** `globalArrangeDashboardWidgets()` now injects a `dw-empty-state-msg` div with 📭 + i18n message + "Manage Widgets" button when both grids have 0 visible widgets. CSS added in DashboardView.html.

### B13: Widget Action Menu Attached to Hidden Widgets
**File:** `DashboardView.mjs:1816-1831`
~~`widgetActionMenu.attach()` is called for ALL `[data-widget]` elements, including those that will be hidden.~~ **FIXED:** The attach loop now skips slots with `display:none` or empty `innerHTML`.

---

## 3. UX Issues

### UX1: Hero CTA Duplication Confusion
The hero shows three CTAs: "Plan New Trip", "Plan Your First Trip", and "Resume Trip". Only one is visible at a time, but the presence of three buttons in the template (with `hidden` toggling) is visually noisy in the DOM and could confuse developers maintaining the code.

**Status:** ✅ Fixed (2026-07-24) — Consolidated from 3 buttons to 2. The `#dashboard-btn-plan-first` button was removed; `#dashboard-btn-plan-new` handles both new-user and returning profiles (the greeting copy already differentiates). CTA visibility simplified from 3 branches to 2 (active / else).

### UX2: "Everything else" Section Always Visible
Even when empty, the "📂 Everything else" section header takes up vertical space. The `dw-section-empty` class hides it (`display:none`), but the section is only empty on first-time user profiles. Returning and active users always have widgets in "Everything else", so the section is always visible.

**Status:** ✅ Fixed (2026-07-24) — Added `dw-section-empty` class to the static template so the section starts hidden before JS runs. `globalArrangeDashboardWidgets()` removes it when widgets are present.

### UX3: Section Collapse Not Visually Obvious
The chevron rotation and `display:none` on the grid are subtle cues. There's no explicit "Collapsed" label or count indicator showing how many widgets are hidden.

**Status:** ✅ Fixed (2026-07-24) — Added `aria-expanded` on both section wrappers + dynamic `title` on section heads ("N widgets hidden — click to expand" / "Click to collapse this section"). Collapsed count badges now visually mute (opacity 0.45, muted bg/color) to distinguish from expanded state.

### UX4: Filter Pills Rebuild on Every Render
`globalUpdateCanvasTools()` rebuilds all filter pills from scratch on every call (lines 1066-1081). This destroys and recreates DOM nodes, which can cause focus loss if a user is interacting with the pills.

**Status:** ✅ Fixed (2026-07-24) — Added diff-check before `innerHTML` assignment. If `pillsHtml` matches current innerHTML, the rebuild is skipped, preserving keyboard focus and avoiding DOM thrash.

### UX5: No "Reset Filters" Button
Once a user filters by category, there's no explicit "Show All" button except the "All" pill. If the "All" pill is removed (edge case), the user is stuck.

**Status:** ✅ Verified (2026-07-24) — The "All" pill is already present in the static canvas tools template (`data-filter="all"`) with proper i18n key (`dashboard.canvas.filter.all`). It survives the dynamic pill rebuild (outside `dw-cat-pills` span). No additional fix needed.

### UX6: Widget Mini State Hidden Behind Hover
~~The collapse/expand chevron button (`.wam-collapse-btn`) only appears on widget hover or focus-within.~~ **FIXED:** Added `@media (hover: none)` rule in DashboardView.html that sets `opacity: 1` on both `.wam-trigger` and `.wam-collapse-btn` for touch devices.

### UX7: Canvas Title "Dashboard" Redundant with Page Title
The canvas head shows `<h2 class="canvas-title">Dashboard</h2>` but the page already has the hero greeting. The title adds visual noise without adding information.

**Status:** ✅ Fixed — changed default to "Overview" (hero greeting carries the "Dashboard" context).

### UX8: Active Trip Hero Overwrites Time-of-Day Gradient
When a trip is active, `buildActiveTripHero` sets `h1.className = ''` (line 1478), stripping the time-of-day gradient class. The active-trip hero loses the nice morning/afternoon/evening gradient effect.

**Status:** ✅ Fixed — removed the `h1El.className = ''` line; the time-of-day gradient class from the initial greeting is preserved.

### UX9: "Resume Draft" Dropdown Item Hidden Until First Click
The D.10 IIFE's `open()` function hides the "Resume Draft" item if no draft exists (line 888). But the button is always visible in the dropdown, so users see "Resume Draft" in the menu, click it, and nothing happens (it's hidden after the click). This is a discoverability issue.

**Status:** ✅ Fixed — pre-computed at IIFE init: `menuEl.querySelector('#dashboard-btn-resume').hidden = !hasDraft()` runs immediately after `wireDropdown(initialBtn)`.

### UX10: New User Sub-Quote Hardcoded in i18n
The new-user sub-quote was set in JS (lines 1513-1520) rather than being the default `data-i18n` value in the template. This made the template harder to read and maintain.

**Status:** ✅ Fixed — template now carries the default text via `data-i18n`. JS setter only overrides when the i18n dict has a non-empty locale-specific value.

---

## 4. Info Density Problems

### D1: Hero Takes ~30% of Viewport Height
The hero card has `padding: 22px 24px` plus 5px top accent, plus meta chips row, plus actions row. On a 1080p screen, this pushes the widget grid below the fold, requiring scroll to see any content.

**Status:** ✅ Fixed (2026-07-24) — Reduced hero padding (14→10px outer, 22→16px card), h1 font (26→23px), sub (13→12px), emoji (36→32px), gap (20→14px), meta margin (12→8px), chip padding (5px/10.5px → 4px/10px). Combined ~25-30px vertical savings.

### D2: 3-Column Grid Cramps on Standard Laptops
The widget grid uses `grid-template-columns: repeat(3, 1fr)` with `gap: 12px`. On a 1440px-wide screen with the 56px rail, the canvas is ~1384px, giving each widget ~450px. This is workable but tight for widgets with 4-cell weather grids or stat rows.

**Status:** ✅ Fixed (2026-07-24) — Added intermediate `@media (max-width: 1340px)` breakpoint switching to 2 columns before the existing 1180px breakpoint. Smoother 3→2→1 transition.

### D3: Widget Chrome Overhead
Every widget has a `.widget` wrapper with `.w-h` header (emoji + title + meta + action buttons). For compact widgets like Conditions (which only shows 4 data cells), the header takes up ~40% of the widget height.

**Status:** ✅ Fixed (2026-07-24) — Reduced `.widget` padding (16px→14px), `.w-h` gap (8→6px), padding-bottom (10→8px), margin-bottom (12→10px). ~10-15% chrome height reduction.

### D4: Secondary Grid Opacity Reduces Readability
`#dw-secondary-grid` has `opacity: 0.72` (line 440). This makes "Everything else" widgets harder to read, especially for users with visual impairments. The hover-to-full-opacity (`:hover` → `opacity: 1`) helps, but the default state is suboptimal.

**Status:** ✅ Fixed (2026-07-24) — Bumped from 0.72 to 0.88 for better readability while maintaining visual hierarchy.

### D5: Chip Row Wraps on Narrow Screens
`flex-wrap: wrap` on `.dashboard-hero-meta` (line 155) means chips wrap to multiple rows on narrow screens, increasing hero height further.

**Status:** ✅ Fixed (2026-07-24) — Reduced chip padding (5px/10.5px → 4px/10px) and gap (5→4px). Combined with hero height reductions, chips are less likely to wrap.

### D6: Canvas Tools Row Consumes Horizontal Space
The "Dashboard" title + 4 filter pills + Customize button in the canvas head take up ~400px of horizontal space. On narrow screens, this row wraps or truncates.

**Status:** ✅ Fixed (2026-07-24) — Tightened canvas-head padding (12→8px), title font (12→10px), tools/filters/pills gaps (6→4px), pill padding (4px/9.5px→3px/9.5px), pill-customize margin (6→4px). Combined ~30-50px horizontal savings.

---

## 5. Widget System Analysis

### 5.1 Widget Registration
Widgets register via `WidgetRegistry.register(name, {mount, unmount, onStateChange})`. The registry also supports convention fallback: `window['mount' + name + 'Widget']`. 60+ widget files exist in `src/views/widgets/`, but not all are registered or wired to dashboard slots.

### 5.2 Widget Focus Map
The focus map is generated from `fixtures/plugin-surfaces.json5` → `WIDGET_FOCUS_MAP` by `scripts/build-plugin-catalog.mjs`. The map defines which widgets appear in Focus for each profile context (`first-time`, `returning`, `active`).

Current focus assignments from plugin-surfaces.json5:
- **first-time**: Conditions, Inspiration
- **returning**: Conditions, Inspiration, LastAdventure, Stats, Tips, History
- **active**: Conditions, Inspiration, LastAdventure, Stats, Tips, History, TripPrep, TripQuick, Skyline, UserLocation, Map, Pitch

Widgets with empty `focus: []` never appear in Focus: LunarPhase, GearChecklist, GearCloset, MissionTips, FavouritesRotor, DiscoveryRotor, Sponsor, Achievements.

### 5.3 Widget Lifecycle
1. `mountSlots(parentEl)` scans `[data-widget]` and calls `mount(slotEl, props)`
2. Widgets set `slotEl.innerHTML` to their template
3. `setWidgetState(slotEl, 'mini')` hides children except `.w-h` header
4. `unmountSlots(parentEl)` calls `unmount(slotEl)` then clears `innerHTML`

### 5.4 Plugin-Driven Visibility
Widgets whose plugin is disabled (`localStorage.plugin_<id> === 'false'`) get `innerHTML = ''` + `style.display = 'none'`. Pro-tier widgets are hidden for non-pro users via `globalGetUserTier()`.

---

## 6. Use Cases & Test Scenarios

### 6.1 First-Time User (0 trips, no active draft)
**Flow:**
1. User signs in for the first time
2. Dashboard mounts with `at-dashboard-welcome` profile
3. Hero shows "GOOD MORNING, SCOUT" + new-user chip + "Plan Your First Trip" CTA
4. Focus grid: Conditions + Inspiration (span 2)
5. Everything else: empty (section hidden)

**Test scenarios:**
- [ ] Hero greeting matches time-of-day gradient class
- [ ] "Plan Your First Trip" CTA is visible, "Plan New Trip" and "Resume Trip" are hidden
- [ ] New-user chip visible, last-trip chip hidden, completed chip hidden
- [ ] Focus grid contains exactly Conditions + Inspiration
- [ ] Everything else section is hidden (`dw-section-empty`)
- [ ] Conditions widget shows empty state (no home location)
- [ ] Inspiration widget shows curated fallback (no favourites yet)
- [ ] Clicking "Plan Your First Trip" switches to Trip Designer

### 6.2 Returning User (>0 trips, no active draft)
**Flow:**
1. User has logged trips in `trip_dialed_pastLogs_cache`
2. Dashboard mounts with `at-dashboard-returning` profile
3. Hero shows time-of-day greeting + stats (trips count, total km)
4. Last-trip chip populated with most recent trip name
5. Completed chip shows "N trips logged"
6. Focus grid: Conditions + Inspiration + LastAdventure + LifetimeStats + Tips + TripHistory
7. Everything else: all remaining widgets

**Test scenarios:**
- [ ] Hero greeting shows correct time-of-day gradient
- [ ] Last-trip chip populated from `trip_dialed_pastLogs_cache`
- [ ] Completed chip shows correct trip count
- [ ] Focus grid contains 6 widgets
- [ ] LastAdventure widget shows most recent trip summary
- [ ] LifetimeStats widget shows correct totals from UserStatsRepository
- [ ] Tips widget shows onboarding tips
- [ ] TripHistory widget shows timeline of completed trips
- [ ] Clicking "Plan New Trip" switches to Trip Designer

### 6.3 Active Trip User (draft exists)
**Flow:**
1. User has `td_shell_designer_draft` in localStorage
2. Dashboard mounts with `at-dashboard-active` profile
3. Hero shows "DAY X OF Y · DESTINATION" + active-trip chips
4. "Resume Trip" + warning-styled "Plan New Trip" CTAs visible
5. Focus grid: 12 widgets including TripPrep + TripQuick + Skyline + UserLocation + Map + Pitch
6. Everything else: GearChecklist, GearCloset, MissionTips, FavouritesRotor, DiscoveryRotor, Sponsor, Achievements, LunarPhase

**Test scenarios:**
- [ ] Hero greeting shows "DAY X OF Y · DESTINATION" format
- [ ] Active-trip chips visible (duration, gear)
- [ ] Distance chip, new-user chip, starter chip hidden
- [ ] "Resume Trip" CTA visible, "Plan New Trip" has warn class + warning icon
- [ ] Focus grid contains 12 widgets
- [ ] TripPrep widget shows trip progress/status
- [ ] TripQuick widget shows quick-action tiles
- [ ] Clicking "Resume Trip" switches to deployed mode
- [ ] Clicking warning "Plan New Trip" shows confirmation dialog

### 6.4 Widget Interaction
**Test scenarios:**
- [ ] Clicking widget card (not interactive elements) opens Full panel in right inspector
- [ ] Clicking widget action menu (⋯) shows Hide/Collapse/Settings options
- [ ] Collapsing widget shows mini state with preview content
- [ ] Expanding widget restores full content
- [ ] Hiding widget via action menu persists across re-mounts
- [ ] Widget click opens correct dedicated inspector panel (Weather → weather panel, GearCloset → gear-closet panel)
- [ ] Widget with Full variant (Achievements → AchievementsFull) opens as temporary inspector panel

### 6.5 Filtering
**Test scenarios:**
- [ ] "All" pill shows all visible widgets in both grids
- [ ] "Conditions" pill shows only widgets with `data-widget-cat` containing "cond"
- [ ] "Gear" pill shows only widgets with `data-widget-cat` containing "gear"
- [ ] "Activity" pill shows only widgets with `data-widget-cat` containing "activity"
- [ ] Hidden widgets (user override or plugin-disabled) stay hidden regardless of filter
- [ ] Filter pill active state updates correctly
- [ ] Category count badges update when filter changes

### 6.6 Section Collapse
**Test scenarios:**
- [ ] Clicking section header toggles collapsed class
- [ ] Collapsed section hides widget grid
- [ ] Chevron rotates -90deg when collapsed
- [ ] Collapse state persists across re-mounts (localStorage)
- [ ] Both Focus and Everything else sections can be independently collapsed
- [ ] Count badges update when section is expanded/collapsed

### 6.7 Plugin Toggle
**Test scenarios:**
- [ ] Disabling weather plugin hides Conditions widget completely (innerHTML cleared)
- [ ] Re-enabling plugin shows widget again on next mount
- [ ] Pro-tier widgets hidden for non-pro users
- [ ] Plugin-disabled widgets don't appear in filter counts
- [ ] Disabled plugin widgets don't appear in "Everything else"

### 6.8 i18n Switching
**Test scenarios:**
- [ ] Switching locale to 'es' updates hero greeting
- [ ] Switching locale to 'es' updates all widget titles and content
- [ ] Switching locale to 'es' updates canvas tools (filter pills)
- [ ] Switching locale to 'es' updates action menu items
- [ ] i18n regex handles nested elements correctly

### 6.9 Time-of-Day Transitions
**Test scenarios:**
- [ ] 05:00-11:59 → morning gradient + ☀️ emoji
- [ ] 12:00-17:59 → afternoon gradient + 🌤️ emoji
- [ ] 18:00-04:59 → evening gradient + 🌙 emoji
- [ ] Hero emoji updates based on weather condition (when weather data available)
- [ ] `resolveTimeOfDay` handles edge cases (hour=0, hour=23)

### 6.10 Resume Draft Flow
**Test scenarios:**
- [ ] "Resume Draft" menu item hidden when no draft exists
- [ ] "Resume Draft" menu item visible when draft exists
- [ ] Clicking "Resume Draft" populates Trip Designer form with draft data
- [ ] Clicking "Resume Draft" switches to designing mode
- [ ] Toast notification confirms resume action
- [ ] Draft with only destination (no origin/activity) is handled gracefully

---

## 7. Comparison with Mockup

### 7.1 Implemented
- Hero card with time-of-day gradient + meta chips + CTAs ✓
- 3-column widget grid with Focus/Everything else sections ✓
- Conditions widget (temp, wind, rain, UV, sunset) ✓
- LastAdventure widget (image placeholder + trip summary) ✓
- Inspiration widget (gradient hero card, span 2) ✓
- LifetimeStats widget (4 stat rows) ✓
- TripHistory widget (timeline) ✓
- Tips widget (onboarding cards) ✓
- Sponsor widget ✓
- Widget action menu (⋯) with Hide/Collapse/Settings ✓
- Canvas tools (filter pills + Customize button) ✓
- Section collapse with persistence ✓
- Profile-based widget arrangement ✓

### 7.2 Missing from Mockup
- **Quick Actions widget**: Mockup shows 3 action tiles (Plan, Navigate, Log) but not implemented in current widget grid
- **Recent Activity widget**: Mockup shows activity feed but implementation uses TripHistory instead
- **Widget drag-and-drop reordering**: Mockup implies customizable layout but current implementation only supports hide/show + section assignment
- **Inline widget editing**: Mockup suggests some widgets are editable inline (e.g., stats targets)

### 7.3 Divergences
- Mockup shows hero CTAs in a different arrangement (dropdown for secondary actions vs inline)
- Mockup doesn't show the "Everything else" secondary section concept
- Mockup has a more compact hero design; current implementation hero is taller

---

## 8. Recommendations

### R1: Remove Duplicate `mountProfile` Call
Remove lines 1805-1811 from `globalMountDashboardView()` — `globalArrangeDashboardWidgets()` already handles profile mounting.

### R2: Fix Section Counts to Exclude Collapsed Widgets
Update `_slotHasVisibleWidget()` or the count logic to exclude widgets in `data-widget-state="mini"`.

### R3: Add `aria-live` for Hero State Changes
Wrap the hero greeting/chips/CTAs in an `aria-live="polite"` region so screen readers announce state transitions.

### R4: Preserve Scroll Position on Refresh
In `globalRefreshDashboardView()`, capture `window.scrollY` before re-mount and restore after.

### R5: Add Draft Staleness Check
In `globalGetDesignerDraft()`, reject drafts older than 30 days (or make the threshold configurable).

### R6: Fix Resume CTA Variable Name
Use `resumeCta2` consistently in the click handler (line 1677) or remove the redundant `resumeCta2` variable.

### R7: Remove Dead Code in Sunrise Calculation
Fix line 209 in `buildActiveTripHero` — the ternary has identical branches.

### R8: Add Empty State for Fully-Depleted Dashboard
When no widgets are visible, show a message directing users to Preferences to enable widgets.

### R9: Consolidate Customize Button Wiring
Remove the duplicate wiring in `globalMountDashboardView()` — the one in `globalUpdateCanvasTools()` is sufficient.

### R10: Make Filter Pills Update Counts
After filtering, recalculate section counts to reflect visible (not hidden) widgets.

### R11: Add Debounce to `globalRefreshDashboardView`
Prevent multiple rapid refreshes from causing repeated full re-mounts.

**Status:** ✅ Fixed (2026-07-24) — Added 300ms debounce via module-level `_dashboardRefreshTimer`. Rapid successive calls coalesce into a single re-mount. Original body is now `_globalRefreshDashboardViewImmediate`, also exported on window for testability.

### R12: Attach Widget Action Menu Only to Visible Widgets
In the `widgetActionMenu.attach` loop, skip widgets that are hidden (plugin-disabled or user-hidden).

---

## 9. Test Coverage Gaps

### Current Coverage
- Mount/unmount cycle
- Time-of-day gradient resolution
- Locale folding (en/es)
- Source check (no ESM imports/exports)
- i18n key count verification

### Missing Coverage
- Profile switching (welcome → returning → active)
- Active-trip hero text generation
- Hero CTA visibility logic (all 3 states)
- Widget arrangement (Focus ↔ Everything else)
- Section collapse persistence
- Filter pill functionality
- Widget action menu wiring
- Plugin-driven widget hiding
- User visibility override persistence
- Resume Draft flow (form population + mode switch)
- Plan New Trip confirmation dialog
- `globalRefreshDashboardView` behavior
- `globalClearShellHeader` behavior
- `globalUpdateCanvasTools` dynamic pill generation
- `_slotHasVisibleWidget` edge cases (mini state, hidden widgets)
- `determineDashboardProfile` edge cases (stale draft, malformed draft)

---

## 10. Key Files

| File | Lines | Role |
|---|---|---|
| `src/views/DashboardView.mjs` | 2100 | Main orchestrator: mount, unmount, hero, widgets, CTAs |
| `src/views/DashboardView.html` | 2040 | Scoped CSS + i18n dictionary |
| `src/views/widgets/WidgetRegistry.mjs` | 635 | Widget slot dispatcher + profile system |
| `src/views/widgets/WidgetCatalogue.mjs` | 440 | Widget metadata registration |
| `fixtures/plugin-surfaces.json5` | 841 | Widget focus map source of truth |
| `src/views/widgets/ConditionsWidget.mjs` | 430 | Weather widget implementation |
| `src/views/widgets/InspirationWidget.mjs` | 459 | Featured gradient card widget |
| `src/views/DashboardView.tests.js` | 1519 | Unit tests (mount, locale, time-of-day) |

---

## 11. Shell-Chrome CI Audit (Phase 106 PR-N)

The original `scripts/audit-dashboard-ux.mjs` guarded the legacy dashboard
(`_legacy/new_onboarding/Onboarding_Home.html`). After the Phase 105 shell
decommission, the legacy checks scanned frozen code with zero signal. On
2026-07-24, the script was completely rewritten to guard the ACTIVE workspace
shell (`src/shell/chrome/`).

### 11.1 New Checks

| Check | Description | Scans |
|---|---|---|
| **CHECK 1 — A11y** | No orphan `outline: none` without a corresponding `:focus-visible` rule for the same base selector | All 4 shell chrome files |
| **CHECK 2 — Touch** | `.rail-tab` maintains `min-width: 44px` + `min-height: 44px` (WCAG 2.5.5) | Rail.html only |
| **CHECK 3 — Palette** | No legacy flat-UI hex colors (`#3498db`, `#e74c3c`, `#5dade2`, `#00f2fe`, `#f39c12`) in shell chrome. Whitelists: `#2ecc71`/`#9b59b6` in `var()` fallbacks, `#f1c40f`/`#e67e22` in Pro badge gradient, `#9b59b6`/`#6c5ce7` in Dev badge gradient | All 4 shell chrome files |

### 11.2 Key Files

| File | Role |
|---|---|
| `scripts/audit-dashboard-ux.mjs` | Rewritten: 3 new detector functions, runs on `npm run check:all` |
| `scripts/audit-dashboard-ux.tests.js` | 15 unit tests for the new checks |

### 11.3 Remaining Open

The following issues from the original audit remain open (lower priority):

**Info density:**
- D1: Hero takes ~30% of viewport height
- D2: 3-column grid cramps on standard laptops
- D3: Widget chrome overhead (~40% of widget height for compact widgets)
- D5: Chip row wraps on narrow screens
- D6: Canvas tools row consumes horizontal space
