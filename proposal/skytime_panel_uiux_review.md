# Skytime Full Panel — UI/UX Review & Gap Analysis

**Date:** 2026-07-30  
**Scope:** `src/panels/SkytimePanel.mjs`, `src/panels/SkytimePanel.css`, `src/components/SkyTimelineCard.html`, `src/views/SkyTimelineUI.mjs`, `src/views/widgets/SkylineWidget.mjs`, `src/styles/styles/_skytimeline.css`, `src/styles/styles/_skytimeline-card.css`  
**Mockup reference:** `proposal/dashboard_mockup.html#sheet-skytime`, `proposal/checklists/dashboard.md#skytime-line`, `proposal/checklists/panels.md#pro-only-gating`

---

## 1. Executive Summary

The Skytime feature exists as **three divergent implementations** that share a conceptual theme but differ significantly in capability, visual design, and data strategy:

| Implementation | File | Scope | Data source |
|---|---|---|---|
| Inspector panel | `SkytimePanel.mjs` (547 lines) | Day navigation, elevation chart, phase bar, event cards, detail subpanel | `AstroEventsService.getSunTimes()` + localStorage fallbacks |
| Dashboard widget | `SkylineWidget.mjs` (246 lines) | Mini preview: sunrise/sunset arc + moon phase | Same as above, with client-side fallback approximations |
| Timeline card / plugin | `SkyTimelineUI.mjs` (666 lines) + `SkyTimelineCard.html` (36 lines) | 24h horizontal timeline, visibility scores, mission-aware insights, drag-to-scroll | Hourly telemetry + sun/moon calculations + `THEME.ATMOSPHERE` colors |

**Key theme inconsistency:** The inspector panel uses **amber** (`--warning`) for sun and **purple** (`--accent-purple`) for moon, while the timeline plugin uses `THEME.ATMOSPHERE` tokens (`NIGHT`, `SUNRISE`, `DAY`, `SUNSET`) for a more dynamic color system. The widget uses a mix of inline colors and CSS classes. None of the three implementations share a consistent visual language.

**Critical finding:** The SkytimePanel is the weakest of the three — it lacks the timeline view shown in the mockup, uses heavy inline styles, has no accessibility features, and provides only generic event data with no location-aware enrichment.

---

## 2. Critical Issues

### 2.1 Three Diverging Implementations with No Shared Foundation

**Problem:** The inspector panel, dashboard widget, and timeline card each independently compute sun/moon data, render arcs, and style event cards. There is no shared module for:
- Sun/moon time calculations
- Elevation curve generation
- Event card rendering
- Phase bar computation

**Impact:** Bug fixes, visual updates, and feature additions must be applied three times. The inspector panel's elevation chart uses a sine-wave approximation (`_elevationAt`), while `SkyTimelineUI` uses a more sophisticated seasonal declination model. The widget uses yet another approximation (`_approxSunTimes`).

**Recommendation:** Extract a shared `SkyEngine.mjs` module that provides:
- `getSunTimes(lat, date)` — single source of truth for sunrise/sunset/noon
- `getMoonTimes(lat, date)` — moonrise/moonset with phase
- `computeElevationCurve(sky, dayOffset)` — shared SVG path generation
- `computePhaseBar(sky)` — day-phase segments

All three implementations import from `SkyEngine` instead of duplicating logic.

### 2.2 Inspector Panel Uses Inline Styles Extensively

**Problem:** `SkytimePanel.mjs` generates HTML strings with hundreds of lines of inline styles:
- `style="position:relative;height:50px;margin:6px 0 2px;"`
- `style="background:#fbbf24;border:1px solid #fbbf24;"`
- `style="animation-delay:120ms;"`

These inline styles bypass the project's design token system and violate the CSS-extraction pattern mandated by AGENTS.md.

**Impact:** 
- No syntax highlighting or linting for CSS
- Hard to maintain consistency with the rest of the app
- Cannot leverage `var(--token)` for theme changes
- Build pipeline cannot optimize or deduplicate styles

**Recommendation:** Extract all inline styles to `SkytimePanel.css` using `.sky-*` prefixed classes. The CSS file already exists (128 lines) but only covers a subset of the panel's styles.

### 2.3 No Timeline View in Inspector Panel

**Problem:** The mockup (`#sheet-skytime`) shows a **24h horizontal timeline** with a sun arc, phase bar, and event markers positioned along the timeline. The inspector panel renders:
- A static sun arc SVG
- A moon arc SVG below it
- A phase bar
- A 2-column grid of event cards

There is no horizontal timeline with time markers, drag-to-scroll, or mission-hour breakdown.

