# Celestial Outlook Full Panel — UI/UX Audit

**Date:** 2026-08-28  
**Scope:** `src/panels/CelestialOutlookPanel.mjs`, `src/panels/CelestialOutlookPanel.css`, `src/views/widgets/CelestialFullWidget.mjs`, `src/views/widgets/CelestialWidget.mjs`

---

## 1. Overall Assessment

The Celestial Outlook panel is the most visually ambitious panel in the codebase. It implements a full 3D Flow card carousel, grid view, sortable table, hero spotlight with live countdown, overflow menu with view/group/range toggles, optional event categories, a Tonight's Sky block, planet visibility details, detail subpanels with image resolution, and ICS/Google Calendar export. The architecture is substantially cleaner than FavouritesPanel: cleanup is handled, keyboard support is broad, and i18n coverage is strong.

**Bottom line:** It is not "all good" — there are 2 critical issues, several medium issues, and a handful of inconsistencies. The panel is feature-complete but needs polish and bug fixes before it feels production-ready.

---

## 2. Critical Issues

### 2.1 Duplicate unreachable code in `_celDesc`

`_celDesc()` (`CelestialOutlookPanel.mjs:368-381`) has two `case 'planet'` branches (lines 372 and 378). The first returns `'Planet · altitude X°'`, making the second `'Planetary event · naked-eye visible'` unreachable. Every planet event always shows the altitude description, even when altitude is `'—'` (line 372), producing "Planet · altitude —°" which is a poor fallback.

**Fix:** Remove the duplicate branch. Keep a single planet case that conditionally includes altitude.

### 2.2 `_celAvaCls` does not cover all event types

`_celAvaCls()` (`CelestialOutlookPanel.mjs:168-176`) only returns specific classes for `moon`, `meteor`, `eclipse`, `neo`. Types `planet`, `constellation`, `milky-way`, `conjunction` all fall through to `cel-ava-default`. The CSS only defines gradients for the four covered types. Planets, constellations, and Milky Way events render with a generic cyan-tinted avatar instead of a type-specific one.

**Fix:** Add `cel-ava-planet`, `cel-ava-constellation`, `cel-ava-milky-way`, `cel-ava-conjunction` classes and gradients.

---

## 3. High-Priority UX Issues

### 3.1 Starfield animation ignores `prefers-reduced-motion`

The hero has two CSS animations: `celStarsDrift` (60s rotation of the starfield overlay) and `cel-flow-twinkle` (orbit icon twinkle). Only the twinkle is suppressed by `@media (prefers-reduced-motion: reduce)` (`CelestialOutlookPanel.css:671-673`). The starfield drift (`CelestialOutlookPanel.css:847`) runs continuously regardless of user preference.

**Fix:** Add `prefers-reduced-motion: reduce` rule for `.cel-hero::after` to disable `celStarsDrift`.

### 3.2 Table sort mutates the shared `events` array, breaking grid/flow card indices

`_sortEventsBy()` (`CelestialOutlookPanel.mjs:1776`) calls `events.sort(...)` in-place. Grid and flow cards were rendered with `data-event-idx="events.indexOf(et)"` (`CelestialOutlookPanel.mjs:1139, 1157`). After a table sort, switching back to grid/flow view shows cards with stale indices pointing to wrong events.

**Fix:** Sort a copy of the array in `_sortEventsBy`, or re-render the grid/flow containers after switching views.

### 3.3 No "no results" state for search/filter

`_applyCelFilter` and search (`CelestialOutlookPanel.mjs:1629-1646, 1581-1589`) toggle `cel-filter-hidden` on items. When all items are hidden, the user sees empty space with no guidance. Compare to FavouritesPanel which has an explicit `.fav-v2-no-results` block.

**Fix:** Add a no-results message that appears when all items are filtered out.

### 3.4 Overflow menu has a double divider

`_celestialPanelBuildBodyHtml` (`CelestialOutlookPanel.mjs:1062-1063`) renders two consecutive `<div class="panel-overflow-divider"></div>` elements between the range section and the "Add all events" button.

**Fix:** Remove one divider.

