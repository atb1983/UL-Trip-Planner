# Celestial Outlook Panel — UI/UX Review & Gap Analysis

**Date:** 2026-07-30  
**Scope:** `src/panels/CelestialOutlookPanel.mjs`, `src/panels/CelestialOutlookPanel.css`, `src/components/CelestialOutlookPanel.html`, `src/services/AstroEventsService.mjs`, `src/presenters/AstroEventsPresenter.mjs`  
**Mockup reference:** `proposal/dashboard_mockup.html#sheet-celestial`, `proposal/checklists/panels.md#panel-8`

---

## 1. Executive Summary

The Celestial Outlook feature exists as **two complementary but divergent implementations**:

| Implementation | File | Scope | Data source |
|---|---|---|---|
| Inspector-slot panel | `CelestialOutlookPanel.mjs` (1,058 lines) | Date/Grid/Table views, range selector, sortable table, detail subpanel | `window.lastApiResult.weather.astroEvents` + localStorage fallbacks |
| Inline briefing card | `CelestialOutlookPanel.html` (1,315 lines) | Mission-aware event list with trip-overlap grouping, sky tiles, search highlighting | `window.cachedRpc('getAstroEventsData', ...)` (12h TTL) + eager paint |

Unlike the lunar panel (which has 3 overlapping implementations with inconsistent data), the celestial panel has **2 implementations that complement each other** — the inspector panel provides rich data manipulation (3 views, sorting, range filtering), while the inline card provides mission-aware UX (trip grouping, countdown badges, sky tiles). However, they diverge in theme, data freshness strategy, and feature completeness.

**Key theme inconsistency:** Both panels use **cyan** (`--accent`), which is consistent with the app's token system but makes the two space-themed panels visually indistinguishable in the rail.

---

## 2. Critical Issues

### 2.1 Two Implementations with Diverging UX Patterns

**Problem:** The inspector panel and inline briefing card have different interaction models for the same data:

| Feature | Inspector Panel | Inline Briefing Card |
|---|---|---|
| View modes | Date / Grid / Table | Single vertical list |
| Range selector | 1M / 3M / 6M / 12M | Fixed 180-day track |
| Event grouping | By month | By trip context (past/before/during/after) |
| Search | Naive text match | Regex highlight |
| Detail subpanel | Generic hardcoded text | None (card IS the detail) |
| Calendar export | Google Calendar link per event | `globalExecuteCalendarAdd` + ICS fallback |
| Trip integration | "Plan Trip" button | Mission-aware grouping + trip-overlap pill |
| Escape-to-close | ❌ | ✅ |
| `prefers-reduced-motion` | ❌ | ✅ |
| Retry on error | ❌ | ✅ |
| Stale data warning | ❌ | ✅ (>5 months) |

**Impact:** Users get a different experience depending on where they access celestial data. The inspector panel feels like a data table; the inline card feels like a mission briefing.

**Recommendation:** Decide on a canonical surface. If the inspector panel wins, port the inline card's mission-aware grouping, countdown badges, sky tiles, and escape-to-close into it. If the inline card wins, port the 3 view modes and range selector.

### 2.2 Inspector Panel Uses Stale Client-Side Cache by Default

**Problem:** `_celestialPanelReadEvents()` (MJS line 123) reads from `window.lastApiResult.weather.astroEvents` and localStorage fallbacks (`td_astro_events`, `insp_cache_astro`). It never calls `_fetchCelestialEvents()` unless the cache is empty. The inline card calls `window.cachedRpc('getAstroEventsData', ...)` with a 12-hour TTL.

**Impact:** The inspector panel can show events that are days or weeks stale if the user hasn't triggered a refresh. The inline card auto-refreshes on mount.

**Recommendation:** The inspector panel should call `_fetchCelestialEvents(false)` on mount (same as the inline card) and use the cached data as an eager-paint optimization, not as the primary source.

### 2.3 Promise Bug in `celestialPanelMount`

**Problem:** At MJS line 654–658:
```js
var events = _celestialPanelReadEvents();
if (!events || events.length === 0) {
  events = _fetchCelestialEvents(false);  // Returns Promise!
}
```

When the cache is empty, `_fetchCelestialEvents(false)` returns a `Promise`, but the code immediately treats `events` as an array. The panel renders with `events.length === undefined`, producing an empty panel. The Promise resolves later but the panel has already rendered.

**Impact:** Users with no cached celestial data see an empty panel with no loading state and no error message.

**Recommendation:** Chain the fetch:
```js
var events = _celestialPanelReadEvents();
if (!events || events.length === 0) {
  var self = this;
  _fetchCelestialEvents(false).then(function(fresh) {
    events = fresh;
    celestialPanelMount(slotEl, props);
  });
  return;
}
```

### 2.4 Detail Subpanel Has Hardcoded Generic Text

**Problem:** `_openCelestialEventDetail` (MJS line 610) builds a detail subpanel with:
- Description: `_celDescTranslated(S, eventObj)` — a one-line type-based template
- Dark-Sky Recommendation: **hardcoded** "Best viewed in Bortle 1–4 zones away from city light pollution. Peak viewing between midnight and twilight."
- ZHR: only shown for meteor showers

