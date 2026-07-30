# Lunar Forecast Panel — UI/UX Review & Gap Analysis

**Date:** 2026-07-30  
**Scope:** `src/panels/LunarForecastPanel.mjs`, `src/panels/LunarForecastPanel.css`, `src/components/LunarForecastPanel.html`, `src/panels/SkytimePanel.mjs`, `src/panels/CelestialOutlookPanel.mjs`  
**Mockup reference:** `proposal/dashboard_mockup.html#sheet-lunar`, `proposal/checklists/panels.md#panel-9`

---

## 1. Executive Summary

The lunar forecast feature exists as **three overlapping implementations**:

| Implementation | File | Scope | Data source |
|---|---|---|---|
| Inspector-slot panel | `LunarForecastPanel.mjs` (688 lines) | 28-day condensed + full | Pure client-side synodic math (hardcoded 2024 reference new moon) |
| Inline briefing card | `LunarForecastPanel.html` (544 lines) | 28–60-day scrollable track | Server RPC `getLunarForecastData` (60-day forecast) |
| Unified skytime panel | `SkytimePanel.mjs` (555 lines) | Solar + lunar trajectory | `AstroEventsService` / `td_astro_events` localStorage |

This fragmentation causes inconsistent UX, duplicated effort, and divergent feature sets. The inspector panel is the "primary" surface (registered in the right inspector slot), yet it lacks data the inline version already has.

---

## 2. Critical Issues

### 2.1 Three Implementations, One Feature

**Problem:** `LunarForecastPanel.mjs`, `LunarForecastPanel.html`, and the lunar portions of `SkytimePanel.mjs` + `CelestialOutlookPanel.mjs` all compute/display moon phases independently.

**Impact:**
- Phase names, emoji mappings, and illumination math are duplicated across 4 files (`_lunarPhaseName` in MJS, `_phaseDetails` in HTML, `calculateMoonPhase` in `EnvironmentUtils.mjs`).
- The inspector panel shows 28 days; the inline panel shows up to 60; the skytime panel shows 1 day. Users get different data depending on where they look.
- Bug fixes must be applied 3–4 times.

**Recommendation:** Consolidate lunar math into a single shared utility (e.g. `src/utils/LunarUtils.mjs`) and have all panels consume it. The inspector panel should be the canonical surface; retire the inline briefing card or gate it behind a feature flag.

### 2.2 28-Day Ceiling vs. 60-Day Mockup

**Problem:** The inspector panel hardcodes a 28-day window (`_lunarNextNewMoons(2)`, `illumStrip(28)`). The mockup explicitly says **"60-Day Lunar Forecast"** with Prev 60 / Next 60 navigation.

**Impact:** Users cannot see the full lunar cycle or plan trips more than 28 days out using the primary panel.

**Recommendation:** Either:
- Extend the inspector panel to 60 days with prev/next pagination (matching the mockup), or
- Document the 28-day limit as a conscious scope decision and remove the "Full 28-Day Forecast" button's misleading implication.

### 2.3 No Real Location Awareness

**Problem:** The inspector panel uses a **pure client-side synodic model** with a hardcoded reference new moon (`2024-01-11T11:57Z`). It ignores the user's actual location. Moonrise/moonset times are absent from the inspector panel entirely.

**Impact:** Moon phase timing (especially moonrise/moonset) varies by latitude/longitude and timezone. A "night hike" recommendation at the equator differs materially from one at 60°N. The inline panel and SkytimePanel already fetch server-computed times with location context — the inspector panel throws this away.