### 3.5 Detail subpanel uses inline `onclick` handlers

`_openCelestialEventDetail` (`CelestialOutlookPanel.mjs:1282, 1290-1291`) uses inline `onclick="var n=this.nextElementSibling;n.hidden=!n.hidden;..."` and `onclick="_openCelestialGoogleCalendar(this)"`. The project's security rules require no inline event handlers.

**Fix:** Wire these via `addEventListener` in the detail subpanel mount phase, like every other panel does.

### 3.6 Planet visibility uses `new Date()` instead of the trip date

`_celestialVisiblePlanets` and `_celestialVisibleConstellations` (`CelestialOutlookPanel.mjs:839, 518`) compute visibility for `new Date()` (now) rather than the trip's start date. For a trip-planner context, the user wants to know what will be visible on their trip night, not tonight.

**Fix:** Pass the trip start date from `_resolveMissionContext` or the draft, falling back to now.

> **Status 2026-09:** still open for the constellation list. The planet list is no longer rendered by a dedicated surface — solar-system bodies now appear in the all-category "Visible Tonight" list (§12.9), which is explicitly a *tonight* list by design.

---

## 4. Medium-Priority Issues

### 4.1 Filter chips lack `aria-pressed`

Category chips toggle `active` class but have no `aria-pressed` state. Screen-reader users cannot tell which filter is active.

**Fix:** Add `aria-pressed="true/false"` to chips and update on filter change.

### 4.2 No `aria-live` region for dynamic updates

The hero countdown updates every second (`CelestialOutlookPanel.mjs:1692-1696`), and the loading state changes, but there is no `aria-live` region. Screen-reader users get no feedback.

**Fix:** Add an `aria-live="polite"` region for status changes.

### 4.3 `_celestialPanelReadEvents` silently drops undated events with past timestamps

Events with `null` dates pass the filter (line 304: `return ev.date ? ... : true`), but events with parseable but past dates are dropped. NEOs from NASA sometimes have null dates. The user sees fewer events than expected with no explanation.

**Fix:** Either surface undated events in a separate "Undated" bucket or document the behavior.

### 4.4 The `planet` visible-planets section uses hardcoded RA/dec values

`_celestialVisiblePlanets` (`CelestialOutlookPanel.mjs:840-848`) uses static RA/dec values for planets. These are only accurate for a narrow epoch. The function also computes altitude from these fixed values rather than from live ephemeris data.

**Fix:** Use `astronomy-engine`'s `Planet` and `Observation` functions for real altitude computation, or mark the values as approximate.

> **Status 2026-09:** the hardcoded list still feeds the shared event collection (cards/grid/table), but it no longer has its own "Major Solar System Objects visibility" surface — that sub-panel was removed in §12.9. The tonight list uses the canonical `ObservationMath.getPlanetAltitudeCurve` (real ephemeris), so the two can disagree about the same night; promoting the shared list onto the same math is the follow-up.

### 4.5 Grid view cards don't have inspect buttons

Grid cards (`CelestialOutlookPanel.mjs:1157-1174`) show "Details →" text but no explicit inspect button like the table rows have. The entire card is clickable, but there is no affordance for keyboard users who expect a button.

**Fix:** Add an explicit `.cel-card-inspect-btn` to grid cards, matching the table pattern.

### 4.6 `_celestialPanelBuildBodyHtml` is a 350-line god function

This function (`CelestialOutlookPanel.mjs:871-1215`) mixes data computation (event counts, visible planets, constellations), HTML string building for 4 different views (condensed + full with cards/grid/table), and inline event normalization. It is the largest single function in the panel and resists testing.

**Fix:** Extract the data-prep step (counts, visiblePlanets, constells) into a separate function, and split the view builders.

### 4.7 Loading state is text-only, no skeleton

When the cold cache fetches (`CelestialOutlookPanel.mjs:1404`), the panel shows "Loading celestial events…" by mutating a text node. There is no skeleton shimmer, no progressive reveal, and the user sees a jarring text swap when data arrives.

**Fix:** Render a lightweight skeleton placeholder (3 shimmer card outlines) during fetch.