These are **not derived from the event data**. A solar eclipse event shows the same "Bortle 1–4" text as a meteor shower. There is no magnitude detail, no duration, no visibility path, no location-specific obscuration.

**Impact:** The detail subpanel adds no information beyond what the event card already shows. Users clicking "Inspect" get generic advice, not event-specific data.

**Recommendation:** Populate the detail subpanel with event-specific fields:
- Eclipse: magnitude, obscuration %, visibility path, duration, glasses recommendation
- Meteor shower: ZHR, radiant constellation, best viewing window, moon interference note
- NEO: distance (km), approach velocity, estimated diameter
- Planet: elongation, magnitude, angular size, best viewing time
- Moon: phase, illumination %, rise/set times

### 2.5 No Timeline Visual in Either Implementation

**Problem:** The mockup (`#sheet-celestial`) shows a **vertical timeline** with a central line and event cards positioned along it. Neither implementation renders a timeline:
- Inspector panel: 3 flat view modes (date list, grid cards, table rows) — no connecting line, no visual chronology
- Inline card: vertical list with month/trip-context headers — no timeline spine

**Impact:** Users cannot visually scan the temporal distribution of events. A timeline makes it obvious when events cluster (e.g., "3 events in September") and how far apart they are.

**Recommendation:** Add a timeline view (4th view mode in inspector panel) with a vertical line and event cards positioned at their actual date intervals, matching the mockup's visual language.

### 2.6 Mockup's "Add to Calendar" is Global, Not Per-Event

**Problem:** The mockup header shows a single **"📅 Add to calendar"** button that presumably exports all events. The inspector panel has per-event "Add to Google Calendar" buttons in the detail subpanel. The inline card has per-event calendar buttons on each card. Neither has a bulk-export action in the panel header.

**Impact:** Users who want all events in their calendar must click 7+ individual buttons.

**Recommendation:** Add a bulk "Add all to calendar" / "Export .ics" button in the panel header (matching the mockup).

---

## 3. Feature Deep-Dive

### 3.1 Existing Feature Inventory

