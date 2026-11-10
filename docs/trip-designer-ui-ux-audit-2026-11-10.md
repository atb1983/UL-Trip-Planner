# Trip Designer UI/UX Audit

**Date:** 2026-11-10  
**Scope:** UI/UX only (no code changes)  
**Method:** Code-inspected review of Trip Designer sources and contracts

## Sources reviewed

- `src/views/TripDesignerView.html` — view chrome, large inline CSS, layout/states/disclosure styling, i18n hook usage
- `js/views/trip-designer/mount.mjs` — mount/unmount lifecycle, edit/restore/fresh-start behavior, draft hydration seams
- `js/views/trip-designer/state.mjs` — header/presets/section templates, hero/progress/chips markup, shared UI state/constants
- `js/views/trip-designer/layout.mjs` — section layout/spine, collapse/expand and section chrome behavior
- `js/views/trip-designer/form.mjs` — form interaction and smart date/field behaviors
- `js/views/trip-designer/wiring.mjs` — deploy/create flow, draft patch/save seams, route/save handoff, reset/create guards
- `js/views/trip-designer/gate.mjs` — preset-first/start-here gate, spotlight/hint timing and dismissal behavior
- `js/views/trip-designer/required.mjs` — required-field rules and completion semantics
- `js/views/trip-designer/inspector.mjs` — trip preview/completion refresh, section peeks, readiness/inspector-side summaries
- `js/views/trip-designer/i18n.mjs` — i18n text/attribute application helpers
- Related modules sampled for UX behavior: `when.mjs`, `where-route-actions.mjs`, `what.mjs`, `conditions.mjs`, `environment.mjs`, `map.mjs`, `draft.mjs`, `flash.mjs`
- `src/views/TripDesignerView.tests.js` (footprint awareness)

> Note: This is a static, code-inspected audit. It identifies UI/UX patterns, risks, and improvement opportunities; it does not include runtime screenshots or user-testing telemetry.

---

## Executive summary

**Overall verdict: strong foundation, not yet fully clear/simple.**

The Trip Designer has a capable and thoughtfully engineered UX model: a staged planning flow, explicit progress/readiness feedback, route and conditions integration, and careful state handling behind the UI. The primary UX gap is **cognitive and interaction complexity** — many signals, controls, and computed details compete for attention, so the experience can feel dense and less discoverable, especially for new, mobile, or non-hover users.

**Biggest opportunities:**
1. Simplify the primary path and reduce simultaneous cognitive load.
2. Make blockers, required fixes, and key recommendations unmistakable without hover.
3. Unify terminology, labels, and summary locations.
4. Improve consistency of states (empty/loading/error/offline), accessibility on dense controls, and i18n/copy quality.

---

## What is working well (keep)

### 1. Clear planning structure
- A recognizable 4-step flow — **Where → What → When → Conditions** — with numbered/roadmapped sections, collapsible bodies, peeks, and badges supports progressive trip definition.
- Section chrome (set/missing/required/attention states) and a visual progression model help users understand where they are in the process.

### 2. Strong progress and readiness feedback
- Hero progress ring, trip-preview sentence/chips, section completion markers, next-step guidance, and deploy gating communicate “how complete is this trip?”.
- Required-field logic is centralized conceptually (completion/readiness aligned with field rules), reducing contradictory “done vs missing” signals.
- Past-start and other guard behaviors protect users from creating/updating invalid trips.

### 3. Effective entry and recovery affordances
- **Quick Presets** (including Custom/idea/suggested paths) and a start-here/gate pattern reduce blank-slate friction for first-time or reset flows.
- Edit/restore vs fresh-trip behavior is treated as distinct flows, which is important for user trust and data continuity.
- Reset/create affordances exist in the deploy/readiness context rather than being scattered arbitrarily.

### 4. Context integrated near decisions
- Route building (start/stops/end, route loading/actions, distance), timing, and **Conditions/environment** context are surfaced close to planning decisions.
- Forecast/location/scope/day concepts and recommendations (e.g. timing suggestions, nowcast/contextual details) can add real planning value when presented clearly.

### 5. Intentional interaction feedback
- Visible feedback patterns (badges, flashes/highlights, next-target cues, status text, toasts, live/readiness updates) help users perceive state changes.
- Evidence of accessibility-minded patterns in places: focus-visible treatment, keyboard-operable toggles/headers, `aria-live`/status regions, and some reduced-motion/touch considerations.

### 6. Trust-oriented flow contracts (UX impact)
- Single-writer/deploy seams, draft patch behavior, and edit vs new-trip handling reduce the risk of the UI showing one state while the saved/active trip behaves differently.
- These contracts are not visual features, but they materially support a reliable user experience.

---

## UI/UX issues and risks

### P0 — Cognitive load and visual density (highest impact)

