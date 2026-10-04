# Briefing Conditions Card — Compact Mockup vs Real-App Review

**Review date:** 2026-08-26
**Mockup reviewed:** `proposal/briefing_conditions_compact_mockup.html` (full-width + 380px compact variants)
**Real-app surfaces reviewed:**

- `js/views/trip-designer/state.mjs` — `ENVIRONMENT_PREVIEW_TEMPLATE` (the card's markup)
- `js/views/trip-designer/mount.mjs` — `window.ConditionsPreview` bridge (`mount` / `refresh` / `_deriveState`)
- `js/views/trip-designer/inspector.mjs` — `tdRefreshEnvironmentPreview` render pipeline
- `js/views/trip-designer/renderers.mjs` — day strip, best times, freshness, demo badge, risks
- `js/views/trip-designer/environment.mjs` — `tdEnvComputeBestTimes`, `tdEnvDeriveRisks`
- `src/panels/BriefingPanel.mjs` — `_brMountConditionsPreview`, live-sync, collapse key
- `src/views/TripDesignerView.html` — env card CSS (sun arc, tiles, day strip)
- `src/views/ActiveTripView.mjs` — briefing-host mounts of the same bridge

## Executive verdict

The mockup and the real app are **two different cards that share one data backbone**.

The real briefing currently renders the **full** designer Conditions Preview card — sun arc, 6-tile weather grid, day strip, freshness/location row, Quick Risks accordion — mounted through the shared `window.ConditionsPreview` bridge. That card is designed for the 420px designer canvas; in the briefing inspector it dominates the vertical stack and compresses (the exact problem the compact mockup exists to solve).

The mockup's compact 380px variant is **visually richer** (per-scenario accent system, glow, sparkline, metric bars, animated states) but **behaviorally thinner** (read-only pills, no day strip, no location selector, single risk line). Every data value the mockup displays already exists in the real render pipeline — nothing in the mockup invents a data field that the app doesn't already compute.

The gap is **presentation + a new template + a new mount path**, not new data plumbing.

## What already matches

| Concern | Status |
|---|---|
| Shared state derivation | ✅ The mockup proposes `ConditionsPreview.mountCompact(slotEl, opts)`; the bridge already centralizes `_deriveState()` (live `tdGetState` → draft `td_shell_designer_draft` → home coords fallback) |
| Condition banner (icon + temp + feels-like + text) | Both render it; real app uses `env-temp-now` / `env-feel` / `env-cond` bindings |
| Recommended start / return | Both show it — real app computes via `tdEnvComputeBestTimes` + `tdRecommendedStartInfo`; mockup shows the same times as read-only pills |
| Wind / rain values | ✅ Both — real app's 6-tile grid carries wind, rain, humidity, UV, clouds; mockup's 3-metric row carries wind, rain, daylight |
| Daylight | ✅ Both — real app via `tdRemainingDaylightMinutes` / `tdFormatRemainingDaylight`; mockup's "daylight" metric maps to exactly that |
| Demo mode | ✅ Both — real app via `tdEnvRenderDemoBadge` + unified demo payload; mockup's pulsing amber `Demo` badge |
| Collapse / expand | ✅ Both keep it — real app `tdToggleCollapse` + persisted `td_br_conditions_visible`; mockup's chevron |
| Refresh | ✅ Both — real app's refresh lives in the freshness row; mockup's sits in the header |

## Structural and visual differences

| Element | Real app (full card in briefing) | Mockup (compact 380px) |
|---|---|---|
| Header | emoji + "Conditions" + demo/stale badges + date chip + chevron | gradient chip + "Conditions" + location tag + demo badge + forecast/refresh buttons + `Updated 14:32` + chevron |
| Freshness / location row | ✅ status dot + freshness text + refresh + **location dropdown** | ❌ dropped (read-only sidebar) |
| Day selector strip | ✅ multi-day browsing | ❌ dropped |
| Sun path (arc + marker + sunrise/sunset, day/night) | ✅ full CSS arc, night variant with moon + stars | ❌ dropped (design rationale) |
| Recommended pills | ✅ **APPLY the ISO to the trip** (`tdApplyStartISO`) | ✅ kept, **read-only** display |
| Weather detail | ✅ banner + **6 tiles** (min/max, wind, humidity, rain, UV, clouds) | ✅ banner + **3-metric row** (wind / rain / daylight) with severity colors + intensity bars |
| Quick Risks | ✅ accordion, all HIGH/MED items | ❌ replaced by **single top-risk line** |
| Empty state | ✅ "Waiting for a start date" guidance | ❌ no empty-state scenario in the mockup |
| Waypoints / multi-location | ❌ (state `destinations` exists but no strip) | ✅ location tag + waypoint strip |
| Temp-trend sparkline | ❌ | ✅ (decorative garnish on the same temp seam) |
| Updated timestamp in header | ❌ (freshness row shows "Updated X min ago") | ✅ mono `Updated 14:32` |
| Stale badge | ✅ | ❌ (only demo badge) |

## Visual / polish differences

| Aspect | Real app | Mockup |
|---|---|---|
| Card surface | flat `rgba(255,255,255,0.03)` + subtle border | glass gradient + top accent hairline + ambient glow |
| Accent system | static cyan token | per-scenario `--scn / --scn-2 / --scn-glow` drives card glow, chip, text dot, pills, scenario rack, toast |
| Weather icon | emoji in a plain span | animated emoji in a gradient tile with glow |
| Temperature | plain text | gradient text + text-shadow glow, count-up transition |
| Metrics | color-graded text only | severity color + animated intensity bar |
| Pills | flat buttons | gradient pills with shimmer sweep |
| Risk | accordion list | single severity-tinted strip with left accent bar |
| Motion | minimal (arc marker transition) | count-up values, sparkline draw, stagger re-entrance, toast drain, demo pulse, reduced-motion override |
| Background | app chrome | aurora blobs + starfield + vignette (mockup deck only) |

## Data mapping — mockup field → real seam

| Mockup element | Real app seam | Notes |
|---|---|---|
| temp / feel | `env-temp-now` / `env-feel` (unified payload) | same `unify()` source |
| condition text | `env-cond` | same |
| wind metric | `env-wind` | same |
| rain metric | `env-rain` | same |
| daylight metric | `tdRemainingDaylightMinutes` / `tdFormatRemainingDaylight` | same |
| recommended start / return | `tdEnvComputeBestTimes` + `tdRecommendedStartInfo` | mockup read-only; real applies |
| top risk line | `tdEnvDeriveRisks(state)` → first item | real shows all; mockup shows single worst |
| demo badge | `tdEnvRenderDemoBadge` | same |
| updated timestamp | `wx._fetchedAt` in `tdEnvRenderFreshness` | mockup formats as clock time |
| location tag / waypoints | `state.destinations` + `tdEnvSelectedLocLabel` | data exists; no compact renderer yet |
| multi-day range | `state.durationDays` + day-strip data | mockup renders a window aggregate |

## What's missing in each direction

### Mockup features not in the real app (candidate additions)

1. **Compact template + `mountCompact` path** — the whole point of the mockup.
2. **3-metric row with severity bars** (wind / rain / daylight) — replaces the 6-tile grid in narrow slots.
3. **Temp-trend sparkline** — decorative; data is the same temp payload.
4. **Header `Updated` timestamp with live pulse dot** — the freshness data exists, only the placement is new.
5. **Waypoint strip + location tag** — `state.destinations` already models extra stops.
6. **Per-scenario accent system** — visual only; maps to existing severity tokens.
7. **Read-only pills** — a display-only variant of the apply pills (needs an explicit "read-only" flag so the briefing never mutates the trip).

### Real app has (mockup drops)

- Sun arc + sunrise/sunset (the compact rationale: removed for space)
- Day selector strip
- Forecast-location dropdown + freshness state (cached/stale)
- 6-tile grid (humidity, UV, clouds)
- **Apply** recommended pills (mutating)
- Multi-item Quick Risks accordion
- Empty "waiting for a start date" guidance

## Accessibility findings

- **Real app:** collapse header is `role="button"` + `tabindex="0"` + `aria-expanded` + Enter/Space handler; all icon buttons carry `aria-label`; `:focus-visible` outlines exist.
- **Mockup:** the card's collapse is a clickable `<div onclick>` with no keyboard path; the scenario rack uses real `<button>`s (fine); pills are `<span>`s (read-only, acceptable); forecast/refresh are real buttons with `aria-label`s. The compact implementation must convert the header to the same `role="button"` pattern the real card uses.
- Mockup respects `prefers-reduced-motion`; the real card's arc transition is already minimal.

## i18n findings

- **Real app:** every label carries a `data-i18n` key (Conditions, Daylight left, Sunrise, Sunset, Recommended start/return, Wind, Rain, Humidity, UV, Clouds, Quick Risks, empty states, freshness strings, demo badge).
- **Mockup:** hardcoded English — `Conditions`, `Wind`, `Rain`, `Daylight`, `Recommended start`, `Return by`, `Updated`, `Temp trend`, `No active warnings`, `Demo`, risk copy. A compact implementation must add EN+ES keys, not copy the strings.

## Recommended implementation order

1. **Add `COMPACT_ENVIRONMENT_PREVIEW_TEMPLATE`** to `state.mjs` — banner + 3-metric row + read-only pills + single risk line + waypoint strip + demo badge + updated stamp, all `data-bind`-driven like the full card.
2. **Add `ConditionsPreview.mountCompact(slotEl, opts)`** in `mount.mjs` — reuse `_deriveState()`, surface-unique IDs, persisted collapse under a new key (or the existing `td_br_conditions_visible`), and a `tdRefreshCompactEnvironment(canvasEl, state, card)` renderer in `inspector.mjs` that reuses the existing `unify`/`tdEnvComputeBestTimes`/`tdEnvDeriveRisks`/`tdEnvRenderDemoBadge` seams.
3. **Wire `_brMountConditionsPreview`** to choose the compact variant for the briefing slot (width or prop) and keep the full card for the designer canvas.
4. **Add compact CSS** to `BriefingPanel.css` (and the `TripDesignerView.html` block for canvas use) — accent tokens, metric bars, sparkline, glow.
5. **i18n** — add EN/ES keys for the compact labels.
6. **Accessibility** — keyboard-accessible collapse (`role="button"`, `aria-expanded`), `aria-labels`, focus-visible, reduced-motion.
7. **Tests** — compact mount, live-sync re-render, collapse persistence, demo/loading states, waypoint strip, i18n leakage (Spanish render), and a parity test asserting the compact card and full card derive the same temp/wind/rain/daylight/risk values from identical fixtures.

## Validation notes

- No browser/E2E pass was run — Chrome is unavailable in this environment. Visual parity between the mockup and the real card should be confirmed in-browser before the compact renderer is built.
- The mockup's scenario rack (Clear/Cold/Storm/Multi-day/Waypoints/Loading/Demo) is a deck control, not an app feature — none of it should be implemented.