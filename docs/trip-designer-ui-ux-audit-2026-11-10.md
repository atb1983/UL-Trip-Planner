# Trip Designer UI/UX Audit

**Date:** 2026-11-10  
**Scope:** UI/UX only (no code changes)  
**Method:** Code-inspected review of Trip Designer sources/contracts, with a follow-up accuracy pass on presets, preview rail, and rail cards

## Sources reviewed

- `src/views/TripDesignerView.html` — view chrome, inline CSS, layout/states/disclosure styling, i18n hooks
- `js/views/trip-designer/mount.mjs` — mount/unmount, edit/restore/fresh-start behavior, preview rail mount/collapse persistence, draft hydration
- `js/views/trip-designer/state.mjs` — templates for header/presets/sections/summary, conditions/sun/lunar/map/offline cards, deploy bar, route/location UI
- `js/views/trip-designer/layout.mjs` — section/rail layout behavior and spine/layout helpers
- `js/views/trip-designer/form.mjs`, `when.mjs`, `where-route-actions.mjs`, `what.mjs` — form and planning interactions
- `js/views/trip-designer/wiring.mjs` — create/reset/deploy flow, draft patch/save seams, guards
- `js/views/trip-designer/gate.mjs`, `required.mjs`, `inspector.mjs` — start-here/gate, required-field/readiness logic, previews/peeks/refresh
- `js/views/trip-designer/presets.mjs`, `ai-modal.mjs` — quick presets, suggested presets, and Trip idea flow
- `js/views/trip-designer/conditions.mjs`, `environment.mjs`, `map.mjs`, `draft.mjs`, `flash.mjs`, `i18n.mjs` — conditions/environment, map/route, draft/state feedback, localization hooks
- `src/views/TripDesignerView.tests.js` (footprint awareness)

> Note: This is a static, code-inspected audit. It identifies UI/UX patterns, risks, and improvement opportunities; it does not include runtime screenshots or user-testing telemetry.

---

## Executive summary

**Overall verdict: strong foundation, but still cognitively dense and not consistently “obvious.”**

Trip Designer has a capable planning model: staged form sections, readiness/progress feedback, route building, and rich contextual previews (conditions, sun, lunar, map, offline). The main UX issue is not missing capability — it is **how much the user must parse at once** and **how unevenly key information/actions are surfaced**.

**Most important calls (current state):**
- **Right preview rail is useful, but heavy.** Keep it; it provides real planning context. Do **not** default it to collapsed for all users, but improve its hierarchy and consider adaptive defaults (persisted choice, auto-collapse on narrow widths).
- **Quick presets are directionally good but currently minimal/static in a specific way:** only **Custom** and **Trip idea** are fixed buttons now; former static presets (dayhike/quickfix/weekend/backcountry/thruhike) are removed. **Suggested presets** are generated dynamically (context-aware, relevance-ordered, capped/deduped) — valuable, but their quality/clarity depends on available user data and labeling.
- **Rail cards need prioritization:** Summary, Conditions, and Map/route context are high-value; Sun/Lunar/Offline are useful but should be secondary, clearly scoped, and easier to scan/collapse by relevance.

---

## Verified current-state notes (accuracy pass)

### 1) Main layout and flow
- **4 form sections:** Where, What, When, Details (with Conditions/environment presented as a preview/context surface in the right rail). The form is roadmapped with numbered sections, collapsible bodies, peeks, badges, and next-step/readiness cues.
- **Sticky deploy bar** in the form area includes Reset, pin, and **Create Trip / Start Prep** CTA with readiness/hint text.
- **Preset-first/gate behavior:** a “Start here”/Quick Presets banner and related guidance introduce planning for fresh/reset states.

### 2) Right preview rail (`td-canvas-side`) — structure and behavior
- The designer renders a **right-side preview rail** (separate from the left shell rail, which is hidden while the designer is active) with collapse/expand controls:
  - `#td-side-collapse-btn` (collapse)
  - `#td-side-expand-tab` (“Preview” tab to re-expand)
  - Grid toggles `side-collapsed` and persists preference via `localStorage` key **`td_designer_side_collapsed`**
