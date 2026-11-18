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
   `WeatherTimelineWidget:856,1671,1778,1819`, `NearbyTrailsWidget:114`,
  `WaypointCheckInWidget:61`
  (the Weather Map widgets listed here were removed entirely — see
  "The Weather Map is gone" below)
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

---

## My Location card on the Active Trip (2026-09-13)

### How the card gets mounted (recorded because it is not obvious)

The AT canvas declares `<div id="slot-map-at" data-widget="Map">` (`ActiveTripView.mjs:1323`) and all
three AT profiles list `'Map'` (`:9338`, `:9349`, `:9366`). **Nothing registers a widget named
`Map`.** `WidgetRegistry._resolveMount` (`WidgetRegistry.mjs:270`) therefore falls through to its
`window['mount' + name + 'Widget']` convention and resolves `window.mountMapWidget` — the *dashboard*
My Location card (`MapWidget.mjs`). The same name reaches `DashboardView.mjs:1518` `PANEL_MAP`, which
maps both `'Map'` and `'DashboardMap'` to the `'map'` panel.

That fallback is load-bearing: the card renders on the AT through a name that appears in no
registration list, so renaming either side silently empties the slot.

### The card showed the wrong place

It read `globalLocationStore.getHomeLocationFlat()` unconditionally, so a live trip displayed the
user's **home address**. It now reads the trip's current location
through `window.atCurrentLocation()` — the *same* first-unchecked-waypoint pointer the AT hero band
(`atHydrateCurrentLoc`), the Waypoint Check-In widget and the weather envelope all use. There is no
second "where am I" model. Fallbacks, in order: the current waypoint → the last waypoint once every
check-in exists → the home base when the trip carries no route geometry.

The AT entry point signals itself with `props.activeTripSummary` (the same flag `JournalWidget.mjs:925`
uses); a dashboard or gallery mount keeps the home base.

### The title followed the value (2026-09-13)

User report: the AT card still read `<span class="w-title" id="dash-map-title">My Location</span>`
while the body named the trip's current waypoint — the heading contradicted the value under it.

The header was baked into the module's template constants at import time
(`EMPTY_TEMPLATE` / `POPULATED_TEMPLATE` were IIFEs calling `BaseWidget.header('📍', 'My Location', …)`),
and `_renderPopulated` never touched the title. Those constants are now per-mount builders
(`emptyTemplate()` / `populatedTemplate(isActive)`) that resolve the title through one helper,
`_titleFor(isActive)` → `widget.title.currentLocation` ("Current Location") on a live trip,
`widget.title.myLocation` ("My Location") everywhere else. A trip with no route geometry falls back
to the home base and keeps the home title, because that is genuinely what it shows.

The `dash-map-title` id and the container's `aria-labelledby` are unchanged — other surfaces and the
tests reference that contract.

A second bug fell out of the same fix: `BaseWidget.header` resolves the i18n key **while building the
markup**, so a module-level constant had pinned the locale read at import time and a language switch
never reached this header. Building per mount reads the current locale. Other widgets that bake
`BaseWidget.header` into a module-level template still carry that latent bug (not touched here).

**Verification.** `MapWidget.tests.js` **59 passed · 0 failed** (was 53): the new group asserts the
dashboard mount says "My Location", the AT mount says "Current Location" and no longer claims to be
the home card, the no-geometry fallback goes back to "My Location", the `aria-labelledby` contract
holds, and `widget.title.currentLocation` exists in both locales. The harness's `BaseWidget` stub now
mirrors the real `header`/`container` markup (title span + id + `aria-labelledby`) instead of
dropping them — no other assertion in that file depended on the old stub. Muting `_titleFor` turns
exactly the two AT-title assertions red.

One consequence worth knowing: `user_location_info_cache` is a **single-entry** cache owned by the
home card. An AT mount used to write it too, so the two surfaces evicted each other's Wikipedia entry
on every mount. The AT card no longer writes it (`_fetchLocationData(name, persist)`);
`WikiService`'s own 24h TTL cache already covers the repeated lookup.

### Repeated data removed

The populated card rendered the place name **twice**: once inside the `aria-hidden` chip overlaid on
the map and again in `.dash-map-loc` directly beneath it. The chip and the gradient veil that existed
only to keep it legible are gone; the name renders once, in normal text flow. The map preview's
`aria-label` was a hardcoded English string ("Map preview of your saved location") that also
described the wrong thing on a live trip — it is now written at render time from the real name and
coordinates, with an AT-specific prefix (`widget.map.previewAriaActive`).

### Two panels, one owner

Clicking the card opens the right-inspector panel that matches what it is showing:

| Card shows | Panel | What it is |
|---|---|---|
| Home base (dashboard) | `set-location` | the existing Editor over `SetLocationPicker` |
| Trip's current location (AT) | `place-details` | new read-only look-at-a-place view |

Both ids register the **same** `window.SetLocationPanel` object; the read-only view is selected by
`props.viewOnly: true`. This keeps one owner for the module and adds no new `window.*` panel global
(the repo has a growth gate on those — `npm run audit:window-namespace:gate-repo`).

The read-only view renders, and only when each exists: name + coordinates, the place's photo, a
single Wikipedia extract + link, and the **notes from the matching saved favourite** (`td_favourite_places`
/ `appDataStore.getFavourites()`, matched on a normalized name key). Nothing is re-fetched — the card
passes the Wikipedia data it already resolved. A favourite's `description` is itself seeded from the
Wikipedia summary, so the extract is printed once, never as both "Wikipedia" and "About".

### Verification

```bash
node src/views/widgets/MapWidget.tests.js        # 53 passed · 0 failed
node src/panels/panel-content.tests.js           # 3295 passed · 8 failed (pre-existing baseline)
npx eslint src/views/widgets/MapWidget.mjs src/panels/SetLocationPanel.mjs src/shell/InspectorSlot.mjs
node scripts/audit-i18n-dict-parse.mjs && node scripts/audit-window-namespace.mjs --gate-repo
node scripts/audit-html-orphans.mjs && node scripts/check-inline-scripts.mjs
```

**Known pre-existing red:** `--gate-repo` already fails for **seven** files this pass did **not**
touch (`ActiveTripView.mjs`, `TripDesignerView.tests.js`, `ActiveTripFullWidget.tests.js`,
`CelestialOutlookWidget.tests.js`, `TimerWidget.tests.js`, `CelestialOutlookConfigPanel.tests.js`,
`js/views/trip-designer/environment.mjs`) — stale entries from earlier passes, not growth introduced
here. `MapWidget.tests.js` supplies its window stubs through `buildSandbox`'s object literal rather
than assigning `window.*`, so it adds no entry of its own.

### The place-details map was not the shared inline preview (2026-09-13)

User report: the read-only card's map “is not showing the already shared component inline map …
reuse the same as `setloc-map-preview`”.

**Root cause — a bespoke container id defeats every inline rule.** The card booted the singleton
`#map-view-modal` into `<div id="pd-map">`. The shared inline-mode CSS is keyed on the *host id and
marker classes*: `#map-inline-container #map-view-modal .map-view-head` / `.map-close-btn`
(`MapView.html`) and `#map-inline-container.mp-cond-map …` / `#map-inline-container.map-readonly …`
(`MapPanel.css`, duplicated in `MapView.html`). `#pd-map` matches none of them, so the thumbnail
rendered the **whole fullscreen modal** — framed title bar, ✕, zoom kit, compass and editing
controls — inside a 150 px box, while MapPanel's condensed preview and the Set Location picker
(`.sl-map-preview` → `#map-inline-container`) stayed clean.

Measured before/after (real `MapPanel.css` + `MapView.html` style blocks + `SetLocationPicker.css`,
the same inline overrides `mapLeaflet.inlineMapModal()` writes, read with `getComputedStyle`):

| element | old `#pd-map` | new shared host |
|---|---|---|
| `.map-view-head` / `.map-close-btn` | `flex` (visible) | `none` |
| `.leaflet-control-zoom` | `block` | `none` |
| `.map-actions-ctrl` | `block` | `none` |
| `.map-compass-rose` | `flex` | `none` |
| `.map-panel` border | `0.56px` | `0` |

**Fix.** The card now renders the *shared* compact read-only host, byte-for-byte the contract
`MapPanel.mjs:578` uses for its 180 px preview:

```html
<div class="mp-cond-map map-readonly" id="map-inline-container" aria-label="…"></div>
```

The boot targets the host scoped to the panel's own slot (`slotEl.querySelector('#map-inline-container')`),
not `document.getElementById`, so it can never mount into a hidden sibling — the page legitimately
holds several same-id hosts (MapPanel, SavedRoutes, the picker). The same id is also what
`MapView.html`'s opener uses for inline detection and for `mEl._tdInlineHome`, so the modal returns to
this container after a fullscreen open. `.mp-cond-map` brings its own 180 px box (the shared value,
up from the bespoke 150 px) and `pointer-events:none`, matching every other compact preview; the
scale rule and attribution stay, as they do in MapPanel's preview. The dead `_pdMapBound` latch
(written, never read) went with it.

The `aria-label` is now i18n'd (`placeDetails.mapPreview`, EN + ES), and
`panel-content.tests.js` pins both ends of the contract — the markup asks for the shared host, and
`MapView.html` / `MapPanel.css` still carry the selectors it depends on — proven non-vacuous by
reverting the markup and watching exactly those two assertions go red.