**Recommendation:** The inspector panel should read `window.lastApiResult.weather.lunar` (same as the inline panel's eager-paint path) or call `window.cachedRpc('getLunarForecastData', ...)` for location-aware data. Moonrise/moonset must appear in the hero card and detail subpanel.

### 2.4 Massive Inline `<style>` Blocks in JS Strings

**Problem:** `_lunarForecastPanelBuildBodyHtml` (MJS line 131) and `_openLunarNightDetail` (MJS line 371) concatenate ~100 lines of CSS as JS strings. This violates AGENTS.md §CSS Extraction.

**Impact:** No syntax highlighting, no CSS linting, escape-character bugs possible, and FOUC risk.

**Recommendation:** Move all CSS to `LunarForecastPanel.css` (already partially extracted). The hero + detail subpanel styles should be class-based rules in the CSS file, not JS string concatenation.

### 2.5 Purple vs. Cyan Theme Inconsistency

**Problem:** Two different color identities for the same feature:
- **Inline briefing card** (`LunarForecastPanel.html`): purple theme (`#a29bfe`, `rgba(162,155,254,...)`)
- **Inspector panel** (`LunarForecastPanel.mjs`): cyan theme (`#06b6d4`, `rgba(6,182,212,...)`)

**Impact:** When a user opens the same lunar data in two places, it looks like two different features.

**Recommendation:** Standardize on the app's canonical accent (`--accent` = cyan) across all lunar surfaces. The purple theme in the inline card is a legacy artifact from the pre-token era and should be migrated.

---

## 3. UI / UX Deficiencies

### 3.1 Missing Moonrise / Moonset in Primary Panel

The mockup's hero card shows **"Moonrise 22:48 · Moonset 09:12 · Peak at 03:24 local"**. The inspector panel's hero card shows only phase name, illumination, and next full moon date. Moonrise/moonset is completely absent from the primary panel.

**Recommendation:** Add moonrise/moonset to the inspector hero card (and detail subpanel) using data from the server RPC or `AstroEventsService`.

### 3.2 No Stargazing Quality Bars

The inline panel has a stargazing quality bar (`_stargazingQuality`) with labels (Excellent/Good/Fair/Poor) and a color-coded fill. The inspector panel replaces this with a one-word hint ("Dark skies — ideal for stargazing & astrophotography"). This loses the graduated quality signal that the mockup's "Stars: ★★★★☆" implies.

**Recommendation:** Add a stargazing quality bar or star-rating to the inspector panel's hero card and grid cells.

### 3.3 No Peak Viewing Time

The inline panel calculates and displays a **"BEST: 03:24"** peak transit time per day. The inspector panel has no equivalent. For night-sky observers, knowing when the moon is highest (and thus brightest or most washed-out) is critical.

**Recommendation:** Calculate and display transit/culmination time in both the grid cells (tooltip) and the detail subpanel.

### 3.4 Search is Naive Text Matching

The inspector panel's search (MJS line 539) does `textContent.toLowerCase().indexOf(q)`. This means:
- Searching "Aug 3" won't match "Aug 3" in a table cell if the cell contains extra whitespace or HTML entities.
- Searching "Full Moon" works, but "full" or "FM" does not.
- No date-format normalization (e.g. "8/3", "Aug 3", "2026-08-03" are all different strings).

**Recommendation:** Parse search queries for date patterns and phase-name synonyms. Index searchable tokens at build time rather than relying on `textContent`.

### 3.5 Filter Chips Are Too Coarse

The inspector panel offers only 3 filter chips: All / Dark-Sky Windows / Full Moons. The mockup implies richer filtering. Missing:
- Quarter moons (First / Last)
- Waxing vs. Waning
- Crescent vs. Gibbous
- Date range presets (This week / This month)

**Recommendation:** Expand to at least 7 chips matching the 8 phase names, or use a multi-select dropdown to avoid toolbar crowding.

### 3.6 Table Sorting Sorts Dates as Text

`_sortLunarTable` (MJS line 639) compares `a.cells[1].textContent.trim()` lexicographically. "Dec 1" sorts before "Jan 1" because 'D' < 'J'. This produces incorrect ordering for dates spanning month boundaries.

**Recommendation:** Parse date strings to epoch values before sorting. Use a hidden data attribute (`data-epoch-ms`) on `<td>` for reliable numeric sorting.

### 3.7 Detail Subpanel Lacks Real Data

Clicking a night cell opens a detail subpanel (MJS line 355) with generic text:
- "Visibility & Trail Lighting: Bright lunar illumination. Minimal headlamp required..."
- "Astrophotography Rating: Excellent (Bortle 1–4 dark sky suitability)"

These are **hardcoded conditional strings** based on illumination threshold. There are no actual moonrise/moonset times, no transit time, no azimuth, and no Bortle-scale lookup.

**Recommendation:** Populate the detail subpanel with real computed values (rise/set, transit, azimuth) and tie stargazing quality to actual Bortle-class data if available.

### 3.8 No Empty / Error States

Both implementations show a loading spinner ("SYNCHRONIZING LUNAR CYCLES…") but have no defined empty state (e.g., "No lunar data available for this location") or retry UI. The inline panel shows raw RPC error text inline.

**Recommendation:** Define empty and error states using `ulAsyncState()` per AGENTS.md §7.1.

---

## 4. Accessibility Gaps

| Issue | Location | Severity |
|---|---|---|
| Grid cells are `<div>` with click handlers — not keyboard-focusable | `LunarForecastPanel.mjs` grid | High |
| No `role="grid"` / `role="gridcell"` / `aria-colindex` | Grid + table | High |
| Table headers lack `aria-sort` | `lunar-sort-th` | Medium |
| Detail subpanel has no `role="dialog"` / `aria-modal` | `_openLunarNightDetail` | Medium |
| "Plan Trip" buttons have no `aria-label` beyond visible text | Dark-sky cards | Low |
| Illumination ring SVG lacks `role="img"` + `<title>` | Hero card | Medium |
| Overflow menu popover lacks `role="menu"` / `aria-expanded` | `lunar-overflow-popover` | Medium |
| Inline SVGs in briefing card lack accessible names | `LunarForecastPanel.html` | Medium |
| Color-only phase distinction (new = dark bg, full = light bg) with no additional ARIA hint | Grid cells | Medium |

---

## 5. Feature Gaps (vs. Mockup + User Expectations)

### 5.1 No 60-Day Pagination

The mockup shows **Prev 60 / Next 60** navigation. The inspector panel shows a static 28-day window. The inline panel has a "Load More Cycles" button that adds 14 days at a time (not 60).

**Recommendation:** Implement 60-day pagination in the inspector panel, matching the mockup's header.

### 5.2 No Calendar Export for Individual Nights

The inspector panel has `_exportLunarICS` but it only exports **dark-sky windows** (new moons) as ICS. It cannot export a specific night's phase as a calendar event. The inline panel's `_addLunarToCalendar` does support per-day export via `globalExecuteCalendarAdd`.

**Recommendation:** Expose per-night calendar export in the inspector detail subpanel.

### 5.3 No Lunar / Tide Correlation

For coastal and sea-kayaking trips, lunar phase correlates with tidal range (spring vs. neap tides). The app has trip planning but no tide awareness. The lunar panel is a natural place to surface this.

**Recommendation:** When the active trip has a coastal route or the selected location is near a coastline, add a tidal-range indicator tied to lunar phase (spring tide ≈ new/full moon).

### 5.4 No Notification / Reminder System

Users cannot set a reminder for "next new moon" or "next full moon". The calendar export is manual only.

**Recommendation:** Add a "Remind me" action on dark-sky cards and major phase events that creates a system notification or calendar event.

### 5.5 No Trip-Specific Lunar Context

The inspector panel shows global lunar data. If the user is viewing an **active trip** or **trip draft**, the panel should highlight lunar conditions on the specific trip dates (e.g., "Your trip starts 2 days before new moon — excellent stargazing").

**Recommendation:** Accept trip date range as a prop and render a trip-dates overlay on the grid.

### 5.6 No Moon Altitude / Azimuth

The app targets outdoor adventurers. Knowing the moon's altitude and azimuth helps with:
- Navigation (moon as a compass bearing)
- Photography (moon position relative to landmarks)
- Night-sky framing (moon proximity to Milky Way core)

The skytime panel shows an arc chart but not numeric altitude/azimuth.

**Recommendation:** Add altitude + azimuth readouts to the detail subpanel. For advanced users, show a mini polar plot.

### 5.7 No Illumination Timeline Graph

The grid shows per-day illumination as a bottom-bar height, but there is no continuous curve. The mockup's `lunar-strip` is discrete cells, not a graph, but users often want to see the illumination curve to identify exact peak dates.

**Recommendation:** Add an optional SVG illumination curve above the grid (toggleable via view options).

---

## 6. Feature Deep-Dive — What Exists vs. What's Missing

### 6.1 Existing Feature Inventory

| Feature | Inspector Panel | Inline Briefing Card | Skytime Panel | Notes |
|---|---|---|---|---|
| Current phase emoji | ✅ | ✅ | ✅ | All three show a glyph |
| Illumination % | ✅ | ✅ | ✅ | |
| Phase name | ✅ | ✅ | ✅ | |
| Next full moon date | ✅ | ❌ | ❌ | Inspector only |
| 28-day grid | ✅ | ❌ | ❌ | Inspector only |
| 60-day scrollable track | ❌ | ✅ | ❌ | Inline only |
| Moonrise / moonset | ❌ | ✅ | ✅ | Missing from inspector |
| Peak transit time | ❌ | ✅ | ❌ | Inline only ("BEST: 03:24") |
| Stargazing quality bar | ❌ | ✅ | ❌ | Inline only (Excellent/Good/Fair/Poor) |
| Dark-sky window cards | ✅ | ✅ | ❌ | |
| "Plan Trip" CTA | ✅ | ❌ | ❌ | Inspector only |
| Calendar export (ICS) | ✅ (dark-sky only) | ✅ (per-day) | ❌ | Inconsistent scope |
| Table view | ✅ | ❌ | ❌ | Inspector only |
| Sortable columns | ✅ | ❌ | ❌ | Inspector only (buggy date sort) |
| Search/filter | ✅ | ❌ | ❌ | Inspector only (naive) |
| Detail subpanel | ✅ | ❌ | ❌ | Inspector only (generic text) |
| Drag-to-scroll | ❌ | ✅ | ❌ | Inline only |
| Load-more pagination | ❌ | ✅ (+14 days) | ❌ | Neither matches mockup's +60 |
| View toggle (grid/table) | ✅ | ❌ | ❌ | Inspector only |
| Overflow menu | ✅ | ❌ | ❌ | Inspector only |
| Animated glyph | ✅ | ❌ | ✅ | |
| Location-aware data | ❌ | ✅ | ✅ | Inspector uses hardcoded 2024 reference |
| Server RPC fallback | ❌ | ✅ | ❌ | Inspector is pure client-side |
| Eager paint from cache | ❌ | ✅ | ❌ | Inline reads `window.lastApiResult` |
| Wikipedia link | ❌ | ✅ | ❌ | Inline card only |

### 6.2 Missing Feature Details

#### A. No Moonrise / Moonset in Inspector

The mockup hero card shows: **"Moonrise 22:48 · Moonset 09:12 · Peak at 03:24 local"**  
The inspector hero card shows: phase name, illumination %, "Next full moon · Aug 19"  
The inline card shows: moonrise + moonset per day in the scrollable track.

**Why this matters:** Moonrise/moonset times shift by ~50 minutes later each day and vary by latitude. A user in Patagonia (55°S) sees very different rise/set times than one in the Alps (46°N). The inspector panel's "Good for night hiking" hint is meaningless without knowing when the moon actually rises.

**What's needed:**
- Read `window.lastApiResult.weather.lunar[].moonrise` / `moonset` (same source as the inline panel).
- Fall back to `AstroEventsService.getSunTimes()` if available.
- Display in hero card meta line and detail subpanel.

#### B. No Peak Transit / Culmination Time

The inline panel computes `transitHour = (12 + (phase * 24)) % 24` and shows **"👁️ BEST: 03:24"** — the time when the moon is highest in the sky. This is critical for:
- **Night photography:** Moon is brightest near transit.
- **Stargazing:** Moon is most washed-out near transit; best viewing is when it's below the horizon.
- **Navigation:** Moon bearing is most stable near transit.

The inspector panel has no equivalent.

#### C. No Stargazing Quality Gradient

The inline panel's `_stargazingQuality` returns a score (0–100), a label (Excellent/Good/Fair/Poor), and a color. The inspector panel reduces this to a binary: `illum <= 20` → "Dark skies", `illum >= 60` → "Bright moonlight", else "Partial".

**Why this matters:** At 25% illumination, stargazing is "Fair" — not "Partial moonlight". At 45%, it's borderline. The binary system gives users no sense of gradient. A quality bar (like the inline panel's) with 5 discrete levels would be more actionable.

