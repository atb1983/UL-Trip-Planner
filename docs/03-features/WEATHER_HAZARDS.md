# Weather Hazards, Conditions, and Trip Windows Architecture & Audit

**Status:** Canonical Engineering Specification & PR Roadmap  
**Date:** 2026-09-04  
**Author:** Trip Dialed Core Team  
**Authority:** Aligned with `AGENTS.md` and `src/services/WeatherHazards.mjs`

---

## 1. Executive Summary & Problem Statement

### 1.1 The Problem
In Trip Dialed, a trip has a defined start time and duration (e.g., a **3-hour quick trip** from `06:00` to `09:00`, `durationDays: 0.125`).
Prior to this specification, weather widgets and evaluation surfaces (Active Trip, Trip Score, Forecast Widget, Insights Widget, Weather Timeline, and Briefing Conditions Card) evaluated weather and hazards across the **entire 24-hour calendar day** or the full 5-day horizon:
- A severe thunderstorm at `16:00` (7 hours after the trip ended) would flag the trip with red warnings, demand launch acknowledgment gates, and dock 40 points from the Trip Score (`atComputeTripScore`).
- Conversely, in places where sub-day scoping was attempted (e.g. `tdEnvWeatherRisks`), out-of-window hazards were completely discarded, leaving the user with zero situational awareness if their trip was delayed or ran over schedule.

### 1.2 The Solution: The Two-Tier Window Model
We establish a unified, repository-wide contract across all weather consumers:
1. **In-Window (Active Mission Window `[startMs, endMs]`)**:
   - Primary source of truth for **Trip Readiness Score**, **Launch Gating**, **Hero Telemetry**, and **Actionable Hazards**.
   - Red hazards remain **red**, affect readiness score, require acknowledgment, and block launch.
2. **Out-of-Window / Horizon Context (`'before'` or `'after'`)**:
   - Secondary situational awareness for **Rest of Day / Plan B / Delay Risk**.
   - Hazards outside the real-hours window are **downgraded to yellow (informational only)**.
   - **Zero score deduction**.
   - **Zero launch blocking / no acknowledgment gate**.
   - Explicit copy stating the hazard time and relation (e.g. `⚠️ Later today (16:00): Heavy rain up to 80% — after your trip ends (09:00). Caution if delayed.`).

### 2.0 The Insights card's out-of-window advisories (SHIPPED)

`InsightsWidget` emits one advisory per hazard **kind per day**, at that kind's
worst out-of-window hour, titled with that time as formatted by the owner
(`WeatherHazards.hazardTimeLabel`, e.g. `Heavy rain up to 100% at Sun Aug 23
21:00`). Two defects fixed together, because either alone leaves the report
half-answered:

- **It pushed one advisory per hourly SLOT** — nine cards reading `Later today:
  Heavy rain up to 86% / 77% / 61% …`. The title dedupe downstream could not
  help: it keys on the title, and the title carried the varying number.
- **The copy carried no time.** `Later today` also names a day it cannot know
  (a day-3 peak is not "later today"), so the leading phrase is gone; the
  relation stays in the sub-line.

Both shapes now match the Quick-risks owner
(`js/views/trip-designer/environment.mjs`), which has always reduced its
out-of-window hours this way. When no time is resolvable the title drops the time
rather than printing one. Note the branch had **no test coverage at all** before
this — the widget's suite never installed `window.WeatherHazards`, so
`isOutWin` could never be true. `InsightsWidget.tests.js` now installs the real
service and [mutate-outwindow-advisory.cjs](.freebuff/mutate-outwindow-advisory.cjs)
proves four mutants (peak-vs-last, time dropped, per-slot push restored, owner
not consulted) are all caught.

---

## 2. Single Source of Truth: `src/services/WeatherHazards.mjs`

The canonical module `src/services/WeatherHazards.mjs` defines the pure rules, thresholds, and helpers:

### 2.1 Thresholds (`HAZARD_THRESHOLDS`)
```javascript
export const HAZARD_THRESHOLDS = Object.freeze({
  rainHeavy: 60,       // Yellow / caution
  rainSevere: 80,      // Red / severe
  windHigh: 40,        // Yellow / caution
  windSevere: 45,      // Red / severe
  freeze: 0,           // Yellow / caution
  freezeSevere: -3,    // Red / severe
  heatHigh: 30,        // Yellow / caution
  heatSevere: 36,      // Red / severe
});
```

### 2.2 Real-Hour Window Definition
```javascript
export function tripWindowFromDraft(draft) {
  if (!draft || !draft.startDate) return null;
  const start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return null;
  const dur = Number(draft.durationDays);
  if (!isFinite(dur) || dur <= 0) return null;
  const startMs = start.getTime();
  const endMs = startMs + dur * 86400000;
  return { startMs, endMs, startKey: dateKeyOfDate(start), endKey: dateKeyOfDate(new Date(endMs)) };
}
```

### 2.3 Downgrade & Classification Rules
- `relationForTime(timeMs, window)`: `'in' | 'before' | 'after' | 'noWindow'`
- `applyTripWindowRule(hazard, window)`:
  - If `relation === 'in' || relation === 'noWindow'`: keeps native severity (`displaySeverity: hazard.severity`, `outsideTrip: false`).
  - If `relation === 'before' || relation === 'after'`: forces `displaySeverity: 'yellow'`, sets `outsideTrip: true`, and attaches human note via `outsideTripNote()`.
- `classifyHazardList(hazards, window)`: Pure array mapper for batch classification.

---

## 3. Surface-by-Surface Audit & Required Changes