**Impact:** Users cannot see the temporal distribution of sky events throughout the day. The timeline is the primary visual differentiator for the Skytime feature.

**Recommendation:** Port the timeline view from `SkyTimelineUI.mjs` into the inspector panel's full view. The timeline plugin already exists and works — it should be integrated into the panel, not left as a separate card component.

### 2.4 Hardcoded Colors Bypass Design Token System

**Problem:** The inspector panel uses hardcoded hex colors throughout:
- `#fbbf24` (sun yellow)
- `#a78bfa` (moon purple)
- `#818cf8` (twilight indigo)
- `#38bdf8` (daylight cyan)
- `#1e293b` (night dark)
- `#f59e0b` (golden amber)

These are defined in `THEME.ATMOSPHERE` for `SkyTimelineUI` but hardcoded directly in `SkytimePanel.mjs` string concatenation.

**Impact:** Theme changes require updating every hardcoded occurrence. The timeline plugin already uses tokens; the inspector panel should too.

**Recommendation:** Replace all hardcoded colors with CSS custom properties:
```css
.sky-sun { background: var(--sky-sun, #f59e0b); }
.sky-moon { border-color: var(--sky-moon, #a78bfa); }
.sky-night { background: var(--sky-night, #1e293b); }
.sky-twilight { background: var(--sky-twilight, #6366f1); }
.sky-golden { background: var(--sky-golden, #f59e0b); }
.sky-day { background: var(--sky-day, #38bdf8); }
```

### 2.5 Event Cards Are Not Accessible

**Problem:** The inspector panel's event cards (`.sky-ev-clickable`) are `<div>` elements with click handlers:
```js
html += '<div class="sky-ev sky-ev-clickable" data-evt-title="..." data-evt-time="..." data-evt-desc="...">'
```

They have:
- No `role="button"`
- No `tabindex="0"`
- No `keydown` handler for Enter/Space
- No `aria-label` describing the event

**Impact:** Keyboard users cannot access event details. Screen reader users cannot interact with cards.

**Recommendation:** Use `<button type="button" class="sky-ev sky-ev-clickable">` instead of `<div>`, or add `role="button" tabindex="0"` + `keydown` handler.

### 2.6 No `prefers-reduced-motion` Handling

**Problem:** The inspector panel has animations that run unconditionally:
- `skyPulse` animation on sun/moon dots
- `fadeInUp` animation on event cards
- `moonPulse` animation on moon indicator

The CSS has no `@media (prefers-reduced-motion: reduce)` block.

**Impact:** Users with vestibular disorders experience unwanted motion. The timeline plugin (`_skytimeline.css`) also lacks this handling, but `CelestialOutlookPanel.html` correctly includes it.

**Recommendation:** Add a `prefers-reduced-motion` block to `SkytimePanel.css`:
```css
@media (prefers-reduced-motion: reduce) {
  .sky-sun, .sky-moon, .sky-ev { animation: none !important; }
  .sky-cursor, .sky-cursor-tip { transition: none !important; }
}
```

### 2.7 Stale Data with No Freshness Indicator

**Problem:** `_readSkyData()` reads from:
1. `AstroEventsService.getSunTimes()` (live if available)
2. `localStorage.getItem('td_astro_events')` (potentially stale)

There is no timestamp check, no "Last synced" indicator, and no auto-refresh on mount.

**Impact:** Users may see outdated sunrise/sunset times if the cache is old. The inline celestial card correctly shows "Data is older than 5 months" — the Skytime panel should have similar freshness logic.

**Recommendation:** Store a timestamp with cached data (`td_astro_events_ts`) and show a freshness indicator when data is > 1 hour old.

### 2.8 Detail Subpanel Has Generic, Non-Specific Text

**Problem:** `_openSkyDetailSubpanel` (MJS line 293) builds a detail subpanel with:
- Title: event name
- Time: event time
- Description: **hardcoded** "Sky transition window for photography and trail navigation." for ALL events

A sunrise event, sunset event, and moonrise event all show the same generic description.

**Impact:** The detail subpanel adds no information beyond what the card already shows.

**Recommendation:** Populate descriptions with event-specific data:
- Sunrise: "Sun appears above horizon. Golden hour begins approximately [time]."
- Sunset: "Sun dips below horizon. Civil twilight ends approximately [time]."
- Moonrise: "Moon becomes visible above horizon. Phase: [phase]. Illumination: [X]%."
- Solar Noon: "Sun reaches highest elevation today. Shadow length at minimum."

---

## 3. Feature Deep-Dive