**Trade-off, deliberate:** the preview is no longer pannable/zoomable in place (the shared compact
contract is `pointer-events:none`). MapPanel pairs its preview with an explicit “Open Full Map” CTA;
this card has no equivalent yet, so an expand affordance is the obvious follow-up if the loss is
felt.

**Verification.** `panel-content.tests.js` **3302 passed · 8 failed** (was 3295 · 8 — the same
pre-existing set; +7 new assertions), `npx eslint` clean, `audit-i18n-dict-parse` clean after
`scripts/sync-esm-mirrors.mjs`, `vite build` clean with `id="pd-map"` gone from `public/index.html`
and the shared host present, `check:mirror-pairs` + `audit:uikit` pass.

---

## Briefing day pills rendered as bare browser buttons (2026-09-13)

User report: the Briefing pane's day row (`All` / `D1 · Mon 14` / …) had no styling at all.

### Root cause — markup classes with no CSS anywhere

`_atfBriefDayPillsHtml` emitted `atf-day-pills` / `atf-day-pill` **plus** an `active` modifier.
None of the three existed in any stylesheet: this widget's own `data-atf-css` block (182 rules,
23.5 KB) does not define them, and nothing in `src/styles/` defines any `atf-` class — the widget is
CSS-self-contained. So the row fell back to unstyled native `<button>` chrome, and the selected day
was visually indistinguishable from the other days.

The class was also a near-copy of a row that **already exists**: `JournalFullWidget.mjs:685` renders
`<div class="jfs-day-pills jfc-brief-pills" role="group" aria-label="Trip day tabs">` — same label,
same structure, same pane context. The original ATF comment claimed to "mirror the JournalFullWidget
day pills (jfs-day-pills)" but the code emitted its own names, so the mirror never happened.

### Fix — reuse the shared pill primitive, keep only the pane delta

* Buttons now carry `jfs-pill-btn` (and its `.active` state) from `src/styles/JournalWidget.css`,
  which `index-shell.html:1478` inlines globally — one definition, no second pill style.
* The row is `jfs-day-pills atf-day-pills`: the shared layout class plus a two-rule delta in this
  widget's own style block (`.atf-day-pills { margin:0 0 10px; flex-wrap:wrap; }` and
  `.atf-day-pills .jfs-pill-btn { flex:0 1 auto; min-width:44px; }`). Wrapping matters because the
  pane is ~290 px wide at a 320 px viewport, where `flex:1` would squeeze eight pills into one row;
  `min-width:44px` holds the touch target. The Journal companion's briefing row carries the same
  delta as `.jfc-brief-pills`.
* `aria-pressed` is now written per pill (`true` on the selected day only). Previously the active
  state was class-only, so assistive tech heard eight identical buttons. The row stays
  `role="group"`, not `role="tablist"` — it filters one card, it does not own panels.
* The delegated click handler keys off `data-atf-bday`, which is unchanged, so behaviour is
  identical.

### Classes checked and deliberately left alone

Sweeping every `class="…"` in the widget against its own style block plus every stylesheet leaves
two `atf-` names undefined, and neither is a defect:

* `atf-companion-host` — a query hook (`slotEl.querySelector('.atf-companion-host')`, `:1504`). It is
  a flex child of `.atf-body`, so it inherits the gap/padding it needs.
* `atf-cond-note-warn` — a genuinely dead modifier: the two call sites (`:1358`, `:1361`) always
  pair it with `.atf-cond-note`, which already renders amber, so the notes are styled and the
  modifier changes nothing. Making it meaningful is a visual decision (either the base becomes
  neutral and `-warn` becomes amber — a zero-visual-change semantic restore, since no neutral call
  site exists — or `-warn` goes red to escalate the overdue / partial-forecast cases). Left for a
  product call rather than changed unasked.
* `atf-status` and `atf-daylight-chip` — intentional BEM base / stable id hook (the mount ticker
  re-stamps `#atf-daylight-chip`), styled through `atf-status--compact` and `.atf-sun-chip`.

### Verification

```bash
node src/views/widgets/ActiveTripFullWidget.tests.js   # 230 passed · 0 failed (was 228)
node src/panels/panel-content.tests.js                 # 3295 · 8  (pre-existing baseline)
node src/shell/shell.tests.js                          #  992 · 1  (pre-existing baseline)
node src/views/DashboardView.tests.js                  #  300 · 5  (pre-existing baseline)
node src/views/widgets/GearPackWidget.tests.js         #  763 · 1  (pre-existing baseline)
npx eslint src/views/widgets/ActiveTripFullWidget.mjs src/views/widgets/ActiveTripFullWidget.tests.js
npm run audit:uikit && npm run audit:dashboard-ux && npm run audit:console && npm run audit:html-orphans
```

The regression group renders the real widget (sandbox + mock slot) with a three-day trip window and
asserts: the row carries both classes, no `atf-day-pill"` remains, four pills render, exactly one is
`aria-pressed="true"`, the picked day re-renders as the pressed pill with `All` released, a one-day
window renders no row, and every class the row uses is defined either in `JournalWidget.css` or in
this widget's own style block (`data-atf-css`). It also pins the two delta rules, so the row cannot
silently return to "markup class with no CSS".

---

## The Active Trip tab bar moved into the side strip (2026-11-16)

User request: while a trip is live, move the widget's Status / Route & Stops tab row into
the side panel's Briefing / Timeline strip, hide the duplicate Briefing tab, and leave
**Briefing · Timeline · Route & Stops** as the three views.

### Contract

* The side panel mounts the full widget with `{ embedded: true }`. When the trip is
  `active`, the widget does **not** render `.atf-tabs-bar`: its Status pane duplicated the
  side Briefing, and the side strip now carries the route view. The panes and their ids stay
  in the markup, so a surface that activates one by name still works.
* Tab state has ONE activator — `slot.__atfActivateTab(target)` — used by the widget's own
  bar and by the side strip. The side strip's `[data-atf-side-tab="route"]` button (rendered
  in both the Briefing panel and the Active Trip panel, gated on the map plugin) calls
  `atShowActiveTripRouteTab()`, which reveals the Active Trip panel, mounts the widget if the
  slot is empty, and activates the route pane through that same activator. `atSyncSideRouteTab`
  owns the strip's highlight/`aria-selected` state, so no second copy of the tab state exists.
* Tests: `ActiveTripFullWidget.tests.js` (embedded active mount omits the bar, keeps the route
  pane, publishes the activator) and `ActiveTripView.tests.js` (both strips offer the
  translated Route & Stops tab).

---

## The Briefing / Route tab row read as loose buttons, not a tab bar (2026-09-13)

User report: `.atf-tabs-bar` had no background or border.

### Root cause — the track had been deliberately deleted

`.atf-tabs-bar` was `display:flex; padding:8px 12px; gap:4px; overflow-x:auto` — layout only, no fill,
no border, no radius. A comment in the same block recorded an earlier request to remove "the dark bar
behind the tabs", which is where the track went; without it the three tabs float on the widget glass
with nothing to bind them, so they read as three unrelated buttons.

Meanwhile `.atf-tab` was already a near-copy of `.jfd-tab` (`JournalFullWidget.mjs:634` +
`.jfd-tabs`/`.jfd-tab` in `src/styles/JournalWidget.css:2680`): same `flex:1` cell, same pill radius,
same `transparent` base, same tinted `.active` fill. The only thing missing was the container.

### Fix — restore the track in this widget's own block

```css
.atf-tabs-bar { display:flex; gap:4px; margin:12px 16px 0; padding:3px; overflow-x:auto;
                background:rgba(8, 14, 28, 0.55); border:1px solid rgba(255, 255, 255, 0.08);
                border-radius:10px; scrollbar-width:none; }
.atf-tabs-bar::-webkit-scrollbar { display:none; }
.atf-tab:focus-visible { outline:2px solid var(--accent, #06b6d4); outline-offset:2px; }
@media (prefers-reduced-motion:reduce){ .atf-tab { transition:none; } }
```

* Shape (gap 4 / padding 3 / radius 10 / hairline `rgba(255,255,255,0.08)`) matches `.jfd-tabs`, so
the app's two full panels read the same; the `active` state keeps this widget's emerald accent.
* The recessed fill is this widget's deep-slate surface, the same token `.atf-wrap-box` uses — **not**
the journal's `rgba(2,6,23,0.4)`. The existing near-black guard in the widget's test file
(`rgba(2, 6, 23` must not appear) rejected the first attempt, and it was right: the reskin contract
forbids near-black fills here. The guard caught a real regression rather than being worked around.
* `margin:12px 16px 0` insets the track to `.atf-body`'s 16 px, so the tab row and the cards below
share one left edge — measured, not assumed (`barLeftOffset === bodyContentOffset === 16`).
* The tab row is the panel's primary navigation and had **no** focus ring at all while the sibling
`.atf-cond-toggle` had one; `:focus-visible` now matches the conditions toggle's treatment.
* `scrollbar-width:none` because a scrollbar drawn inside the rounded track looks broken; the
habitual 320 px sheet scrolls the row and the cut-off tab is the affordance (same as `.jfs-day-pills`).

Verified visually against the real CSS: the track renders 37.5 px tall with the tabs as 8 px-radius
cells inset 3.6 px, the active pill emerald, and the focus ring a 2 px cyan outline — alignment and
states read as a segmented control. (Built by extracting the widget's actual `css` string into a
temporary page; the harness was deleted afterwards, so nothing scratch is committed.)

### Still open on this surface (not changed here)

