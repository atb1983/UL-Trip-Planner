# Duplication audit — widgets, cards, Active Trip, Trip Designer (2026-09)

**Goal:** find calculations re-implemented across the Trip Score / conditions /
timeline / weather surfaces and consolidate to ONE source of truth.

**Method:** pattern search for the score/penalty/grade/range/sun/recommendation
math across `src/views/`, `src/views/widgets/`, `src/views/active-trip/`,
`js/views/trip-designer/`, cross-checked against the documented consumer maps in
`docs/scoring-reference.md`.

---

## Findings

### F1 — Score grade/color/verdict mapping (≥80 / ≥60 thresholds) is copy-pasted everywhere  — **P0**
The same “green/amber/red + verdict/sub” ternary is re-implemented per surface:

| Surface | Where |
|---|---|
| Active Trip view | `ActiveTripView.mjs:2839` (ring color), `:2869-2871` (eval), `:7245-7249`, `:7408`, `:10470-10477` |
| Score compact widget | `widgets/ScoreWidget.mjs:560-580` |
| Score full panel | `widgets/ScoreFullWidget.mjs:328-330, 354-355, 405-406, 752` |
| Summary full widget | `widgets/SummaryFullWidget.mjs:350-356, 384` |
| Designer env score card | `js/views/trip-designer/renderers.mjs:1062-1075` |
| Journal color | `services/JournalService.mjs:440` |
| Lifetime stats card | `components/LifetimeStats.html:223` |
| Pitch family (its own scale) | `PitchWidget.mjs:87-100`, `PitchFullWidget.mjs:428-441`, `panels/PitchGuidePanel.mjs:38-45` |

Thresholds themselves are already canonicalized (fixtures + build-inlined
`inlineScoreThresholdsConfig`), but there is **no shared presentation helper**
(`gradeSpec(score)` → color / verdict-key / sub-key). Docs `scoring-reference.md`
even documents which surface recomputes what.
**Action:** extract one `scorePresentation` helper (score → { color, verdictKey,
subKey }) fed by the canonical thresholds; consume from AT, designer, widgets.

### F2 — Hero score-card still recomputes the score inline  — **P0**
`atHydrateScoreCard` (ActiveTripView.mjs:7231) and its per-deduction loop
(comment at `:520` “same penalty math as atComputeTripScore's weather block —
keep in sync”) mirror the canonical math instead of reading
`atComputeTripScore(draft)` once. A “keep in sync” comment is the canonical
signature of duplication.
**Action:** hero score card consumes the one `atComputeTripScore` result
(score + deductions), delete the inline mirror.

### F3 — Wind/rain/UV/route penalty seams duplicated in widgets  — **P1**
`active-trip/calculations.mjs` already exports `computeWindPenalty`,
`computeRainPenalty`, `computeUvPenalty`, `computeSafetyPenalty`,
`computeHydrationPenalty`, `computeRoutePenalty`, `computeSeasonPenalty`,
`aggregateWeather`, `tripWindowDays`, `tripRangeLabel`, `clampScore`
(canonical, pure, tested). Yet:
- `JournalFullWidget.mjs:393-395` applies inline `wind/rain` penalties (fixed
  threshold 30) instead of the seams.
- `SummaryFullWidget.mjs:341` `_computeSubScores` recomputes sub-scores from a
  score object instead of the canonical deduction rows.
- `InsightsWidget.mjs:322` and `InsightsFullWidget.mjs:144` each carry their own
  `_pitchScoreFor` (duplicate of each other).
**Action:** route all widget penalty/pitch consumers through the canonical
calculations module (existing window seams: `computeWindPenalty`, etc.).

### F4 — Recommended start/return time is derived in TWO engines  — **P0**
- Designer: `activity.mjs:215 tdRecommendedStartInfo`, `when.mjs:565
  tdRecommendedDurationInfo`, `renderers.mjs tdEnvRenderBestTimes`
  (arrive = depart day sunset − 30).
- WeatherTimeline: its own recommendation engine pins “Recommended depart /
  return / camp” into the day list (`WeatherTimelineWidget.mjs:557, 1129-1130`)
  — the user-visible mismatch behind the “different recommendations than
  wt-mn-next-list” bug.
- `src/utils/TripTimeAdvisor.mjs` (sun + departure-window util) is the natural
  shared home but is not the source both read.
**Action:** one `recommendTripWindow(draft)` API (TripTimeAdvisor) returning
depart/return/camp; designer env pills **and** timeline stats/events read it.

### F5 — Solar math has three homes  — **P1**
- `utils/TripTimeAdvisor.mjs:95 computeSunTimes`
- `services/SkyDataService.computeSunTimesForDate` (used by designer
  `weather.mjs:255 tdComputeSunTimes`)
- Inline cos-HA sunrise/sunset/daylight math in `DashboardView.mjs` (~300-330)
  duplicating the advisors.
**Action:** one solar seam (TripTimeAdvisor or SkyDataService); dashboard
delegates; designer's `tdComputeSunTimes` keeps its existing delegation but the
underlying calculators collapse to one.

### F6 — Trip-window / end-of-day derivation duplicated  — **P1**
Designer `tdEnvRenderTripRange` (`renderers.mjs:330-405`) re-derives “same-day
sunset−30” end-of-trip; `active-trip/calculations.mjs:214-230` owns
`tripWindowDays`/`tripRangeLabel` and widgets already call
`atTripRangeLabel`. Two definitions of “when the trip ends”.
**Action:** designer range end uses `tripRangeLabel`/window helpers so every
surface agrees on the trip end instant.

### F7 — Deduction-label → i18n maps copied 4×  — **P1**
Identical `*_DED_LABEL_KEYS` maps:
`ScoreWidget.mjs`, `ScoreFullWidget.mjs:169`, `ActiveTripView.mjs:7213`,
`js/views/trip-designer/renderers.mjs:212`.
**Action:** single map exported next to the deduction vocabulary.

### F8 — Demo / freshness state derivation per surface  — **P2**
`WeatherDemoState` is canonical, but each widget wraps its own `_demoReason`
logic (ScoreWidget, ScoreFullWidget, Insights…); freshness/cache state is
re-derived per surface (designer `tdEnvFreshState` vs others).
**Action:** surface-level read helpers only; no re-derivation of the demo reason.

### F9 — HH:MM formatting helpers  — **P2**
Local `fmt`/padStart copies (designer `renderers.mjs`, several Skytime
consumers) vs canonical `TripTimeAdvisor.TimeFormat.formatHM/formatClock`.
**Action:** use TimeFormat everywhere.

---

## Suggested sequencing

1. **P0 (F1+F2):** ship `scorePresentation` helper + make hero score card read
   `atComputeTripScore` once — behavior-preserving, covered by the existing
   Score/AT widget suites + a new scorePresentation unit test.
2. **P0 (F4):** consolidate recommended-window derivation on
   `TripTimeAdvisor`; feed both designer env pills and timeline stats. Add a
   parity test (designer vs timeline values identical for same draft/wx).
3. **P1:** route widget penalties through `active-trip/calculations.mjs` seams
   (F3), single trip-window end (F6), single ded-label map (F7).
4. **P2:** solar seam (F5), demo/freshness read helpers (F8), TimeFormat (F9).

Each step is an isolated, behavior-preserving refactor with its own tests;
never rename a persisted key or change a rendered value while consolidating.