#### D. No Location Context in Inspector

The inspector panel's comment says "pure client-side synodic model (no server round-trip)" — this is presented as a feature but it's a limitation. The inline panel fetches 60 days of server-computed data that includes:
- Actual moonrise/moonset for the user's coordinates
- Location name in the header
- Weather-aware lunar visibility (cloud cover overlay in some modes)

The inspector panel ignores all of this.

#### E. No Per-Night Calendar Export in Inspector

`_exportLunarICS` in the inspector panel only exports dark-sky windows (new moons) as a bulk `.ics` file. The inline panel's `_addLunarToCalendar` supports per-day export via `globalExecuteCalendarAdd(null, 'Moon Phase: ...', date, metadata)`.

A user seeing a beautiful full moon on Aug 20 should be able to click that night and add "Full Moon — Aug 20" to their calendar as a reminder to go outside. The inspector panel cannot do this today.

#### F. No Trip Date Highlighting

If a user is planning a trip from Aug 15–22, the inspector panel shows the full 28-day grid with no indication of which nights fall within their trip. The inline panel has no trip awareness either.

A trip-dates overlay (a colored band or highlight across the relevant grid cells) would let users instantly see "Your trip: 4 dark nights, 1 full moon night."

#### G. No Lunar Phase Names in Grid Tooltips