| Feature | Inspector Panel | Inline Briefing Card | Notes |
|---|---|---|---|
| Event list | ✅ (3 views) | ✅ (single list) | |
| Date/Grid/Table toggle | ✅ | ❌ | Inspector only |
| Range selector (1M–12M) | ✅ | ❌ (fixed 180d) | Inspector only |
| Category filter chips | ✅ (All/Meteors/Moon/Eclipses) | ✅ (All/Meteors/Eclipses/NEOs) | Slightly different sets; both missing Sun |
| Search | ✅ (naive text) | ✅ (regex highlight) | Inline is better |
| Sortable table | ✅ | ❌ | Inspector only |
| Detail subpanel | ✅ (generic text) | ❌ | |
| Calendar export | ✅ (Google Calendar per event) | ✅ (ICS + `globalExecuteCalendarAdd`) | |
| "Plan Trip" button | ✅ | ❌ | Inspector only |
| Mission-aware grouping | ❌ | ✅ (past/before/during/after) | Inline only |
| Trip-overlap pill | ❌ | ✅ (🌟 TRIP badge) | Inline only |
| Countdown badges | ❌ | ✅ (today/1d/7d/30d) | Inline only |
| Sky tiles (sun/moon/stargaze) | ✅ (Tonight's Sky) | ✅ (hero sky tiles) | Inspector missing stargaze quality |
| Stargaze quality | ❌ | ✅ (Excellent/Good/Moonlit) | Inline only |
| Eager paint from cache | ❌ | ✅ | Inline reads `lastApiResult` |
| Refresh button | ✅ (overflow menu) | ✅ (hero button) | |
| Range persistence | ✅ (localStorage) | ❌ | Inspector only |
| Escape-to-close | ❌ | ✅ | Inline only |
| Search highlight | ❌ | ✅ (regex match) | Inline only |
| Retry on error | ❌ | ✅ | Inline only |
| Stale data warning | ❌ | ✅ (>5 months) | Inline only |
| Loading spinner | ✅ | ✅ | |
| Empty state | ✅ (generic) | ✅ (differentiated) | Inline is better |
| External sky links | ❌ | ✅ (TheSkyLive / NASA Eyes) | Inline only |
| Copy to clipboard | ✅ (detail subpanel missing) | ✅ (per-card) | Inline only |
| `prefers-reduced-motion` | ❌ | ✅ | Inline only |
| Weekday + countdown on cards | ❌ | ✅ | Inline only |
| Trip-overlap card accent | ❌ | ✅ (cyan glow + thicker border) | Inline only |

### 3.2 Missing Feature Details

#### A. No Timeline Visual

The mockup's signature element is a **vertical timeline** (`cel-timeline`) with:
- A central vertical line
- Event cards positioned at date-specific vertical positions
- Date badges on the left, event cards on the right
- Color-coded event types (cyan=default, purple=meteor, amber=eclipse, green=equinox)

Neither implementation renders a timeline. The inspector panel's date view is a flat list with month headers. The inline card's list is also flat with trip-context headers.

**Why this matters:** A timeline is the standard UX pattern for chronologically-ordered events. It lets users:
- See clustering (multiple events in one month)
- Judge relative timing (how far until the next event)
- Scan quickly (the eye follows the line)

#### B. No Sun/Eclipse/Equinox Specific Data

The mockup shows events with rich descriptions:
- "Peak illumination at 04:14 UTC. Best viewing after moonrise (21:32 local)."
- "Up to 100 meteors/hour at peak. Best viewing in the Northern Hemisphere. New moon = dark skies ideal."
- "Visible from Europe, Africa, Asia. Maximum magnitude 0.65 — visible to the naked eye."
- "Equal day and night. Northern Hemisphere days start getting shorter."

The inspector panel's detail subpanel shows generic "Best viewed in Bortle 1–4 zones" for ALL event types. The inline card shows one-line type-based descriptions (`_celDesc`). Neither surfaces the specific observational details that make each event unique.

**What's missing per type:**
- **Eclipse:** magnitude, obscuration %, visibility path (countries/regions), duration, glasses recommendation
- **Meteor shower:** ZHR, radiant constellation, best viewing window (time range), moon interference note
- **NEO:** distance (km), approach velocity, estimated diameter, closest approach time
- **Planet:** elongation, magnitude, angular size, best viewing time
- **Moon:** phase, illumination %, rise/set times
- **Equinox/solstice:** exact time, day/night ratio, cultural notes

#### C. No Visibility Map or Location-Aware Obscuration

The app knows the user's location (`_resolveMissionContext`). For eclipses, visibility is highly location-dependent (a total eclipse is only total along a narrow path). The current code shows the same description regardless of whether the user is in the visibility path.

**Recommendation:** When the API returns eclipse visibility polygons or NEO approach data, compute whether the user's location falls within the visibility zone and surface a location-specific note: "Visible from your location" or "Not visible from [location] — nearest visibility path: [region]."

#### D. No Event Reminders / Notifications

Users cannot set a reminder for an upcoming event. The calendar export is manual and per-event only.

**Recommendation:** Add a "Remind me" button on each event card that:
1. Creates a calendar event (ICS or Google Calendar) for the event time
2. Optionally registers an in-app notification that fires N hours before the event
3. Optionally requests browser Notification permission

#### E. No "Tonight's Sky" Stargaze Quality in Inspector

The inline card has a hero section with **Moon, Sunrise, Sunset, Stargaze** tiles. The inspector panel has a similar "Tonight's Sky Bar" but it only shows sun/moon times — no stargaze quality rating. The inspector's stargaze assessment is reduced to the detail subpanel's hardcoded "Bortle 1–4" text.

#### F. No Multi-Event Comparison

Users cannot compare two events side-by-side (e.g., "Which meteor shower is better: Perseids in Aug or Leonids in Nov?"). The detail subpanel shows one event at a time.

**Recommendation:** Add a "Compare" checkbox mode where selecting two events opens a split-view comparison panel.

#### G. No Event Severity / Interest Rating

Not all events are equally interesting. A minor meteor shower (ZHR 5) is less noteworthy than a total solar eclipse. The current code treats all events equally.

**Recommendation:** Add an interest/severity score to each event type:
- Total eclipse: ★★★★★
- Partial eclipse: ★★★☆☆
- Major meteor shower (ZHR > 50): ★★★★☆
- Minor meteor shower: ★★☆☆☆
- NEO close approach (< 0.05 AU): ★★★☆☆
- Planet alignment: ★★★☆☆
- Equinox/solstice: ★★☆☆☆

Surface this in the UI with star ratings or badge prominence.

---

## 4. UI / UX Deficiencies

### 4.1 Inspector Panel's Detail Subpanel is Information-Poor

Clicking "Inspect" on any event opens a subpanel with:
- Event name + date (already visible on the card)
- One-line description (already visible on the card)
- Hardcoded dark-sky recommendation (same text for every event)
- Optional ZHR (only for meteors)
- "Add to Google Calendar" button
- "Plan Trip" button

**No new information is presented.** The subpanel exists but adds no value beyond the card click.

### 4.2 Grid View Lacks Visual Hierarchy

The inspector panel's grid view (`cel-card-grid`) shows events as uniform cards in a masonry-style grid. There is no visual distinction between:
- An event happening tomorrow
- An event happening in 6 months
- A major event (total eclipse) vs. minor event (minor meteor shower)

The inline card solves this with countdown badges (urgent/near/mo) and trip-overlap pills.

### 4.3 Table View is Functional but Uninspiring

The table view is a standard data table with sortable headers. It works but offers no visual cues for event type beyond a text label. The mockup's color-coded timeline (cyan/purple/amber/green) is absent.

### 4.4 No "Tonight" or "This Week" Quick Filters

Users must manually set the range to 1 Month and then scan for events in the current week. A "This week" / "This month" / "This year" preset would be more usable than the abstract 1M/3M/6M/12M options.

### 4.5 Range Selector is Hidden in Overflow Menu

The 1M/3M/6M/12M range selector lives inside the overflow (⋯) menu. Users must:
1. Click ⋯
2. Find the "Range" section
3. Click a range button
4. See the panel re-mount

This is 4 steps to change a primary filter. The mockup implies range is a visible control.

### 4.6 Search is Case-Sensitive and Naive

The inspector panel's search (MJS line 717) does `textContent.toLowerCase().indexOf(q)`. This works for exact substring matches but:
- Does not highlight matches (inline card does)
- Does not search event descriptions (only visible text)
- Does not normalize Unicode

The inline card's search uses regex highlighting (`cel-out-highlight` class) which is much more usable.

### 4.7 No Event Type Icons in Table View

The table view shows event type as a text label ("meteor", "eclipse") in the Category column. The grid and date views show emoji icons. The mockup uses type-colored left borders.

---

## 5. Accessibility Gaps

| Issue | Location | Severity |
|---|---|---|
| Grid cards are `<div>` with click handlers — no `tabindex`/`role` | Inspector panel grid | High |
| Table rows are `<tr>` with click handlers but no `tabindex` on `<td>` | Inspector panel table | High |
| Sortable headers lack `aria-sort` | Inspector panel table | Medium |
| Detail subpanel lacks `role="dialog"` / `aria-modal` | Inspector panel | Medium |
| Overflow menu popover lacks `role="menu"` / `aria-expanded` | Inspector panel | Medium |
| Inline card's filter buttons have `aria-pressed` ✅ | Inline card | Good |
| Inline card has `role="list"` / `role="listitem"` ✅ | Inline card | Good |
| Inline card has escape-to-close ✅ | Inline card | Good |
| Inspector panel has NO escape-to-close | Inspector panel | Medium |
| Inspector panel has NO `prefers-reduced-motion` handling | Inspector panel | Medium |
| Inline card HAS `prefers-reduced-motion` ✅ | Inline card | Good |
| Sky map links in inline card have `aria-label` ✅ | Inline card | Good |
| Inspector panel's "Plan Trip" button has no `aria-label` | Inspector panel | Low |

---

## 6. Feature Gaps (vs. Mockup + User Expectations)

### 6.1 No Timeline View

The mockup's `cel-timeline` is the primary visual element. Neither implementation renders a vertical timeline with a connecting line.

**Recommendation:** Add a 4th view mode ("Timeline") to the inspector panel, or restructure the date view to include a timeline spine.

### 6.2 No "Add All to Calendar" Bulk Action

The mockup header has a single **"📅 Add to calendar"** button. Neither implementation has bulk calendar export.

**Recommendation:** Add a bulk export button in the inspector panel's hero banner that generates an ICS file with all events in the current range.

### 6.3 No Sun Filter Chip

The mockup filter chips are: All, Sun, Moon, Meteors, Eclipses. The inspector panel offers: All, Meteors, Moon, Eclipses. The inline card offers: All, Meteors, Eclipses, NEOs.

**Missing:** **Sun** events (sunrise, sunset, golden hour, solar events) from both implementations.

### 6.4 No Event Details Beyond Type Templates

The mockup event descriptions are rich and specific. The current code generates descriptions from type templates (`_celDesc`) or uses whatever the API returns. The API may not return these rich descriptions.

**Recommendation:** Enrich event data client-side using `AstroEventsService` or a new `EventEnricher.mjs` that computes event-specific details.

### 6.5 No Location-Aware Visibility

For eclipses and NEO flybys, visibility depends on the user's location. The current code shows the same description for all users.

**Recommendation:** When an event has location-dependent visibility, compute whether the user's coordinates fall within the visibility zone and show a personalized message.

### 6.6 No "Best Viewing Time" Beyond Countdown

The inline card shows a "BEST: 03:24" peak time for lunar events. For other event types, there's no optimal viewing time recommendation.

**Recommendation:** For each event type, compute and display the best viewing time:
- Meteor shower: peak hour window (from ZHR data)
- Eclipse: maximum obscuration time
- Planet: opposition time or greatest elongation
- NEO: closest approach time

### 6.7 No Event Severity / Interest Rating

Not all events are equally interesting. A minor meteor shower (ZHR 5) is less noteworthy than a total solar eclipse. The current code treats all events equally.

**Recommendation:** Add an interest/severity score to each event type and surface it with star ratings or badge prominence.

---

## 7. Making It More Interactive

### 7.1 Current Interactive Elements

| Element | Interaction | Depth |
|---|---|---|
| Event cards (inline) | Click → nothing (no subpanel) | Surface-level |
| Event cards (inspector) | Click → detail subpanel | Surface-level (generic text) |
| Filter chips | Click → filter by type | Basic |
| Search input | Live text filter | Naive (no highlight) |
| Sortable headers | Click → sort table | Basic |
| Range buttons | Click → change date range | Basic (hidden in overflow) |
| Calendar button (detail) | Click → Google Calendar | Per-event only |
| "Plan Trip" button | Click → trip designer | One-way |
| Refresh button | Click → re-fetch data | Basic |
| Sky map link | Click → external TheSkyLive/NASA Eyes | External |
| Copy button | Click → clipboard | Basic |
| Overflow menu | Click → view toggle + range + refresh | Basic |

### 7.2 Proposed Interactive Enhancements

#### A. Vertical Timeline View

Replace or augment the date view with a **vertical timeline** matching the mockup:

```html
<div class="cel-timeline" role="list">
  <div class="cel-timeline-line" aria-hidden="true"></div>
  <div class="cel-event cel-event--meteor" role="listitem" style="--event-date: Aug 12">
    <div class="cel-event-marker" aria-hidden="true"></div>
    <div class="cel-event-card">
      <div class="cel-event-date">AUG 12</div>
      <div class="cel-event-name">☄️ Perseid Meteor Shower</div>
      <div class="cel-event-desc">...</div>
    </div>
  </div>
</div>
```

CSS positions each card at `top: calc(var(--event-date) / totalDays * 100%)` along the timeline line.

#### B. Event Enrichment Engine

Add an `EventEnricher` module that augments raw API events with computed data:

```js
function _enrichEvent(ev, location) {
  var enriched = Object.assign({}, ev);
  if (ev.type === 'eclipse') {
    enriched.visibility = _computeEclipseVisibility(ev, location);
    enriched.magnitude = ev.magnitude || '—';
    enriched.obscuration = _computeObscuration(ev.magnitude);
  } else if (ev.type === 'meteor') {
    enriched.radiant = ev.radiant || '—';
    enriched.bestWindow = _computeBestViewingWindow(ev.zhr, location);
  } else if (ev.type === 'neo') {
    enriched.distanceKm = ev.dist ? Math.round(ev.dist * 1.496e8) : null;
    enriched.velocityKmh = ev.velocity || '—';
  }
  return enriched;
}
```

This populates the detail subpanel with real computed values instead of hardcoded text.

#### C. "Add All to Calendar" Bulk Export

Add a button in the panel header that generates an ICS file with all events in the current range:

```js
function _exportAllEventsICS(events) {
  var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UL Trip Planner//Celestial Outlook//EN'];
  events.forEach(function(ev) {
    ics.push('BEGIN:VEVENT');
    ics.push('DTSTART:' + formatICSDate(ev.date));
    ics.push('SUMMARY:' + (ev.name || 'Celestial Event'));
    ics.push('DESCRIPTION:' + (ev.description || ''));
    ics.push('END:VEVENT');
  });
  ics.push('END:VCALENDAR');
  // download as blob
}
```

#### D. Event Severity Badges

Add star ratings or severity badges to event cards:
- 🌟 Must-see (total eclipse, major meteor shower)
- 👁️ Notable (partial eclipse, minor meteor shower)
- 📡 Observable (NEO flyby, planet conjunction)
- ℹ️ Informational (equinox, solstice, minor moon phase)

This helps users prioritize which events to plan trips around.

#### E. Location-Aware Visibility Alerts

When an event's visibility depends on location, compute and display:
- "✅ Visible from your location" (green badge)
- "❌ Not visible from [location]" (gray badge)
- "⚠️ Partial visibility — best from [region]" (yellow badge)

For eclipses, this requires the NASA API's visibility path data. For NEOs, it requires approach geometry.

#### F. Compare Events Mode

Add a "Compare" checkbox mode:
1. User checks two event cards
2. A comparison panel slides up showing both events side-by-side
3. Columns: Date, Type, Visibility, Best Viewing Time, ZHR/Distance, Calendar export

This is useful for deciding between two meteor showers or comparing eclipse visibility.

#### G. Sky Map Integration per Event

The inline card already links to TheSkyLive for all events and NASA Eyes for NEOs. Extend this to the inspector panel's detail subpanel with contextual sky map URLs:
- Meteor shower: link to radiant constellation on TheSkyLive
- Eclipse: link to NASA's eclipse path map
- Planet: link to planet's current position on TheSkyLive
- NEO: link to NASA Eyes (already exists in inline card)

#### H. Event Reminder System

Add a "🔔 Remind me" button on each event card that:
1. Creates a calendar event for the event time
2. Sets an in-app notification (if the app is open)
3. Optionally sets a browser Notification (with permission)

For multi-day events (meteor showers), let the user pick which night(s) to be reminded about.

---

## 8. External Resource Links

### 8.1 Current State

The inline briefing card already has rich external links:
- **NASA JPL data link** (per-event, when `ev.link` exists): `<a href="..." target="_blank" rel="noopener" class="cel-out-action-btn" title="NASA JPL Data">`
- **Sky map link** (per-event): TheSkyLive planetarium URL with lat/lng/date/time params
- **NASA Eyes** (NEO events only): `https://eyes.nasa.gov/apps/asteroids/`

The inspector panel has **zero** external links.

### 8.2 Proposed External Links

Add a **"📚 Resources"** collapsible section in the inspector panel's detail subpanel (and optionally in the hero overflow menu):

#### Per-Event-Type Links

| Event Type | Primary Resource | Secondary |
|---|---|---|
| Meteor shower | [IMO Calendar](https://www.imo.net/members/calendar/) | [Time & Date Meteor](https://www.timeanddate.com/astronomy/meteors/) |
| Eclipse | [NASA Eclipse Maps](https://eclipse.gsfc.nasa.gov/) | [Xavier Jubier Maps](https://xavierjubier.com/) |
| NEO | [NASA Eyes](https://eyes.nasa.gov/apps/asteroids/) | [JPL Small-Body DB](https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html) |
| Planet | [TheSkyLive](https://theskylive.com/) | [Heavens-Above](https://www.heavens-above.com/) |
| Moon | [USNO Moon Phase](https://aa.usno.navy.mil/moon) | [Moon NASA](https://moon.nasa.gov/) |
| Sun | [NASA Sun](https://solarsystem.nasa.gov/sun/) | [Space Weather](https://spaceweather.com/) |

#### General Resources (hero overflow menu)

| Label | URL | Purpose |
|---|---|---|
| "Celestial Wikipedia" | `https://en.wikipedia.org/wiki/Astronomy` | General reference |
| "NASA Space Place" | `https://spaceplace.nasa.gov/` | Educational resource |
| "Heavens-Above" | `https://www.heavens-above.com/` | Satellite/ISS/planet tracker |
| "Photopills" | `https://www.photopills.com/calculators/moon-phase` | Photography planning |
| "Time & Date" | `https://www.timeanddate.com/astronomy/` | Eclipses, meteors, seasons |

#### Implementation Pattern

Add a `CELESTIAL_RESOURCES` map in `CelestialOutlookPanel.mjs`:

```js
var CELESTIAL_RESOURCES = {
  meteor: [
    { label: 'IMO Calendar', url: 'https://www.imo.net/members/calendar/', icon: '🌠' },
    { label: 'Time & Date', url: 'https://www.timeanddate.com/astronomy/meteors/', icon: '📅' }
  ],
  eclipse: [
    { label: 'NASA Maps', url: 'https://eclipse.gsfc.nasa.gov/', icon: '🌍' },
    { label: 'Xavier Jubier', url: 'https://xavierjubier.com/', icon: '🗺️' }
  ],
  neo: [
    { label: 'NASA Eyes', url: 'https://eyes.nasa.gov/apps/asteroids/', icon: '👁️' },
    { label: 'JPL Small-Body', url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html', icon: '🛰️' }
  ],
  sun: [
    { label: 'NASA Sun', url: 'https://solarsystem.nasa.gov/sun/', icon: '☀️' },
    { label: 'Space Weather', url: 'https://spaceweather.com/', icon: '🌌' }
  ],
  general: [
    { label: 'Heavens-Above', url: 'https://www.heavens-above.com/', icon: '🔭' },
    { label: 'TheSkyLive', url: 'https://theskylive.com/', icon: '🌌' }
  ]
};
```

Render in the detail subpanel:

```html
<div class="cel-resources">
  <div class="cel-resources-toggle" onclick="this.nextElementSibling.hidden = !this.nextElementSibling.hidden">
    📚 Learn more about this event type
  </div>
  <div class="cel-resources-list" hidden>
    <a href="..." target="_blank" rel="noopener">🌠 IMO Calendar</a>
    ...
  </div>
</div>
```

---

## 9. Additional UX Details

### 9.1 Micro-Interactions

| Current | Proposed |
|---|---|
| Event card hover: `translateY(-2px) translateX(3px)` + glow | Add a subtle left-border color flash matching event type |
| Filter chip toggle: instant class switch | Add a 150ms scale bounce |
| Calendar button click → silent download | Show toast: "📅 Event added to calendar" |
| "Plan Trip" click → instant mode switch | Show brief loading state ("Planning celestial trip…") |
| Countdown badge: static text | Animate urgent badges (pulse for ≤7 days) |
| Refresh button: instant re-render | Add a 300ms spinner on the button itself |

### 9.2 Information Density

The inline card shows ~8–12 event cards in a scrollable list. The inspector panel's grid view uses `grid-template-columns: repeat(auto-fill, minmax(280px, 1fr))` which creates 1–2 columns depending on slot width.

**Recommendations:**
- On narrow inspector slots (< 400px), force single-column grid
- On wide slots (> 800px), use 3 columns
- Add a density toggle: "Comfortable" (large cards) / "Compact" (smaller cards, more visible)

### 9.3 Contextual Awareness

The panel should adapt based on context:

| Context | Suggested Adaptation |
|---|---|
| User has an active trip | Show trip-overlap grouping (inline card already does this; inspector panel should too) |
| No upcoming events | Show "Quiet skies" with a link to refresh or adjust range |
| User is offline | Show cached data with "Last synced [timestamp]" |
| User is on mobile | Collapse grid to single column, simplify table to list |
| Event is within 24 hours | Add an "URGENT" badge, pulse animation |
| Multiple events on same day | Show a "Double event" indicator or merge into a single card |
| User just planned a trip | Pre-filter events to show only those during the trip dates |

### 9.4 Data Freshness

| Source | TTL | Stale Warning |
|---|---|---|
| Inline card | 12 hours (`cachedRpc` TTL 21600) | ✅ "Data is older than 5 months" |
| Inspector panel | Indefinite (client-side cache) | ❌ No warning |

**Recommendation:** The inspector panel should:
- Timestamp its cached data (`td_astro_events_ts`)
- Show a "Last synced [time]" chip when data is > 1 hour old
- Auto-refresh when data is > 12 hours old (or when user opens the panel)

### 9.5 Event Series / Recurring Events

Some celestial events recur annually (Perseid Meteor Shower, Perseids, Geminids). The current code treats each year's occurrence as a separate event with no recurrence awareness.

**Recommendation:** Group recurring events by name and show "Perseid Meteor Shower (annual · Aug 12)" with a link to view all years or just this year.

---

## 10. Code Quality Issues

### 10.1 Massive Inline `<style>` Block in HTML Component

`CelestialOutlookPanel.html` contains a 590-line `<style>` block (lines 20–590). While this is scoped under `#celestial-outlook-card-id`, it violates the CSS-extraction pattern. The inspector panel's CSS is properly extracted to `CelestialOutlookPanel.css`.

**Recommendation:** Move the inline card's CSS to `CelestialOutlookPanel.css` using a distinct namespace (e.g., `.cel-out-*` vs. `.cel-*` for the inspector panel).

### 10.2 Inline Styles in Inspector Panel HTML Strings

The inspector panel's `_celestialPanelBuildBodyHtml` (MJS line 381) generates hundreds of lines of inline styles:
- `style="display:flex;align-items:center;gap:10px;margin-bottom:10px;"`
- `style="font-family:'Outfit',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;"`

These should be extracted to CSS classes.

### 10.3 Duplicated Event-Card CSS

Event card styles exist in both:
- `CelestialOutlookPanel.css` (`.cel-card`, `.cel-date-item`) for the inspector panel
- `CelestialOutlookPanel.html` inline `<style>` (`.cel-out-event-card`, `.cel-out-event-date`) for the briefing card

The CSS is nearly identical but with different class names. This doubles maintenance burden.

### 10.4 Two Different Event-Rendering Engines

The inspector panel renders events via `_celestialPanelBuildBodyHtml` (string concatenation). The inline card renders via `CEL_OUT._createCard` (DOM API `createElement`). Both produce similar output but with different HTML structures, CSS classes, and interaction patterns.

**Recommendation:** Standardize on one rendering approach. The DOM API approach (inline card) is more maintainable for interactive elements; the string-concatenation approach (inspector) is faster for initial render but harder to wire interactivity.

### 10.5 `_celAva` Returns CSS Strings with `color:` for Moon Type

`_celAva('moon')` returns `'linear-gradient(135deg,var(--text-primary,#f8fafc),var(--text-secondary,#cbd5e1));color:#0f172a;'` — a CSS string that includes a `color:` property. This is used as an inline `style` on avatar divs. It works but is fragile (the semicolon-separated CSS string can break if concatenated incorrectly).

### 10.6 No `prefers-reduced-motion` in Inspector Panel

All animations in the inspector panel (card hover transforms, fade-in effects) run unconditionally. The inline card has a `@media (prefers-reduced-motion: reduce)` block (HTML line 586).

### 10.7 `_fetchCelestialEvents` Returns a Promise but Is Not Always Awaited

In `celestialPanelMount` (MJS line 654):
```js
var events = _celestialPanelReadEvents();
if (!events || events.length === 0) {
  events = _fetchCelestialEvents(false);  // Returns Promise, but events becomes Promise, not array
}
```

This assigns a `Promise` to `events` when the cache is empty. The subsequent code treats `events` as an array. This is a latent bug: if the cache is empty, `events.length` will be `undefined` and the panel will render empty.

### 10.8 `_buildCelRangeButtons` Uses `S.t()` with Hardcoded Fallbacks

The range button labels use i18n keys (`panel.celestial.range1m`, etc.) but fall back to hardcoded English strings. This is fine, but the 47 `panel.celestial.*` i18n keys should be audited for completeness — some strings in the inspector panel (like "Add to Google Calendar") are hardcoded in English without an i18n fallback.

---

## 11. Mockup Compliance Gaps

| Mockup Requirement | Inspector Panel | Inline Card | Status |
|---|---|---|---|
| "Next 90 days" header | ✅ (configurable range) | ✅ (180-Day Track) | Partial |
| "Add to calendar" button in header | ❌ (per-event in detail) | ❌ (per-card) | Gap |
| Filter chips: All/Sun/Moon/Meteors/Eclipses | ❌ (missing Sun) | ❌ (missing Sun, Moon) | Gap |
| Vertical timeline with connecting line | ❌ | ❌ | Gap |
| 6 event cards with date/name/description | ✅ (date/grid/table views) | ✅ (list view) | Aligned |
| Color-coded event types | ❌ (text labels only) | ✅ (type chips + colors) | Partial |
| Event types: meteor, eclipse, equinox, planet, moon | ✅ (partial) | ✅ (partial) | Partial |
| "Full timeline →" link in condensed | ✅ ("Open Full 28-Day Forecast") | ❌ | Partial |
| Condensed: event count + days to next | ✅ | ✅ | Aligned |
| Condensed: "Next up" list (3 items) | ✅ | ✅ | Aligned |
| Event descriptions with observational details | ❌ (generic) | ❌ (type templates) | Gap |
| Sun event type | ❌ | ❌ | Gap |

---

## 12. Recommendations by Priority

### P0 — Fix Before Next Ship

1. **Fix Promise bug in `celestialPanelMount`** — the `events = _fetchCelestialEvents(false)` assignment on MJS line 656 assigns a Promise to `events` when cache is empty, causing silent empty-panel renders.
2. **Add "Add all to calendar" bulk export** — matching the mockup's header button. Generate ICS with all events in the current range.
3. **Populate detail subpanel with event-specific data** — replace hardcoded "Bortle 1–4" text with computed values per event type (eclipse magnitude, meteor ZHR, NEO distance, etc.).

### P1 — Next Sprint

4. **Add vertical timeline view** — the mockup's signature visual. Can be a 4th view mode or a restructured date view.
5. **Add Sun filter chip** to inspector panel's category filters (matching mockup).
6. **Port inline card's mission-aware grouping** to inspector panel — past/before/during/after buckets with trip-overlap pills.
7. **Add `prefers-reduced-motion` handling** to inspector panel CSS.
8. **Standardize event-card CSS** — extract inline card's 590-line `<style>` block to `CelestialOutlookPanel.css` with `.cel-out-*` namespace.

### P2 — Backlog

9. **Add event severity/interest ratings** — star badges for must-see vs. informational events.
10. **Add location-aware visibility** — compute whether user is in eclipse path or NEO visibility zone.
11. **Add "Remind me" notifications** — per-event reminder system with browser notifications.
12. **Add compare mode** — side-by-side event comparison.
13. **Add event enrichment engine** — compute best viewing times, moon interference, etc.
14. **Add sky map per event type** — contextual TheSkyLive/NASA Eyes links in inspector detail.

---

## 13. Quick Wins (< 1 Hour Each)

| Win | File | Change |
|---|---|---|
| Fix Promise bug in `celestialPanelMount` | `CelestialOutlookPanel.mjs:654-658` | Chain `.then()` to `_fetchCelestialEvents()` and re-render on resolve |
| Add `aria-sort` to sortable table headers | `CelestialOutlookPanel.mjs:556-559` | Set `aria-sort="none"` initially, toggle in JS |
| Add `role="grid"` + `aria-label` to grid container | `CelestialOutlookPanel.mjs:521` | Wrap `cel-card-grid` in `<div role="grid" aria-label="Celestial events grid">` |
| Add `prefers-reduced-motion` block | `CelestialOutlookPanel.css` | Append media query disabling animations |
| Add Sun filter chip to inspector | `CelestialOutlookPanel.mjs:512-517` | Add `<button data-cat="sun">🌅 Sun</button>` |
| Move inline card `<style>` to CSS file | `CelestialOutlookPanel.html:20-590` → `CelestialOutlookPanel.css` | Prefix all rules with `#celestial-outlook-card-id` or `.cel-out-*` |
| Add "Add all to calendar" button | `CelestialOutlookPanel.mjs:458` | Add to hero banner stats row |
| Add escape-to-close to inspector panel | `CelestialOutlookPanel.mjs` | Add keydown listener for Escape that closes the panel or detail subpanel |

---

## 14. Files Reviewed

- `src/panels/CelestialOutlookPanel.mjs` (1,058 lines)
- `src/panels/CelestialOutlookPanel.css` (311 lines)
- `src/components/CelestialOutlookPanel.html` (1,315 lines)
- `src/services/AstroEventsService.mjs` (375 lines)
- `src/presenters/AstroEventsPresenter.mjs` (135 lines)
- `src/utils/EnvironmentUtils.mjs` (124 lines)
- `src/views/widgets/CelestialWidget.mjs` (89 lines)
- `src/views/widgets/CelestialFullWidget.mjs` (108 lines)
- `src/views/AstroEventsDialog.html` (920 lines, legacy)
- `src/shell/chrome/RailMounts.mjs` (~500 lines)
- `src/shell/InspectorSlot.mjs` (~750 lines)
- `src/views/index-shell.html` (1,370 lines)
- `src/views/TripMainView.html` (~400 lines)
- `src/views/ActiveTripView.mjs` (2,873 lines)
- `proposal/dashboard_mockup.html` (lines 8594–8711)
- `proposal/checklists/panels.md` (lines 120–128)