**Symptoms observed**
- Many concurrent elements compete for attention: hero/preview, progress ring, presets/gate and hints, next-step callout, 4 form sections, peeks/badges, route bar/actions, conditions/forecast bands, chips/pills, recommendations, and status messages.
- The **Conditions/environment** surface is particularly dense (multiple bands, scope/day selectors, location chips, nowcast, recommendations, freshness/missing states, and disclosed details).
- Micro-interactions (spotlight, pulses/flashes, target cues, chevrons, badges) are individually helpful but collectively busy.

**User impact**
- Harder to answer: *What do I need to do now? What is a decision vs information? What is blocking me?*
- Increased scan time and fatigue; higher chance of missing critical actions or warnings.

### P1 — Discoverability and progressive disclosure

**Symptoms observed**
- Some information/actions are easier to notice on hover/focus-within than by default; touch users may not discover them consistently.
- Collapsed sections and compact inspector/conditions presentations hide detail for cleanliness, but can also hide the reason for a blocker or the location of a fix.
- Multiple summaries repeat similar facts (hero chips/preview, section peeks, route summary/chip, conditions/range, readiness cues).

**User impact**
- Important recommendations or fixes can be overlooked.
- Redundant restatements increase noise without always increasing clarity.

### P1 — Clarity of labels, copy, and mental model

**Symptoms observed**
- Mixed terminology: origin/destination vs start/end point/stop; route/library vs inline/calculated route; forecast scope/freshness/stale/missing/cached concepts; deploy/readiness language.
- Action outcomes may not be immediately obvious at point of use: applying a preset vs customizing, loading/clearing/replacing a route, adding stops near limits, recommended start/return behavior (including locked/read-only states), and exactly what “Create Trip” commits in new vs edit contexts.
- Icon/emoji-led cues are common in compact areas; without consistent textual reinforcement they can be ambiguous.

**User impact**
- Users may hesitate, misinterpret state, or take unintended actions.
- Planning confidence depends on understanding *what changed* and *what will be saved/applied*.

### P1 — Forms, validation, and error recovery

**Symptoms observed**
- Validation/gating exists (required fields, past start, route/stop constraints, missing forecast/location context), but feedback and recovery affordances are distributed across badges, callouts, toasts, inline hints, and card states.
- Interdependent inputs (start/date/time/duration, route points/order/stops, conditions scope/source) create cause→effect relationships that may not always be explicit.
- Edit/restore and stale/past-start scenarios require especially clear recovery guidance.

**User impact**
- Users can know something is wrong without knowing the fastest fix.
- Fixing one issue may unexpectedly affect another without a clear explanation.

### P2 — Empty, loading, error, and offline states

**Symptoms observed**
- Different surfaces (map, route, conditions/forecast, location, edit/restore, draft/deploy contexts) handle absence/failure/staleness in different ways.
- Conditions/forecast includes nuanced states (e.g. freshness, missing data, source/location context) that are powerful but can be hard to interpret when not framed consistently.

**User impact**
- Inconsistent state patterns reduce predictability and trust, especially under offline, missing-data, or stale-data conditions.

### P2 — Accessibility and input modality

**Strengths to preserve**
- Focus-visible styling, keyboard interaction patterns in several controls/sections, `aria-*` state usage, and live/status messaging appear in the implementation.

**Risks to address**
- **Dense tab/focus order:** many pills/chips/buttons/selectors/toggles across Where/When/Conditions can make keyboard navigation lengthy or disorienting.
- **Focus management:** after expand/collapse, apply/clear route, add/remove stop, or resolve blockers, focus should land predictably on the next relevant control.
- **Touch targets and spacing:** compact route chips, day/scope strips, and condition actions may be tight on small screens.
- **Hover parity:** any essential information or action that is primarily hover-revealed needs a persistent or clearly discoverable tap/focus alternative.
- **Dynamic ARIA coherence:** broad custom interactivity requires consistent naming/state announcements across all components.

### P2 — Responsiveness and layout resilience

**Symptoms observed**
- Canvas + rail/inspector composition, multi-row chips, and dense cards increase layout pressure on narrow widths.
- Long place names, multiple stops, translated strings, and tall stacked content can stress wrapping, overflow, and orientation.

**User impact**
- Critical controls or summaries can become harder to see/reach on phones or mid-size viewports.
- Users may lose sense of progress/position in long, heterogeneous scrolling layouts.

### P2 — i18n and content consistency (UX-visible)

**Symptoms observed**
- i18n infrastructure is present (`data-i18n`, attribute hooks, resolver/helpers), but the feature’s size and dynamic content increase risk of residual hardcoded/fallback strings, inconsistent aria/title/placeholder text, and unevenly localized toasts/previews.
- Composed copy (trip preview sentences, counts/plurals, dates/times, ranges, units, recommendations) must read naturally in EN and ES.