The inspector grid cells have `title` attributes with date + phase name + illumination, but the visible cell only shows the emoji and day number. On mobile (no hover), the tooltip is inaccessible. The inline panel solves this by showing phase name, illumination %, moonrise/moonset, and stargazing quality directly on each card.

---

## 7. Making It More Interactive

### 7.1 Current Interactive Elements

| Element | Interaction | Depth |
|---|---|---|
| Grid cells | Click → detail subpanel | Surface-level (detail is generic) |
| Table rows | Click → detail subpanel | Same |
| Dark-sky cards | Click → "Plan Trip" (switches to trip designer) | One-way, no feedback |
| Calendar button (hero) | Click → exports dark-sky ICS | Bulk only |
| Overflow menu | Click → view toggle (grid/table) | Basic |
| Search input | Live text filter | Naive |
| Filter chips | Click → show/hide by phase | 3 options only |
| Sortable headers | Click → sort table | Buggy dates |

### 7.2 Proposed Interactive Enhancements

#### A. Interactive Moon Phase Explorer

**Concept:** Clicking any grid cell opens the detail subpanel, but the subpanel itself becomes interactive:

- **Altitude/azimuth mini-chart:** A small SVG polar plot showing where the moon will be in the sky at moonrise, transit, and moonset. Users can see "the moon will be in the southeast at 10 PM."
- **Hourly slider:** A scrubber that shows moon position + illumination at any hour of the selected night. Drag from 6 PM to 6 AM and watch the moon arc across the sky.
- **"Add to trip" button:** If a trip is active, one-click adds a "Lunar observation" waypoint at the selected date/time.