### 3.1 Existing Feature Inventory

| Feature | Inspector Panel | Widget | Timeline Card | Notes |
|---|---|---|---|---|
| Day navigation (prev/today/next) | ✅ | ❌ | ❌ | Inspector only |
| 24h elevation chart | ✅ (SVG) | ✅ (mini) | ✅ (horizontal track) | Different implementations |
| Sun arc animation | ✅ | ✅ | ✅ | All three have it |
| Moon arc animation | ✅ | ✅ | ✅ | All three have it |
| Interactive hover cursor | ✅ | ❌ | ❌ | Inspector only |
| Moon phase ring | ✅ | ✅ | ❌ | Inspector + widget |
| Phase bar (night/twilight/golden/day) | ✅ | ❌ | ✅ | Inspector + timeline |
| Event cards (clickable) | ✅ (8 events) | ❌ | ❌ | Inspector only |
| Detail subpanel | ✅ (generic text) | ❌ | ❌ | Inspector only |
| Calendar export | ❌ | ❌ | ❌ | Missing in all |
| Search/filter | ❌ | ❌ | ❌ | Missing in all |
| Mission-aware grouping | ❌ | ❌ | ✅ | Timeline only |
| Visibility score | ❌ | ❌ | ✅ (Excellent/Good/Poor) | Timeline only |
| Drag-to-scroll timeline | ❌ | ❌ | ✅ | Timeline only |
| Fullscreen toggle | ✅ | ❌ | ✅ | Inspector + timeline |
| Pro-only gating | ❌ | ❌ | ❌ | Not implemented in any |
| `prefers-reduced-motion` | ❌ | ❌ | ❌ | Missing in all |
| Accessibility (keyboard/ARIA) | ❌ | ❌ | ✅ (basic) | Timeline card has some |
| Data freshness indicator | ❌ | ❌ | ❌ | Missing in all |
| Location-aware enrichment | ❌ | ❌ | ❌ | Missing in all |
| Golden hour windows | ✅ (single time) | ❌ | ✅ (AM + PM ranges) | Timeline is better |
| Dawn/dusk events | ✅ | ❌ | ✅ | Timeline has more detail |

### 3.2 Missing Feature Details

#### A. No Horizontal Timeline in Inspector Panel

The mockup's signature element is a **24h horizontal timeline** (`sky-track`) with:
- A gradient background representing day/night/twilight/golden phases
- Time markers at sunrise, noon, sunset
- Sun position dot animated along the arc
- Moon position dot (optional)
- Event markers positioned at their actual times

The inspector panel has vertical sun/moon arcs but no horizontal timeline. The timeline plugin (`SkyTimelineUI`) has this but is only accessible via the `SkyTimelineCard` component in the trip view, not from the inspector.

**What's missing:**
- Horizontal drag-to-scroll timeline
- Hour-by-hour breakdown
- Mission-window anchoring (timeline anchored to trip start)
- Dynamic gradient background

#### B. No Golden Hour Range Display

The inspector panel shows a single "Golden Hour" time. The mockup and timeline plugin show **two golden hour windows**:
- Golden AM: sunrise + [duration]
- Golden PM: sunset - [duration]

The timeline plugin computes this dynamically based on latitude and solar declination (`goldenWindow = Math.min(10800, 3600 / Math.max(0.1, solarFactor))`).

#### C. No Visibility Score or Stargaze Quality

The timeline plugin computes a visibility score (0-100) for each hour, accounting for:
- Cloud cover
- Moon brightness
- Fog/rain/storms
- Night darkness penalty

This produces an overall "Excellent/Good/Poor" stargaze rating. The inspector panel has no such assessment.

#### D. No Event Descriptions Beyond Generic Text

The inspector panel's event cards show:
- Icon + name
- Time
- One-line subtext (e.g., "Sun up", "Moon down")

The detail subpanel shows generic text for ALL events. The timeline plugin shows richer descriptions like "First light (dawn)" with degree-based context ("18° below").

#### E. No Calendar Export

None of the three implementations offer calendar export. The celestial and lunar panels both have per-event Google Calendar/ICS buttons. The Skytime panel should offer:
- "Export today's sky events" (ICS)
- "Add golden hour to calendar" (per-event)

#### F. No Search or Filter

Users cannot search for specific events or filter by type (sun-only, moon-only, transitions). The inspector panel shows all 8 events in a fixed order.

#### G. No Location-Aware Enrichment

The panel reads the user's home location but does not use it to:
- Compute accurate sun times (it falls back to approximations if `AstroEventsService` is unavailable)
- Adjust moonrise/moonset for the user's longitude
- Show "Visible from your location" for events

