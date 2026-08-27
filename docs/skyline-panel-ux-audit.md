# Skyline Panel — UI/UX Audit

**Date:** 2026-08-27  
**Scope:** `src/views/widgets/SkylineWidget.mjs`, `src/views/widgets/SkylineFullWidget.mjs`, `src/panels/SkytimePanel.mjs`  
**Related:** `src/services/SkyDataService.mjs`, `docs/trail-features-completeness-audit.md`

---

## 1  Files reviewed

| File | Role | Lines |
|---|---|---|
| `src/views/widgets/SkylineWidget.mjs` | Dashboard widget — sun + moon elevation chart | 397 |
| `src/views/widgets/SkylineFullWidget.mjs` | Full inspector stub — bound data placeholders | 81 |
| `src/panels/SkytimePanel.mjs` | Primary inspector panel — day nav, hourly cards, table, tooltips, events | 1314 |

---

## 2  Current strengths

- **Single source of truth**: both widget and panel read from `SkyDataService`; no drift in sun/moon math.
- **Rich visualizations**: integrated sun+moon elevation chart, animated sun arc, phase bar with now-marker, hourly cards with period-aware backgrounds, hover tooltip with elevation + best-for text.
- **Day navigation**: prev/today/next with smart disabled state on the prev button.
- **Dual view modes**: cards and table, with a SHOW filter (both / day / moon).
- **Accessibility basics**: `role="region"`, `aria-labelledby`, keyboard `tabindex="0"` on interactive rows/cards, `prefers-reduced-motion` respected.
- **Real utility**: calendar export, Plan Trip deep-link, detail subpanel with learn-more resources.

---

## 3  Issues

### 3.1  Critical

| # | Issue | Evidence |
|---|---|---|
| C1 | **God-file growth** — `SkytimePanel.mjs` is 1314 lines. It owns chart rendering, day-nav, hourly cards, table view, tooltip service, detail subpanel, overflow popover, and event wiring. Violates `AGENTS.md §4.2`. | `src/panels/SkytimePanel.mjs:1-1314` |
| C2 | **Inline event handlers** — detail subpanel uses `onclick="_planSkyTrip(this)"` / `onclick="_openSkyGoogleCalendar(this)"` and inline `aria-expanded` toggles. Adds global-function coupling and bypasses delegated listener cleanup. | `SkytimePanel.mjs:592-593`, `750`, `758-759` |
| C3 | **Full inspector stub is unbound** — `SkylineFullWidget.mjs` renders 5 placeholders with hardcoded English strings and two fake event cards. It does not consume `SkyDataService` or trip context. | `SkylineFullWidget.mjs:49-64` |

### 3.2  Medium

| # | Issue | Evidence |
|---|---|---|
| M1 | **Global-service coupling makes isolation impossible** — panel reaches `SkyDataService`, `window.LunarUtils`, `window._sharedPanel` from global scope. Mounting in a test harness or alternate shell requires the full boot contract. | `SkytimePanel.mjs:35-37`, `74-76`, `98-107` |
| M2 | **Tooltip has no ARIA relationship** — tooltip is appended to `document.body` (`SkytimePanel.mjs:504,509`) with no `role="tooltip"` or `aria-describedby` wiring. Hover-only discovery fails on touch and screen readers. | `SkytimePanel.mjs:468-520` |
| M3 | **Dynamic SVG IDs can collide** — gradient IDs like `skyElevGrad0`, `skyArcGrad1` are generated per day offset (`SkytimePanel.mjs:184,255`). Safe for single-instance use; concurrent panel instances could share IDs. | `SkytimePanel.mjs:184`, `255` |
| M4 | **Offset stargazing score uses today’s hour** — `_computeDayData` reuses `new Date().getHours()` for offset days, so “Tomorrow” shows a quality score keyed to the current hour, not that day’s target hour. | `SkytimePanel.mjs:109-118` |
| M5 | **Hourly card / table keyboard parity is partial** — `role="button" tabindex="0"` is set, but keyboard handlers only check Enter/Space in some paths. Verify full parity with click. | `SkytimePanel.mjs:360,450`, `1077-1095`, `1123-1136` |

### 3.3  Low

| # | Issue | Evidence |
|---|---|---|
| L1 | **Redundant sun/moon renderers** — dashboard widget has its own `_buildChart` + `_approxSunTimes` fallback; panel has `_buildSunArc`, `_buildMoonArc`, `_buildElevationChart`. Two visual paradigms for the same data family. | `SkylineWidget.mjs:54-71`, `136-266`; `SkytimePanel.mjs:165-278` |
| L2 | **Performance: monolithic string concatenation** — `_buildHourlyCards` concatenates 24 complex cards in a single string (`SkytimePanel.mjs:337-383`); no fragment batching. | `SkytimePanel.mjs:337-383` |
| L3 | **Hardcoded fallback color tokens** — CSS strings embed `#f59e0b`, `#06b6d4`, `#a78bfa` in multiple places instead of design-token variables. | `SkytimePanel.mjs`, `SkylineWidget.mjs` |

---

## 4  Recommended additions

