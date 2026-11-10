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

> **Second pass (2026-11-10, same day):** the addendum at the end of this document re-checks the audit above, answers whether the hero should be cut or merged with Quick Presets, and audits the `.canvas-head` row (back button · surface title · journey band · tools slot). Read it before implementing anything from this summary — its density conclusion differs from §"How to reduce density".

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

## How to reduce density without losing functionality

The goal is **progressive clarity, not feature removal**: show what users need to decide *now*, keep everything else one obvious interaction away, and ensure every fact/action has a single clear home.

**Companion artifacts (static HTML mockups):**
- `proposal/trip-designer-conditions-surface-sidebar-mockup.html` — **primary reference for the current right-rail placement**: narrow rail layout (420px max column, usable ~280–320px) with single-column flow, stacked/full-width actions, compact/wrap-safe controls, and touch-friendly targets. Includes a **multi-day, multi-location** example.
- `proposal/trip-designer-conditions-surface-fullwidth-mockup.html` — **full-width responsive variant** of the same hierarchy: uses available screen width when space allows (context/core/recommendations side-by-side, detail sections in columns) and stacks cleanly on narrow widths. Useful if Conditions is shown in a wider/main surface or to validate that the design is not “sidebar-only”.
- `proposal/trip-designer-conditions-surface-mockup.html` — earlier wide/layout exploration of the same hierarchy.

### 1) Apply a strict information hierarchy (what is essential?)

**Always visible (primary / decision layer)** — understandable without hover or expanding:
- **Context:** forecast location (what place the numbers describe), selected scope (**Now / selected day / Trip**), and trip time window.
- **Core conditions:** condition summary + temperature/feels-like, plus the 2–4 metrics that change decisions most often (e.g. wind/gust summary, rain chance/amount summary).
- **Data trust state:** one clear freshness/status indicator (live/cached/stale/missing/offline) and **one primary Refresh action** when refresh can help (avoid multiple competing refresh controls with overlapping meanings).
- **Top recommendation(s):** e.g. recommended start/return as explicit actions (not hover-only), with brief reason.
- **Urgent risk signal:** if risks exist, show a compact summary (count + highest-severity/top issue) in-place.

**Visible but compact (secondary)** — present when relevant, low visual weight:
- Short “why” text (e.g. “rain likely in ~2h”), scope qualifier, or confidence/source note that prevents misinterpretation.
- Lightweight state chips (demo data, partial coverage, location changed) only when they affect trust/action.

**Collapsed by default (advanced / supporting detail)** — available on demand, never removed:
- Full **Quick Risks** list and advisories detail.
- **Trip Score / assessment** breakdown (keep a compact score/verdict summary visible if useful; details expandable).
- **Envelope / route-segment / waypoint-specific** conditions and extended metrics (exact per-block/segment values).
- Deep explanations, diagnostics, and historical/freshness metadata beyond the primary status.

**Hide or demote only when not applicable** (not “lost”): empty sections, plugin-gated cards with no data, or controls that cannot act in the current state (but explain *why* when the user may expect them).

### 2) Split by meaning, not by adding more chrome
- **Do not split into many more cards by default.** The rail is already multi-card; adding containers increases scanning cost. Prefer **reorganizing within existing surfaces** (especially Conditions) into clear subsections.
- **Should we “split it up”?** Yes, **logically** (into layers/subsections), and only **physically** (separate cards) when a concern is truly independent. For Trip Conditions, split into 3 in-card layers:
  1. **Context & core conditions** (always visible)
  2. **Plan & risks** (recommendations + risk summary visible; full list/nowcast detail expandable as needed)
  3. **Assessment & details** (score/envelope/route specifics collapsed by default)
- **Keep a single authoritative home per concern:**
  - Conditions owns *what the conditions are for the selected scope*.
  - Offline & freshness owns the *overall data readiness/freshness verdict* (Conditions should reference it, not duplicate a conflicting story).
  - Map owns *spatial/route confirmation and route stats*.