* **The tab row is the only tab bar in the app with no tab semantics.** `JournalFullWidget`,
  `ForecastFullWidget`, `NearbyTrailsWidget`, `WeatherFullWidget`, `WeatherTimelineFullWidget`,
  `GearPackWidget` and `GearOptimizerWidget` all set `role="tablist"`; this one sets nothing, so
  assistive tech reads three plain buttons with no selected state. Note the other seven set
  `role="tab"` **without** roving `tabindex`, which is its own defect — so the right fix is a shared
  tab-bar primitive that gets the keyboard model right once, not a half-ARIA copy here.
* **Four of the five tab labels are hardcoded English** (`📋 Briefing`, `🎒 Gear Pack`,
  `⚖️ Dead Weight`, `🌍 Route & Waypoints`). Only the `⚖️ Pack Report` variant goes through `_t()`
  (`widget.activeTrip.tab.packReport`), so a Spanish user gets English tabs. The dict already has ES
  for the nav label (`sidebar.tab.briefing` → `Informe`), so this is a small, well-anchored fix —
  left out here because it is an i18n change, not a styling one.
* On a ≤320 px sheet the row scrolls and the third label clips mid-word. Content-sized labels
  (`🌍 Route & Waypoints` is 146 px) cannot fit three tabs in 283 px; shortening the label or moving
  to icon-only tabs below some width is the real fix, and both are product calls.

### Verification

```bash
node src/views/widgets/ActiveTripFullWidget.tests.js   # 243 passed · 0 failed (was 230)
npx eslint src/views/widgets/ActiveTripFullWidget.mjs src/views/widgets/ActiveTripFullWidget.tests.js
npm run audit:uikit && npm run audit:dashboard-ux && npm run audit:console
npm run audit:html-orphans && npm run audit:widget-plugins
```

---

## The hero repeated the destination on its own line (2026-09-13)

User request: remove `<div class="ha-dest" id="at-hero-dest">` from the hero.

### Why it was redundant

At the time, the hero title carried the destination: `atHydrateHeaderFromDraft` built
`heroTitle = tripName + ' → ' + toLoc` whenever the name did not already contain the destination,
and `toLoc` was `draft.destinationName || draft.destination`. The removed sub-line rendered
`atFormatLocation()` of **the same value**, so the hero printed the place twice —
`"Scenic Hike → Waypoint 4"` above a second `📍 Waypoint 4`.

The suffix is gone too (2026-11-18): both heroes now resolve the name through
`TripSummaryChips.resolveHeroTripName`, which names the trip only, and the shared status line states
the route.

Route-created trips make this the common case rather than an edge case:
`js/views/trip-designer/map.mjs:642` seeds `destination` from the **last waypoint label**
(`tdRouteWaypointLabel(wps[wps.length - 1])`), which is exactly the auto-generated `Waypoint N`
text the user saw.

### What was removed together

Removing only the div would have left dead code — the one-owner rule applies to deletions too:

| Where | Removed |
|---|---|
| `ActiveTripView.mjs` | the `#at-hero-dest` markup block (4 lines) |
| `ActiveTripView.mjs` | the hydrate block that resolved `draft.destinationName \|\| draft.destination` and toggled `hidden` |
| `ActiveTripView.html` | `.ha-dest`, `.ha-dest[hidden]`, `.ha-dest-ico` |
| `ActiveTripView.html` | `.ha-dest,` from the hero's shared `transition: opacity` selector list |

`atFormatLocation` stays (7 other call sites, including the title path). The sibling `.ha-desc` line is
untouched — its stale comment ("beneath the destination") now reads "beneath the title".

### Verification

```bash
node src/views/ActiveTripView.tests.js   # 1733 passed · 0 failed (was 1727)
npx eslint src/views/ActiveTripView.mjs
node scripts/check-parse5-fragile.mjs && node scripts/audit-html-orphans.mjs
node scripts/check-inline-scripts.mjs
npx vite build                            # include pipeline still parses the edited HTML
```

New `Group 4-D3` pins both halves of the risk: the destination still reaches the user **through the
title**, and the description line beside the removed block still hydrates. The removed binding is
asserted to receive no write, which is a real guard — the sandbox's `querySelector` resolves any
binding selector, so before the change that assertion failed with `|Waypoint 4`. The hero template
string is also asserted free of `at-hero-dest` / `ha-dest`.

### Gate note

The same pass initially re-broke `audit:parse5-fragile` by writing `(<=320px sheet)` in a comment in
`ActiveTripFullWidget.mjs` — the gate went from one pre-existing file to two. Fixed in the follow-up
commit ("up to 320px"); the gate is back to its single pre-existing `RailMounts.mjs` hit.

### Found, not changed

`.freebuff-tmp-dbg2.mjs` and `.freebuff-tmp-dbg3.mjs` are **tracked scratch harnesses** (committed in
`f56afdbf`, both `ScoreFullWidget` debug rigs). They are scanned by `audit:parse5-fragile` and are
debris in the committed tree; deleting them is a one-command cleanup left for the owner to approve.

---

## The current-location band moved into the hero footer (2026-09-13)

User request: integrate `#at-hero-current-loc` into `#at-hero-footer`, at `#at-footer-hint`.

### One slot, one message, two exclusive modes

The band is now the first child of `#at-footer-hint`, sharing the row with the step-hint icon and
text. `atHydrateDeployBtn` sets exactly one of two modes on the row, and CSS (not JS) decides what
that hides:

| Mode | Set when | Effect |
|---|---|---|
| `has-current-loc` | the band has a live pointer **and** the slot holds plain guidance | icon + `.hint-txt` step aside; the pill owns the row |
| `has-safety-copy` | the slot holds the blocking hazard gate **or** the acknowledged-advisories summary | the pill stands down (`display:none`); the guidance copy keeps the row |

They are exclusive because of **width**, not taste. Measured in the real stylesheet at a 700 px hero
(a 1280 px viewport minus rail and inspector): the slot gets 48 px while the tool cluster + the
morphing CTA take the rest, and the hint text is *already* ellipsizing down to "Re…" today. Adding a
second shrinking item there collapses both, so the safety copy — the message the user has to act on —
wins the slot outright.

The band's **availability** stays owned by `atHydrateCurrentLoc` (route geometry + check-in state);
`atHydrateDeployBtn` reads that state rather than recomputing it. `atReleaseFooterHintSlot` clears
both modes whenever the band hides, so a mode left over from an earlier tick can never hide the
guidance text *and* the band, leaving an empty row.

### The complete-trip state is gone with it

`atHydrateWrapHub` hides `#at-hero-footer` entirely when `state === 'complete'`, so the band's
"Trip complete · n/n" branch could never be seen from inside the footer. It is removed:
`atHydrateCurrentLoc` now hides the band when `!info.current || info.complete`. The dead `.is-complete`
class it used to toggle had no CSS anywhere and went with it. `Group 4-C2` now asserts the band stays
hidden for a fully checked-in trip.

### Width behaviour, measured rather than assumed