### 4.8 i18n gaps in detail subpanel

Resource links in `_openCelestialEventDetail` (`CelestialOutlookPanel.mjs:1252-1257`) are hardcoded: `'Wikipedia'`, `'NASA'`, `'Time & Date'`, `'Heavens-Above'`. The dark-sky recommendation text (line 1276) is also hardcoded English.

**Fix:** Move these strings into the `i18nDict` via `S.t()`.

### 4.9 `celestialPanelMount` re-renders the entire panel on every interaction

Every overflow menu action, filter chip click, or group toggle calls `celestialPanelMount(slotEl, props)` (`CelestialOutlookPanel.mjs:1497, 1512, 1528`). This destroys and recreates all DOM nodes, loses scroll position, and re-fetches timers. The cleanup function (`_cleanupCelestialMount`) handles timers, but the scroll reset is jarring.

**Fix:** For filter/group/view changes, re-render only the affected container instead of remounting the whole panel.

### 4.10 No confirmation before "Plan Trip" ejects the user

Clicking "Plan Trip" in the detail subpanel (`CelestialOutlookPanel.mjs:2021`) immediately switches shell mode to `designing` and closes the inspector. If clicked accidentally, the user is ejected from Celestial Outlook with no undo path.

**Fix:** Add a confirmation toast or dialog, or at least a brief "Opening Trip Designer…" notice before the mode switch.

---

## 5. Low-Priority / Polish Issues

### 5.1 Overflow menu "Add all events" button has no disabled state

If there are zero dated events, the button is still enabled. Clicking it triggers a toast "No upcoming events to export" — the button should be disabled instead.

### 5.2 The `celestialPanelMount` function uses a `var SP = window._sharedPanel` shadow

Line 1401 declares `var SP = window._sharedPanel` because `S` is out of scope. This is a workaround for a scope leak. The comment explains the rationale but the variable name `SP` is cryptic.

### 5.3 `_groupAndSortEvents` lists `conjunction` in `typeOrder` but it's a normalized type

The canonical order (`CelestialOutlookPanel.mjs:612`) includes `'conjunction'`, but the service never emits `type: 'conjunction'` — it emits `type: 'planet'` with `subtype: 'conjunction'`. The normalization in `_celestialPanelBuildBodyHtml` (line 900) fixes this, but the typeOrder list is misleading.

### 5.4 The hero spotlight click target is the entire card, not just the spotlight

`_openCelestialEventDetail` is wired to `.cel-hero-spotlight` (`CelestialOutlookPanel.mjs:1673-1686`), but the spotlight is inside the hero banner. Clicking anywhere on the hero's spotlight row opens the detail — this is correct, but the hit area could be clearer.

### 5.5 No empty state for planet visibility

When no planets are visible, the detail section shows "No planets are currently well placed." — this is fine. But the main panel's solar context bar always shows the row even when empty, wasting vertical space.

> **Resolved 2026-09 (§12.9):** the planet-visibility sub-panel is gone; the "Visible Tonight" list is the single tonight surface and shows an explicit `No objects for this filter tonight` note when the active chip matches nothing.

### 5.6 `_celestialVisibleConstellations` uses a simplified Sun RA approximation

The `_celSunRaHrs` function (`CelestialOutlookPanel.mjs:501-510`) uses a linear approximation of the Sun's RA. It is "plenty accurate for which constellations are up" per the comment, but the approximation drifts by up to ~15° over the year. For a trip planner, this is acceptable but worth documenting as approximate.

### 5.7 The `_celTimeLabel` and `_celDateLabel` functions don't handle timezone-aware display

Dates are formatted using `getHours()`/`getMinutes()` which returns local time. The ICS export (`_celICSStamp`) uses UTC. The "local time" label in the detail subpanel (line 1246) says "local time" but is derived from `getHours()` without timezone conversion — this is actually correct, but inconsistent with the ICS UTC stamps.

### 5.8 `_fetchCelestialEvents` retry logic is missing

