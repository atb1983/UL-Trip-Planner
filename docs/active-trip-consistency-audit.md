# Active Trip — Deep Consistency Audit

**Scope:** the Active Trip surface end to end: `src/views/ActiveTripView.mjs` (13,874 lines),
`src/views/ActiveTripView.html`, the extracted `src/views/active-trip/{state,calculations}.mjs`,
the Active-Trip widgets (`src/views/widgets/*.mjs`), the AT inspector panels, the AT storage
contracts, and the AT test surface (`src/views/ActiveTripView.tests.js`, 1,689 assertions).

**Purpose:** answer "is the Active Trip all good?" with evidence, and fix what is not.

**Method:** source-level reachability analysis of every AT id / `data-bind` key / storage key /
top-level declaration, cross-checked against the include pipeline (`src/views/index-shell.html`)
and the runtime mount seams (`WidgetRegistry`, `globalRightInspector`, `AT_INSPECTOR_TEMPLATE`),
plus the AT test suite as the behavioural oracle. Findings are numbered `AT-n` and carry
`file:line` evidence. Nothing here is a restatement of the earlier route/map audit
(`docs/saved-routes-map-panel-consistency-audit.md`) — that document's F-numbers are not reused.

---

## 0. What is healthy (verified, not assumed)

| Check | Result |
|---|---|
| AT test suite | **1,689 passed · 0 failed** (`node src/views/ActiveTripView.tests.js`) |
| `data-bind` contract | **338/338** declared AT binds are also referenced as code literals — no permanently-static cell class remains |
| Trip teardown | `AT_ACTIVE_TRIP_KEYS` (`ActiveTripView.mjs:59-79`) is the single source; `DashboardView.discardActiveTrip()` consumes the exported list (`DashboardView.mjs:2784-2802`) instead of mirroring it |
| Declaration order | No top-level `function`/`var` name collides between `active-trip/state.mjs`, `active-trip/calculations.mjs` and `ActiveTripView.mjs` (they share one scriptlet/module scope) |
| Draft-key pin | `window.__tdDesignerDraftKey` is published at *module eval* of `js/views/trip-designer/mount.mjs:607-609`, which runs before the AT body (both live in the same `type="module"` block) — the AT "drift" branch is real, not dead |
| Per-coordinate elevation backfill | incremental, backoff-guarded, unit-tested (fixed in PR #25) |

The AT surface is therefore not "quietly broken". The debt below is structural: a legacy
pre-widget layer that was superseded but never removed, one key contract declared in two
places, and an overridable global that most readers ignore.

---

## AT-1 (Medium) — the legacy "focus card" layer is dead, and two of its functions still run

The AT overview cards were originally ported from the mockup as numbered cards
(`AT-10` … `AT-38`) that the host hydrated by querying `#ov-<name>-card` inside the canvas.
Those cards are now widgets (`GearWidget`, `HydrationTrackerWidget`, `MapFullWidget`,
`CelestialWidget`, `DebriefWidget`, `ScoreWidget`, `InsightsWidget`, `TimerWidget`) mounted into
`#slot-*-at`, and **no source in the tree defines the `ov-*-card` ids any more**:

```
#ov-gear-card  #ov-hydration-card  #ov-map-card     #ov-score-card  #ov-insights-card
#ov-celestial-card  #ov-weather-card  #ov-timer-card(1)  #ov-mapmini  #ov-map-expand
#ov-weather-badge  #ov-confirm-weather  #ov-wx-days
```
(1) `#ov-timer-card` *is* emitted by `TimerWidget.mjs`; the rest appear only as CSS selectors in
`ActiveTripView.html` (e.g. `:1997-2029`, `:3119-3136`) or as `querySelector` targets.

Consequently these top-level functions in `ActiveTripView.mjs` are unreachable — each has
exactly one occurrence in the whole repository (its own definition), none is `window`-exposed,
and no test file references one:

| Function | Lines | Note |
|---|---|---|
| `atHydrateInsightsCard` | 8076-8145 | targets `#ov-insights-card` |
| `_atDedLabel` (+ `AT_DED_LABEL_KEYS`) | 8153-8169 | only caller was `atHydrateScoreCard` |
| `atHydrateScoreCard` | 8171-8352 | targets `#ov-score-card` |
| `atHydrateWeatherFocusCard` | 8357-8434 | targets `#ov-weather-card` — **still called** |
| `atHydrateGearFocusCard` | 8439-8510 | targets `#ov-gear-card` |
| `atHydrateHydrationFocusCard` | 8515-8529 | targets `#ov-hydration-card` |
| `atHydrateMapFocusCard` | 8534-8549 | targets `#ov-map-card` |
| `atHydrateCelestialFocusCard` | 8554-8586 | targets `#ov-celestial-card` |
| `atHydrateDebriefCard` | 8592-8623 | targets `#ov-debrief-card` |
| `atWireDebriefCard` | 8625-8644 | wires `#ov-debrief-*` |
| `atWireCelestialFocusCard` | 8646-8668 | wires `#ov-celestial-expand` |
| `atWireMapFocusCard` | 8670-8686 | wires `#ov-mapmini` / `#ov-map-expand` |
| `atWireHydrationFocusCard` | 8688-8703 | wires `#ov-hydration-expand` |
| `atWireScoreCard` | 8863-8873 | wires `#ov-score-card` |
| `atWireInsightsCard` | 8876-8898 | wires `#ov-insights-expand` |
| `atTripStateBadge` | 2855-2859 | superseded by the `at-trip-state-badge` bind path |
| `atSaveJournalEntry` | 3235-3250 | superseded by `globalQuickAddNote` + `atWriteJournalNotes` |
| `_atFmtWeight` | 3255-3258 | no callers |
| `atReadGearItems` | 3260-3270 | superseded by `window.GearRepository` readers |
| `atGearNothingPacked` | 4260-4300 | no callers (the confirm path lives in the step machine) |
| `atIsGearStep` | 5181-5184 | superseded by the step-state map |
| `globalPrimaryActionLegacy` | 11406-11445 | legacy deploy flow |
| `globalDeployMissionLegacy` | 11902-11982 | legacy deploy flow |

**~814 lines** of unreachable code. Worse than dead weight: two of them
(`atHydrateWeatherFocusCard` / `atWireWeatherFocusCard`, called at `:12769-12770`) execute on
**every hydrate pass**, each returning at its first `if (!card) return;` guard — the call sites
read as "the weather focus card is hydrated here", which is exactly the kind of misdirection
that produced the F24/F26 class of bugs in the route audit.

**Not deleted in this pass** — see *Follow-ups* (the deletion is mechanical but touches a
13.8k-line shared file and three docs that reference `atHydrateScoreCard`).

---

## AT-2 (Medium) — the `#at-insp-map` mount is a guaranteed no-op

`AT_INSPECTOR_TEMPLATE` (`ActiveTripView.mjs:1258`) concatenates each Full widget's own
container template, then `:9451-9470` mounts every Full widget into the container it just
provided:

```js
window.mountMapFull(document.getElementById('at-insp-map'));   // :9465
```

Every sibling (`Score`, `Weather`, `Insights`, `Celestial`, `Timer`, `HydrationTracker`, `Gear`,
`PackWeightSummary`, `Pitch`, `ElevationProfile`, `Notes`, `ActiveTrip`) ships a template that
defines `id="at-insp-<slug>"`. `MapFullWidget` does not:

```js
// src/views/widgets/MapFullWidget.mjs:102
window.MapFullTemplate = null;      // ← no container is created
```

`mountMapFull` opens with `if (!slotEl) return;` (`MapFullWidget.mjs:13-14`), so the call is a
no-op on every mount, and no source in the tree defines `id="at-insp-map"`.

`MapFull` is still reachable — through the *other* seam: `globalShowPanel('map')` bridges
`WidgetRegistry.get('MapFull')` into a `globalRightInspector` panel (`InspectorSlot.mjs:1053-1082`),
which is how `RailMounts._deployedOpenTool('map')`, `TripRouteWidget`, `SavedRoutesPanel`,
`DiscoveryPanel`, `FavouritesPanel` and `mapLeaflet` all open it. So this is a dead call, not a
dead widget — but the `null` template + live mount call is a self-contradicting contract that
cost a full trace to resolve. `SummaryFullWidget` shows the consistent version of the same
pattern: `SummaryFullTemplate = null` **and** no `#at-insp-summary` mount, because it is a routed
panel (`AT_RAIL_MOUNT_FNS.summary`, `:12859`).

**Not changed in this pass** — removing the call and adding a container are both defensible and
only one matches the shipped intent (see *Follow-ups*). It has no runtime effect today.

---

## AT-3 (High — consistency) — the trip-draft key is a hardcoded literal almost everywhere

`ActiveTripView` explicitly supports an **overridable** draft key:

```js
var AT_DRAFT_KEY = 'td_shell_designer_draft';                 // :35
if (window.__tdDesignerDraftKey) { … AT_DRAFT_KEY = window.__tdDesignerDraftKey; }   // :13612-13619
else console.warn('[ActiveTripView] … may drift silently — load TripDesignerView first.');
```

`js/views/trip-designer/mount.mjs:609` publishes that pin and `ActiveTripView.tests.js:1686-1693`
asserts the adoption contract. **But the key is written as a literal in ~55 other places**, so
moving the pin (the exact scenario the AT contract allows) leaves every one of those readers on
`td_shell_designer_draft` while the AT itself follows the pin. Only `TripDialerWidget`
(`:3549`, `:3580`) and `TripDialerFullWidget` (`:583`) resolved it — and they even dual-write the
legacy key to paper over the divergence (`TripDialerWidget.mjs:3557-3558`).

Six Active-Trip overview widgets went further and re-declared their own loader off the literal:

| Widget | `readTripDraft()` | also read the literal inline |
|---|---|---|
| `GearWidget.mjs` | 69-75 | — |
| `HydrationTrackerWidget.mjs` | 129-135 | — |
| `InsightsWidget.mjs` | 146-152 | :207 |
| `InsightsFullWidget.mjs` | 56-62 | — |
| `ScoreWidget.mjs` | 100-106 | :427 |
| `TimerWidget.mjs` | 92-98 | — |

**Fixed in this pass** — all six now resolve the canonical key
(`window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft'`), matching the
`TripDialerWidget` precedent, with regression coverage (see *Fixes applied*).

**Not fixed in this pass** — the remaining literal sites (inventory below). They are outside the
AT surface but are the same defect; a follow-up should introduce **one** shared accessor and
migrate them, rather than repeating the expression a 56th time.

<details>
<summary>Remaining literal <code>td_shell_designer_draft</code> readers (post-fix inventory)</summary>

- **AT-surface widgets (not in the six):** `ActiveTripFullWidget:41`, `ElevationProfileWidget:187`,
  `ForecastFullWidget:473`, `ForecastWidget:518,708,1139-1140`, `GearPackCore:82,199,235,273`,
  `HydrationTrackerFullWidget:209`, `JournalWidget:324`, `PitchFullWidget:108`, `PitchWidget:169`,
  `ScoreFullWidget:96,294`, `TrailTipsWidget:69`, `TripDialerFullWidget:274,591`,
  `TripDialerWidget:2179,3558,3956,3968`, `WeatherFullWidget:72`,
  `WeatherTimelineWidget:856,1671,1778,1819`, `WaterRadarWidget:114`,
  `WaypointCheckInWidget:61`, `WeatherMapWidget:42`, `WeatherMapFullWidget:32`
- **Panels:** `BriefingPanel:39`, `GearClosetPanel:3486,3492`, `GearOptimizerPanel:222,1731,2215`,
  `PitchGuidePanel:369`, `ProfilePanel:767`
- **Services:** `HydrationScenario:321`, `JournalService:231`
- **Views/shell:** `ActiveTripView:2952`, `DashboardView:54,1628`, `ChromeMounts:717`
- **Intentional** (key-lifecycle code): `ActiveTripView:13612-13622`, `TripDialerWidget:3554-3558`,
  `TripDialerFullWidget:583-591`, `TripDialerWidget:4254` / `BriefingPanel:815` (storage-event filters)

</details>

---

## AT-4 (Medium) — `src/views/active-trip/state.mjs` is ~90% dead and not self-sufficient

The PR-N decomposition extracted state/data access into `state.mjs`, but `ActiveTripView.mjs`
kept its own copies (`atReadTripDraft`, `atSetBind`, `atReadGearItems`, `atSaveJournalEntry`,
its own confirm-state helpers). Production consumption of the extracted API is now **1 of 20
exports**:

- `isPluginEnabled` — the only real consumer, `src/views/active-trip/calculations.mjs:14,65`,
  and only because the pipeline *strips* its `import { isPluginEnabled } from './state.mjs'`
  (the two files share the inlined module scope, so the call resolves by accident of ordering).
- Everything else is called **nowhere** outside `state.mjs` itself: `getConfirmState`,
  `setConfirmState`, `loadConfirmState`, `saveConfirmState`, `getTrailLaunched`,
  `loadTrailLaunched`, `setTrailLaunched`, `readTripDraft`, `readRawTripDraft`,
  `resolveTripSummaryDraft`, `readGearItems`, `saveJournalEntry`, `readBriefingNotes`,
  `formatLocation`, `placeLabel`, `setBind`, `hydrateHeroTools`.
  The `setBind(` / `readTripDraft(` / `formatLocation(` hits elsewhere in the tree all belong to
  files with their own local function of that name (the ~20 `*FullWidget.mjs` files each declare
  `setBind(slotEl, key, value)`; `TripSummaryChips.mjs:56` declares its own `formatLocation`).

Three further problems in the same file:

1. **Cross-file constants.** `saveJournalEntry`/`readBriefingNotes` reference
   `AT_JOURNAL_NOTES_KEY` (`:146`, `:150`, `:160`) and the loaders reference `AT_DRAFT_KEY`,
   `AT_CONFIRM_STATE_KEY`, `AT_TRAIL_LAUNCHED_KEY` — all declared in **`ActiveTripView.mjs`**
   (`:35-49`). It works only because both files are inlined into one scope in the right order;
   the module cannot be loaded as a real ESM module or moved.
2. **A placeholder that lies.** `hydrateHeroTools()` (`:263-266`) is an empty no-op with a
   comment claiming it is "re-exported from renderers.mjs and patched in mount.mjs". Nothing
   patches it. The live implementation is `atHydrateHeroTools` in `ActiveTripView.mjs`.
3. **Two contradictory orderings for one key.** Dead `saveJournalEntry` **unshifts** (newest
   first, `:150`) while the live writer `atWriteJournalNotes` **pushes** and the reader renders
   `notes[notes.length - 1]` (`ActiveTripView.mjs:4583-4700`). Same shape, opposite index
   contract — a trap for anyone who "revives" the module.

---

## AT-5 (Low) — a test that could not fail

`ActiveTripView.tests.js` asserted "mood entries carry a parseable createdAt timestamp" through

```js
if (typeof sb2.atSaveJournalEntry === 'function') sb2.atSaveJournalEntry('Mood note', 'good');
```

`atSaveJournalEntry` is a module-scope function that is never assigned to `window`, and `sb2` is
the sandbox (not `sb2.window`), so the guard was always false; the assertion then passed against
the *migrated legacy note* regardless of the quick-add path. **Fixed** — it now drives
`sb2.window.globalQuickAddNote('Mood note', 'good')`, the live window-exposed writer
(`ActiveTripView.mjs:10913-10934`).

---

## AT-6 (Low) — dead CSS for cards that cannot exist

`ActiveTripView.html` carries styling for the removed `#ov-*-card` layer
(`:1997-2029`, `:3207`, `:3267`, `:3119-3136`). Harmless but it is the reason AT-1's functions
still *look* supported. Fold into the AT-1 cleanup so CSS and markup are removed together.

---

## Fixes applied in this pass (PR on `fix/at-consistency`)

1. **AT-3** — the six AT overview widgets resolve the canonical draft key
   (`src/views/widgets/{GearWidget,HydrationTrackerWidget,InsightsWidget,InsightsFullWidget,ScoreWidget,TimerWidget}.mjs`),
   including the two inline reads in `InsightsWidget`/`ScoreWidget`.
   New coverage: two behavioural groups in `HydrationTrackerWidget.tests.js` (draft stored under
   `window.AT_DRAFT_KEY` and under `window.__tdDesignerDraftKey` each produce the identical
   5.1 L/day target) plus a one-line source assertion per widget test file pinning the
   resolution. Verified as a real guard: reverting `HydrationTrackerWidget` to the literal makes
   those three assertions fail (`74 passed, 3 failed`).
2. **AT-5** — the vacuous createdAt assertion now exercises `globalQuickAddNote`.

## Follow-ups (not in this pass, in recommended order)

1. **AT-1 / AT-6** — delete the 22 dead functions (`ActiveTripView.mjs:2855 … 11982`, ~814 lines)
   and the two no-op call sites at `:12769-12770`; then remove the `#ov-*-card` CSS with them.
   Three docs reference the removed names and must be updated in the same change:
   `docs/active-trip-flow-specification.md:207`, `docs/scoring-reference.md:241,264`,
   `docs/duplication-audit-2026-09.md:37`.
2. **AT-3 (rest)** — add one canonical accessor (e.g. `src/services/TripDraft.mjs` exporting
   `tripDraftKey()` / `readTripDraftRaw()`) and migrate the ~49 remaining literal readers, then
   make the AT's drift `console.warn` an assertable test instead of a runtime warning.
3. **AT-2** — decide the Route Map panel's home: either give `MapFullWidget` a
   `MapFullTemplate` container like its siblings (the panel then appears in the AT right
   inspector) or drop the dead `#at-insp-map` mount call. Do not leave both halves disagreeing.
4. **AT-4** — either delete `active-trip/state.mjs` (nothing production-consumed is left) or
   complete the extraction by moving `AT_*_KEY` into it and adopting its functions in
   `ActiveTripView.mjs`. Deleting is the smaller, safer change.

## Verification

```bash
node src/views/ActiveTripView.tests.js                       # 1689 passed · 0 failed
node src/views/widgets/HydrationTrackerWidget.tests.js        # 77 passed · 0 failed
node src/views/widgets/{GearWidget,InsightsWidget,InsightsFullWidget,ScoreWidget,TimerWidget}.tests.js
npx eslint src/views/widgets/*.mjs src/views/ActiveTripView.mjs
npm run check:mirror-pairs && npm run audit:widget-plugins && npm run audit:gas-style
npm run audit:console && npm run audit:map-entrypoint && npm run audit:localstorage-namespace
script -q /dev/null node scripts/ai-validate.mjs src/views/widgets   # focused validator
```