| Case | Result |
|---|---|
| Narrow (360 px, app's own wrap rules) | `.hf-hint` takes a full line (275 px) and the pill renders whole — `📍 Carrión 1/4` |
| Desktop row, ~700 px hero | slot 48 px; pill shrinks to 48 px with **0 px spill** onto the tool chips and clips inside its own rounded box |

Two rules make that degradation clean rather than broken: `.ha-current-loc` gets `min-width:0` +
`overflow:hidden` (without them the pill held its 65 px min-content and overlapped the Gear/Journal
chips), and `.ha-current-loc-name` gets `min-width:3ch` so it ellipsizes to a readable stub instead of
collapsing to a sliver.

### Verification

```bash
node src/views/ActiveTripView.tests.js   # 1743 passed · 0 failed (was 1733)
npx eslint src/views/ActiveTripView.mjs src/views/ActiveTripView.tests.js
npm run audit:html-orphans && npm run check:html-scripts
npm run audit:console && npm run audit:uikit && npm run audit:dashboard-ux
node scripts/check-parse5-fragile.mjs     # back to its single pre-existing RailMounts hit
npx vite build                            # include pipeline still parses the edited HTML
```

New `Group 4-C4` covers: the band markup sits inside `#at-footer-hint`; a live pointer hands the slot
to the pill; no pointer leaves the icon + text; the acknowledged summary keeps the slot and sets
`has-safety-copy`; hiding the band clears both modes; and both CSS rules exist. It renders the real
`atHydrateDeployBtn` against a stub canvas, so the mode logic is exercised, not string-matched.

The layout itself was checked by extracting the real `ActiveTripView.html` stylesheets and the real
footer markup into a temporary page and measuring the DOM (slot widths, pill spill, computed
`display`); that harness was deleted afterwards.

### Also worth knowing

The hero no longer shows the band under the title. The row-2 location chip (`atSyncCurrentLocChip`)
still mirrors the same value, but it is hover-revealed — so on a **wide desktop with no route loaded**
there is now no always-visible "where am I" in the hero itself; it lives in the footer row instead.
That is the direct consequence of the requested placement, not an oversight.

### The live-trip hint's "Add notes" button is gone (2026-09-13)

User report: the `#at-hint-open-journal` button rendered as a blank affordance in the footer.

It was spliced into the hint sentence by substring substitution —
`_atT('at.hint.active', …).replace(_atT('at.hint.addNotes', …), '<button …>')` — which only matches
when the translated sentence contains the translated label **verbatim**. The Spanish pair never
matched (`'Tu viaje está activo. Añade notas cuando quieras…'` does not contain `'Añadir notas'`), so
ES users silently got no button at all, and every other copy edit would have broken EN the same way.

The row compounds it: `.has-current-loc` hides `.hint-txt` outright whenever the current-location
pill owns the slot, and the button lived *inside* that span — the exact state a live trip with a
route is in.

**Fix — removed, not patched.** The `state === 'active'` branch is deleted (the hint falls through to
`hintTarget.textContent = hintText` like every other state), along with the `.hint-link` button CSS
(hover + focus-visible) and the now-orphaned `at.hint.addNotes` key in both locales. The guidance
sentence is unchanged — it still tells the user to add notes anytime — and the journal remains
reachable from the hero tool cluster. The `state === 'complete'` branch still precedes the
acknowledged-warnings branch, so the wrap copy keeps winning when both apply.

**Verification.** `ActiveTripView.tests.js` **1796 passed · 0 failed** (`Group 24-D5b` rewritten:
plain text with the Journal plugin on *and* off, plus source guards that the `.hint-link` CSS and the
`at.hint.addNotes` key stay gone — re-adding the key fails that guard, proven). Full `npm test`
failing set unchanged from the baseline; eslint clean; `audit-i18n-dict-parse` clean after
`sync-esm-mirrors`; `vite build` clean with `hint-link` and `at.hint.addNotes` both absent from
`public/index.html` and `public/js/i18n-dict.mjs` (−2 KB on the AT chunk).

## The Wrap roadmap node names the finish line (2026-09-13)

User request: the last roadmap node — `#rm-step-summary` (label "Wrap") — should indicate the
destination when the draft provides one, instead of the bare `Locked` placeholder.

### What changed

`atHydrateStepper` builds the three-node roadmap. The Wrap node's state line now prints
`Ends at <place>` (new i18n key `at.roadmap.endsAt`, EN + ES) whenever the trip is not complete and
the draft carries a destination; otherwise it keeps its old state word (`Locked`, or
`Ready to review` once the trip is complete).

- **The destination resolver** is the draft the app already deploys from
  (`atReadTripDraft() || atReadRawTripDraft()`, i.e. `td_shell_designer_draft`), read through
  `destinationName || destination` and formatted with `atFormatLocation` — the same source and
  formatting the hero title uses. A trip created from a saved route seeds the destination from the
  last waypoint's label, so this node names that finish point too.
- **The real state still wins.** A `complete` trip is the only case where this node is the ACTIVE
  step, and its `Ready to review` call to action outranks the destination — a completed trip also has
  no deployed draft left (the key is cleared at finish), so there is nothing to name anyway.
- **The roadmap state stays in the accessible name.** `aria-label` leads with `Locked` /
  `Ready to review` and appends the destination only when the visible line differs, so assistive tech
  never loses the state to a place name.
- **The hover title carries the full line** (`stateTip`), because a long destination ellipsizes on a
  narrow hero (below).

### A dead-ellipsis bug this exposed and fixed

The Wrap line was the first long state text in the roadmap, and it did not truncate — it **spilled**.
Measured in the real stylesheet at a 360 px hero: the milestone button is 94 px wide, but the state
line rendered 136 px starting inside it and ending 16 px past the roadmap's own right edge, with
`overflow: visible` on the button. `.ha-ss` does carry `overflow:hidden; text-overflow:ellipsis;
max-width:100%` — but its parent `.ha-step-col` is a flex column with `align-items:center`, so the
column **shrink-wrapped its content** and sized to the longest child; `max-width:100%` on a
shrink-to-fit box is a no-op, so the ellipsis was unreachable CSS. The fix is the ceiling the sibling
`.ha-step-stack-row` already carries: `.ha-step-col { max-width: 100%; }`.

Re-measured after the fix, at 1280 / 700 / 360 / 320 px hero widths:

| Case | Result |
|---|---|
| `Locked`, `Ends at Carrión`, `Ready to review` | no clipping down to 320 px (60 px / 63 px lines inside an 81 px button) |
| `Ends at San Sebastián de los Reyes` (136 px) | ellipsizes inside the button at 360 px (83 ≤ 94) and 320 px (70 ≤ 81); **0 px spill** at every width |
| Roadmap row height | unchanged (91 px) in every case — a single line either way |

The trade, measured on the OTHER nodes: before the ceiling the Brief node's long lines
(`Confirm forecast` 66 px, `Review gear pack` 69 px, `Brief complete ✓` 67 px) fitted by borrowing the
button's 5 px horizontal padding — they ended 3–4 px INSIDE the button's border box, so nothing looked
broken and nobody noticed the ellipsis was dead. With the ceiling they are capped to the 64 px content
box at a 320 px hero, i.e. **one clipped character** (`Confirm foreca…`); at 360 px and above nothing
clips. That is the deliberate trade: a one-character ellipsis at the app's minimum width, in exchange
for a 136 px destination no longer spilling 31 px past the milestone button into the neighbouring
node, and for `.ha-ss`'s long-standing `text-overflow: ellipsis` becoming reachable at all. Applying
the ceiling to the Wrap node alone would have left the same latent spill on every other node.

### Verification

```bash
node src/views/ActiveTripView.tests.js   # 1756 passed · 0 failed (was 1752)
npx eslint src/views/ActiveTripView.mjs src/views/ActiveTripView.tests.js js/i18n-dict.mjs
node scripts/audit-i18n-dict-parse.mjs   # parity with the generated mirror re-synced
npm run audit:console && npm run audit:uikit && npm run audit:dashboard-ux
npm run audit:html-orphans && npm run check:html-scripts && npm run audit:localstorage-namespace
node scripts/check-parse5-fragile.mjs    # single pre-existing RailMounts hit
npx vite build                           # include pipeline still parses the edited HTML
```

`Group 4-C5` drives the real `atHydrateStepper` (not a string match) and pins: the destination line
pre-deploy and mid-trip; the state word when no destination exists; the completed node's
`Ready to review`; the accessible name keeping the state; the tooltip carrying the full line; and the
Spanish line being reachable through `_atT` with `td_locale` set. `Group 4-C6` is a CSS contract
guard: `.ha-step-col` must keep its width ceiling, and `.ha-ss` must keep the ellipsis treatment that
ceiling makes reachable.

A dead i18n key went out with it: `at.hero.currentLoc.complete` had zero callers after the
current-location band lost its completed branch, so both locale entries were dropped.

## Hero audit: the template never re-walked i18n, and its chrome was English-only (2026-09-13)

Full pass over the Active Trip hero (`AT_HERO_TEMPLATE`: banner, title stack, start badge, telemetry
capsule, mission ring + ⋯ menu, chip row, roadmap, footer) — its bindings, its hydrators, its CSS and
its i18n story.

### Two real bugs

**H1 — the Spanish "next waypoint" line was unreachable.** The current-location band resolved its
next-leg text with `_atT('hero.currentLoc.next', 'next: {name}')`. The dict entry is
`at.hero.currentLoc.next` — the missing prefix made every lookup miss, so the band rendered the
English fallback in both locales (and the ES string `'siguiente: {name}'` had no reachable caller at
all). The same call also hand-rolled `{name}` interpolation with `.replace` while `_atT` takes a vars
object. Both fixed; this was the only `_atT` key in the view that no dict entry could satisfy.

**H2 — the canvas template was never translated.** `globalActiveTripOnModeChange('deployed')` injects
`canvas.innerHTML = AT_CANVAS_TEMPLATE`, but the shell's i18n walk runs at `DOMContentLoaded`
(`index-shell` → `globalReapplyI18n`) — which is *before* the view injects anything. Nothing re-walked
afterwards, so on a fresh load with `td_locale=es` the template's own `[data-i18n]` chrome (Wrap-hub
cards, briefing labels) rendered in English until the user flipped the language switcher. The inject
now asks the bridge for a re-walk through a single guarded `atReapplyI18n()` helper (which also
replaced the inline copy the category-pill injector carried), so every model-block and shell include
that lives in this template translates on first paint.

### The hero chrome had no i18n hooks at all

The Wrap hub — in the same template — was already `[data-i18n]`-hooked while the hero carried none, so
an ES user read the overflow menu, the icon-only labels and the weather tag in English. Now hooked,
with EN + ES copy in the canonical dict (`js/i18n-dict.mjs`):

| Hook | Key |
|---|---|
| section aria-label | `at.hero.overview` |
| ⋯ button aria-label | `at.hero.more.label` |
| menu items | `at.more.socialShare` · `at.more.exportPdf` · `at.more.discard` |
| weather cell aria-label + "Now" tag | `at.hero.wx.aria` · `at.hero.wx.now` |
| moon indicator aria-label | `at.hero.moon.aria` |
| tool cluster aria-label | `at.hero.tools.aria` |
| collapsed-chips placeholder | `at.hero.chips.loading` |
| title fallbacks (JS) | `at.hero.titleFallback` · `at.hero.activeSuffix` |
| outbox pill | `at.outbox.pending` (existing key, previously unused by the template) |

Menu labels sit in their own `<span data-i18n>` with the emoji outside it — the walker assigns
`textContent`, so a hook on the button itself would have wiped 📤/📲/📄/🗑 (the same pattern the
category pills and Wrap-hub cards use).

### Dead code removed

- **Phantom binding:** `data-bind="at-hero-moon"` sat on the moon container, but the hydrator reads
  `#at-hero-moon` and writes the `.moon-label` bind — nothing ever resolved the container bind.