If the RPC fails, `_fetchCelestialEvents` (`CelestialOutlookPanel.mjs:584-598`) catches the error and returns `[]`. There is no retry, no backoff, and no persistent error state. The user sees an empty panel until they manually refresh.

---

## 6. Accessibility Audit

| Criterion | Status | Notes |
|-----------|--------|-------|
| Keyboard operable | ✅ Yes | Cards, grid items, table rows, flow cards, hero spotlight, home pill, overflow menu — all have keydown handlers. |
| Visible focus indicator | ✅ Yes | `:focus-visible` rules for inspect buttons, overflow items, home pill, solar context toggle. |
| Accessible names | ✅ Yes | Icon-only buttons have `aria-label`. Cards use `role="article"` + `aria-labelledby` patterns. |
| ARIA state | ⚠️ Partial | `aria-expanded` on home pill, solar toggle, overflow button. `role="menuitemradio"` on view/group/range chips. Missing `aria-pressed` on filter chips, `aria-live` for dynamic content. |
| Touch target size | ⚠️ Partial | Table inspect buttons are 44px (good). Grid/flow card buttons are inline-flex with no explicit min-height in all contexts. |
| Reduced motion | ⚠️ Partial | Twinkle animation disabled, panel entrance disabled. Starfield drift animation is NOT disabled. |
| Logical heading hierarchy | ✅ Yes | Hero title, group headers, table headers, detail title follow a sane hierarchy. |
| Live regions | ⚠️ Partial | No `aria-live` for countdown ticker, loading state, or toast feedback. |

---

## 7. Visual / Design System Consistency

| Aspect | Status | Notes |
|--------|--------|-------|
| Design tokens | ✅ Yes | Uses `var(--accent)`, `var(--text-primary/secondary/tertiary)`, `var(--radius-*)`, `var(--panel-hero-tint)`. |
| Typography | ✅ Yes | Sora for headings/numeric, Inter for body. Consistent weight scale. |
| Spacing rhythm | ✅ Yes | 8px grid: gaps, padding, margins. |
| Border radius | ✅ Yes | `16px` hero, `12px` cards, `10px` tiles, `8px` chips/inputs. |
| Shadows / elevation | ✅ Yes | Hero glow, card hover lift, spotlight card, detail subpanel backdrop. |
| Responsive breakpoints | ✅ Yes | Hero stats wrap at 500px, spotlight full-width at 500px, planet visibility grid collapses at 480px, detail padding reduces at 420px. |
| i18n | ⚠️ Partial | Most strings use `S.t()`. Hardcoded English strings in detail subpanel resource links and dark-sky recommendation. |
| Animation | ⚠️ Partial | Panel entrance, card hover lift, flow card twinkle, starfield drift. Reduced-motion partial. |

---

## 8. Data & State Consistency

| Aspect | Status | Notes |
|--------|--------|-------|
| Cache strategy | ✅ Yes | TTL cache with 12h lifetime, localStorage fallback, versioned cache key `ASTRO_EVENTS_CACHE_V3`. |
| Deduplication | ✅ Yes | Service-level dedup by (name|day) and eclipse-specific (type|day) key. |
| API resilience | ✅ Yes | NASA API failure falls through to computed events. IPGeolocation optional. |
| Stale-callback guards | ✅ Yes | `document.body.contains(slotEl)` checks before re-rendering after fetch. |
| Memory leaks | ✅ Yes | `_cleanupCelestialMount` removes countdown timer and popover listeners. Unmount calls cleanup. |
| Offline-first | ⚠️ Partial | No offline queue like FavouritesPanel. If the user is offline, the panel shows stale cache or empty. |
| Event normalization | ⚠️ Partial | Conjunctions are normalized from `type: 'planet'` to `type: 'conjunction'` in the build function. This works but is fragile — a future caller might skip the normalization. |

---

## 9. Recommended Fixes (Priority Order)