| Surface | File(s) | Current State | Target State |
| :--- | :--- | :--- | :--- |
| **Trip Score & Aggregation** | `src/views/ActiveTripView.mjs`<br>`src/views/active-trip/calculations.mjs` | `atTripWindowDays` rounds duration to ≥1 whole calendar day; `atAggregateWeather` scans all 24 hours of that day. | When hourly data exists, `atAggregateWeather` filters slots to `[startMs, endMs]`. Out-of-window hours never penalize trip score. |
| **Active Trip Advisories & Gates** | `src/views/ActiveTripView.mjs` | `atDeriveWeatherOnlyAdvisories` only checks calendar days; red hazards outside hours block launch. | Real-hours classification: in-window hazards gate launch; out-of-window hazards append as yellow notes (`severity: 'med'`). |
| **Forecast Widget (Today Mode)** | `src/views/widgets/ForecastWidget.mjs`<br>`proposal/forecast_widget_toggle_mockup.html` | Hero telemetry reflects 24h peaks; hourly strip has no visual trip bracket; hazard cards don't differentiate trip vs day. | Highlight in-window hour chips (`.in-trip`); hero telemetry reflects trip window; separate in-window hazard cards from "Later Today (Caution if delayed)" cards. |
| **Forecast Widget (5-Day Mode)** | `src/views/widgets/ForecastWidget.mjs`<br>`src/views/widgets/ForecastFullWidget.mjs` | Day cards show ⚠ badge based on full-day peaks without window note. | Day cards inside trip window show trip highlight; hazard tooltips specify whether hazard is during trip or after return. |
| **Insights & Conditions** | `src/views/widgets/InsightsWidget.mjs` | `deriveAdvisories()` scans all hours of all 5 days for max peaks. | Scopes primary advisories to `[startMs, endMs]`; adds secondary advisory for out-of-window hazards later in the day. |
| **Weather Timeline** | `src/views/widgets/WeatherTimelineWidget.mjs` | 24-hour grid flags hazards with red dots regardless of whether they occur during `ON TRAIL` or `BACK · DONE`. | Hours in `ON TRAIL` display full severity; hours in `PRE-TRIP` or `BACK · DONE` display subdued yellow informational warnings. |
| **Briefing Conditions Card** | `src/panels/BriefingPanel.mjs`<br>`js/views/trip-designer/inspector.mjs`<br>`js/views/trip-designer/environment.mjs` | Range shows `06:00 → 09:00`, but 6 tiles show full-day storm peaks (80% rain). Quick risks drops out-of-window hazards completely. | Sub-day trips compute `subDayAggregate` for the 6 tiles. Quick risks lists In-Window risks (High/Med) + "Later today (after return)" informational risks. |

---

## 4. Phased Pull Request (PR) Roadmap

### PR-W1: Core Engine & Weather Aggregation Hardening
- **Scope**:
  - `src/services/WeatherHazards.mjs`: Export helper `filterHourlySlotsInWindow(hourlySlots, window)` and `aggregateSubDayWeather(slots)`.
  - `src/views/ActiveTripView.mjs`:
    - Update `atAggregateWeather` to respect real-hours `[startMs, endMs]` when hourly slots exist.
    - Update `atDeriveWeatherOnlyAdvisories` to use hourly-level `WeatherHazards` classification.
    - Ensure `atComputeTripScore` receives window-accurate weather deductions.
- **Verification**:
  - `node src/services/WeatherHazards.tests.js`
  - `node src/views/ActiveTripView.tests.js` (including new tests for sub-day trip score independence).

### PR-W2: Briefing Conditions Card & Designer Inspector
- **Scope**:
  - `js/views/trip-designer/inspector.mjs`:
    - Add sub-day telemetry aggregation so `env-rain`, `env-wind`, `env-temp-now`, `env-feel` reflect the trip window.
  - `js/views/trip-designer/environment.mjs`:
    - Update `tdEnvWeatherRisks` to retain out-of-window hazards on the trip day as secondary informational rows (`severity: 'med'`, label prefix `Later today (HH:MM): ... — after your trip ends`).
- **Verification**:
  - Tests in `src/panels/panel-content.tests.js` and `src/views/TripDesignerView.tests.js`.

### PR-W3: Forecast Widget & Weather Hazard Card Integration
- **Scope**:
  - `src/views/widgets/ForecastWidget.mjs`:
    - Wire `WeatherHazards.classifyHazardList` into Today mode hazard card renderer (`fcf-haz-cards`).
    - Add `.in-trip` visual bracketing to the hourly scroll strip (`#fc-hourly-scroll`).
    - Update Hero strip telemetry in Today mode to show window conditions when in trip mode.
  - `src/views/widgets/ForecastFullWidget.mjs`:
    - Align selected-day hazard chips and detail cards with the trip window rule.
- **Verification**:
  - `node src/views/widgets/ForecastWidget.tests.js`.

### PR-W4: Insights Widget & Weather Timeline Alignment
- **Scope**:
  - `src/views/widgets/InsightsWidget.mjs`:
    - Scope `deriveAdvisories` to trip window for primary alerts; emit secondary advisory for later-day hazards.
  - `src/views/widgets/WeatherTimelineWidget.mjs`:
    - Adjust hazard markers on the hourly scrubber based on `statusFor(d, item)` (`ON TRAIL` vs `PRE-TRIP` / `BACK · DONE`).
- **Verification**:
  - `node src/views/widgets/InsightsWidget.tests.js`
  - `node src/views/widgets/WeatherTimelineWidget.tests.js`.