- **A retire-later CSS family:** `.ha-telemetry-capsule .ha-wx .wx-desc { display:none }` plus its
  `:hover`/`:focus-visible` reveal and a `@media (hover:none)` override promised a hover-revealed
  weather summary that this view cannot render — no `.wx-desc` element exists anywhere in the AT
  markup (grep: the only `wx-desc` hits in the view are `ov-wx-desc`, a different overview tile).
  The persistent hi/lo line replaced it. `@keyframes fadeIn` existed only for that reveal, so it went
  too. (The legacy `.at-trip-weather .wx-desc` family at `ActiveTripView.html:236` belongs to the
  retired trip-card header — separate dead-CSS backlog, left alone.)
- **Duplicated persistence read:** `atHydrateHeaderFromDraft` re-implemented
  `localStorage.getItem(AT_DRAFT_KEY)` + `JSON.parse` inline; it now calls the module's own
  `atReadRawTripDraft()` (the ungated reader it actually wanted).

### Two stale assertions this pass had to fix, not satisfy

Both `Group 4-C` assertions that pinned the dead reveal were **unfalsifiable**: they used
`/\.ha-wx \.wx-desc \{[\s\S]*?white-space: nowrap;/` (and the `.wx-hilo .wx-lo` sibling) — a lazy
`[\s\S]*?` with no closing-brace anchor, so the match ran past the rule into any later declaration
and passed regardless of what the rule contained. They are now rule-scoped
(`/\.ha-wx \{([\s\S]*?)\}/` + a declaration check), assert the real hi/lo contract, and add the guard
that the retired reveal cannot come back. So the CSS-contract group fails on a *behavioural* change
rather than on comment punctuation.

### Verification

```bash
node src/views/ActiveTripView.tests.js   # 1795 passed · 0 failed (was 1756)
npx eslint src/views/ActiveTripView.mjs src/views/ActiveTripView.tests.js js/i18n-dict.mjs
node scripts/audit-i18n-dict-parse.mjs   # catalog size inside bound; mirror re-synced
npm test                                 # failure set identical to the session baseline (16 files, all pre-existing)
npm run audit:console|uikit|dashboard-ux|html-orphans|god-files|gas-style|test-coverage|widget-plugins
npm run check:html-scripts && npm run check:mirror-pairs && npm run audit:localstorage-namespace
node scripts/check-parse5-fragile.mjs    # single pre-existing RailMounts hit
npx vite build                           # include pipeline still parses the edited HTML
```

New coverage: `Group 4-C7` (every hero hook exists; each menu emoji stays outside its translated span;
all 13 keys exist in both locales with distinct copy) and `Group 4-C8` (the canvas injection asks the
bridge to re-walk — verified non-vacuous by muting the helper and watching the group go red — the walk
sees the hero in the DOM, leaving the view does not re-walk, and mounting without the bridge still
works). `Group 4-C2` gained the Spanish "siguiente:" case plus a guard on the mis-prefixed key.

### Left deliberately (recorded, not fixed here)

- The hero's **status strings built in JS** are still English: `atHydrateChipsHint`
  ("Hike · Solo · 12.4 km"), `atGearToolStatus` ("Review gear first", "n/m packed · k required"),
  `atJournalStatusText` ("N entries · P%"), the day chip ("Day 2/3") and the trip-weather envelope
  sentence. They are rendered per state, so each needs its own key + placeholder set — a deliberate
  next slice rather than a half-done one.
- `ActiveTripView.html` still carries the retired `.at-trip-card` / `.at-trip-weather` /
  `.at-trip-wx-chip` families with no live markup, and 23.5 KB of CSS still lives inside
  `ActiveTripFullWidget.mjs` (AGENTS.md §1.3).
- Pre-existing reds, untouched: `audit:parse5-fragile` (`RailMounts.mjs` comment) and
  `audit:window-namespace --gate-repo` (stale baselines from earlier passes); `audit:mockup-parity`
  cannot find `proposal/active_trip_3phase_mockup.html` in this checkout.

## AT-2 closed (2026-10-19) — secondary hero chrome is hover-revealed

User request: hide even more not-so-important elements while the hero is at rest. Three nodes join the
existing chip-row / weather-detail reveal — the **mission-score ring** (`.hr-ring`, 62px KPI disc),
the **roadmap state sub-lines** (`.ha-ss`), and the **timer sub-label** (`.ha-timer-sub`). The timer
*value* stays visible (high glance value on a live trip); only the chrome label yields.

Same contract as the chip row: **`visibility` + `pointer-events`, never `display`** — each node keeps
its own box in flow, so the banner never reflows under the cursor. The score ring was the risky one:
a 62px box in `.ha-row1-end`, so `display` would have collapsed the row-1 cluster and moved the ⋯ menu
and the title stack. It stays a keyboard-operable button (`role=button` + `tabindex` + Enter/Space), so
keyboard users reach it directly and its own focus fires `.at-hero:focus-within`, which reveals it.

Touch devices (`@media (hover: none)`) always get the full reading; `prefers-reduced-motion: reduce`
drops only the fade. `Group 4-C1` encodes the contract (rest rule names all three targets + inert;
hover and focus-within rules restore visible/interactive; touch parity; no `display:none` on any of
the three; reduced-motion drop; score ring still keyboard-operable).

```bash
node src/views/ActiveTripView.tests.js   # 2357 passed · 25 failed (baseline 2348 · 25, all pre-existing)
npm run audit:uikit|gas-style|attr-escaping|html-orphans   # all pass
npm run build && npm run check:public-freshness && npm run check:mirror-pairs   # all pass
```

Full rationale in `docs/adr-2026-10-19-hero-hover-reveal-secondary-chrome.md`.

### Related repair: `HydrationScenario.mjs` was unparseable (2026-10-19)

