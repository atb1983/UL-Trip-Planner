# Active Trip UI/UX Audit

**Date:** 2026-11-10  
**Scope:** UI/UX only (no code changes)  
**Method:** Code-inspected review of Active Trip (deployed workspace) sources and contracts

## Sources reviewed

- `src/views/ActiveTripView.mjs` — primary orchestrator: templates, mount/hydration, trip state/confirm flow, hero/stepper/focus-secondary grids, side panel, wrap hub, footer/actions, timers, draft/history/outbox handling
- `src/views/ActiveTripView.html` — view chrome, inline CSS, layout/state styling, hero/canvas/side/inspector/journal/wrap patterns
- `src/views/active-trip/state.mjs`, `src/views/active-trip/calculations.mjs` — supporting state/calculation helpers
- `src/views/widgets/ActiveTripFullWidget.mjs` (and related full/compact widgets referenced by slots) — side/inspector surfaces
- `src/panels/ActiveTripPanel.mjs`, `src/styles/styles/_active-trip-sos.css` — panel/SOS styling context
- Tests/footprint awareness: `src/views/ActiveTripView.tests.js`, `ActiveTripView.3phase.tests.js`, `ActiveTripExport.tests.js`, `src/views/widgets/ActiveTripFullWidget.tests.js`, e2e specs

> Note: Static, code-inspected audit (no runtime screenshots/user telemetry). Findings focus on UI/UX patterns, clarity, density, consistency, and improvement opportunities.

---

## Executive summary

**Overall verdict: powerful and state-aware, but very dense and cognitively demanding.**

Active Trip is a capable “deployed trip” workspace that brings planning, live execution, and wrap-up into one surface (hero + phase stepper, focus/secondary widget grids, side/briefing panel, footer actions, and wrap checklist). Its main UX risk is **information and control overload**: many cards, chips, badges, widgets, and state-specific actions compete for attention, and the same trip facts/status can surface in multiple places.

**Highest-value direction:** keep functionality, but enforce a stricter hierarchy by trip phase and task relevance — **show what matters now, summarize status once, and move secondary detail behind clear progressive disclosure** (especially in the side panel and condition/planning widgets).

---

## Verified current-state notes (accuracy pass)

### 1) Surface role and states
- **Deployed-mode workspace** mounted when shell mode becomes `deployed` (trip created/deployed); owns the canvas for the active trip experience.
- **Trip lifecycle/state awareness:** pre-deploy/preparation, active/on-trail/live, and complete/wrap-up behaviors are represented (confirm/deploy state, stepper phases, wrap hub/checklist, archive/review paths). UI adapts by state (e.g. available actions, prompts, completed-trip handling).
- **No-trip/partial data resilience:** draft reads are guarded/lenient in places (e.g. raw draft/countdown needs), with fallbacks to archived/history data for completed/summary contexts.

### 2) Primary layout structure
- **Canvas head:** navigation/actions context (`← Dashboard`, `← Trip Designer` with stateful lock/new-trip behavior), canvas title, and entry to customization/filtering patterns.
- **Hero (`AT_HERO_TEMPLATE`):** trip identity and overview (title/description/banner when available, start badge, outbox/pending indicator), rich **trip-summary chips/stats** (location/activity/crew/start/duration and extras like day/intensity/distance/elevation/envelope/BPW/gear/hydration where applicable), telemetry capsule (weather “Now”, advisories/warnings affordance, timer/countdown/countup, moon indicator in dark hours, demo/key badge context), mission/score ring, and overflow menu (share/calendar/export/discard, etc.). Chips/rows hide when empty rather than showing placeholders in many cases.
- **Phase/stepper and guidance:** journey/phase progression (Plan/Brief/Prep → On Trail/Live → Wrap) communicated via stepper/roadmap and phase-specific prompts/actions (footer/step guidance), not a duplicated canvas “journey band” header.
- **Filter/customize bar:** dashboard-parity filter rail (All + category pills, counts) with collapsed/expanded preference (`td_filtersBarExpanded`) and Customize action.
- **Main content grid (`at-canvas-grid`):**
  - **Focus section** (`ov-focus-grid`): high-priority widgets/slots (e.g. Trip Prep/TripDialer, Trip Route, Insights, Score, Timer, Pitch, Hydration, map/celestial/elevation/timeline-related slots as applicable/state/profile-dependent, Gear Pack, Trip Summary recap, etc.).
  - **Everything Else / secondary section** (`ov-secondary-grid`): additional widgets (Forecast, Weather Timeline, Lunar, Trail Tips/Notes, etc.), collapsible section head with counts/tools.
  - Sections support expand/collapse patterns and widget arrangement/filtering; slot visibility varies by profile/state/plugin availability.