#### B. Illumination Curve Toggle

Add a toggle in the overflow menu: **"Show curve"** / "Show cells"**. The curve renders an SVG path of illumination % across the visible date range, with new/full moons marked. This lets users identify exact peak dates without counting cells.

```css
.lunar-illumination-curve {
  width: 100%;
  height: 60px;
  margin-bottom: 16px;
}
```

The curve SVG would be generated from the same `_lunarFrac` / `_lunarIllum` functions, sampled at daily intervals.

#### C. Phase-Transition Alerts

Add a **"Notify me"** button on major phase events (new moon, full moon, quarters). When clicked:
1. Creates a calendar event via `_exportLunarICS` (per-day, not bulk).
2. Shows a toast: "📅 Reminder set for Full Moon — Aug 20".
3. Optionally registers a `setTimeout`-based in-app notification that fires at the event time (if the app is open).

#### D. Drag-to-Select Date Range

In the grid view, let users click-and-drag across multiple cells to select a date range. The selection highlights and a floating tooltip shows:
- "Aug 15–22: 3 dark nights, 1 full moon, avg illumination 42%"
- A **"Plan Trip →"** button appears below the selection.

This is more fluid than clicking individual cells for trip planning.

#### E. Compare Mode

Add a **"Compare"** toggle that shows two columns: "Tonight" vs. "Next New Moon" (or any two selectable dates). This helps users understand the illumination difference between, say, a full moon night and a dark-sky window.