### 3) Use collapsible/expandable elements deliberately
- **Good candidates for accordions/expanders:** Quick Risks full list, Trip Score breakdown, envelope/route/waypoint details, “more metrics”, advanced explanations.
- **Recommended default states:**
  - **Expanded:** primary context + core conditions; risk section **expanded when active/high-severity** (or a header with the top risk visible), otherwise collapsed.
  - **Collapsed:** score details, envelope/route deep details, extended metrics/diagnostics.
  - **Remember user intent where helpful, but reset to safe defaults when context changes materially** (new trip, location/scope change, or new critical warning) so important changes are not hidden.
- **Interaction rules:** one obvious toggle target (entire header/chevron button), clear `aria-expanded`/`aria-controls`, keyboard operable, and **no essential content only on hover**. Show counts/status in collapsed headers (e.g. “Risks (2)”, “Score 76/100”).

### 4) Simplify controls and remove duplication (without removing capability)
- **One refresh story:** a single visible refresh affordance for the state (e.g. stale indicator/button or primary refresh) with consistent behavior; avoid redundant refresh buttons unless scopes are clearly different.
- **One scope selector:** **Now / Trip / Day (D1, D2…)** in one place. For multi-day trips use compact, scrollable day chips and do not repeat the selected value elsewhere.
- **One location statement:** clearly state the selected forecast location. For multi-location routes use compact, scrollable location chips (Start/Stop/End) and make it explicit that the main readout applies to the **current selection**.
- **No repetition across scales (multi-day/multi-location):** show a selection-driven readout plus one summarized “by location & day”/envelope/risk summary. Do not duplicate per-day/per-point details in multiple places.
- **Preserve all actions:** full forecast, apply recommendations, and access to risks/score/details/scope/day/location remain available, just prioritized.

### 5) Rail-level density guidance (Trip Designer overall)
- **Design for sidebar width (critical):** the preview rail is narrow (~320–420px), so Conditions and other cards must use **single-column flow**, stacked blocks, and wrap-safe controls. Avoid multi-column hero panels; keep metrics in a compact 2-up grid only if legible, otherwise stack; use **full-width/stacked action buttons** (e.g. Apply start/return), compact segmented scope controls, short labels, and truncation/wrapping for long place names.
- **Keep right rail useful and expanded by default on desktop** (persist user choice; adapt/collapse on narrow viewports).
- **Prioritize rail cards:** **Trip Summary, Conditions, Map** = primary. **Sun, Lunar, Offline & freshness** = secondary/collapsible and relevance-aware.
- **Demote, don’t delete:** move secondary diagnostics into collapsed sections/cards with meaningful summary headers.

### 6) Essential elements checklist (Conditions surface)
If space is constrained, preserve these first:
1. Forecast location + selected scope + trip window
2. Freshness/trust state + refresh path (when actionable)
3. Core condition readout (condition, temp/feels-like, wind, rain)
4. Primary recommendation(s) with apply action
5. Active risk/warning summary
6. Access (possibly collapsed) to full risks, score, and detailed/envelope/route data

## Prioritized recommendations

### P0 — Clarify the primary path and blockers
1. **Single “Trip readiness / blockers” pattern:** list missing/invalid items with direct actions that focus/expand the relevant field/section (past start, missing start point, required fields, stop cap, missing forecast context).
2. **Primary-path emphasis:** visually prioritize Where/What/When + Create readiness; demote secondary diagnostics.
3. **Clarify CTA outcomes:** near “Create Trip & Start Prep”, state what is created/updated now and what remains editable.

### P1 — Simplify presets and rail hierarchy
4. **Preset framing:** label groups/intent clearly (Custom / Suggested for you / Trip idea), explain prefilled fields, and provide a helpful empty state when suggestions are unavailable.
5. **Rail card prioritization:** keep **Summary, Conditions, Map** primary; present **Sun, Lunar, Offline & freshness** as secondary/collapsible context with clear relevance.
6. **Reduce Conditions density using the hierarchy above:** context + core conditions + key recommendations always visible; risks/score/envelope/route details progressively disclosed; one refresh/freshness story; handle multi-day/multi-location with selection-driven readouts and one summary (no duplicated details). See `proposal/trip-designer-conditions-surface-sidebar-mockup.html` and the essential-elements checklist.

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