#### H. No Multi-Day Forecast

The inspector panel has day navigation (prev/today/next) but each day is independent. The timeline plugin is anchored to a single day. There is no 3-day or 7-day forecast view.

---

## 4. UI / UX Deficiencies

### 4.1 Inspector Panel Looks Like a Data Table, Not a Sky Experience

The inspector panel's layout is functional but uninspiring:
- White/gray stat pills in a row
- Two SVG arcs stacked vertically
- A phase bar
- A 2-column grid of cards

The mockup shows a more immersive experience with:
- A large horizontal sky track with gradient
- Time labels along the bottom
- Event cards with color-coded left borders
- A hero-style header with location context

**Recommendation:** Redesign the inspector panel to match the mockup's visual language, using the timeline plugin's gradient track as the centerpiece.

### 4.2 No Visual Hierarchy for Important Events

All 8 event cards have equal visual weight. A total solar eclipse (if it were shown) would look identical to a regular sunset. The timeline plugin solves this with:
- Color-coded event types
- Visibility score badges
- Mission-aware grouping

**Recommendation:** Add visual hierarchy to event cards:
- Solar Noon: cyan accent
- Sunrise/Sunset: amber accent
- Moonrise/Moonset: purple accent
- Golden Hour: gold accent with "PHOTOGRAPHY" tag

### 4.3 Phase Bar Lacks Labels

The phase bar shows colored segments but has no labels. Users must guess which segment is "twilight" vs "golden hour" vs "daylight."

**Recommendation:** Add a legend row or tooltip labels to the phase bar, matching the mockup.

### 4.4 Day Navigation is Hidden in Condensed View

In condensed mode, the day navigation buttons (Prev/Today/Next) are present but small. The mockup shows them as prominent controls in the header.

**Recommendation:** Make day navigation more prominent in condensed view, matching the mockup's header layout.

### 4.5 No "Open Full Skyline" CTA in Mockup Position

The inspector panel has an "Open Full Skyline" button at the bottom. The mockup shows a "Full timeline →" link in the condensed view header.

**Recommendation:** Move the full-view CTA to the condensed header, matching the mockup.

### 4.6 No Location Context

The mockup header shows "Today · Mt. Whitney" as a subtitle. The inspector panel shows no location context — just the date.

**Recommendation:** Add location name/subtitle to the panel header using `globalLocationStore.getHomeLocationFlat()`.

### 4.7 Event Cards Show Emoji as Icon, Not Type Icon

The inspector panel uses the first word of the event name as the icon (e.g., "🌅" for Sunrise, "🌙" for Moonrise). The mockup uses more specific icons and color-coded left borders.

**Recommendation:** Use consistent icon mapping:
- Dawn: 🌄
- Sunrise: 🌅
- Golden Hour: ✨
- Solar Noon: ☀️
- Moonrise: 🌙
- Sunset: 🌇
- Dusk: 🌆
- Moonset: 🌙

### 4.8 No Error State

If `AstroEventsService` is unavailable and localStorage is empty, the panel shows fallback "—" values for all times. There is no error message or retry button.

**Recommendation:** Show an error state with a retry button when data cannot be loaded.

---

## 5. Accessibility Gaps

| Issue | Location | Severity |
|---|---|---|
| Event cards are `<div>` with click handlers — no `role`/`tabindex`/`keydown` | Inspector panel | High |
| Detail subpanel lacks `role="dialog"` / `aria-modal` | Inspector panel | Medium |
| No `aria-label` on interactive sun arc or moon arc | Inspector panel | Medium |
| Day navigation buttons lack `aria-label` with context ("Viewing Jul 30") | Inspector panel | Medium |
| No `prefers-reduced-motion` handling | All implementations | Medium |
| Phase bar has no `aria-label` describing segments | Inspector panel | Low |
| Event card time values lack `aria-label` context | Inspector panel | Low |
| Widget card has `cursor:pointer` but no keyboard handler | SkylineWidget | Medium |
| Timeline card has `role="button"` + `tabindex` + `keydown` ✅ | SkyTimelineCard | Good |
| Inspector panel has NO escape-to-close | Inspector panel | Medium |
| No skip link or landmark roles (`role="region"`) | Inspector panel | Medium |

---

## 6. Feature Gaps (vs. Mockup + User Expectations)

### 6.1 No Horizontal Timeline View

The mockup's primary visual is a horizontal 24h sky track with gradient background and event markers. The inspector panel shows vertical arcs instead.