**User impact**
- Language inconsistency breaks clarity and polish, especially for Spanish users.
- Poorly composed dynamic strings reduce comprehension at key decision points.

### P3 — Structural UX debt (manifests as inconsistency)

**Symptoms observed**
- A very large template/CSS surface (`TripDesignerView.html`) plus a broad, highly decomposed module set increases the likelihood of drift: similar controls behaving or looking slightly differently, uneven state handling, and copy/label mismatches.

**User impact**
- Users experience inconsistency as “unpredictable UI,” even when individual pieces are well intended.

---

## Prioritized recommendations

### P0 — Make completion and recovery unmistakable
1. **Simplify the primary path.** Default view should clearly answer: *Where do I start? What am I doing? When? What is blocking Create Trip?*
2. **Add a single blocker-resolution pattern.** Present missing/invalid items in one obvious place with direct “fix” actions that focus/expand the exact field or section (e.g. past start, missing start point, required activity/crew/date, stop limit, missing forecast context).
3. **Clarify the commit model.** Make it explicit near the CTA what “Create Trip” does now (new vs edit), what is saved/applied, and what remains editable later.

### P1 — Reduce density and improve discoverability
4. **Consolidate repeated summaries.** Choose canonical locations for readiness, route summary, trip time window, and key conditions; keep other instances lightweight.
5. **Make critical recommendations persistent.** Recommended start/return, stale or missing forecast/data, and important advisories should be visible or explicitly discoverable without hover (full touch parity).
6. **Strengthen Conditions hierarchy.** Separate primary information (current/selected conditions for the chosen scope) from secondary detail (comparisons, tips, extended bands/metrics). Label scope clearly (NOW / selected day / whole trip).

### P2 — Improve interaction quality and accessibility
7. **Run a focused a11y + touch pass.** Ensure 44×44 targets, logical tab order, predictable focus return after dynamic actions, non-hover access to all actions/info, and accurate `aria-expanded/pressed/disabled/selected/live` behavior.
8. **Make dependencies explicit.** Show cause→effect for start time ↔ end/duration, route edits ↔ distance/conditions, and scope/date changes ↔ displayed forecast data.
9. **Standardize state patterns.** Every empty/loading/error/offline/stale state should state: *what is missing or wrong*, *why (if useful)*, and *the single next action*.

### P3 — Consistency, content, and resilience
10. **Designer-scoped i18n/content sweep.** Move remaining dynamic/hardcoded UI strings (including aria/title/placeholder/toast/preview/composed copy) to flat EN/ES keys with natural phrasing and consistent units/date formats.
11. **Normalize controls and semantics.** Align icon+label usage, badge meanings/colors, button hierarchy (primary/secondary/destructive-clear), and read-only/locked presentations across Where/When/Conditions.
12. **Responsive stress-test the real cases.** Validate narrow phones, long translated strings/place names, many stops/chips, and edit/restore/stale states to prevent clipping, overflow, or hidden critical controls.

---

## Suggested add/remove/defer decisions (UX-oriented)

### Consider adding
- A compact **“Trip ready?”** summary with direct fix links/actions.
- Clearer **empty states** with next actions (e.g. “Add a start point to see route and conditions”).
- Persistent text labels (or always-visible hints) for icon-only/ambiguous controls in dense areas.
- Brief inline expectation text near deploy for edit vs new-trip outcomes.

### Consider de-emphasizing or removing
- Duplicated status/readout surfaces that do not change decisions.
- Non-essential hover-only details and decorative motion/spotlight beyond first-run/helpful contexts.
- Metrics or advisories presented without a clear planning action or interpretation.

### Consider deferring (until clarity improves)
- Additional advanced indicators/controls in Conditions or route surfaces unless they replace existing complexity or are placed behind clearly labeled progressive disclosure.

---

## Suggested validation plan for future UX changes (when implementation is requested)

- **Task-based usability checks:** first-time create, preset-to-create, add multi-stop route, resolve past-start/blockers, edit existing trip, create under missing/offline forecast conditions.
- **Accessibility checks:** keyboard-only completion path, screen-reader announcements for readiness/errors/updates, focus return, touch target sizing, reduced-motion behavior.
- **Responsive/i18n checks:** 320/375px widths, long EN/ES strings and place names, date/time/unit formatting, and overflow/scroll behavior.
- **State-matrix review:** empty, partial, complete, invalid, stale, loading, offline, error, edit/restored, and locked/recommended states per surface.

---

## Bottom line

Trip Designer’s **core UX architecture is promising**: it models trip planning as a guided, stateful, context-aware flow and already provides meaningful feedback and safeguards. To make it consistently **clear, calm, and easy to complete**, prioritize **reducing cognitive load, surfacing blockers/recommendations without hover, unifying terminology and summaries, and hardening state/accessibility/i18n consistency**. These changes would deliver the largest user-facing improvement without requiring a rethink of the underlying feature model.