#### F. Real-Time Phase Clock

In the condensed view's hero card, replace the static glyph with a **real-time animated phase** that updates every minute. The glyph smoothly transitions between emoji states (using opacity crossfade) as the moon moves through its phase. This makes the panel feel alive.

#### G. Location-Aware Recommendations

When the inspector panel reads `window.lastApiResult`, it can also read the trip's waypoints or the user's home location. Add contextual hints:
- "Your home location: moonrise at 22:48 tonight"
- "Trip starts in 3 days — 2 dark nights, then full moon on day 3"
- "Coastal route detected: spring tide on Aug 20 (full moon)"

---

## 8. External Resource Links

### 8.1 Current State

The inline briefing card (`LunarForecastPanel.html:460`) has a single Wikipedia link:
```html
<a href="https://en.wikipedia.org/wiki/Lunar_phase" target="_blank" rel="noopener" ...>
  <svg>🌐</svg>
</a>
```

The inspector panel has **zero** external links. Users who want to learn more about a specific phase have no path.

### 8.2 Proposed External Links

Add an **"Learn more"** expandable section in the detail subpanel (and optionally in the hero card overflow menu) with curated, authoritative links:

#### Per-Phase Links

| Phase | Wikipedia | NASA / USNO | Interactive Tool |
|---|---|---|---|
| New Moon | [Lunar phase#New moon](https://en.wikipedia.org/wiki/Lunar_phase#New_moon) | [USNO Moon Phase](https://aa.usno.navy.mil/moon) | [Moon Phase Calculator](https://www.timeanddate.com/moon/phases/) |
| Full Moon | [Lunar phase#Full moon](https://en.wikipedia.org/wiki/Lunar_phase#Full_moon) | [Moon Facts](https://moon.nasa.gov/) | [Full Moon Calendar](https://www.timeanddate.com/moon/full/) |
| First Quarter | [Lunar phase#First quarter](https://en.wikipedia.org/wiki/Lunar_phase#First_quarter) | — | — |
| Last Quarter | [Lunar phase#Last quarter](https://en.wikipedia.org/wiki/Lunar_phase#Last_quarter) | — | — |

#### General Resources (in hero card overflow menu)

| Label | URL | Purpose |
|---|---|---|
| "Moon Wikipedia" | `https://en.wikipedia.org/wiki/Moon` | General lunar science |
| "NASA Moon" | `https://moon.nasa.gov/` | Official NASA resource |
| "USNO Data" | `https://aa.usno.navy.mil/moon` | Precise US Naval Observatory tables |
| "Time & Date" | `https://www.timeanddate.com/moon/phases/` | Interactive phase calendar |
| "Heavens-Above" | `https://www.heavens-above.com/moon.aspx` | Altitude/azimuth tracker |
| "Photopills" | `https://www.photopills.com/calculators/moon-phase` | Photography planning |

#### Implementation Pattern

Add a `LUNAR_RESOURCES` map in `LunarForecastPanel.mjs`:

```js
var LUNAR_RESOURCES = [
  { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Lunar_phase', icon: '📖' },
  { label: 'NASA Moon', url: 'https://moon.nasa.gov/', icon: '🚀' },
  { label: 'USNO Tables', url: 'https://aa.usno.navy.mil/moon', icon: '⚓' },
  { label: 'Time & Date', url: 'https://www.timeanddate.com/moon/phases/', icon: '📅' }
];
```

Render as a collapsible **"📚 Resources"** section in the detail subpanel:

```html
<div class="lunar-resources">
  <div class="lunar-resources-toggle" onclick="this.nextElementSibling.hidden = !this.nextElementSibling.hidden">
    📚 Learn more about lunar phases
  </div>
  <div class="lunar-resources-list" hidden>
    <a href="..." target="_blank" rel="noopener">📖 Wikipedia</a>
    ...
  </div>
</div>
```

This keeps the panel clean by default but gives curious users a clear path to authoritative sources.

---

## 9. Additional UX Details

### 9.1 Micro-Interactions

| Current | Proposed |
|---|---|
| Grid cells hover: `translateY(-3px) scale(1.05)` | Add a subtle glow ring matching the phase color |
| Dark-sky cards hover: lift + shadow | Add a "selected" state when clicked (brief pulse) |
| Calendar button click → silent ICS download | Show toast: "📅 Dark-sky windows exported to calendar" |
| "Plan Trip" click → instant mode switch | Show a brief loading state ("Setting up dark-sky trip…") then transition |

### 9.2 Information Density

The inspector panel currently shows ~10 grid cells in the condensed view and 28 in the full view. On a 375px-wide mobile screen, the grid collapses to 4–5 columns, making cells tiny and text unreadable.

**Recommendations:**
- Switch to a **horizontal scroll snap** carousel on mobile (matching the inline panel's `lunar-track` pattern).
- Or use a **7-day week strip** with day-of-week headers that scrolls horizontally.
- Cells below 44px height should switch to a list layout.

### 9.3 Contextual Awareness

The panel should adapt based on what the user is doing:

| Context | Suggested Adaptation |
|---|---|
| User has an active trip | Highlight trip dates on grid, show "Your trip: 2 dark nights" |
| User is in trip designer | Pre-populate start date with next dark-sky window |
| User just searched for a location | Show "Lunar data for [location]" in header |
| User is offline | Show cached data with "Last updated [timestamp]" chip |
| User is on mobile | Collapse to week-view strip with swipe |

### 9.4 Data Freshness

The inspector panel is "pure client-side" — it never fetches fresh data. The inline panel uses a 12-hour TTL cache (`cachedRpc` with `ttl: 21600`).

**Recommendation:** The inspector panel should:
- Check `window.lastApiResult.weather.lunar` for fresh server data on mount.
- Fall back to client-side math only when no server data exists.
- Show a "last updated" timestamp when using cached data.

---

## 11. Code Quality Issues

### 11.1 Duplicated Hero Card CSS

`LunarForecastPanel.css` defines `.lunar-hero-*` classes, but `_openLunarNightDetail` (MJS line 371) re-emits the exact same rules as `.lunar-detail-*` in a `<style>` string. This is ~50 lines of duplication.

**Recommendation:** Use the same `.lunar-hero` classes in the detail subpanel, scoped by the subpanel container.

### 11.2 Inline `onmouseenter` / `onmouseleave` Handlers

Table rows (MJS line 323) and table action buttons (MJS line 329) use inline event handlers that mutate inline styles:

```js
onmouseenter="this.style.background='rgba(255,255,255,0.03)'"
```

This violates the no-inline-scripts rule and bypasses the CSS transition system.

**Recommendation:** Use `:hover` pseudo-class in CSS.

### 11.3 Magic Numbers for Illumination Thresholds

Hints are hardcoded at `illum >= 60` and `illum <= 20` (MJS lines 125–129). The stargazing quality in the inline panel uses thresholds at 85/65/40. These should be unified constants.

**Recommendation:** Define shared thresholds in `LunarUtils.mjs`:
```js
var LUNAR_HINT_THRESHOLDS = { BRIGHT: 60, DARK: 20 };
var STARGAZING_THRESHOLDS = { EXCELLENT: 85, GOOD: 65, FAIR: 40 };
```

### 11.4 `_lunarCellBg` Uses Non-Token RGB

`_lunarCellBg` (MJS line 70) returns `rgba(226,232,240, ...)` — a hardcoded slate-200 RGB triple instead of a design token. This bypasses theming.

**Recommendation:** Use `var(--text-secondary)` or a dedicated `--lunar-cell-bg` token.

### 11.5 No `prefers-reduced-motion` Respect

All animations (`lunarPulse`, `lunarFloat`, `fadeInUp`, `starTwinkle`) run unconditionally. AGENTS.md §5 requires `@media (prefers-reduced-motion: reduce)` to disable autoplay animations.

**Recommendation:** Wrap animations in:
```css
@media (prefers-reduced-motion: reduce) {
  .lunar-hero-glyph, .lunar-cell, .lunar-dark-sky-card { animation: none !important; transition: none !important; }
}
```

### 11.6 No Keyboard Interaction on Grid Cells

Grid cells are `<div>` elements with `click` listeners. They have no `tabindex`, no `keydown` handler, and no visual focus indicator. Screen-reader users cannot navigate the 28-day grid.

**Recommendation:** Make cells `tabindex="0"` with `role="gridcell"` and wire `keydown` for Enter/Space to open the detail subpanel.

---

## 12. Mockup Compliance Gaps

| Mockup Requirement | Inspector Panel | Inline Panel | Status |
|---|---|---|---|
| "60-Day Lunar Forecast" header | ❌ Shows "Lunar Forecast" | ✅ Dynamic day count | Partial |
| Prev 60 / Next 60 navigation | ❌ Missing | ❌ "Load More +14" instead | Gap |
| Current phase card with moonrise/moonset | ❌ Missing times | ✅ Present | Gap |
| 20-day illumination strip | ✅ 10-night strip (condensed) | ✅ Scrollable track | Partial |
| "Best dark-sky days" callout | ✅ 2 dark-sky windows | ✅ Present | Aligned |
| View full calendar button | ✅ In hero | ✅ Per-day buttons | Aligned |
| Table view with sortable headers | ✅ Present | ❌ Missing | Partial |
| Filter chips | ✅ 3 chips | ❌ Missing | Partial |
| Detail subpanel on cell click | ✅ Present | ❌ Missing | Partial |

---

## 13. Recommendations by Priority

### P0 — Fix Before Next Ship

1. **Unify lunar math** into `src/utils/LunarUtils.mjs` and have all 3+ consumers import from it.
2. **Fix table date sorting** — parse dates to epoch before comparing.
3. **Remove inline `<style>` strings** from `LunarForecastPanel.mjs` and move to `LunarForecastPanel.css`.
4. **Add moonrise/moonset** to inspector hero card and detail subpanel (use server RPC data).

### P1 — Next Sprint

5. **Extend inspector panel to 60 days** with Prev/Next pagination matching the mockup.
6. **Standardize theme** — migrate inline briefing card from purple (`#a29bfe`) to cyan (`--accent`).
7. **Add keyboard navigation** to grid cells (`tabindex`, `role`, `keydown`).
8. **Add stargazing quality bars** to inspector panel grid and hero.
9. **Respect `prefers-reduced-motion`** across all lunar surfaces.

### P2 — Backlog

10. **Trip-specific lunar overlay** — highlight lunar conditions on trip date range.
11. **Tidal correlation** for coastal trips.
12. **Illumination curve graph** (toggleable SVG).
13. **Per-night calendar export** from inspector detail subpanel.
14. **Notification system** for new/full moon reminders.
15. **Moon altitude/azimuth** in detail subpanel.

---

## 14. Quick Wins (< 1 Hour Each)

| Win | File | Change |
|---|---|---|
| Replace inline `onmouseenter` handlers with CSS `:hover` | `LunarForecastPanel.mjs:323,329` | Remove JS, add `.lunar-table tr:hover` in CSS |
| Add `aria-sort` to sortable table headers | `LunarForecastPanel.mjs:313` | Set `aria-sort="none"` initially, toggle in JS |
| Add `role="grid"` + `aria-label` to grid container | `LunarForecastPanel.mjs:207` | Wrap `lunar-grid` in `<div role="grid" aria-label="28-day lunar cycle">` |
| Add `prefers-reduced-motion` block | `LunarForecastPanel.css` | Append media query disabling animations |
| Replace hardcoded `rgba(226,232,240,...)` with token | `LunarForecastPanel.mjs:70` | Use `var(--text-secondary)` or new token |

---

## 15. Files Reviewed

- `src/panels/LunarForecastPanel.mjs` (688 lines)
- `src/panels/LunarForecastPanel.css` (176 lines)
- `src/components/LunarForecastPanel.html` (544 lines)
- `src/panels/SkytimePanel.mjs` (555 lines)
- `src/panels/CelestialOutlookPanel.mjs` (971 lines)
- `src/utils/EnvironmentUtils.mjs` (124 lines)
- `src/presenters/LunarPhasePresenter.mjs` (179 lines)
- `src/views/widgets/LunarPhaseWidget.mjs` (238 lines)
- `src/views/widgets/LunarPhaseFullWidget.mjs` (91 lines)
- `src/views/LunarPhaseDialog.html` (849 lines, legacy)
- `proposal/dashboard_mockup.html` (lines 8713–8810)
- `proposal/checklists/panels.md` (lines 129–135)