**Recommendation:** Add a 4th view mode ("Timeline") to the inspector panel, or restructure the full view to use the horizontal timeline as the hero element.

### 6.2 No "Add to Calendar" for Sky Events

Users cannot export sunrise, sunset, golden hour, or moon events to their calendar. The celestial and lunar panels both offer calendar export.

**Recommendation:** Add per-event calendar buttons in the detail subpanel, or a bulk "Export today's sky events" ICS button in the header.

### 6.3 No Golden Hour Duration Display

The inspector panel shows a single "Golden Hour" time. The timeline plugin shows two windows (AM + PM) with computed duration based on latitude.

**Recommendation:** Show both golden hour windows with start/end times in the inspector panel.

### 6.4 No Visibility Score

The timeline plugin computes an hourly visibility score and an overall "Excellent/Good/Poor" rating. The inspector panel has no such assessment.

**Recommendation:** Add a stargaze quality badge to the inspector panel's hero section, using the timeline plugin's visibility algorithm.

### 6.5 No Mission-Window Anchoring

The timeline plugin anchors its timeline to the mission start time (`MissionWindowService.getAnchorTimestamp`). The inspector panel always shows the current day.

**Recommendation:** When a trip is active, anchor the inspector panel's timeline to the trip start date instead of today.

### 6.6 No Drag-to-Scroll Timeline

The timeline plugin supports horizontal drag-to-scroll with snap points. The inspector panel's elevation chart is static.

**Recommendation:** Add drag-to-scroll behavior to the inspector panel's elevation chart, or replace it with the timeline plugin's interactive track.

---

## 7. Making It More Interactive

### 7.1 Current Interactive Elements

| Element | Interaction | Depth |
|---|---|---|
| Day nav buttons | Click → change day | Basic |
| Event cards | Click → detail subpanel | Surface-level (generic text) |
| Open Full Skyline button | Click → fullscreen | Basic |
| Elevation chart hover | Mousemove → cursor + tooltip | Good |
| Timeline card | Click → fullscreen | Basic |
| Widget card | Click → open skytime panel | Basic |

### 7.2 Proposed Interactive Enhancements

#### A. Horizontal Timeline View

Replace the vertical arc layout with a **horizontal 24h timeline** matching the mockup and timeline plugin:

```html
<div class="sky-track" role="img" aria-label="24-hour sky timeline">
  <svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none">
    <defs>
      <linearGradient id="skyTrackGrad" x1="0" y1="0" x2="1" y2="0">
        <!-- Dynamic stops based on sunrise/sunset -->
      </linearGradient>
    </defs>
    <path d="M2,38 Q50,-8 98,38" fill="none" stroke="url(#skyTrackGrad)" />
  </svg>
  <div class="sky-horizon"></div>
  <div class="sky-sun" style="left:62%; top:30%;"></div>
  <div class="sky-moon" style="left:25%; top:45%;"></div>
</div>
<div class="sky-labels">
  <span>00:00</span>
  <span>06:20 ↑</span>
  <span>13:03 noon</span>
  <span>19:46 ↓</span>
  <span>24:00</span>
</div>
```

Add drag-to-scroll with momentum and snap-to-hour.

#### B. Event Enrichment

Populate event cards and detail subpanel with specific data:

```js
function _getEventDescription(type, time, sky) {
  switch (type) {
    case 'Sunrise':
      return 'Sun appears above horizon. Golden hour begins at ' + sky.goldenHour + '.';
    case 'Sunset':
      return 'Sun dips below horizon. Civil twilight ends at ' + sky.dusk + '.';
    case 'Golden Hour':
      return 'Warm light window ideal for photography. Sun angle < 10°.';
    case 'Solar Noon':
      return 'Sun reaches highest elevation (+' + _elevationAt(12, sky.sunrise, sky.sunset) + '°). Shadows at minimum length.';
    case 'Moonrise':
      return 'Moon above horizon. Phase: ' + sky.moonPhase + ' (' + sky.moonIllum + '% illuminated).';
    case 'Moonset':
      return 'Moon below horizon. Next rise at ' + sky.moonrise + ' tomorrow.';
    default:
      return 'Sky transition window.';
  }
}
```

#### C. Calendar Export

Add per-event and bulk ICS export:

```js
function _exportEventICS(title, time, description) {
  var ics = 'BEGIN:VEVENT\n'
    + 'DTSTART:' + formatICSDate(time) + '\n'
    + 'SUMMARY:' + title + '\n'
    + 'DESCRIPTION:' + description + '\n'
    + 'END:VEVENT';
  downloadBlob(ics, 'sky-event.ics');
}
```