1. **Fix unreachable duplicate code in `_celDesc`** — remove the second `planet` case.
2. **Add missing avatar classes** — `cel-ava-planet`, `cel-ava-constellation`, `cel-ava-milky-way`, `cel-ava-conjunction`.
3. **Suppress starfield drift in `prefers-reduced-motion`** — add CSS rule for `.cel-hero::after`.
4. **Fix table sort stale indices** — sort a copy, or re-render grid/flow after table sort.
5. **Add no-results state** — show a message when search/filter hides all items.
6. **Remove duplicate overflow divider** — line 1062-1063.
7. **Replace inline `onclick` in detail subpanel** — wire via `addEventListener`.
8. **Use trip date for planet/constellation visibility** — pass draft date instead of `new Date()`.
9. **Add `aria-pressed` to filter chips** — improve screen-reader feedback.
10. **Add `aria-live` region** — announce countdown changes and loading state.
11. **Stop full-panel remount on filter/group changes** — re-render only the affected container.
12. **Add skeleton loading state** — shimmer placeholders during cold-cache fetch.
13. **Externalize hardcoded i18n strings in detail subpanel** — resource links, dark-sky text.
14. **Add confirmation before Plan Trip** — prevent accidental shell mode switch.
15. **Disable "Add all events" when no dated events exist** — or show a clear empty state.

---

## 10. What Is Done Well

- The 3D Flow card treatment with per-type accent colors, stage glow, and orbit icons is visually distinctive and well-crafted.
- Keyboard support is comprehensive: cards, table rows, flow cards, hero spotlight, home pill, overflow menu, and disclosure toggles all have keydown handlers.
- The overflow menu properly cleans up document listeners on unmount via `__celPopoverCleanup` — a clear improvement over the FavouritesPanel pattern.
- The countdown timer is self-cleaning: it checks `document.body.contains(countEl)` on every tick and clears itself when the element is removed.
- The detail subpanel's image resolution chain (cache → Wikipedia → Unsplash → placeholder) is robust and handles missing keys gracefully.
- ICS export and Google Calendar integration are well-implemented with proper date stamp formatting and escaping.
- The panel correctly handles the cold-cache loading state by showing a loading hint and re-rendering once data arrives.
- i18n coverage is extensive — almost every user-facing string is translated.
- The `prefers-reduced-motion` media query disables the twinkle animation and panel entrance.
- The codebase uses `color-mix(in srgb, ...)` for dynamic accent colors, keeping the design system consistent.

---

## 11. Event Type Coverage Assessment

Current event types: **8** (`meteor`, `moon`, `eclipse`, `neo`, `planet`, `constellation`, `milky-way`, `conjunction`).

The user asked whether the current set (NEO, meteors, moon, eclipse, constellation) is enough. The panel already exceeds that list. The most impactful additions for a UL trip-planner audience would be:

- **Aurora** — requires NOAA Kp/aurora forecast API. High value at high latitudes but adds an external dependency.
- **Moon–planet conjunctions** — already partially covered via `conjunction` type normalization from astronomy-engine.
- **Super Moon** — computable from moon distance in astronomy-engine, but it is a subtype of `moon` rather than a separate event.

The current 8 types are sufficient for a v1. The panel's optional-categories system already lets users toggle `milky-way` and `conjunction` visibility, which is the right architecture for future additions without cluttering the default view.

---

## 12. Cross-Surface Consistency Audit — 2026-09-11

**Scope:** the panel plus every celestial surface that renders the same taxonomy or sky data — `CelestialWidget.mjs`, `CelestialFullWidget.mjs`, `NearEventsWidget.mjs`, `SkylineWidget.mjs`, `SkylineFullWidget.mjs`, `SkytimePanel.mjs`, and the services (`AstroEventsService`, `SkyDataService`, `ObservationCatalog`, `ObservationMath`, `StarlinkDataService`).

### 12.1 Fixed in this pass