- **Right side panel / rail (`at-canvas-side`):** collapsible/expandable with persisted preference **`td_at_side_collapsed`** and expand tab (“Briefing” label context, panel-aware). Hosts briefing content/inspector cards, **Offline & freshness** (shared template/seams), **Map Preview** (plugin-gated/shared component), **Gear Pack Companion** panel (weight, hydration/nutrition, collapsible subcards), and panel-routed surfaces (journal/active-trip/gear inspector contexts) depending on selection/state.
- **Wrap hub (completed flow):** horizontal checklist/action strip for post-expedition tasks (e.g. review hydration/nutrition, gear/dead-weight review, export/share/summary actions) with status/badges and per-action CTAs.
- **Footer/status & actions:** contextual hints, pre-departure checks/warnings/reviews (conditions/hazards/gear/meals-hydration as relevant), and primary progression actions driven by trip state.

### 3) Data, persistence, and trust signals (UX-relevant)
- Multiple trip-scoped persisted keys (draft, confirm state, journal/notes split, trail-launched, gear/checklist/worn/used, camp, HNP consumption, review snapshots/flags, etc.) with explicit teardown/reset rules to avoid cross-trip leakage.
- Weather/advisories/scoring logic influences hero chips, insights/score, and warnings; offline/outbox/pending-upload indicators communicate sync state.
- Freshness/offline/readiness concepts appear in side/briefing contexts (shared with designer patterns) — important for trust but easy to duplicate.

---

## What is working well (keep)

- **Phase-aware workflow:** prep → live/on-trail → wrap structure, stepper guidance, and wrap checklist align the UI with what the user needs at each stage.
- **Rich, actionable context in one workspace:** hero chips/telemetry, route/conditions/gear/journal/readiness access reduce context switching during a trip.
- **Stateful resilience:** guarded reads, fallbacks (including archived/completed data), and explicit teardown/persistence rules support continuity and reduce stale-data carryover.
- **Customization and filtering:** focus/secondary organization, filter bar, widget arrangement/tints/categories, and collapsible sections/side panel allow power-user control.
- **Inline trust cues:** pending upload/outbox, freshness/offline/readiness, plugin/demo/data-availability gating, and confirmation/review prompts surface important operational status.

---

## UI/UX issues and risks

### P0 — Cognitive load and hierarchy
- **Too many simultaneous elements:** hero (identity, chips, telemetry, score, menu), stepper, filter/customize bar, focus grid, secondary grid, side panel cards, footer checks/actions, and wrap hub (when relevant) create a high scan cost.
- **Competing primary actions:** navigation, deploy/start/next-step actions, review/warn CTAs, widget actions, and overflow menu items can dilute “what should I do now?” in each phase.
- **Dense widgets/cards:** planning, conditions, gear, hydration, journal/notes, and insights surfaces each carry substantial detail; together they can overwhelm, especially on smaller screens.

### P1 — Repetition and verbosity
- **Trip facts repeated across surfaces:** location/activity/crew/time/duration/distance/elevation/gear/hydration/status may appear in hero chips, summary widgets/cards, side panels, and footer hints.
- **Status/alerts duplicated:** warnings, readiness, freshness/offline, pending upload, and review-needed states can be expressed in multiple places with different wording/emphasis.
- **Phase/state messaging overlap:** stepper labels, footer hints, pre-departure checks, and card-level prompts may restate the same requirement/action.

### P1 — Clarity of “current phase” and next action
- **State-dependent controls need unmistakable framing:** locked Trip Designer/edit paths, pre-departure checks, start/continue/wrap actions, and post-finish review tasks must clearly indicate *why* an action is available, required, or blocked.
- **Wrap flow complexity:** multiple review targets (HNP, gear/dead-weight, export/share/summary) are valuable but need a clear priority order and completion model to avoid checklist fatigue.

### P1 — Side panel / rail usability and density
- **Rail is useful but can become a second full workspace:** briefing + offline/freshness + map + gear companion (+ inspector/journal contexts) stacks many concerns in a narrow column.
- **Narrow-width pressure:** rail content must work within constrained width (grid column; collapses/stacks on smaller breakpoints). Dense tables/chips/metrics/controls risk wrapping, truncation, or cramped tap targets.
- **Default/behavior:** side panel collapse is **persisted** (`td_at_side_collapsed`) with expand/collapse controls — good; behavior should remain adaptive on narrow viewports and clearly labeled by current panel context.