Add a calendar icon button to each event card and a "Export all" button in the header.

#### D. Visibility Score Badge

Compute and display a stargaze quality badge:

```js
function _computeVisibilityScore(sky, hourly) {
  var score = 100;
  var moonBrightness = 1 - (2 * Math.abs(0.5 - (sky.moonIllum / 100)));
  score += Math.round(15 * moonBrightness);
  score -= 40; // night penalty
  return Math.max(0, Math.min(100, score));
}
```

Display as: 🌌 Excellent (85–100) | 👁️ Good (65–84) | 🌥️ Poor (< 65)

#### E. Location-Aware Sun/Moon Times

When home location is available, compute precise sun/moon times instead of using approximations. Show "Computed for [location name]" in the header.

#### F. Event Reminders

Add a "🔔 Remind me" button on each event card that creates a calendar event for the event time.

#### G. Search/Filter

Add a search input and filter chips (All / Sun / Moon / Transitions) to the inspector panel's toolbar.

---

## 8. External Resource Links

### 8.1 Current State

None of the three implementations have external links.

### 8.2 Proposed External Links

Add a **"📚 Resources"** collapsible section in the inspector panel's detail subpanel and hero overflow menu:

| Label | URL | Purpose |
|---|---|---|
| "Sunrise/Sunset Calendar" | `https://www.timeanddate.com/sun/` | Daily sun/moon tables |
| "Moon Phase Calendar" | `https://www.timeanddate.com/moon/` | Monthly moon phases |
| "TheSkyLive" | `https://theskylive.com/` | Planet positions, sky maps |
| "NASA Sun" | `https://solarsystem.nasa.gov/sun/` | Solar data and imagery |
| "USNO Astronomical Data" | `https://aa.usno.navy.mil/data/` | Official sun/moon tables |
| "PhotoPills" | `https://www.photopills.com/calculators/moon-phase` | Photography planning |
| "Heavens-Above" | `https://www.heavens-above.com/` | Satellite/ISS tracking |

### 8.3 Implementation Pattern

Add a `SKY_RESOURCES` map in `SkytimePanel.mjs`:

```js
var SKY_RESOURCES = [
  { label: 'Time & Date Sun', url: 'https://www.timeanddate.com/sun/', icon: '☀️' },
  { label: 'Moon Phase Calendar', url: 'https://www.timeanddate.com/moon/', icon: '🌙' },
  { label: 'TheSkyLive', url: 'https://theskylive.com/', icon: '🌌' },
  { label: 'NASA Sun', url: 'https://solarsystem.nasa.gov/sun/', icon: '🛰️' },
  { label: 'USNO Data', url: 'https://aa.usno.navy.mil/data/', icon: '📡' }
];
```

Render in the detail subpanel:

```html
<div class="sky-resources">
  <div class="sky-resources-toggle" onclick="this.nextElementSibling.hidden = !this.nextElementSibling.hidden">
    📚 Learn more about sky data
  </div>
  <div class="sky-resources-list" hidden>
    <a href="..." target="_blank" rel="noopener">☀️ Time & Date Sun</a>
    ...
  </div>
</div>
```

---

## 9. Additional UX Details

### 9.1 Micro-Interactions

| Current | Proposed |
|---|---|
| Sun/moon dots pulse continuously | Pulse only when above horizon; stop when below |
| Event card hover: `translateY(-1px)` | Add a subtle left-border color flash matching event type |
| Elevation cursor: instant show/hide | Add 100ms fade transition |
| Day nav: instant re-render | Add 150ms loading state on active button |
| Phase bar: static segments | Animate segment width changes when day changes |
| Widget click: instant panel switch | Add brief hover state before click feedback |

### 9.2 Information Density

The inspector panel shows 8 event cards in a 2-column grid. The timeline plugin shows a single horizontal track with event markers.

**Recommendations:**
- In condensed view, show only 4 key events (Sunrise, Sunset, Moonrise, Moonset)
- In full view, show all 8 events in the grid
- Add a density toggle: "Compact" (smaller cards, more visible) / "Comfortable" (larger cards, less scrolling)

### 9.3 Contextual Awareness

| Context | Suggested Adaptation |
|---|---|
| User has an active trip | Anchor timeline to trip start date, show trip-overlap events |
| Nighttime | Highlight moon events, show moon position prominently |
| Daytime | Highlight sun events, show solar noon elevation |
| Moon is full | Show "🌕 Full Moon — excellent stargazing" badge |
| Moon is new | Show "🌑 New Moon — darkest skies" badge |
| Event is within 1 hour | Add "NOW" badge with pulse animation |
| User is offline | Show cached data with "Last synced [timestamp]" |
| Data is stale (> 12h) | Show warning chip with refresh button |