- **Default state (code-inspected):** rail starts **expanded** unless the user previously stored a collapsed preference (`stored === 'true'`). This is a reasonable desktop default because the rail carries meaningful planning context.
- **Rail contents (current template order):**
  1. **Trip Summary** (`SUMMARY_TEMPLATE`)
  2. **Conditions Preview / Environment** (`ENVIRONMENT_PREVIEW_TEMPLATE`)
  3. **Sun preview** (`SUN_PREVIEW_TEMPLATE`)
  4. **Lunar preview** (`LUNAR_PREVIEW_TEMPLATE`)
  5. **Map Preview** (`MAP_PREVIEW_CANVAS_PLACEHOLDER` / resolved map card; doubles as route-details surface when a route is applied)
  6. **Offline & freshness** (`OFFLINE_READINESS_TEMPLATE`, placed last as a closing verdict)

### 3) Quick presets — current state
- **Fixed/static preset buttons currently present:** **Custom** and **Trip idea** (AI/surprise mood flow). 
- **Removed static presets (intentional):** `dayhike`, `quickfix`, `weekend`, `backcountry`, `thruhike` are explicitly removed from the template.
- **Dynamic “Suggested” presets:** rendered into `#td-suggested-presets` (with separator) by `tdRenderSuggestedPresets`:
  - Built from activity archetypes and filtered by activity availability/customization rules.
  - Personalized/tuned from saved/user context (destination pool, history/frequency, common crew, shape/duration/distance tuning) without fabricating destinations; chips without real places carry no fake destination.
  - Relevance-ordered (history-weighted) with per-activity caps/demotion behavior to avoid one activity dominating; hides the row when nothing applicable exists.
  - Intended as context-aware starting points rather than fixed one-size templates.

### 4) Preview rail cards — current state
- **Trip Summary:** high-level trip/readiness snapshot (useful anchor at top of rail).
- **Conditions Preview / Environment:** rich, central planning context (forecast/location/scope/day selection, bands/metrics, recommendations/nowcast/freshness/missing states). Powerful but the densest card.
- **Sun preview:** dedicated solar/timing context card adjacent to conditions.
- **Lunar preview:** separate, plugin-gated/collapsible card (`td-canvas-lunar-card`) showing lunar phase/illumination/visual/copy tied to trip timing; “Open lunar forecast” action is hidden in current UI comments/behavior (modal support exists in code paths), so the card functions primarily as an inline preview.
- **Map Preview / Trip Map card:** shared preview component; also serves as route-details surface when a route is applied. Includes collapse/unavailable/loading behaviors and route-relevant context.
- **Offline & freshness:** placed last as an overall readiness/verdict card (coverage/freshness style concerns).

---

## Assessment by area

## A. Overall flow and clarity
**What works**
- Staged planning (Where/What/When/Details) with progress/readiness cues, peeks, badges, and deploy gating supports completion.
- Edit vs fresh-create handling, draft/restore logic, and guards (e.g. past start) reduce invalid states.

**Issues**
- High information density and many concurrent states make the “next best action” less obvious than it could be.
- Repeated summaries (hero/preview, peeks, rail cards, route/map/conditions details) can reinforce or overwhelm depending on context.

## B. Quick presets (current implementation)
**What works**
- **Custom** is the right explicit baseline for manual planning.
- **Trip idea** lowers blank-slate effort by generating a plausible starting point (mood-driven) rather than forcing full manual setup.
- **Suggested presets** are a strong UX direction: adaptive, relevance-ordered, and grounded in saved/history context rather than static guesses.

**Issues / risks**
- **Discoverability and expectation-setting:** users may not understand the difference between *Custom*, *Trip idea*, and *Suggested* (static choice vs generated idea vs personalized suggestions).
- **Variable quality/availability:** suggested presets depend on available routes/places/history; when sparse, the row may be thin or absent, which can feel inconsistent unless explained.
- **Labeling/detail clarity:** chips need to clearly communicate what will be prefilled (destination/timing/activity/crew/distance) and what remains for the user to confirm.
- **Potential redundancy with Trip idea:** both are “help me start” mechanisms; without clear framing they can compete.

**Recommendation**
- Keep all three concepts, but **differentiate them explicitly**:
  - **Custom:** “Start from scratch”
  - **Suggested for you:** context-aware picks from your saved/history data
  - **Trip idea:** generate a concept when you want inspiration
- Show a short helper/empty-state for suggestions (e.g. “Save routes or places to get personalized trip suggestions”) when none are available.
- Ensure every preset/suggestion preview states *what will be filled* and never implies fabricated places/data.

## C. Right preview rail (usefulness and default state)

### Is the rail useful?
**Yes — useful and worth keeping.** It gives immediate planning context (summary, conditions, map/route, lunar/solar cues, offline/freshness) without forcing navigation away from the form. This is especially valuable when adjusting Where/When and checking consequences.