| Priority | Feature | Rationale | Suggested location |
|---|---|---|---|
| P1 | **Bound the full inspector** — `SkylineFullWidget.mjs` should read from `SkyDataService`, show real sunrise/sunset/golden-hour windows, moon phase, and location-aware viewing condition. | The full inspector is currently decorative. Users opening it see fake data. | `SkylineFullWidget.mjs` |
| P1 | **Multi-day trend strip** — add a 7-day horizontal strip showing sunrise/sunset drift and moon illumination curve across the week. Supports trip-planning decisions (e.g., “days are getting shorter”). | Panel only shows one day at a time. Trend context is missing. | New `_buildWeekStrip()` in `SkytimePanel.mjs`, extract later |
| P2 | **Golden-hour countdown** — show live countdown to golden-hour start/end when the panel is open and the user is within the relevant window. | Golden hour is the primary trip-planning signal; currently it is just a static time label. | `SkytimePanel.mjs` hero or summary strip |
| P2 | **Tap-to-show tooltip fallback** — on touch devices, first tap on an hourly card or table row opens the tooltip; second tap opens detail. Replaces hover-only discovery. | `M2` — current tooltip is hover-only. | `SkytimePanel.mjs:468-520`, touch media query |
| P2 | **ICS export for key sky events** — extend the existing calendar export to include sunrise, sunset, golden hour, and moonrise/moonset for the selected day. | Calendar export exists for lunar events; sky events are equally trip-relevant. | `SkytimePanel.mjs` event actions |
| P3 | **Ridge-shadow / topographic awareness** — for known trailheads, show whether sunrise/sunset is delayed by terrain shadow. | Advanced feature; requires elevation/TileService integration. Long-term differentiator. | New service or SkyDataService extension |
| P3 | **Astronomical twilight countdown** — live countdown to astronomical twilight start/end for dark-sky planning. | Complements golden-hour countdown for night-sky activities. | `SkytimePanel.mjs` |

---

## 5  Recommended removals / reductions

| Priority | Feature | Rationale | Suggested action |
|---|---|---|---|
| P1 | **Inline `onclick` handlers in detail subpanel** | Couples panel to global `_planSkyTrip` / `_openSkyGoogleCalendar`; bypasses delegated cleanup. | Replace with delegated `addEventListener` on panel root; document globals as sanctioned bridges if retention is required. |
| P1 | **Decorative full inspector stub** | `SkylineFullWidget.mjs` renders fake data. If it cannot be bound in this PR, collapse it to a single “Open Skytime panel” CTA. | Either bind or collapse. Do not ship decorative stubs. |
| P2 | **Duplicate sun/moon renderers** | Widget and panel maintain separate chart implementations (`_buildChart` vs `_buildElevationChart` / `_buildSunArc` / `_buildMoonArc`). | Align on one paradigm. Prefer the panel’s elevation chart as the canonical renderer; extract to shared module. |
| P2 | **Static hardcoded strings in full widget** | `SkylineFullWidget.mjs:17,55-57,61-63` hardcodes English strings. | Move to `i18n-dict.mjs` EN+ES entries or remove the stub. |
| P3 | **Monolithic panel file** | 1314-line IIFE is hard to test and maintain. | Extract: day-nav, chart, hourly-cards, table-view, tooltip service, event-detail. |

---

## 6  Priority fix list

| Priority | Fix | File / Line |
|---|---|---|
| P0 | **Bind or remove `SkylineFullWidget`** — replace hardcoded placeholders with `SkyDataService` reads or collapse to a CTA. | `SkylineFullWidget.mjs:49-64` |
| P0 | **Replace inline `onclick` with delegated listeners** — remove global-function coupling in detail subpanel. | `SkytimePanel.mjs:592-593`, `750`, `758-759` |
| P1 | **Add ARIA tooltip relationship** — `role="tooltip"` + `aria-describedby` + touch fallback. | `SkytimePanel.mjs:468-520` |
| P1 | **Fix offset stargazing scoring** — use day-offset hour instead of `new Date()` hour for non-today days. | `SkytimePanel.mjs:109-118` |
| P1 | **Add multi-day trend strip** — 7-day sunrise/sunset/moon strip in full inspector or panel header. | New component |
| P2 | **Add golden-hour countdown** — live countdown when golden window is active or upcoming. | `SkytimePanel.mjs` summary |
| P2 | **Extract `SkytimePanel` modules** — split into chart, cards, table, tooltip, detail. | `SkytimePanel.mjs` |
| P2 | **Unify sun/moon renderers** — extract shared elevation chart used by both widget and panel. | `SkylineWidget.mjs`, `SkytimePanel.mjs` |
| P3 | **Add ICS export for sun events** — sunrise, sunset, golden hour, moonrise/moonset. | `SkytimePanel.mjs` event actions |
| P3 | **Add EN+ES i18n for full widget strings** — if stub is retained. | `js/i18n-dict.mjs` |

---

## 7  Summary

The Skyline panel is **functionally rich** but **architecturally heavy**. The highest-risk issues are the 1314-line god file, inline global event handlers, and a full inspector that ships with fake data. The highest-value additions are a bound full inspector and a multi-day trend strip that turns the panel from a single-day viewer into a trip-planning tool. The recommended removals are the inline handlers and the decorative stub — both are technical debt that will block accessibility and i18n work.