### P2 — Discoverability, progressive disclosure, and interaction cost
- **Important actions/details may be buried:** inside collapsible sections, widget menus, overflow menus, or side-panel subcards.
- **Filter/section controls add power but also UI chrome:** collapsed filter rail (with preserved counts/active state) is helpful; ensure discoverability and avoid hidden active filters.
- **Hover-dependent affordances risk:** any critical info/action must remain visible or explicitly accessible via tap/keyboard/focus.

### P2 — Consistency, states, and recovery
- **Empty/loading/error/offline/missing-data states vary by widget/surface:** each should consistently answer *what’s missing*, *impact*, and *next action*.
- **Plugin-gated/demo/unavailable features:** must degrade clearly (hidden when appropriate, or explained when expected) without leaving gaps/confusing placeholders.
- **Multi-day/multi-location and live-updating data:** selection/scope (e.g. current day/point/now) must be explicit; avoid repeating per-day/per-point details across hero, widgets, and side panel.

### P2 — Accessibility and responsiveness
- **Keyboard/focus management:** many interactive chips/buttons/cards/toggles/menus across hero, grids, side panel, and footer require logical tab order and predictable focus return after open/close/apply/collapse.
- **Touch targets and spacing:** compact chips, filter pills, icon buttons, and dense side-panel controls need 44×44-friendly affordances where practical.
- **ARIA/live updates:** dynamic timers, advisories, counts, collapses, and state changes should announce meaningfully without noise.
- **Responsive behavior:** hero telemetry/chips, 2-col canvas+side layout, and widget grids must remain scannable on narrow screens (stacking, wrapping, no horizontal overflow of critical controls).

### P3 — i18n and content quality
- **Mixed hardcoded/localized strings:** templates and dynamic text include `data-i18n` usage but also hardcoded labels/copy in places; composed/phase-specific messages need consistent EN/ES coverage and natural phrasing.
- **Terminology consistency:** align terms across hero, stepper, footer, widgets, and wrap hub (e.g. pre-departure checks, review, warnings, gear packed, start/end, trip states).

---

## How to reduce density without losing functionality

**Principle:** progressive clarity by **phase and relevance** — one primary task context at a time, with summaries first and details on demand.

### 1) Essential now vs secondary vs on-demand
- **Always visible (per phase):** current trip identity/state, the single most important next action, critical blockers/warnings, and key live context (e.g. time/countdown or elapsed, core weather/safety signal, sync/offline issue if actionable).
- **Summarized:** totals/counts/status badges (packed, warnings, reviews pending, risks, days/points) instead of repeating full lists.
- **Collapsed/on-demand:** detailed forecasts, full advisory/risk lists, score breakdowns, envelope/route-by-day-point details, gear companion breakdowns, journal history/details, and advanced widget content.
- **Hide when not applicable:** phase-inappropriate controls/cards, empty plugin-gated surfaces, and non-actionable states (with explanation when needed).

### 2) One fact, one home (eliminate repetition)
- **Canonical homes:** hero = identity + immediate live status; stepper/footer = next action/blockers; Focus grid = primary in-phase tasks; Secondary grid = supporting tools; side panel = contextual deep-dive/briefing for selected concern; wrap hub = post-trip completion checklist.
- **Do not restate full details:** if hero shows a warning count/summary, link/focus the owning card/panel for details rather than duplicating the list.
- **Multi-day/multi-location:** use a selection-driven readout (current day/point/Now/Trip scope) plus one summarized “by day & location”/envelope view — never duplicate per-day/per-point details across surfaces.

### 3) Phase-based progressive disclosure
- **Pre-departure/Prep:** emphasize readiness blockers, conditions/hazards review, gear/hydration confirmation, and route/start readiness; de-emphasize wrap/review-complete artifacts.
- **On Trail/Live:** emphasize timer/progress, current conditions/safety, quick logging/journal/notes, navigation/route and critical actions; keep planning/setup detail summarized.
- **Wrap/Complete:** emphasize checklist completion (HNP/gear review, notes/journal/export/share/summary) and archive outcomes; collapse live-execution controls.