### 9.4 Data Freshness

| Source | TTL | Stale Warning |
|---|---|---|
| Inspector panel | Indefinite (localStorage) | ❌ No warning |
| Widget | Indefinite (localStorage) | ❌ No warning |
| Timeline plugin | None (uses passed-in hourly) | ❌ No warning |

**Recommendation:** All three implementations should timestamp their cached data and show freshness indicators.

### 9.5 Event Series / Recurring Events

Sun and moon events recur daily. The current code treats each day independently with no awareness of patterns.

**Recommendation:** Show recurrence context:
- "Sunrise 6:20 (6:18 yesterday, 6:22 tomorrow)"
- "Moonrise 22:48 (waxing gibbous — 72% illuminated)"

---

## 10. Code Quality Issues

### 10.1 Massive Inline HTML String Concatenation

`SkytimePanel.mjs` builds the entire panel HTML via string concatenation (`_buildHtml` returns a 500+ line string). This is hard to read, debug, and maintain.

**Impact:** 
- No syntax highlighting for HTML
- Easy to introduce XSS bugs (though `_esc` is used)
- Hard to add conditional sections

**Recommendation:** Use DOM API (`document.createElement`) like `SkyTimelineUI` and `CelestialOutlookPanel.html` do, or at minimum break the HTML builder into smaller functions per section.

### 10.2 Duplicated Sun/Moon Data Reading

`_readSkyData()` exists in:
- `SkytimePanel.mjs` (lines 51-125)
- `SkylineWidget.mjs` (lines 68-160)

Both read from the same sources (`AstroEventsService`, `localStorage`) with nearly identical fallback logic.

**Recommendation:** Extract to a shared `SkyDataReader.mjs`.

### 10.3 Duplicated Sun Arc Rendering

`_buildSunArc()` in `SkytimePanel.mjs` (lines 147-172) and the sun arc in `SkylineWidget.mjs` (lines 177-183) produce nearly identical SVG output with different inline styles.

**Recommendation:** Extract to a shared `SkyArcRenderer.mjs`.

### 10.4 Inline Styles in Event Cards

Event card styles are injected inline:
```js
'<div class="sky-event-icon-wrap" style="background:' + c + '20;border:1px solid ' + c + '40;">'
'<div class="sky-event-time" style="color:' + c + '">'
```

These should be CSS classes with `var(--token)` colors.

### 10.5 No `prefers-reduced-motion` in Any Implementation

None of the three Skytime implementations respect `prefers-reduced-motion`. The celestial inline card correctly includes it.

### 10.6 `_buildSkyStyle` Returns Empty String

`_buildSkyStyle()` (MJS line 143-145) returns `''` — it is defined but unused. Dead code.

### 10.7 `_hasHomeLocation` Has Inverted Logic

```js
function _hasHomeLocation() {
  // ...
  if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return true;
  // ...
  return true;  // BUG: should return false
}
```

Returns `true` even when location is NOT set (fallthrough case).

### 10.8 Hardcoded Fallback Times

```js
var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
var setH = _parseTimeToHours(sky.sunset) || 21.53;
var moonriseH = _parseTimeToHours(sky.moonrise) || 20.37;
var moonsetH = _parseTimeToHours(sky.moonset) || 8.75;
```

These hardcoded fallbacks (7.23 = 7:14 AM, 21.53 = 9:32 PM, etc.) are used when data is unavailable but are never shown to the user. They should be replaced with computed approximations based on location and date.

---

## 11. Mockup Compliance Gaps

| Mockup Requirement | Inspector Panel | Widget | Timeline Card | Status |
|---|---|---|---|---|
| Horizontal 24h sky track | ❌ (vertical arcs) | ❌ (mini arc) | ✅ (horizontal) | Partial |
| Gradient day/night track | ❌ | ❌ | ✅ | Gap |
| Time labels (00:00 → 24:00) | ❌ | ❌ | ✅ | Gap |
| Event markers on timeline | ❌ | ❌ | ✅ (limited) | Partial |
| Phase bar with legend | ✅ (no labels) | ❌ | ✅ (no legend) | Partial |
| Day navigation in header | ✅ (condensed) | ❌ | ❌ | Partial |
| Location subtitle ("Today · Mt. Whitney") | ❌ | ❌ | ❌ | Gap |
| "Full timeline →" link | ✅ ("Open Full Skyline") | ❌ | ✅ | Aligned |
| Condensed: mini stats | ✅ | ✅ | ❌ | Aligned |
| Condensed: sun path preview | ✅ | ✅ | ❌ | Aligned |
| Full: detailed event grid | ✅ | ❌ | ❌ | Partial |
| Golden hour windows (AM + PM) | ❌ (single time) | ❌ | ✅ | Gap |
| Visibility score | ❌ | ❌ | ✅ | Gap |
| Pro-only gating | ❌ | ❌ | ❌ | Gap |
| Calendar export | ❌ | ❌ | ❌ | Gap |
| Search/filter | ❌ | ❌ | ❌ | Gap |