### Should it be collapsed or expanded by default?
**Recommendation: expanded by default on desktop (current behavior), but adaptive.**
- **Keep expanded by default** for first/typical desktop use: preserves discoverability and the benefit of live context.
- **Persist user choice** (already implemented via `td_designer_side_collapsed`) — this is the right primary rule.
- **Auto-collapse (or deprioritize) on narrow/small viewports** where the form is the primary task and rail content becomes a long secondary column.
- **Consider first-run emphasis, not permanent expansion pressure:** if users frequently collapse it, treat that as a signal to reduce rail density before changing the default globally.

### Rail UX risks
- The rail can become a “second interface” competing with the form.
- Dense cards (especially Conditions) increase scan cost.
- Important blockers/recommendations may be seen too late if they live only in rail cards.

## D. Audit of preview rail elements/cards

### 1. Trip Summary (top)
- **Value:** High. Quick orientation/readiness snapshot.
- **UX notes:** Good placement at top; should remain concise and action-oriented (what’s set/missing, key trip facts).
- **Improve:** Link/focus missing items in the form; avoid duplicating long prose already visible elsewhere.

### 2. Conditions Preview / Environment
- **Value:** High for trip decisions, but **highest complexity/cognitive load** in the rail.
- **UX notes:** Combines location/scope/day selection, metrics/bands, recommendations, nowcast, freshness/missing/offline-like concerns — powerful yet dense.
- **Improve:** Establish a strict hierarchy (selected conditions first, recommendations second, deep detail third). Make scope (NOW/selected day/trip window) and data source/freshness/missing states explicit in plain language. Avoid hover-only access to key insights/actions.

### 3. Sun preview
- **Value:** Medium-high (useful for start/end/daylight planning).
- **UX notes:** Relevant, but should complement (not duplicate) timing cues already shown in When/Conditions.
- **Improve:** Keep compact; show only decision-relevant times/deltas by default, with details progressive-disclosed.

### 4. Lunar preview
- **Value:** Medium and context-dependent (high for night/photography/stargazing/camp planning; low for many daytime trips).
- **UX notes:** Current implementation is a separate plugin-gated, collapsible inline card with phase/illumination/visual narrative; direct “open lunar forecast” CTA is hidden in favor of inline preview (modal path exists in code). This is sensible if the rail already provides enough info.
- **Improve:** Keep collapsible and secondary; consider auto-emphasizing only when relevant (night start/end, low-light conditions, or user interest). Avoid making it visually compete with Conditions/Summary.

### 5. Map Preview / Trip Map card
- **Value:** High. Spatial confirmation is core to Where/route planning and error detection.
- **UX notes:** Serving both as map preview and route-details surface (when route applied) is efficient, but can overload one card with multiple responsibilities.
- **Improve:** Keep map primary; present route stats/actions in clearly separated, scannable subblocks. Ensure empty/unavailable states give a clear next action (set start/end, load route, retry).

### 6. Offline & freshness (bottom)
- **Value:** Medium-high, situational but important for trust.
- **UX notes:** Correctly positioned as a final verdict; however, freshness/staleness/missing data concepts can overlap mentally with Conditions’ own states.
- **Improve:** Make this the single authoritative “data readiness/freshness” summary and have Conditions reference it, rather than restating the same status in multiple forms.

---

## Cross-cutting UI/UX issues (confirmed/emphasized)

### 1) Cognitive load and hierarchy
- Too many peer-level signals across hero, presets/gate, sections, deploy bar, and rail cards.
- Users need a clearer distinction between: **required decisions**, **recommendations**, and **context/diagnostics**.

### 2) Discoverability and hover dependence
- Dense cards and disclosed details risk hiding useful information/actions, especially on touch devices.
- Critical information must be visible or explicitly tappable/focusable without relying on hover.

### 3) Terminology and mental model consistency
- Mixed terms (origin/destination vs start/end/stop; route states; freshness/stale/missing; scope NOW/day/trip window) should be normalized in user-facing copy.

### 4) Validation and recovery
- Gating/guards exist, but fixes are distributed across multiple surfaces. Users benefit from one coherent “what blocks me and how to fix it” path.

### 5) Empty/loading/error/offline states
- States are handled, but not uniformly framed. Each state should answer: **what happened**, **what data is affected**, and **what to do next**.