- **Task flows:** fresh create (Custom), start via Suggested preset, start via Trip idea, multi-stop/multi-day route planning, resolve blockers (past start/missing required data), edit existing trip, plan with missing/stale/offline forecast, and switch forecast location/day scope without losing context.
- **Rail behavior:** desktop expanded default + persisted collapse, narrow-width behavior, rail-to-form “fix” navigation, card collapse discoverability.
- **Accessibility:** keyboard-only completion, focus order/return, screen-reader labels/states/live updates, 44×44 touch targets, reduced motion.
- **i18n/responsiveness:** long EN/ES strings and place names, 320/375px widths, date/time/unit consistency, overflow handling.

---

## Bottom line

Trip Designer is **functionally rich but dense**. The highest-value UX work is clarity: a simpler primary path, explicit blockers/recovery, and a rail that prioritizes **Summary, Conditions, Map** (with **Sun, Lunar, Offline & freshness** secondary/relevance-aware). Reduce density through **progressive disclosure, not removal**—keep essential context/conditions/trust/recommendations/urgent risks visible, move details one expand away, and for multi-day/multi-location trips use selection-driven readouts plus one summary (no repeated per-day/per-point info). Primary reference: `proposal/trip-designer-conditions-surface-sidebar-mockup.html`.

---

# Addendum — canvas head, the hero, and where the density actually is

**Date:** 2026-11-10 (second pass)  
**Trigger:** re-check of this audit + a request to judge the hero/Quick-Presets duplication and the `.canvas-head` row  
**Method:** code inspection of `js/views/trip-designer/state.mjs` (`TRIPDESIGNER_TEMPLATE`, `HEADER_TEMPLATE`, `PRESETS_BANNER_TEMPLATE`), `src/components/PrepSteps.mjs`, `src/views/TripDesignerView.html` (`.canvas-head*`, `.designer-card`, `.presets-banner*`, `.td-qa-btn-back`), `src/styles/styles/_shared-ui.css` (`.prep-*`). No browser was available for this pass, so no pixel measurements are claimed; the vertical figures below are derived from the CSS box model and are labelled as estimates.

## Is the audit above sound?