- **Avatar coverage completed** — `planet`, `constellation`, `milky-way`, and `sun` now have `cel-ava-*` gradients instead of the generic default (closes §2.2).
- **NEO filter chip + count** — `neo` was the only taxonomy type with no direct filter; it now gets a conditional chip backed by its own count, matching the deep-sky chips.
- **Timing/grouping localization** — the 3D flow-card timing badge (`in 5d`, `Today`, `Tomorrow`, `Upcoming`) and the Month grouping header (`toLocaleString('en-US')`) were hardcoded English; both now use the active locale.
- **Taxonomy single-sourced** — see §12.2 (was previously a hand-maintained set of parallel lists).
- **Constellation catalogue single-sourced** — see §12.3 (the two widgets' copies had already diverged).
- **Widget sun times now prefer real sky data** — see §12.4 (was a hardcoded month table).
- **Starlink card consolidated** — see §12.5 (was a standalone tall block).

### 12.2 Fixed — taxonomy is single-sourced in `CEL_TYPES`

Type metadata used to live in six independent switch/map literals inside `CelestialOutlookPanel.mjs` (`typeOrder`, `_celIcon`, `_celAvaCls`, `_celAccentColor`, the chip block, and its counter), so adding a type required editing all of them and a missed entry failed silently — that is how the NEO chip and the missing avatars happened. There is now one `CEL_TYPES` constant (type → icon/avatar/accent/order/i18n chip key + always-vs-conditional chip) and every surface derives from it: `typeOrder = CEL_TYPES.map(...)`, `_celAvaCls`/`_celAccentColor` are `_celTypeMeta(type)` lookups, and the filter chips and their counts are generated from the same list. `_celIcon` keeps only the context-aware overrides (moon phase, eclipse kind, meteor shower, re-entering satellite) and falls back to the taxonomy icon. `_celDesc`/`_celDescTranslated` remain contextual because their copy depends on event fields (altitude, ZHR, magnitude).

### 12.3 Fixed — constellation catalogue is single-sourced in `CelestialCatalogue`

`CelestialWidget.mjs` and `CelestialFullWidget.mjs` each carried their own `CONSTELLATIONS_BY_MONTH`/`_constByName`/`_constGrade` copies (the widget comment claimed they were "shared with CelestialFullWidget", but they were copies — `_constGrade` had already diverged: one returned `{label}`, the other `{label, cls}`, and only the inspector knew each constellation's bright-star `highlight`). Both now import `src/services/CelestialCatalogue.mjs`, which owns the 19-entry catalogue, the month → names table, `constellationsForMonth()`, `constByName()`, `constGrade()` (the `{label, cls}` superset), and `constGradeColor()`. The catalogue's own tests assert every name referenced by a month entry exists in the catalogue — the silent-fallthrough bug class that motivated the merge. The widgets' test harnesses inline the module ahead of the widget source (the same concatenation the include pipeline performs) and a guard asserts no local table/helper copy reappears.

**Deliberate boundary:** the panel keeps its geometry-based `_CEL_CONSTELLATIONS` RA/dec model. That is a *different* algorithm (transit-at-local-midnight plus hemisphere-aware circumpolar sets), not a copy, and the panel is an inlined module-block include whose `import` lines the build strips — reaching the shared module would require a new `window.*` bridge, which §4.6/§8 of `AGENTS.md` forbid.

### 12.4 Fixed — widget sun times resolve real sky data first

`CelestialCatalogue.resolveSunTimes(date)` now reads the same sources the panel reads (`AstroEventsService.getSunTimes()` → the persisted `td_astro_events_v3` payload) and normalises provider strings to the card's 24h `HH:MM` contract, so the card and the panel agree about the same night whenever real sky data exists. Only when no real data is present does it fall back to the shared mid-latitude month table (the widget's long-standing display), and a missing/unparseable trip date falls back to the neutral default month rather than "today" so an empty draft renders identically on every day of the year.

### 12.5 Fixed — Starlink card folded like "Visible Tonight"

The Starlink fleet card used to be its own tall standalone block above the filter chips. It now renders as a collapsed native `<details>` disclosure inside the consolidated `.cel-solar-context` card (same pattern/rationale as the deep-sky disclosure — no JS wiring, so it also works in the `getContent()` modal route). The fleet totals and pass count live in the summary row; the stat tiles, upcoming passes, and re-entries expand on demand.

### 12.6 Two open-panel routes (one retired)

`CelestialWidget`'s "Open celestial detail" calls `globalShowPanel('celestial')` (opens the condensed inspector overview), while `TripDialerWidget`'s celestial action opens the panel **full** via `globalRightInspector.mountPanel('celestial', null, { fullscreen: true })` — the same state the panel's own "Open Celestial Outlook" CTA toggles — falling back to `globalShowPanel('celestial')` + forcing the sheet's `.fullscreen` class. Both routes remain labelled differently; keep the distinction.

The dashboard `NearEventsWidget` card is the third route and is no longer "open the panel and nothing else": tapping an event surface (hero, next-up row, collapsed mini preview) opens the **Celestial Outlook panel in the right inspector** via `globalRightInspector.mountPanel('celestial', { event })` (falling back to `globalShowPanel('celestial', { event })`), and the panel then opens *that* event's detail sub-panel. `props.event` is matched against the panel's own event records by name **and night**, so the detail keeps the sweep's rich fields (altitude, magnitude, viewing window, moonlight); card-only events with no counterpart (sunrise, sunset, golden hour, solstice) open a detail built from the payload instead. The fourth route — `NearEventsFullWidget` opening `globalOpenWidgetFullPanel('Celestial')` from its own button — disappeared with the widget itself (§12.8).

### 12.7 Fixed — Near Events full panel is ONE list; no empty Starlink block

_(Historical — the widget this section describes was retired in §12.8.)_ `NearEventsFullWidget` used to stack two containers: `#nef-list` (timeline events) and a separate `#nef-obs` block for tonight's catalog targets, which had no expand/actions of their own. There is now a single `#nef-list`: timeline rows and tonight's targets are both produced by one `_nefRowHtml` builder, so every row — targets included — carries the expandable `row-head fcf-haz-item` head with the canonical `fcf-haz-actions` (Remind / Add to calendar) **inside** the same `data-nef-row` wrapper, and a single `wireWeatherHazardCards` pass wires them all. Targets sit under an in-list section header and keep their visibility bar + altitude curve; their action fire time is tonight's peak altitude (or the overnight window midpoint) so "Add to calendar" lands on a real time. Row indices are reindexed across both groups.

In the Celestial Outlook panel the Starlink disclosure's `cel-starlink-passes` / `cel-starlink-reentries` wrapper classes had no CSS contract and are gone, and `#cel-starlink-mount` is now emitted only when it can carry content: filled from the cached snapshot, or shipped `hidden` until the live service payload lands — never an empty Starlink block.

### 12.8 Retired — `NearEventsFullWidget`

`src/views/widgets/NearEventsFullWidget.mjs` ("Extended Near Events inspector panel") was deleted: it duplicated the Celestial surfaces after the taxonomy/Starlink consolidation, and it kept a private copy of helpers that already existed elsewhere (`_planetCurveHtml`, `_constGrade`-style grading, the Starlink fetch/render). Removed with it: its `index-shell.html` import, its `WidgetRegistry` entry, and its window globals.

Entry points were re-pointed rather than left dangling:

- **Dashboard `NearEventsWidget` card tap** → `globalRightInspector.mountPanel('celestial', { event })`, falling back to `globalShowPanel('celestial', { event })`; the panel opens the tapped event's detail (§12.6). The original route was `globalOpenWidgetFullPanel('NearEvents', { selected })`, briefly replaced by a context-free `globalShowPanel('celestial')` — the `selected` prop had no equivalent then; `props.event` is that equivalent now.
- **Trip Dialer / Trip Dialer Full `nearby_celestial_event` ("🔭 Sky Outlook")** → `globalRightInspector.mountPanel('celestial', null, { fullscreen: true })`, falling back to `globalShowPanel('celestial')` + forcing the sheet's `.fullscreen` class. "Sky Outlook" means the rich outlook, so the panel opens straight to its full view — never the condensed overview whose own CTA is one more tap. The now-unreachable `globalOpenWidgetFullPanel('Celestial'/'NearEvents')` fallback branches were deleted.

### 12.9 Consolidated — `.cel-solar-context` is the single tonight surface

The `.cel-solar-context` card used to carry a summary line with a **Show details** toggle that opened a *second* copy of tonight's sky in the right inspector as the `celestial-planet-visibility` sub-panel ("Major Solar System Objects visibility"), while the card's "Visible Tonight" disclosure listed deep-sky objects only. Two surfaces, one night, different contents.

Now there is one:

- **`_celestialPanelTonightTargets()`** builds the list from *every* category — deep-sky catalog objects well placed tonight (`_celestialPanelDeepSky` → galaxy / nebula / cluster / star), solar-system bodies whose peak altitude inside the night window clears 20° (`ObservationMath.getPlanetAltitudeCurve` → moon / planet), and cached Starlink passes (`StarlinkDataService` → satellite). The Sun is never included: over the night window its curve stays below the horizon. Capped at 12 targets, visible-then-highest first.
- **`_celestialPanelTonightHtml()`** renders the tiles from the canonical `CEL_TYPES` taxonomy, so each tile carries `data-cat` and reuses the shared icon / chip label / accent — no second hand-maintained icon map.
- **The filter chips apply to the list.** `_applyCelFilter` now selects `.sheet-full-only .cel-item-clickable, .cel-deepsky-tile[data-cat]`, so the same chip narrows the event rows *and* the tonight grid; a hidden `.cel-deepsky-empty` note is revealed when a chip matches no target.
- **The Starlink chip** (`data-cat="satellite"`, canonical id `satellite`) was conditional on a pass sitting in the lookahead window; it now shows whenever Starlink data exists at all.
- **Removed:** the `celestial-planet-visibility` sub-panel, the `#cel-solar-context-toggle` button and its mount wiring, the two duplicated `planetInspectButtons` loops, and the dead `.cel-solar-context-toggle` / `.cel-solar-context-detail-*` / `.cel-planet-visibility-*` CSS. The card summary now reads "Tonight · {n} objects visible tonight" (`panel.celestial.objectsTonight`) instead of a planets-only count. The i18n keys orphaned by the removal (`showDetails`, `hideDetails`, `planetVisibility`, `noPlanetsVisible`, `planetsVisible`, `deepSkyCount`) were dropped from both locales; `objectsTonight` and `noTonightTargets` replaced them.

The generic `globalOpenWidgetFullPanel` resolver was already fail-safe (it returns `false` when no `Full` widget is registered), so no other surface needed guarding.

### 12.10 Fixed — the Insights card's Starlink tip is celestial-gated

User report: with Celestial Outlook switched off, the dashboard Insights card
still rendered `🛰️ Starlink pass tonight · 06:19 — 8 passes predicted. Look up
after dusk — trains of satellites may be visible.` The seam already existed in
that file — `isCelestialPluginEnabled()` gates the lunar advisories inside
`fetchLunarData` — and the Starlink block was the one sky advice that never
asked it, so the card advertised a surface the user had turned off. It now does.

**Follow-up (2026-10-04): seven copies of that seam, now one owner.** The reason
this slipped through is that the seam existed as a *private copy per file*:
InsightsWidget and InsightsFullWidget each carried three
(`isWeatherPluginEnabled()` / `isCelestialPluginEnabled()` /
`isPitchPluginEnabled()`) and PitchWidget and PitchFullWidget each carried a
`_isCelestialEnabled()` — seven byte-identical copies of one nine-line
function. Seven copies are seven places to forget to ask, and this one was
forgotten. All seven are now the single owner `js/plugin-enabled.mjs`
(`isPluginEnabled('celestial')`), preserving the exact ordering: the shared
effective gate first, then the persisted `plugin_celestial` key, fail-open. The
gate that finds this bug class is `npm run audit:plugin-domain-gate` — see
[docs/plugin-domain-gate.md](plugin-domain-gate.md).

Tested in `src/views/widgets/InsightsWidget.tests.js` ("Starlink pass advisory is
gated on the celestial plugin"), which asserts the advisory DOES render with the
plugin on as a precondition — a gate test whose positive case never fires is
green for the wrong reason — and is absent with it off.
`.freebuff/mutate-starlink-gate.cjs` proves both halves (gate removed, gate
pinned true) fail.