### 4) Side panel (rail) guidance
- **Default:** keep collapse state **persisted** (`td_at_side_collapsed`); consider adaptive behavior on narrow viewports (prioritize main canvas tasks).
- **Content priority:** show only context relevant to the current selection/phase; keep Offline & freshness as the authoritative readiness/freshness verdict; avoid stacking multiple equally loud cards.
- **Rail-width discipline:** single-column, wrap-safe, stacked actions, compact metrics, and clear subcard collapse headers (counts/status) — no dense multi-column layouts.
- **Navigation:** “jump to/fix in main canvas” affordances from side-panel warnings/readiness items where applicable.

### 5) Essential-elements checklist (Active Trip, by need)
1. **Trip state & identity:** where/what/when (or live status) and current phase.
2. **Next required action / blocker:** one clear CTA or fix path.
3. **Critical live/safety context:** time, key weather/advisory/risk signal relevant now.
4. **Progress/readiness summary:** prep completion, packed/hydration/review status as counts/badges.
5. **Trust state:** pending upload/sync, offline/freshness/data availability when actionable.
6. **On-demand access:** full details (conditions, risks, score, route/day-point breakdowns, gear/journal/review records) one interaction away.

---

## Prioritized recommendations

### P0 — Clarify phase and primary action
1. **Single “what matters now” strip per phase:** one prominent area for current phase, top blocker(s), and primary CTA (with direct fix/focus actions).
2. **Simplify action hierarchy:** distinguish primary progression actions from secondary reviews/exports/menu actions; reduce competing CTAs in hero/footer.
3. **Make state constraints explicit:** clearly label locked/unavailable/edit actions (e.g. trip started, completed/wrap-only) with reason.

### P1 — Reduce density and repetition
4. **Deduplicate facts/status:** define canonical homes for trip facts, warnings, readiness/freshness, and review states; replace repeats with concise summaries + links.
5. **Progressive disclosure in grids and side panel:** default to summaries/counts; expand high-severity/active items, collapse detailed breakdowns (risks, score, envelope/by-day-point, gear/hydration details, journal history).
6. **Streamline hero:** keep identity, essential live telemetry, and key chips; move secondary stats/controls into overflow or owning widgets.

### P1 — Strengthen wrap and review flows
7. **Prioritized wrap checklist:** order by impact (safety/data capture/reviews before export/share), show clear done/remaining states, and avoid reopening completed reviews as “pending” on resume unless truly required.

### P2 — Rail, responsiveness, and interaction quality
8. **Rail-width and focus management:** ensure side panel and key widgets remain usable at narrow widths with stacked layouts, wrap-safe chips, 44×44 targets, and predictable focus return.
9. **Consistent state patterns:** standardize empty/loading/error/offline/stale/missing-data messaging (status, impact, next action) across widgets and panels.
10. **Filter/section discoverability:** keep collapsed filter state/counts clear; ensure active filters and section collapse states are always understandable.

### P3 — Content, accessibility, and consistency
11. **i18n/terminology sweep:** complete EN/ES coverage for dynamic/composed/phase strings (aria/title/placeholder/toasts), normalize labels and units.
12. **A11y polish:** verify keyboard paths, ARIA for dynamic regions/toggles/menus, contrast/focus visibility, and reduced-motion behavior for live/timed updates.

---

## Suggested validation plan (when implementation is requested)

- **Phase flows:** pre-departure readiness, start/go-live transition, on-trail logging/navigation/safety checks, finish → wrap checklist completion, resume/reopen states, discard/new-trip reset.
- **Density/repetition checks:** confirm each key fact/status has one canonical home; multi-day/multi-location selection produces one readout + one summary (no duplicates).
- **Rail & layout:** persisted side collapse/expand, narrow-width stacking, plugin-gated/map/offline cards, long translated strings/place names, no clipped critical controls.
- **Trust & data states:** pending upload/outbox, offline/stale/missing forecast/data, demo/key-missing badges, plugin-disabled surfaces.
- **Accessibility:** keyboard-only operation, focus order/return, screen-reader announcements for timers/warnings/state changes, touch targets, reduced motion.

---

## Bottom line

Active Trip is **feature-rich and operationally capable**, but its UX will improve most by **reducing simultaneous density and duplication**: make the current phase and next action unmistakable, keep essential live/trust signals visible, summarize status once, and move detailed breakdowns (especially in the side rail and supporting widgets) behind clear, state-aware progressive disclosure. This preserves all functionality while making the workspace faster to scan and easier to act on during real trips.