---

## 12. Recommendations by Priority

### P0 — Fix Before Next Ship

1. **Fix `_hasHomeLocation` inverted return** — MJS line 49 returns `true` when location is NOT set. Should return `false`.
2. **Extract shared `SkyEngine.mjs`** — consolidate sun/moon calculations, elevation curves, and phase bars across all three implementations.
3. **Replace inline styles with CSS classes** — extract all inline styles from `SkytimePanel.mjs` to `SkytimePanel.css` using `.sky-*` prefix and `var(--token)`.

### P1 — Next Sprint

4. **Add horizontal timeline view** to inspector panel — port `SkyTimelineUI`'s track into the panel's full view.
5. **Add event-specific descriptions** — replace hardcoded generic text in `_openSkyDetailSubpanel` with computed descriptions per event type.
6. **Add accessibility to event cards** — use `<button>` instead of `<div>`, add `aria-label`, `keydown` handler.
7. **Add `prefers-reduced-motion`** to all three implementations' CSS.
8. **Add "Add to Calendar" buttons** — per-event ICS export in detail subpanel.

### P2 — Backlog

9. **Add visibility score** — compute and display stargaze quality badge.
10. **Add golden hour ranges** — show AM + PM windows with duration.
11. **Add search/filter** — filter chips for Sun/Moon/Transitions + search input.
12. **Add location-aware enrichment** — show "Computed for [location]" and adjust times for longitude.
13. **Add mission-window anchoring** — align timeline to trip start when active.
14. **Add external resource links** — per-event-type links in detail subpanel.

---

## 13. Quick Wins (< 1 Hour Each)

| Win | File | Change |
|---|---|---|
| Fix `_hasHomeLocation` return | `SkytimePanel.mjs:49` | Change `return true` to `return false` |
| Add `role="button"` + `tabindex` to event cards | `SkytimePanel.mjs:358-362` | Replace `<div class="sky-ev-clickable">` with `<button type="button" class="sky-ev-clickable">` |
| Add `prefers-reduced-motion` block | `SkytimePanel.css` | Append media query disabling animations |
| Replace hardcoded colors with CSS vars | `SkytimePanel.mjs:164-171` | Use `var(--sky-sun)` etc. in inline styles or extract to CSS |
| Add `aria-label` to day nav buttons | `SkytimePanel.mjs:332-336` | Add `aria-label="Viewing [date]"` |
| Add location subtitle to header | `SkytimePanel.mjs:323-329` | Add "Today · [location name]" subtitle |
| Remove dead `_buildSkyStyle` function | `SkytimePanel.mjs:143-145` | Delete unused function |
| Add error state + retry | `SkytimePanel.mjs:51-125` | Show error message when all data sources fail |

---

## 14. Files Reviewed

- `src/panels/SkytimePanel.mjs` (547 lines)
- `src/panels/SkytimePanel.css` (128 lines)
- `src/components/SkyTimelineCard.html` (36 lines)
- `src/views/SkyTimelineUI.mjs` (666 lines)
- `src/views/widgets/SkylineWidget.mjs` (246 lines)
- `src/styles/styles/_skytimeline.css` (211 lines)
- `src/styles/styles/_skytimeline-card.css` (123 lines)
- `src/views/index-shell.html` (lines 1143-1145, 1210, 1239)
- `src/shell/InspectorSlot.mjs` (~750 lines)
- `src/shell/chrome/RailMounts.mjs` (~500 lines)
- `src/views/TripMainView.html` (~400 lines)
- `src/panels/panel-content.tests.js` (lines 172, 182-209)
- `proposal/dashboard_mockup.html` (lines 9853-9957)
- `proposal/checklists/panels.md` (lines 180, 197-219)
- `proposal/checklists/dashboard.md` (lines 128, 316)

---

## 15. Related Audits

- `proposal/lunar_panel_uiux_review.md` — Lunar Forecast Panel audit
- `proposal/celestial_panel_uiux_review.md` — Celestial Outlook Panel audit