### 6) Accessibility and responsiveness
- Keyboard/focus flow through many chips/pills/toggles/selectors can be heavy; focus return after actions must be predictable.
- Compact controls in route/conditions strips need touch-target scrutiny.
- Narrow widths, long place names/translations, and multi-stop routes can pressure layout and scannability.

### 7) i18n/content consistency
- Dynamic, composed UI (previews, recommendations, toasts, aria/title/placeholder text) needs a consistency sweep so EN/ES phrasing, units, and labels stay clear and equivalent.

---

## Prioritized recommendations

### P0 — Clarify the primary path and blockers
1. **Single “Trip readiness / blockers” pattern:** list missing/invalid items with direct actions that focus/expand the relevant field/section (past start, missing start point, required fields, stop cap, missing forecast context).
2. **Primary-path emphasis:** visually prioritize Where/What/When + Create readiness; demote secondary diagnostics.
3. **Clarify CTA outcomes:** near “Create Trip & Start Prep”, state what is created/updated now and what remains editable.

### P1 — Simplify presets and rail hierarchy
4. **Preset framing:** label groups/intent clearly (Custom / Suggested for you / Trip idea), explain prefilled fields, and provide a helpful empty state when suggestions are unavailable.
5. **Rail card prioritization:** keep **Summary, Conditions, Map** primary; present **Sun, Lunar, Offline & freshness** as secondary/collapsible context with clear relevance.
6. **Reduce Conditions density:** split into “current decision-relevant conditions” vs “details/advice”; keep scope and freshness unambiguous.

### P1 — Sidebar behavior/defaults
7. **Keep expanded-by-default on desktop, but adaptive:** preserve persisted user preference; auto-collapse or stack intelligently on narrow viewports; consider remembering per breakpoint/context if needed.
8. **Improve rail ergonomics:** stronger section headings, consistent collapse affordances, and quick jump from rail insights to corresponding form fields.

### P2 — Interaction quality, states, accessibility
9. **Hover parity and focus management:** ensure all critical info/actions are reachable by tap/keyboard with predictable focus return.
10. **Touch target and layout pass:** verify 44×44 targets and resilient wrapping/scrolling for dense strips/cards and long localized content.
11. **Standardize state messaging:** unify empty/loading/error/offline/stale/missing-data patterns (status, impact, next action).

### P3 — Content and consistency
12. **Terminology/i18n sweep:** normalize labels (start/end/stop, route states, scope/freshness) and complete EN/ES coverage for dynamic/composed strings, aria/title/placeholder text.
13. **De-duplicate and align summaries:** define canonical homes for readiness, route, timing, and conditions summaries to reduce noise.

---

## Suggested add/remove/defer (UI/UX)

### Keep
- Right preview rail (with better hierarchy), Trip Summary, Conditions preview, Map preview, and context-aware suggested presets.

### Improve / de-emphasize
- Sun/Lunar cards as **secondary, collapsible, relevance-aware** context (not equal prominence to Conditions/Map/Summary).
- Offline & freshness as the **single authoritative** data-readiness verdict, referenced by other cards.
- Conditions sub-elements: keep decision-critical data prominent; move dense diagnostics behind clear disclosure.

### Consider adding
- Explicit “Suggested for you” label/helper and empty-state guidance.
- “Fix this” actions from rail/readiness items to exact form controls.
- Compact scope/freshness legend in Conditions.

### Avoid adding now
- More metrics/cards in the rail before reducing density and clarifying hierarchy.

---

## Future validation plan (when implementation is requested)

- **Task flows:** fresh create (Custom), start via Suggested preset, start via Trip idea, multi-stop route planning, resolve blockers (past start/missing required data), edit existing trip, plan with missing/stale/offline forecast.
- **Rail behavior:** desktop expanded default + persisted collapse, narrow-width behavior, rail-to-form “fix” navigation, card collapse discoverability.
- **Accessibility:** keyboard-only completion, focus order/return, screen-reader labels/states/live updates, 44×44 touch targets, reduced motion.
- **i18n/responsiveness:** long EN/ES strings and place names, 320/375px widths, date/time/unit consistency, overflow handling.

---

## Bottom line

Trip Designer is **functionally rich and directionally solid**, but users will benefit most from **clarity work, not more features**: simplify the primary path, make blockers and recommendations explicit, keep the preview rail (expanded by default on desktop with persisted control/adaptive behavior) while prioritizing its cards, and tighten presets/conditions terminology and state messaging. The current rail elements are largely useful — especially **Summary, Conditions, and Map** — while **Sun, Lunar, and Offline/freshness** should play clearer secondary, relevance-aware roles.