While validating this change the dev server reported `unexpected token: ':'` at
`src/services/HydrationScenario.mjs:133`. The file is byte-identical to HEAD —
the breakage was introduced by `11f30322` ("HydrationScenario: add veryHard
tier… fix duplicate exports"), which dropped the `var TEMPERATURES = {`
declaration line but left the body orphaned after a new `export { … }`
statement it inserted mid-file. `TEMPERATURES` is exported and read by
`DEFAULT_TRIP_TEMP_C` and the scenario's temperature resolution, so the module
would not parse at all.

Fixed by restoring the `var TEMPERATURES = {` declaration (verbatim from the
prior commit `40a169b6`) and removing the mid-file duplicate `export` block —
the canonical export block at the end of the module already exports everything
including `SCENARIO_ALIASES`, which the comment at line 37/111 says is exported
"via the canonical export block near the end". The duplicate was the reason the
declaration line had to be relocated: it was inserted between the object's
body and its closing brace.

`npm run lint` went from 2 parse errors to 0; `public/js/services/HydrationScenario.mjs`
rebuilds and serves `TEMPERATURES` (cool/mild/warm/hot, `mild.tempC === 22`).
Two `HydrationScenario.tests.js` assertions still fail ("designer high intensity
maps to hard", "a run is graded hard from its activity even when the mirror is
blank (got moderate)") — **pre-existing**, present at `40a169b6` before the
veryHard change and unrelated to this repair.

---

## AT-1 closed (2026-09-13) — the dead focus-card family is gone

**19 functions deleted from `ActiveTripView.mjs` (-533 lines), plus the CSS only
they emitted from `ActiveTripView.html` (-272 lines).** Every name was verified
to have exactly one occurrence in the repository (its own definition) — no
`window` exposure, no test reference, no include — before deletion, by scanning
the whole file for `^function at…` and counting references, not by reading the
list above and hoping.

Deleted: the five `atHydrate*FocusCard` hydrators, their four
`atWire*FocusCard` wirings, `atWireScoreCard`, `atWireInsightsCard`,
`atHydrateDebriefCard`, `atWireDebriefCard`, `atTripStateBadge`,
`atSaveJournalEntry`, `_atFmtWeight`, `atReadGearItems`, `atGearNothingPacked`,
`atIsGearStep`, `globalPrimaryActionLegacy`, `globalDeployMissionLegacy`.

CSS that went with them (each token verified absent from every other source
file first): `.ov-gear-ring*`, `.ov-gear-top*`, `.ov-progress-cap`,
`.ov-hydro-*` (AT-16), the `.ov-mapmini` / `.ov-map-stats` / `.ov-map-stat` /
`.ov-loc-*` family (AT-17), the AT-only `.ov-tiles` container, and the
`#ov-gear-card` / `#ov-hydration-card` / `#ov-map-card` / `#ov-celestial-card`
accent rules.

### Two traps worth recording

1. **`.ov-tile`, `.ov-catbar`, `.ov-finish-btn`/`.ov-catbars` and the whole
   `.ov-debrief-*` family look exactly as orphaned as what was deleted, and are
   not.** `CelestialWidget`/`CelestialFullWidget` render `.ov-tile` and
   `GearWidget` renders `.ov-catbar`/`.ov-finish-btn` against this same
   stylesheet, so a "0 hits in ActiveTripView.mjs" sweep breaks live widgets.
   Every deletion above was scoped by per-token, repo-wide provenance for that
   reason.
2. **A stale assertion was pinning dead code.** `ActiveTripView.tests.js`
   asserted `/var _incomplete = atDeployWarningReasons\(\);/` under the message
   *"globalDeployMission dialog consumes atDeployWarningReasons (single
   source)"* — that line existed only in `globalDeployMissionLegacy`, while the
   LIVE `globalDeployMission` routes hazards through `atReviewHazards()`. The
   assertion was rewritten to pin the live gate (scoped to the function body,
   checking `atHazardsNeedAcknowledgement` + `atWeatherStepSatisfied` +
   `atGearPackCautionText`), which is what the message always claimed.

### What still remains of this class

`atHydrateInsightsCard`, `atHydrateScoreCard` and the weather pair
(`atHydrateWeatherFocusCard` / `atWireWeatherFocusCard`) are **not**
single-occurrence: something internal still references each of them (a hydrate
loop or dispatch table), so deleting them means untangling that table first —
the weather pair in particular still runs on every hydrate pass and returns at
its first `if (!card) return;`. That is the honest remainder of AT-1, together
with `#ov-debrief-card` (its reader still queries an element no template
renders).

### Verification

`ActiveTripView.tests.js` **1795 passed · 0 failed** (unchanged count — no test
referenced any deleted function, which is also why the one stale assertion above
was the only casualty). `node --check` clean, `eslint` exit 0,
`audit-html-orphans` / `check-inline-scripts` clean, `check-parse5-fragile`
back to its single pre-existing `RailMounts.mjs` hit, `audit:console` clean,
`npx vite build` clean, and `npm test` with the same pre-existing failing set as
before the deletion. The CSS brace balance was checked before and after
(1169/1169), and the stylesheet was regenerated through `vite build` rather than
patched in `public/`.

## The Trip Route widget now knows where the trip is (2026-09-13)

The widget listed the route's waypoints but never said which one the trip has
reached — so beside the Waypoint Check-In widget and the AT hero band (both of
which name the current waypoint) it read as a static itinerary.

### One pointer, three surfaces

It does **not** keep its own "where am I" model. `_checkinState(data)` resolves
the canonical pointer — `WaypointCheckins.currentWaypoint(waypoints, checkins)`
— over the widget's *own* waypoint list and the same route-scoped bucket every
other surface reads and writes (`RouteUiHelpers.activeRouteKey` on the
`td_shell_designer_draft` payload, the saved route's id else `default`).
Deriving it from the list being rendered means the marks can never disagree with
the pills, and the same `state` is handed to all three consumers:

- **Pills** — `tr-wp-pill--done` (+ a `✓` appended to the type label) and
  `tr-wp-pill--current` with `aria-current="step"` and a cyan "here" dot. Cyan
  is the colour the Waypoint Check-In widget's current row and the AT hero band
  already use for the current waypoint; the pill used to glow green, which
  collided with the `--done` colour.
- **Map markers** — a checked-in waypoint's div-icon shows `✓` instead of its
  ordinal, and the current one carries `tr-marker--active`. `_markerIconOpts` is
  the single definition, used by the initial draw and the live re-mark (a second
  copy would have drifted).
- **Popups** — `📍 You are here` / `✓ Checked in`, appended *before* the
  km-along-route line (which previously assigned `extra` outright and would have
  wiped the check-in line).

The mini preview carries progress (`12.4 km · 3 Waypoints · 2/3`) once at least
one check-in exists, so the collapsed Everything-Else card reports position too.

### The store announces its writes

`js/waypoint-checkins.mjs` fired nothing on a write, so a check-in recorded on
another surface could not reach this widget without a re-mount — and a re-mount
tears down and re-boots Leaflet. `saveCheckins` — the **one seam every writer
already goes through** — now dispatches a detail-free `td:waypoint-checkin`
event; readers re-read the store, so a partial payload can never mislead them. A
rename there cannot silently unsync the widget: the widget prefers
`WaypointCheckins.EVENT` and falls back to the literal.

`_applyCheckinMarks` re-marks the pills and markers in place. The marker
re-icon is try/caught on its own: if Leaflet is mid-teardown the pills still
move rather than the whole handler dying.

### Two defects this exposed

- **The listener closed over the mount's route.** It is registered once per slot
  (correct — re-registering on every render would stack them), but the guard
  meant a re-mount with a *different* route kept marking the previous route's
  waypoints from the previous route's bucket. It now re-binds `data` on every
  render while still adding exactly one listener; pinned by group 13.
- **A `String.replace` on a translated sentence is not localized UI.** None here
  — but the mini-preview progress is built by concatenation, not by splicing a
  label into a translated sentence, precisely because that pattern already broke
  once in this file's neighbourhood (the AT hint's removed "Add notes" button).

### Deliberate boundaries

- `aria-pressed` on the pills is still the *jump* state (which pill's popup is
  open, set by `_setActivePill`) — separate from `aria-current`, which is
  position. Collapsing the two would make a pill read as pressed just because
  the trip passed it.
- When nothing is checked in, the pointer is the **first** waypoint ("you are at
  the start") — exactly what the AT hero band shows. The two must not disagree,
  so this is intentional, not an off-by-one.
- `complete` needs at least one record: with no records `currentWaypoint` also
  returns nothing, so "not started" and "finished" are otherwise
  indistinguishable.

### Verification

`TripRouteWidget.tests.js` **75 passed · 0 failed** (was 69 — three new groups'
worth of assertions: current/done/popup/marker state before and after a
check-in, cross-route isolation, live re-mark on the announced event, and the
re-mount re-bind). Both new behaviours were proven to bind by reverting them:
muting the re-bind turns exactly the two group-13 assertions red, and the
regression was not observable before the fix. `WaypointCheckInWidget` 44/0,
`TripDialerWidget` 493/0, `ActiveTripFullWidget` 247/0 — unchanged.
`npm run sync:esm`, `audit-i18n-dict-parse`, `eslint` and `npx vite build` all
clean; `npm test`'s failing set is identical to the pre-existing baseline
(CrewPanel 1, panel-content 8, shell 1, DashboardView 5, GearPackWidget 1).

### The widget's "Open full map" footer is gone (2026-09-13)

Removed on request. It was a dashed full-width button at the bottom of the card
that mounted the read-only MapPanel through `globalRightInspector` (falling back
to `globalShowPanel`). With it went everything that existed only to serve it:
the three `.tr-open-map` CSS rules, its reduced-motion entries, the click wiring
and `_openFullMap` itself — the function had no other caller, so leaving it
would have been dead scaffolding. `widget.tripRoute.openFullMap` is deleted from
both locales, and the module's doc comment no longer advertises a footer that
doesn't exist.

The full map is still reachable: the Active Trip's own MAP tool
(`globalOpenActiveTripMap`, mounted by the deployed rail) opens the same read-only
MapPanel with the trip's route. The widget itself is now display-only apart from
its waypoint pills — worth knowing if a drill-in is expected from inside the
card again.

**Read-only by contract (2026-09-17).** That seam used to mount an EDITABLE
canvas, so the sentence above was true of the retired widget footer and not of
the rail. It is now enforced: the seam hands the MapPanel `readOnly: true` plus
the trip's route, stamps the chain's endpoint roles, and — because a viewer takes
its waypoints at MOUNT time (`MapPanel.insertWaypoint` is a documented no-op
there) — resolves the trip's coordinate-less stops *before* mounting, with a
bounded wait so the button can never go dead. A mid-trip tap therefore lands on
the reading half only (basemap picker, ⋮ export / take-offline / plan-a-trip, the
Stops list, Details & Elevation); the ⋮ menu's Import is withheld because its
confirm handler assigns `_panelState.waypoints` outright.

Pinned by `ActiveTripView.tests.js` (the mount props are asserted read-only, with
the role stamping and the resolve-before-mount sequencing) and by the deployed
rail's click test in `src/shell/shell.tests.js` (the MAP tool routes through the
trip-aware seam and never the generic panel mount).

Pinned by a negative assertion in the widget suite (the markup carries no
`tr-open-map`, and the render path references no `openFullMap` key), so the
footer cannot quietly come back. `TripRouteWidget` **76 passed · 0 failed**;
`WaypointCheckInWidget` 44/0, `TripDialerWidget` 493/0, `ActiveTripFullWidget`
247/0, `MapWidget` 59/0; eslint, `sync:esm`, `audit-i18n-dict-parse` and
`vite build` clean with the class absent from the built `public/index.html`;
`npm test`'s failing set unchanged from the pre-existing baseline.

## The Waypoint Check-In card is merged into Trip Route (2026-09-13)

Request: *"Merge the waypoint check-in widget into the trip route widget so one
card owns the waypoint list, moving the check-in action onto the current
waypoint row and retiring the duplicate list."*

### What moved

`TripRouteWidget` gains a **current-waypoint row** between its stats strip and
its pill row: `📍 You are here` + the waypoint's name, `⛰️ elevation · N km
along route`, the pace line, and a 44px `⚡ Check in` button. It renders from the
SAME `_checkinState` the pills and markers use, so the three cannot disagree;
with every waypoint checked in the row says `✓ Route complete` and carries no
button; with no waypoints at all (or no check-ins module) the row is absent
rather than a dead control.

A **start-only** trip (one waypoint, no destination or saved route) keeps the
row: its single waypoint is the current one, so the trailhead can be checked in.
That is deliberate — the Trip Dialer's check-in nudge fires at `>= 1` route
waypoint ("0 of 1 waypoints logged"), and the hero band's current-location chip
routes to the same row, so suppressing it here would dead-end both.

The action is the retired card's write path, unchanged in substance: canonical
waypoint id (`WaypointCheckins.waypointId`), the route-scoped `routeKey` bucket
(`RouteUiHelpers.activeRouteKey`), `{wpId, routeKey, timestamp, lat?, lon?}`
through `loadCheckins → recordCheckin → saveCheckins`. `saveCheckins` still
announces `td:waypoint-checkin`; the card re-marks **in place** (row, pills,
markers, popups) because a re-mount would tear down and re-boot Leaflet.

Pace is `WaypointCheckins.paceSummary(...)` with `{ totalKm: stats.dist }` — the
same synthetic-free rule as before: a real figure needs two timestamped,
coordinate-bearing check-ins, otherwise the row says "Check in twice to track
your pace" in a quieter style.

Two things the retired list showed are preserved rather than dropped: each
waypoint's **elevation** and its **check-in clock time** now ride in the marker
popup (`⛰️ 1,240 m`, `✓ Checked in · 10:42`), and the pill row keeps the `✓`
mark and the current-waypoint dot.

### Two defects this exposed

- **Marker popups went stale after a check-in.** `_applyCheckinMarks` re-iconed
the markers but kept the render-time popup text, so a waypoint just checked in
still said "You are here" while the pill and the row had moved on. It now
re-binds each popup from the new state as well.
- **A double-tap wrote a duplicate.** `recordCheckin` appends, so two taps on one
waypoint stored two timestamps — and `PaceEngine.checkInPace` reads the *last*
record for elapsed time, so a duplicate drags the pace baseline with it.
`_recordCheckin` is now idempotent for a waypoint that already carries a record.

### What was retired

- `src/views/widgets/WaypointCheckInWidget.mjs` (and its suite), its
`mount/refresh/unmount` window bridge, its `WidgetRegistry` entry and its
`WidgetCatalogue` meta.
- The `#slot-waypoint-at` template slot, every step-list reference
(`AT_STEP_FOCUS_SLOTS` / `AT_STEP_SECONDARY_SLOTS` / `AT_STEP_HIDDEN_SLOTS` /
`AT_FOCUS_TEMPLATE_ORDER`) and the `WaypointCheckIn` entry in all three AT mount
profiles.
- The map plugin's `slot-waypoint-at` widget surface in
`fixtures/plugin-surfaces.json5` (regenerated `PluginCatalog.generated.html`),
the gallery catalogue entry, its two gallery i18n keys (EN+ES) and
`widget.title.waypointCheckin`.
- `slot-waypoint-at` from `src/widgets/ids.mjs`, replaced by
**`slot-trip-route-at`** — which was missing from `CANONICAL_IDS` even though
`atAllMovableSlots()` returns it, so the gallery's per-surface toggle for the
Trip Route card could not persist. Fixed as part of the swap.
- The `scripts/window-namespace-repo-baseline.json` entries for the deleted
module and suite.

### The check-in stayed reachable

The retired card held the Focus slot on the live steps. Trip Route takes those
slots (`start`, `ontrail`, `trail`) and leaves the secondary lists, so the
on-trail check-in does not move behind "Everything Else".
`globalScrollToCheckIn` — the hero band's current-location tap target — now
scrolls to and rings `#slot-trip-route-at`, and it **returns whether it found
the card**. That return value is what makes the Trip Dialer's "Check In"
progress-card CTA honest: Trip Route is a grid card with **no full-panel
variant**, so `globalOpenWidgetFullPanel('TripRoute')` — what the CTA first
pointed at — resolves to nothing and looks like success. The CTA now lands on
the scroll+ring seam and falls back to the Map only when the card is not on
screen (or the seam is missing), so it is never a silent no-op.

### Verification

`TripRouteWidget` **107 passed · 0 failed** (was 76; +31 assertions covering the
check-in row, the write path, the duplicate guard, the complete state, the
foreign-bucket case and the popup data). Both new behaviours were proved
load-bearing by muting them: removing the row from the body turns 10 assertions
red, removing the duplicate guard turns exactly one red. `ActiveTripView`
**1805/0** (+7 pinning the scroll seam's slot target and its true/false
contract, both branches proved by mutation), `TripDialerWidget` **498/0** (+5
pinning the CTA's target and both fallbacks, proved by mutation), the `ids`
suite green, and
`retired-dashboard-widgets` now **passes end to end** — it was crashing before
its first relevant assertion on a CRLF-sensitive fixture marker
(`id: 'tripDialer',` + a bare newline can never match a CRLF file); with that
fixed it enforces the retirement (no `slot-waypoint-at`, no `WaypointCheckIn`,
module + suite gone, shell import gone). eslint, `sync:esm`,
`audit-i18n-dict-parse`, `audit:widget-plugins`, `audit:console`,
`audit:gas-style` and `vite build` clean, with the built `public/` carrying the
new row and zero references to the removed slot/widget; `npm test`'s failing set
is the same pre-existing baseline (CrewPanel 1, panel-content 8, shell 1,
DashboardView 5, GearPackWidget 1).

`audit:window-namespace:gate-repo` stays red on the same **9 pre-existing**
findings (test-sandbox stubs plus earlier-pass module globals); this change adds
none and removes the two baseline entries the deleted files owned.

### Left deliberately

- **`AT_FOCUS_TEMPLATE_ORDER` / `AT_SECONDARY_TEMPLATE_ORDER` are dead.** Both
were already unreferenced (`atAllMovableSlots()` derives the movable set from
the step lists); the first one was edited here to keep it consistent, but
deleting the pair is an unrelated cleanup.- **Trip Route is `pluginId: 'system'` in the gallery catalogue but `'map'` in the WidgetRegistry meta.** Pre-existing, and the widget-plugin audit only
  checks ownership for slots declared in a plugin's surfaces — worth
  reconciling, not worth folding into a merge.

---

## One canonical map preview (2026-09-13)

User request: “make this our shareable or canonical map preview… same behaviour we
want to write down in a method”, for the Set Location picker preview, MapPanel's
`mp-cond-map` thumbnail and the Trip Designer canvas card (`.td-insp-map`).

### What was duplicated

The inline-preview contract already existed but was hand-written at every call site:

| Concern | Before |
|---|---|
| Host markup | `<div class="mp-cond-map map-readonly" id="map-inline-container" aria-label="…"></div>` typed out in MapPanel + SetLocationPanel; the picker had drifted to its own `sl-map-leaflet map-readonly` host |
| Boot | Four copies of the same 50 ms `setTimeout` → `bootInlineMap({ home, container, cancelCheck, onReady })`, each with its own retry/latch policy |
| Expand | `SetLocationPicker` mirrored the fullscreen flip locally (`_expandInlineMapStyles`, `_collapseInlineMapStyles`, `onExpandKeydown`, `onExpandCloseClick`, `.sl-map-expanded`) next to MapView's own copy in `mapLeaflet.resetModalToFullscreen` / `inlineMapModal` |
| Private preview map | `TripMapPreviewCard.initRouteMap` built its own `L.map` + base layer + polyline + start/end divIcons + `fitBounds` |

The host id + class pair is not decoration: MapView.html and MapPanel.css key every
inline-chrome rule on `#map-inline-container` plus `.mp-cond-map` / `.map-readonly`.
A host that matches neither renders the WHOLE fullscreen modal — framed header, ✕
and editing kit — inside a thumbnail. That is the same failure the `#pd-map` wrapper
shipped (see the section above), and the reason the markup is a single function now.

### The method

`src/components/mapLeaflet.js` gained one documented block (see CANONICAL MAP
PREVIEW there):

```js
mapLeaflet.mapPreviewHtml({ ariaLabel, id, variant, extraClass, style, hidden })  // markup
mapLeaflet.bootMapPreview({ root|container|containerId, home|lat/lon/name,
                            skipSingleMarker, cancelCheck, onReady, onState, delay })
mapLeaflet.expandMapPreview({ modal, home, onCollapse, focusEl })  // preview ⇄ fullscreen
mapLeaflet.collapseMapPreview()
mapLeaflet.renderMiniRouteMap({ host, points, fitPadding, weight })  // PRIVATE map
mapLeaflet.destroyMiniRouteMap(host)
```

Design decisions worth recording:

- **`variant: 'readonly'`** emits `map-readonly` only. The Saved Routes preview and
draw mode are full-size interactive surfaces with their own toolbars; folding them
into the 180 px `pointer-events:none` compact box would have silently disabled
panning (and draw mode's click-to-place). Same method, documented second variant.
- **`id: null`** for a private preview map. The page legitimately holds several
`#map-inline-container` hosts, each booted with an explicit container, but a PRIVATE
map must not add another one for the shared singleton to mount into.
- **`bootMapPreview`'s one-boot-per-host guard** (an `_mapPreviewPending` flag on the
host, cleared on ready/error/cancel) replaces four different latch policies; panels
no longer need their own “already booted” boolean.
- **`map-preview-expanded`** is the canonical expanded class; the picker's
`sl-map-expanded` and its local copy of the flip are gone, and the
chrome-suppression rule moved next to the other shared inline-map rules in
`src/panels/MapPanel.css`.
- **The Trip Designer card keeps a private Leaflet instance** (user choice): the
canvas preview and the inspector Map panel can be on screen together, and the
singleton `#map-view-modal` can only live in one container at a time. Its host
*markup* and *drawing* still go through the method — `mapPreviewHtml({ id: null })`
and `renderMiniRouteMap` — so one route renders one shape everywhere; the card only
supplies its host, its points, and the id/extra class that its own box needs (with a
scoped override in `TripDesignerView.html` neutralising the shared compact box).

### Verification

`mapLeaflet.tests.js` **233 pass** (20 new: canonical markup byte-for-byte, `id: null`,
the readonly variant, label escaping, one-boot-per-host + cancel-release, private
renderer create/update/teardown, the expand ⇄ collapse flip incl. Escape and listener
cleanup). `TripMapPreviewCard.tests.js` **117 pass**, `TripDesignerView.tests.js`
**1670 pass**, `ActiveTripView.tests.js` **1811 pass**, `MapPanel.tests.js` **362 pass**,
`SavedRoutesPanel.tests.js` **329 pass**, `panel-content.tests.js` **3312 pass · 0 failed**.

`npm test` leaves **3 failures, all pre-existing and unrelated**: `DashboardView.tests.js`
(5 — the active-trip chip set, matching the baseline recorded above),
`PreferencesCondensed.tests.js` (1, plugin key-status closure count) and
`retired-dashboard-widgets.tests.js` (1, the `tripDialer` entry in
`fixtures/plugin-surfaces.json5`). None of them reads a file this change touched.
`npm run lint`, `audit:console`, `check:mirror-pairs`, `audit:uikit`,
`audit:dashboard-ux`, `audit:server-routes`, `audit:gas-style`, `audit:map-entrypoint`,
`check:index-shell-graph`, `check:html-orphans`, `check:html-scripts` and `vite build`
are clean. `audit:parse5-fragile` stays red on one pre-existing hit
(`src/shell/chrome/RailMounts.mjs:447`, untouched); `audit:window-namespace:gate-repo`
on the same 9 pre-existing findings. `audit:secrets` cannot run here (`git` is not
installed in this checkout).

`npm run sync:esm` was run for the two new `panel.map.readOnlyPreview` i18n entries
(EN + ES) — the `public/js/i18n-dict.mjs` mirror is generated, never hand-edited.

---

## ActiveTripFullWidget audit (2026-09-19)

**Scope:** `src/views/widgets/ActiveTripFullWidget.mjs` (~3,700 lines), the SOS dialog changes,
the conditions card filtering, the home-location resolution, waypoint role badges, and the
i18n/card-accent changes made in the current session.

**Method:** line-by-line source review + test suite analysis. Findings are numbered `AF-n`.

---

### AF-1 (High) — stale `wData` in live ticker overwrites fresh daylight chip

**Lines 3525–3560, 3541.**

The 1-second ticker captures `wData` at mount time (line 1905) and calls `_atfSunsetMs(wData)`
every tick (line 3541). When the `weather:updated` event fires, the conditions card re-renders
with `_getWeather()` (fresh data), but the ticker immediately overwrites `#atf-daylight-chip`
with the stale mount-time sunset.

**Impact:** After a weather refresh while the panel is open, the daylight countdown chip shows
the OLD sunset time. The chip flickers between correct and stale every second.

**Fix:** Call `_getWeather()` fresh in the ticker instead of using the captured `wData`:
```js
var setMs = _atfSunsetMs(_getWeather());
```

---

### AF-2 (Medium) — `updateGearMath` format inconsistency with `_fmtWt`

**Lines 3162–3165.**

`updateGearMath()` always divides by 1000 and shows "X.XX kg", but every other surface uses
`_fmtWt()` which returns "X g" for weights under 1000g. A 500g base weight shows "0.50 kg" in
the live-updating metrics but "500 g" in the initial render.

**Fix:** Replace the four `gTot.textContent = (totalG / 1000).toFixed(2) + ' kg'` lines with
`_fmtWt(totalG)` etc.

---

### AF-3 (Medium) — full re-mount on day pill / check-in / moment add

**Lines 1720, 3008, 3056.**

Every day-pill click, check-in, and add-moment triggers `mountActiveTripFull(slotEl, props)` —
a complete re-mount that destroys all DOM, re-reads all data sources, destroys and recreates
the 1s ticker, and resets scroll position. Gear toggles correctly do in-place DOM updates.

**Impact:** Visible scroll-position reset, ~50ms re-render every action, potential timing
discontinuity in the live elapsed clock.

**Fix:** Follow the gear-toggle pattern: mutate DOM in place for check-ins and moments.

---

### AF-4 (Medium) — hero SOS fallback missing coordinate section

**ActiveTripView.mjs:10560–10584 vs ActiveTripFullWidget.mjs:3443–3477.**

The hero's SOS fallback dialog builds HTML with name + phone only. The widget version includes
a full coordinates section (DD/DMS/UTM/MGRS/altitude + copy + protocol). Two users clicking
the SOS chip can see different dialogs depending on widget mount timing.

**Fix:** Extract `_wireSosCoords` into a shared module, or have the hero fallback include the
same coords HTML + `onOpen` hook.

---

### AF-5 (Medium) — `tel:` href rendered with empty phone

**ActiveTripView.mjs:10559, 10558.**

The guard `if (contact.name || contact.phone)` enters when name is set but phone is empty.
`telHref` becomes `'tel:'` (no number). Tapping on mobile triggers the dialer with no number.

**Fix:** Add `if (telHref && telHref !== 'tel:')` before the `<a>` branch; else render a
plain `<span>`.

---

### AF-6 (Medium) — deploy swallows prerequisite-check exceptions

**ActiveTripFullWidget.mjs:1498–1508.**

```js
try {
  if (...atHazardsNeedAcknowledgement()) { ... return; }
  if (...!atWeatherStepSatisfied()) { ... return; }
} catch (_) { /* seams unavailable — deploy directly */ }
```

If `atHazardsNeedAcknowledgement()` throws (null weather data, missing plugin state), the trip
still deploys. The catch assumes every exception means "seam unavailable."

**Fix:** Distinguish "seam missing" (`typeof fn !== 'function'`) from "seam threw" (re-throw
or block deploy). At minimum, log the exception.

---

### AF-7 (Low) — clipboard fallback shows wrong error message

**ActiveTripFullWidget.mjs:3401–3403.**

The `catch` inside the `document.execCommand('copy')` fallback shows "Location unavailable"
(the geolocation i18n key) when the actual problem is clipboard access denied.

**Fix:** Use a distinct key: `widget.activeTrip.sos.copyFailed`.

---

### AF-8 (Low) — `_esc` missing single-quote escape

**ActiveTripFullWidget.mjs:21–24.**

`_esc` does not escape `'` → `&#39;`. The shared `escapeHtml` (ActiveTripView.mjs:10689) does.
Current usage is safe (text nodes and double-quoted attributes), but any future use in a
single-quoted attribute would allow injection.

**Fix:** Add `.replace(/'/g, '&#39;')` or replace with the shared `escapeHtml`.

---

### AF-9 (Low) — `_atfDaylightChipState` validates `setMs` after computing with it

**Lines 995–996.**

`min` is computed from `setMs` before checking if `setMs` is valid. If `setMs` is `null`,
`null - Date.now()` produces a large negative, and `min <= 0` catches it. Works correctly but
is fragile.

**Fix:** Swap the check order.

---

### AF-10 (Low) — waypoint role badge logic has a redundant branch

**Lines 1943–1955.**

```js
var _wpRole = 'start';
if (draft && draft.destination && !draft.name && !draft.title) {
  _wpRole = 'destination';
} else if (_tripNameIsCoords) {     // ← redundant: already 'start'
  _wpRole = 'start';
} else if (draft && draft.name) {
  _wpRole = 'trip';
}
```

The `else if (_tripNameIsCoords)` branch is a no-op. The logic also can't distinguish
"trip named after the destination" from "trip named by the user."

**Impact:** Minor — the badge may show 🚀 (Trip) instead of 🏁 (Destination) when both
`name` and `destination` are set.

---

### AF-11 (Low) — `__atfCleanup` overwrite pattern is fragile under rapid re-mount

**Lines 3561–3661.**

Three cleanup functions are chained via `_prevCleanup`. If any future code between assignments
sets `__atfCleanup` without capturing the previous value, the timer interval leaks. Correct
today, but brittle.

**Fix:** Merge all cleanup into a single registration point or use a cleanup list.

---

### AF-12 (Architectural) — `mountActiveTripFull` is a ~1,840-line god function

**Lines 1821–3662.**

One function handles: data fetching, HTML string generation (~900 lines of template literals),
live ticking, event wiring, DOM manipulation, and cleanup registration. Should be decomposed
into: data layer, HTML renderers per card, wiring functions (partially done), and a thin mount
orchestrator.

---

### AF-13 (Architectural) — i18n labels interpolated into HTML unescaped

**ActiveTripView.mjs:10563–10564, 10578** and **ActiveTripFullWidget.mjs:3460–3461.**

Both the hero fallback and the widget dialog interpolate i18n label strings directly into
`messageHtml` without escaping. The i18n strings are static code (not user-controlled), so
this is not a live XSS vector. But it's a defense-in-depth gap.

---

### Fixes applied in this pass

1. **Test regression AF-T1** — `'bare pre-deploy: no 🏁 pin'` now asserts no
   `atf-status-next` row (the head legitimately shows 🏁 for destination trips via the
   waypoint role badge).
2. **Test regression AF-T2** — `'coords section renders the Get my coordinates button'`
   now asserts `atf-sos-locate` is absent (button was removed; geolocation auto-fires on
   dialog open).

### Known baseline failures (unchanged)

- `CrewPanel.tests.js` — 1 failure
- `panel-content.tests.js` — 8 failures
- `shell.tests.js` — 1 failure
- `DashboardView.tests.js` — 5 failures
- `GearPackWidget.tests.js` — 1 failure

### Verification

```bash
node src/views/widgets/ActiveTripFullWidget.tests.js   # 352 passed · 0 failed
npx eslint src/views/widgets/ActiveTripFullWidget.mjs
npm run audit:console && npm run audit:uikit
```