**Yes where it looks, no where it matters most.** Its structural claims check out against the source: the rail order is Summary → Conditions → Sun → Lunar → Map → Offline & freshness; the five static presets really are gone and only Custom + Trip idea + dynamic Suggested remain; collapse state really is `td_designer_side_collapsed`, expanded by default. The rail recommendations (keep it, persist the user's choice, auto-collapse on narrow widths, one authoritative freshness home, conditions split into context/plan/assessment) are all defensible and should stand.

Four gaps worth naming, because they change what to do first:

1. **The lens is the rail, but the rail is not the densest thing on the screen.** Everything above the first form section — canvas head, hero card, Quick Presets banner — is where a user spends their first five seconds, and the audit never looks at it.
2. **Its density answer is "progressive disclosure".** That is the right tool *inside* a card. Above the fold the problem is not hidden detail, it is **three stacked headers answering two questions**: *what trip is this?* (head title + hero) and *how do I start it?* (presets). Disclosure cannot fix a duplicate; deletion or merge can.
3. **Two progress models are treated as one.** The journey band (4 trip stages) and the hero ring (*n*/5 required fields) both live in the header, ~60px apart, and the sticky bar then shows a third readiness statement plus the missing-field names. The audit's P0 "single readiness/blockers pattern" is right but it never identifies these three as the duplication.
4. **One companion link is stale.** `proposal/trip-designer-conditions-surface-mockup.html` is no longer in the tree; only the sidebar mockup remains. The sidebar mockup is the reference that shipped, so this is a citation fix, not a design loss.

Also: the audit's own note ("static, code-inspected, no runtime captures") is honest and should stay. Several of its statements are inferences about behaviour (e.g. "users may not understand Custom vs Trip idea") that no test or capture supports — they are reasonable hypotheses, not findings. Keep them in a hypothesis section if this doc is used to prioritise work.

## Where the density actually is

Current order, top to bottom, before the user reaches a single field:

| Block | What it says | Approx. desktop height (CSS-derived) |
|---|---|---|
| `.canvas-head` | ← Dashboard · **Trip Designer** · Plan → Brief → On Trail → Wrap · (empty tools slot) | ~54px |
| `.designer-card` (hero) | 64px robot tile · **YOUR NEXT ADVENTURE** · trip preview line · hover-revealed chips row + hint · Departing badge · completion ring | ~125px + 14px margin |
| `.presets-banner` | ⚡ Quick Presets · `— Not set` pill · chevron · Custom / Trip idea / Suggested chips | ~86px + 16px grid gap |
| `#td-sec-where` | the first thing you can actually fill in | — |

So roughly **250–280px of chrome**, and on a 375px-wide phone it grows: `.canvas-head` wraps to two rows below 640px (`flex-basis: 100%` on the lead group) and `.presets-banner-h` lifts to a 44px touch row.

That budget is defensible only if each band says something the others cannot. Today three of the four restate "where am I / what am I doing":
- the head names the surface and draws the journey;
- the hero names the surface *again* (in marketing voice) and echoes the trip;
- the banner offers a starting point, then repeats the chosen one as a pill and, once picked, adds a "Next — fill the highlighted sections" strip.

## Should the hero be sacrificed, or merged with the presets?

**Both, in this order: sacrifice the decoration, merge the information.**

The hero is two things wearing one card:

- **Decoration** — the 64px robot tile, the 22px gradient `h1` slogan, and the hover-reveal chips apparatus (`.td-hero-chips` at `opacity: 0` until `:hover`/`:focus-within`, with `.td-chips-hint` swapped in underneath, plus a `@media (hover: none)` escape hatch that shows the chips outright). None of it is unique information: the chips duplicate the trip preview and the section peeks, and hover-only content is exactly what §5.2 warns against — desktop keyboard users see a three-dot hint until they focus something, touch users see the chips, mouse users see them on hover, so three readers get three different header heights and three different amounts of information.
- **Information** — the live trip preview (what you have actually set), the Departing badge, and the completion ring. That is genuinely useful, and it belongs next to the thing that *creates* the state it describes.

Quick Presets is already that thing. It is a card with a header, a state pill (`— Not set` / `✓ picked`), and the choices — i.e. the skeleton of an identity band that happens to only carry the preset name today.

### Recommended: one "start band" (hero information + presets, one card)

- **Row 1 (identity):** the trip's name (`h1`, which is what `tdRefreshDesignerTitle` already writes) · trip preview text · summary chips · Departing badge · completion ring. No tile, no second title.
- **Row 2 (choice):** Custom · Trip idea · Suggested chips — unchanged.
- **Header:** keep ⚡ Quick Presets + the picked/not-set pill; that pill becomes the *only* place the chosen starting point is stated (it already replaces the old confirmation toast).
- **Gate hint / next-step strip:** unchanged behaviour, but they now attach to the one band instead of to a second card.
- **Net effect:** one card removed (~125px + 14px), one surface name removed, one hover-reveal apparatus removed, no capability lost. Everything the hero said it still says, in the place where it is actionable.

### Fallback if a structural merge is too much for one pass

Keep the hero card, delete the decoration: drop the tile and the `h1`, turn the row into a single 44px strip (trip preview · Departing · ring), and show the chips inline at `opacity: 1` instead of on hover. That is ~70px and one hover-dependency gone with almost no contract churn.

### Where the surface name goes

One label in the head, and it is a **label, not a heading**. The `h1` belongs to the trip, in the band — the element `tdRefreshDesignerTitle` already owns. "Your Next Adventure" stays as that heading's empty default; once the trip has a name, the name is the heading. This is a smaller change than the audit first implied: it is a heading-level fix, not a content removal.

### What not to do

- Do not add another card, badge, or "insight" strip to compensate for removing one.
- Do not make Quick Presets a modal or a drawer: it is the first decision, and a first decision behind a click is worse than a dense row.
- Do not collapse the presets by default for new users. The banner is collapsed only after a pick; a blank planner with a collapsed starting point would hide the one affordance that saves the blank-slate problem.

## Audit: `.canvas-head`

Markup as rendered (`TRIPDESIGNER_TEMPLATE` in `state.mjs`):

```html
<div class="canvas-head">
  <button id="td-btn-back" class="td-qa-btn td-qa-btn-back" aria-label="Back to Dashboard" data-i18n="designer.action.back">← Dashboard</button>
  <div class="canvas-head-lead">
    <h2 class="canvas-title" data-i18n="designer.canvas.title">Trip Designer</h2>
    <div class="prep-steps" data-prep-steps id="td-prep-steps" role="list" aria-label="Trip preparation steps" data-i18n-aria-label="designer.steps.title" data-prep-stage="plan">…</div>
  </div>
  <div class="canvas-tools" id="td-canvas-tools"></div>
</div>
```

**What is right**
- The back control is a real `<button>` with a translated visible label and a name that contains the visible text (WCAG 2.5.3 Label in Name holds).
- The journey band's semantics are the strongest thing in the head: `role="list"` + translated name, `aria-current="step"` on the current stage, a visible ✓ plus `.sr-only` "completed" for done stages, and ordinals/arrows `aria-hidden`. Below 420px the numbers drop and the labels stay — the correct trade.
- Moving the band out of the collapsible preview panel (where collapsing the rail used to take the trip's stages with it) was right, and scoping refresh lookups to `.canvas-head-lead` rather than an id is right.

**Findings, in priority order**

1. **The surface label is a heading above the trip's name.** The head says "Trip Designer" (12px, uppercase, secondary colour); the band below says "YOUR NEXT ADVENTURE" (22px gradient). The second string is the trip's identity with a default in it — `tdRefreshDesignerTitle` overwrites it with the trip name once there is one — so it is not a second name for the surface. The real fault is narrower: the head's label was marked up as an `<h2>` and therefore landed before the page's only `<h1>` (see #2).
2. **Heading order is inverted.** `.canvas-head` is emitted *before* `HEADER_TEMPLATE`, so the `<h2>` lands before the `<h1>` in DOM order: a screen-reader heading list opens at level 2 and then jumps back to 1, and neither heading names the surface a keyboard user just arrived at. Fix: make the surface name the `h1` in the head and demote the slogan to a paragraph — or, after the merge, delete the slogan and promote the head title.
3. **`#td-canvas-tools` is an empty slot with no writer.** Repo-wide, `td-canvas-tools` appears only in `TRIPDESIGNER_TEMPLATE` (plus tests asserting its position); the Dashboard and Active Trip use their own `#dashboard-canvas-tools` / `#at-canvas-tools`, which do carry a Customize control. On this surface it renders as a zero-width flex child under `justify-content: space-between` with an 8px gap, i.e. dead space that also pulls the lead group off the row's centre. Two honest options: delete it (and update the two template-adjacency assertions in `TripDesignerView.tests.js` and `PrepSteps.tests.js`), or give it the job the other canvases give theirs — which is where the preview-rail collapse control *should* live, instead of being a 28px button inside the panel it collapses (currently a documented touch-target exception). The second option removes an exception; the first removes a slot.
4. **The back button's hit box overflows the header it sits in.** `.td-qa-btn-back` sets `padding: 6px 10px; font-size: 9px;` and then `margin: -4px 0 -6px 0` to "visually fill the full canvas-head height". The negative margins cancel the head's 4/6px padding, so the row's border box is ~34px while the button's own `min-height: 44px` still applies — the control is 44px tall inside a 34px header and hangs over the dashed divider. It also makes the back label the smallest type on the screen (9px, against 11px for every other `.td-qa-btn`). Fix: keep the 44px floor, drop the negative margins, let the head size to it, and bring the label to 11px.
5. **The back button's accessible name does not translate.** It carries `aria-label="Back to Dashboard"` and `data-i18n="designer.action.back"` on the visible text, but no `data-i18n-aria-label`; in Spanish the visible label switches and the announced name stays English (§5.5 requires translated accessible labels). Add the key — or better, drop the hand-written `aria-label` and use an `.sr-only` "Back to" so the visible text is the name.
6. **"Trip Designer" is styled like a label but marked up as a heading.** 12px uppercase, secondary colour, `padding-left: 6px`, `flex: 0 0 auto` — visually it reads as an eyebrow above the band, semantically it is the page's `h2`. Whatever survives of the merge, decide which it is: a heading (then size it like one) or a label (then it is a `<p>` and the `h1` lives elsewhere).
7. **Three readiness statements within one viewport.** Band (stage), ring (required fields), sticky bar (`#td-sticky-hint` + `#td-sticky-next`). They measure different things and that is legitimate, but they are not labelled as different things anywhere. Cheap fix, no layout change: name the units — band "Plan · Brief · On Trail · Wrap" is the trip's stage; the ring is "required fields"; the sticky hint names what is missing. Put the ring beside the sticky bar it agrees with rather than in a header band it competes with.
8. **The band is not a control and must not become one.** Worth recording because it sits in a row with a button and a (dead) tools slot, and a future "make the stages clickable" change would turn chrome into navigation. The component comment already says so; keep that decision.

## Revised priority order (supersedes the P-lists above where they disagree)

**P0 — delete/merge before disclosure**
1. Remove the empty `#td-canvas-tools` slot (or move the rail collapse control into it and delete the in-panel 28px control).
2. Merge hero information + Quick Presets into one start band; delete the tile, the slogan `h1`, and the hover-reveal chips.
3. One `h1` for the surface, in the head; heading order corrected.

**P1 — head and progress hygiene**
4. Back button: 44px box inside a header that fits it, 11px label, translated accessible name.
5. Name the readiness units (stage vs required fields vs missing fields) and move the ring next to the sticky bar.

**P2 — the rail work this audit already specifies**
6. Conditions hierarchy, single freshness home, secondary Sun/Lunar/Offline — unchanged from above.

**P3 — copy and i18n sweep**
7. Terminology (start/end/stop, scope/freshness) and EN/ES parity for composed strings — unchanged.

**Status (2026-11-10, implemented in the same commit as this note):** P0 and P1 shipped, with one correction to the findings above.

- Deleted the empty `#td-canvas-tools` slot and updated the two structural assertions that anchored to it (`PrepSteps.tests.js`, `TripDesignerView.tests.js`).
- **One start band:** `.designer-card` lost its bottom corners (`margin-bottom: -1px`) and `.presets-banner` lost its own top edge (bottom radius + `border-top: none`); the banner moved out of `.td-canvas-grid` into the flow between the band and the grid, so row 1 (identity) and row 2 (presets) share one card edge. The banner's collapse/toggle contract is untouched.
- Deleted the 64px hero tile (and `.td-peak-img`) and the hover-reveal chips: the chips are now always visible, and the three-dot hint element, its CSS and its writer in `flash.mjs` are gone.
- `.canvas-title` is a `<p>`, so the trip's name is the surface's only `h1`.
- Back button: 11px label, 44px box inside a head that sizes to it, no negative margins, and no hand-written `aria-label` — the arrow is `aria-hidden` and the translated visible label is the accessible name. `designer.action.back` lost its arrow glyph in both locales because the glyph is now a separate hidden span.
- **Correction to finding 1:** as noted above, the hero `h1` is the trip's name, not a second name for the surface. The finding that survived was the heading level, and that is what changed.
- **The readiness units now sit together:** the ring (required fields) moved out of the identity band into the deploy bar's `.td-sticky-lead` cluster, at 44px and with its ids unchanged, right beside `#td-sticky-hint` (which names the missing fields); the journey band keeps the trip's stage. Its inner "required" caption is hidden at that size because `aria-label` / `title` already say "N of 5 required fields complete".

### P2 — checked against the source, mostly already true

Reading the Conditions card for the P2 items changed what is left of them, so this is the state of each rather than a to-do list:

- **The band hierarchy already exists.** `ENVIRONMENT_PREVIEW_TEMPLATE` is layered into four labelled bands — Forecast (location + trip window), Conditions (the readings), Plan (recommended start/return, nowcast, Quick Risks), Assessment (Trip Score), Route (waypoint chain) — and the card's own CSS comment states the rule this audit asks for: "a fact is never printed twice in one card". Quick Risks and Trip Score are already canonical collapsible cards with `aria-expanded`/`aria-controls`, and both are `hidden` until they have something to say. The restructure the first pass proposed is largely shipped; it should not be re-done.
- **Freshness already has one home.** The Conditions card used to carry a "No forecast yet · My Location · Updated just now" line; it does not any more. `#td-canvas-offline` (Offline & freshness) owns the verdict, the per-row states and the single "Cache everything" / "Re-check" pair, and the Conditions card references nothing. Nothing to merge.
- **Sun and Lunar are already secondary**: separate `.td-insp-card` siblings after Conditions, each with its own collapse toggle, and the lunar card is plugin-gated (hidden entirely when the plugin is off). Their position in the column is the only lever left, and reordering it is a judgement call for a browser pass, not a defect.
- **Wind and rain are now stated at rest — shipped.** `.td-env-wx-metrics` was at `max-height: 0; opacity: 0`, revealed only by `.td-canvas-env-card:hover` / `:focus-within`, which left the two decision readings invisible in the state the card is usually read in (a resting pointer, a keyboard reader who had not focused inside it). They are plain content under the temperature now, and the card's hover/focus line keeps only the whole-route envelope (`.td-env-band-more`) — detail worth keeping without the space. The six assertions that pinned the old contract were rewritten with it (the `opacity: 0` / `max-height: 0` / `pointer-events: none` gates, the hover reveal, the `hover: none` fallback and the reduced-motion rule are now asserted ABSENT), so this is verified, not reversed blind.

**P3** (terminology + EN/ES sweep) is untouched: it needs the peer-edited `js/i18n-dict.mjs` and a locale pass over composed strings, neither of which wants to ride on this change.

**The suite runs again.** `TripDesignerView.tests.js` used to abort after ~4s with `Ineffective mark-compacts near heap limit`. A heap snapshot taken at the limit showed ~1,800 retained copies of the ~190KB canvas markup: the mock stored attribute values and cache keys as `substring()` slices, and V8 keeps a SlicedString's parent alive, so every generation of the page string stayed reachable. `ownString()` copies those short values through a Buffer so a node owns its text; the whole run is now **3372 assertions in 37s**. That puts the designer suite (and `PrepSteps.tests.js`) back in the verification loop, and it is what proves the earlier start-band edits — including the one stale assertion that only failed because `HEADER_TEMPLATE` opens with a newline the concat legitimately carries. Only the P3 copy sweep remains open.

## Verification notes for whoever implements this

- Removing `#td-canvas-tools` touches two template-adjacency assertions (`src/views/TripDesignerView.tests.js` around the `canvas-head-lead` → `canvas-tools` regex, and `src/components/PrepSteps.tests.js`). Those tests assert *structure*, not behaviour; update them with the markup, do not weaken the head/band assertions they sit beside.
- The merge changes markup ownership (hero into the presets banner), so the i18n walker, the flash selectors scoped to `.canvas-head-lead`, and `tdRefreshHeroStart` / ring refresh all need to keep resolving. The band's refresh is already scoped by container; the hero's is not — check `tdRefreshHeroStart` before moving the Departing badge.
- `designer.header.title` ("YOUR NEXT ADVENTURE") has EN + ES values; deleting its only consumer leaves a dead dictionary key, which `audit:i18n-dict-parse` will not flag but a reviewer should.
- Nothing here has been validated in a browser. Before shipping the merge, check 320 / 375 / 768 / 1280px, the collapsed-banner state with a picked label, the gate hint overlay position (it is absolutely positioned against the banner's top edge), and reduced-motion.