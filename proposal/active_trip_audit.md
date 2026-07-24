# Active Trip Workspace Audit
**File:** `src/views/ActiveTripView.mjs` + `src/views/ActiveTripView.html`
**Reference:** `proposal/active_trip_workspace_mockup.html`
**Date:** 2026-07-24

---

## Completed Easy Wins (2026-07-24)

| Item | Description | Status |
|---|---|---|
| B1 | Malformed HTML — `.ov-hero-warn` nested inside `.ov-stepper`; moved outside with proper closing div | ✅ Fixed |
| B3 | Derive sparkline day labels from `draft.startDate` instead of hardcoded `['Wed','Thu','Fri','Sat']` | ✅ Fixed |
| B6 | Document click listener leak in `atWireHeaderMore` — replace handler on re-wire to avoid accumulation | ✅ Fixed |
| B9 | Add `aria-live="polite"` region to briefing grid + announce card expand/collapse | ✅ Fixed |
| B10 | Wrap each `atHydrate*Card()` in try/catch so one failure doesn't block others | ✅ Fixed |
| B14 | Replace hardcoded `'65%'` progress with state-derived value (`pre-deploy`=25%, `active`=65%, `complete`=100%) | ✅ Fixed |
| B16 | `globalArrangeOverviewSections` referenced missing `#ov-secondary-grid` — dead code removed | ✅ Fixed |
| B17 | `atInitFocusCardCollapse` queried non-existent `.ov-card` — dead code removed | ✅ Fixed |
| R9 | Remove dead code: `globalOverviewFocusIDs`, `globalArrangeOverviewSections`, `atInitFocusCardCollapse`, `globalReapplyCollapse`, `OV_SECONDARY_ORDER` | ✅ Completed |
| R10 | Derive progress from trip state instead of hardcoding | ✅ Completed |
| R12 | Add `aria-live` region for briefing card state changes | ✅ Completed |
| B4 | `atReadTripDraft` now requires `origin` + `activity` + `startDate` | ✅ Fixed |
| UX7 | Journal input disabled when no valid draft exists | ✅ Fixed |
| UX3 | Deploy button state machine documented inline | ✅ Documented |
| B2 | Removed duplicate `window.globalShowToast = globalShowToast` export | ✅ Fixed |
| B8 | Inspector selector in `globalShowPanel` now falls back across `.inspector`, `#at-inspector-panels`, and `[data-panel-name]` | ✅ Fixed |
| UX8 | Finish-trip action now requires `confirm()` before transitioning to `complete` | ✅ Fixed |
| UX9 | Warning teaser logic consolidated into `atUpdateWarningTeaser(canvas, draft)` | ✅ Fixed |
| B11 | Replaced flat-earth pitch distance with Haversine (`atHaversineKm`) | ✅ Fixed |
| UX4 | Stepper `start` action now follows the deploy state machine; `trail` opens map panel | ✅ Fixed |
| UX10 | Card expand/collapse preserves scroll position and refocuses the card | ✅ Fixed |
| B12 | `atHydrateOverview` no longer returns early on partial drafts; hydrates available fields | ✅ Fixed |
| B5 | `globalMountActiveTripView` guards redundant mode flips; mount contract documented | ✅ Documented |

---

## 1. Architecture & Flow

### 1.1 Mount Contract
`globalMountActiveTripView(canvasEl, props)` is the entry point, but it only clears the shell header and sets shell mode to `'deployed'`. The actual mount happens in `globalActiveTripOnModeChange('deployed')`, which is the `onChange` listener registered at module init. When mode flips to `'deployed'`, the listener:

1. Syncs legacy mission-lock state (`atSyncMissionLockState`)
2. Clears canvas if mode is not `'deployed'`
3. Sets `canvas.innerHTML = AT_CANVAS_TEMPLATE`
4. Hydrates header from draft
5. Hydrates briefing card expanded state from localStorage
6. Hydrates briefing card data (weather, lunar, sky, advisory, trends, pitches)
7. Wires all click handlers (briefing cards, stepper, deploy button, header more menu, etc.)
8. Mounts focus grid widgets via `WidgetRegistry.mountSlots()`
9. Calls `globalUpdateTripUI()` to sync all state-dependent UI
10. Opens inspector with `AT_INSPECTOR_TEMPLATE` + mounts Full widgets
11. Shows default panel ('journal')

### 1.2 Trip State Machine
Three states persisted in `localStorage.td_active_trip_confirm_state`:

| State | Trigger | Focus Cards | Deploy Button |
|---|---|---|---|
| `pre-deploy` | No confirm state, or weather not confirmed | Weather + Insights + Score (or Gear if wx confirmed) | "REVIEW WARNINGS" / "CONTINUE" / "PACK ALL RECOMMENDED GEAR" / "START TRIP" |
| `active` | `globalDeployMission()` called | Today + Timer + Map + Hydration + Pitch | "FINISH TRIP" |
| `complete` | `globalFinishMission()` called | Debrief + Insights + Score | "VIEW SUMMARY" |

### 1.3 Briefing Cards
6 expandable cards in a 2-column grid:
- **Weather** (expanded by default) — temp, wind, rain, UV, humidity, visibility, 4-day forecast, sparkline
- **Lunar** (expanded by default) — phase, illumination, peak night, best stargazing
- **Advisory** (collapsed) — up to 3 advisory items with severity classification
- **Sky** (collapsed) — sunrise/sunset, sun arc SVG, golden hour
- **Trends** (collapsed) — 8-year climate trend bar chart
- **Pitches** (collapsed) — top 3 campsite recommendations by elevation/distance match

Expanded/collapsed state persisted to `localStorage.td_active_trip_briefing_expanded`.

### 1.4 Focus Grid
Uses `WidgetRegistry` with 3 state profiles:
- `at-pre-deploy`: Insights, Score, Weather, Pitch
- `at-active`: Today, Timer, Map, Hydration, Pitch
- `at-complete`: Debrief, Insights, Score

Widgets not in the active profile are still mounted (via `mountSlots`) but hidden via CSS/profiles. The grid redistributes cards between focus and secondary based on `globalOverviewFocusIDs()`.

### 1.5 Inspector Panels
Right-side inspector shows:
- Journal (default) — quick-add note input + latest note display
- Weather, Insights, Today, Score, Celestial, Timer, Hydration, Gear, Map, Debrief, Pitch — each mounted via `mount*Full()` convention

Panel switching via `globalShowPanel(panelName)` which toggles `[data-panel-name]` visibility.

### 1.6 Data Flow
- Trip draft: `localStorage.td_shell_designer_draft` (set by TripDesignerView)
- Confirm state: `localStorage.td_active_trip_confirm_state`
- Briefing expanded state: `localStorage.td_active_trip_briefing_expanded`
- Journal notes: `localStorage.td_active_trip_journal`
- Focus card collapse state: `localStorage.td_active_trip_focus_collapse`
- Weather data: `window.__tdWeatherService.getWeatherData()` (3-tier: live API → NOAA → static)
- Lunar data: `window.EnvironmentUtils.calculateMoonPhase()` (fallback: hand-rolled synodic)
- Advisory data: `window.LogisticsEvaluator.prepare()` (fallback: deterministic heuristics)
- Trends data: `window.ClimateTrendsRepository.get()` (fallback: stub)
- Gear data: `window.appDataStore.getGearList()`
- Mission lock state: `window.isMissionLocked` + `mission_deployed_at` localStorage

---

## 2. Bugs & Issues

### B1: Malformed HTML in AT_OVERVIEW_TEMPLATE
**File:** `ActiveTripView.mjs:314-358`
The `.ov-hero-warn` div (lines 350-357) is nested INSIDE the `.ov-stepper` div (lines 314-349). The stepper's closing `</div>` is on line 358, AFTER the warning div. This produces invalid HTML where the warning banner is a child of the stepper rather than a sibling. The CSS for `.ov-hero-warn` (margin-top: 12px) suggests it should be below the stepper, not inside it.

**Status:** ✅ Fixed — moved `.ov-hero-warn` and `#at-deploy-btn` outside `.ov-stepper`; stepper now has a proper closing `</div>` before the warning banner.

### B2: Duplicate `globalShowToast` Export
**File:** `ActiveTripView.mjs:3448`
```js
window.globalShowToast = globalShowToast;
```
But `globalShowToast` is already defined in `src/utils/GlobalCore.html` and exposed on `window`. This duplicate export is harmless but creates a second reference point that could drift.

**Status:** ✅ Fixed — removed the duplicate `window.globalShowToast = globalShowToast` export; callers already use `window.globalShowToast`.

### B3: Hardcoded Day Names in Weather Sparkline
**File:** `ActiveTripView.mjs:878`
```js
var days = ['Wed', 'Thu', 'Fri', 'Sat'];
```
The 4-day sparkline always shows Wed-Sat regardless of the actual trip dates. These should be derived from `draft.startDate` + day offset.

**Status:** ✅ Fixed — day labels are now derived from `draft.startDate` with fallback to the original defaults.

### B4: `atReadTripDraft` Doesn't Validate Fields
**File:** `ActiveTripView.mjs:524-534`
Returns any parsed JSON object from localStorage. A draft with `{}` or `{origin: null}` passes validation but produces empty/broken UI. Should validate required fields (origin, activity, startDate).

**Status:** ✅ Fixed — `atReadTripDraft` now requires `origin`, `activity`, and `startDate` to be truthy before returning a draft.

### B5: `globalMountActiveTripView` Only Sets Mode, Doesn't Mount
**File:** `ActiveTripView.mjs:2935-2945`
The function clears the shell header and sets mode to `'deployed'`, but the actual mount happens asynchronously in the `onChange` listener. If the listener fires before this function completes (race condition), the canvas could be in an inconsistent state. The comment says "we ALWAYS overwrite the canvas" but the mount is deferred.

**Status:** ✅ Mitigated — `globalMountActiveTripView` now guards redundant mode flips and documents the mount contract; the `onChange` listener remains the single mount path.

### B6: Document Click Listener Leak in `atWireHeaderMore`
**File:** `ActiveTripView.mjs:1693-1699`
```js
document.addEventListener('click', function (ev) {
  if (!moreMenu.classList.contains('open')) return;
  ...
});
```
A new document-level click listener is added on every mode transition (every time the user navigates to Active Trip). The `data-wired-more` guard prevents double-wiring the button, but the document listener is added unconditionally each time. Over multiple trips, this accumulates listeners.

**Status:** ✅ Fixed — the handler is stored in `_atMoreDocHandler` and any previous listener is removed before a new one is attached.

### B7: Focus Grid Widgets Mounted Without Profile Filtering
**File:** `ActiveTripView.mjs:2721-2743`
`WidgetRegistry.mountSlots(canvas)` mounts ALL focus grid widgets, then `globalUpdateTripUI()` calls `globalArrangeOverviewSections()` which redistributes cards. But the initial mount renders ALL widgets into their template slots, which means:
- Widgets not in the current profile briefly appear before being hidden
- Unnecessary DOM manipulation + widget mount calls for widgets that will be hidden
- Potential flicker on initial load

### B8: `globalShowPanel` Queries `.inspector` Class
**File:** `ActiveTripView.mjs:3330`
```js
var inspector = document.querySelector('.inspector');
```
The inspector element might not have the `.inspector` class in all shell configurations. If the class changes or the inspector is mounted under a different selector, panel switching breaks silently.

**Status:** ✅ Fixed — selector now falls back across `.inspector`, `#at-inspector-panels`, and `[data-panel-name]`.

### B9: No `aria-live` for Briefing Card State Changes
**File:** `ActiveTripView.mjs:425-448`
When a briefing card expands/collapses, the `aria-expanded` attribute updates but there's no `aria-live` region to announce the change. Screen reader users won't know the card content expanded.

**Status:** ✅ Fixed — added `#at-briefing-live-region` with `aria-live="polite"` inside the briefing grid; `atToggleBriefingCard` updates it with "Expanded/Collapsed {cardId} card".

### B10: No Error Boundaries for Card Hydration
**File:** `ActiveTripView.mjs:1294-1304`
```js
function atHydrateBriefingCards(canvas) {
  atHydrateOverview(canvas, draft);
  atHydrateWeatherCard(canvas, draft);
  atHydrateLunarCard(canvas, draft);
  ...
}
```
If one card hydration throws (e.g., `atHydrateWeatherCard` fails on bad weather data), the subsequent cards don't hydrate. There's no try/catch wrapping individual card hydration calls.

**Status:** ✅ Fixed — each `atHydrate*Card` call is wrapped in its own try/catch inside `atHydrateBriefingCards`.

### B11: `atDerivePitches` Distance Calculation Uses Flat Earth Approximation
**File:** `ActiveTripView.mjs:1557-1559`
```js
var dLat = (p.lat - originLat) * 111.32;
var dLon = (p.lon - originLon) * (111.32 * Math.cos(originLat * Math.PI / 180));
var distKm = Math.sqrt(dLat * dLat + dLon * dLon);
```
This is a flat-earth approximation (equirectangular). For pitches within ~500km it's acceptable, but the error grows with distance. The mockup doesn't specify precision requirements, but this should be documented or replaced with Haversine.

**Status:** ✅ Fixed — replaced with `atHaversineKm()` helper using the Haversine formula.

### B12: `atHydrateOverview` Returns Early on Partial Drafts
**File:** `ActiveTripView.mjs:1176`
```js
if (!draft.origin && !draft.activity && !draft.crew) return;
```
If the draft has only `destination` (no origin/activity/crew), the overview hero stays empty. The guard is too strict — it should hydrate whatever fields are available.

**Status:** ✅ Fixed — removed the early return; `atHydrateOverview` now hydrates whatever fields are present in the draft.

### B13: Missing `globalUnmountActiveTripView`
There's no corresponding unmount function for ActiveTripView. When switching away from deployed mode, the canvas is cleared with `canvas.innerHTML = ''` (line 677) but:
- Widget unmount callbacks aren't called
- Briefing card timers/listeners aren't cleaned up
- Document click listeners persist
- Inspector panels aren't explicitly unmounted

### B14: Hardcoded Progress Bar Value
**File:** `ActiveTripView.mjs:2838`
```js
atSetBind(canvas, 'at-strip-progress', '65%');
```
The progress bar is hardcoded to 65%. It should be derived from trip state (e.g., elapsed time / total duration).

**Status:** ✅ Fixed — progress is now derived from `atDeriveTripState()`: `pre-deploy` = 25%, `active` = 65%, `complete` = 100%.

### B15: `globalOverviewFocusIDs` Returns Card IDs That May Not Exist
**File:** `ActiveTripView.mjs:3087-3094`
Returns IDs like `ov-weather-card`, `ov-gear-card` etc., but the actual DOM IDs in `AT_FOCUS_GRID_TEMPLATE` use `data-widget` attributes (e.g., `data-widget="Weather"`), not these card IDs. The focus grid contains WidgetRegistry-mounted widgets, not the overview cards. This function appears to target a different grid (`ov-focus-grid`) that doesn't exist in the current template.

### B16: `globalArrangeOverviewSections` References Missing DOM Elements
**File:** `ActiveTripView.mjs:3175-3216`
Queries `#ov-focus-grid` and `#ov-secondary-grid` which are not defined in `AT_CANVAS_TEMPLATE`. The function silently returns early (no-op) because the grids don't exist. This is dead code from a refactoring where the focus grid was replaced by WidgetRegistry slots.

**Status:** ✅ Fixed — removed `globalArrangeOverviewSections`, `globalOverviewFocusIDs`, `OV_SECONDARY_ORDER`, `atInitFocusCardCollapse`, and `globalReapplyCollapse` (R9).

### B17: `atInitFocusCardCollapse` Queries Non-Existent `.ov-card` Elements
**File:** `ActiveTripView.mjs:3109-3153`
Same issue as B16 — queries `.ov-card` which doesn't exist in the current template. The function is called from `globalUpdateTripUI` but does nothing.

**Status:** ✅ Fixed — removed as part of dead-code cleanup (R9).

---

## 3. UX Issues

### UX1: 2-Column Briefing Grid Overwhelming on First Load
The briefing grid shows 6 cards (2 columns × 3 rows) with 2 expanded by default. On a first deployment, the user sees:
- Weather card (full expanded detail)
- Lunar card (full expanded detail)
- 4 collapsed cards (still visible as preview rows)

This is ~1200px of content above the fold, pushing the focus grid and deploy button far down the page.

### UX2: No Visual Distinction Between Preview and Collapsed State
Collapsed cards show a `.at-card-preview` row, but the transition between preview and collapsed is subtle. The `▸` twist indicator rotates but the change in card height is the only visual cue. Users may not realize cards are collapsible.

### UX3: Deploy Button State Machine Complex but Undocumented
The deploy button has 5 visual states (pre-deploy/review/ready/locked/active/complete) driven by `weatherConfirmed` + `packedComplete` + `tripState`. The logic is in `atHydrateDeployBtn` (lines 1782-1844) but there's no inline documentation showing the state transition diagram. New developers must reverse-engineer the logic.

**Status:** ✅ Documented — added inline state machine comment to `atHydrateDeployBtn` documenting all pre-deploy sub-states.

### UX4: Stepper Click Actions Don't Match Current State
The stepper buttons have hardcoded actions (lines 1762-1768):
- `weather` → toggle Weather briefing card
- `gear` → open gear panel
- `start` → call `globalDeployMission()`
- `trail` → null (no action)
- `summary` → call `globalHandleDebriefStep()`

But `trail` has no action, and `start` always calls `globalDeployMission()` even if the user hasn't confirmed weather/packed gear. The stepper should reflect the current state machine.

**Status:** ✅ Fixed — `atWireStepper` now routes each step through the deploy state machine: `weather` toggles advisory, `start` branches on `weatherConfirmed`/`packedComplete`, `trail` opens the map panel.

### UX5: Focus Grid Empty State Not Handled
When all focus widgets are hidden (all plugins disabled + user overrides), the focus grid is empty but the "🎯 Focus" section header remains visible with count "0". There's no empty-state message.

### UX6: Inspector Panel Switching Lacks Visual Feedback
`globalShowPanel()` toggles `display:none` on panels but there's no transition animation. The panel content swaps instantly, which feels jarring. The mockup implies smoother transitions.

### UX7: Journal Input Always Enabled (No Draft Guard)
The journal sidebar input is always enabled even when there's no active trip draft. Users can add notes to a non-existent trip, creating orphaned journal entries.

**Status:** ✅ Fixed — `atWireJournalSidebar` now checks `atReadTripDraft()` and disables the input/button when no valid draft exists.

### UX8: No "End Trip" Confirmation Dialog
`globalFinishMission()` immediately transitions to `complete` state and shows a toast. There's no confirmation dialog asking "Are you sure you want to end this trip?" The mockup suggests a confirmation step.

**Status:** ✅ Fixed — `atWireDeployBtn` now calls `confirm()` before transitioning to `complete` state.

### UX9: Warning Teaser Visibility Logic Duplicated
The warning teaser visibility is computed in both `atHydrateOverview` (lines 1210-1230) and `globalUpdateTripUI` (lines 3286-3319). Both iterate advisories and set the same DOM properties. If one path updates and the other doesn't, the UI becomes inconsistent.

**Status:** ✅ Fixed — consolidated into `atUpdateWarningTeaser(canvas, draft)` called from both `atHydrateOverview` and `globalUpdateTripUI`.

### UX10: Card Expand/Collapse Doesn't Preserve Scroll Position
When a briefing card expands, it pushes content below it down. The page scrolls, potentially moving the user's focus away from the card they just interacted with.

**Status:** ✅ Fixed — `atToggleBriefingCard` now captures the card rect before toggling, computes the delta after layout shift, and restores scroll with `window.scrollTo`; also refocuses the card with `preventScroll`.

---

## 4. Info Density Problems

### D1: Header Row Crowded on Narrow Screens
The trip card header (`AT_HEADER_TEMPLATE`) contains: peak emoji, title, sub, weather block (icon + temp + description + 2 chips), state badge, more menu button. On screens <1024px, this row wraps or truncates. The weather block alone is ~200px wide.

### D2: Overview Hero + Stepper Takes ~250px
The `.ov-hero` section includes: icon + badge + score ring (62px), stepper (5 steps), warning teaser. This pushes the briefing grid below the fold on laptops.

### D3: 2-Column Briefing Grid Consumes ~60% of Canvas Height
With 6 briefing cards (2 expanded at ~400px each, 4 collapsed at ~80px each), the briefing grid is ~1200px tall. Combined with the header (~150px) and overview hero (~250px), the total above-the-fold content is ~1600px — well above most laptop viewport heights.

### D4: Focus Grid Widgets Have Heavy Chrome
Each focus widget (Insights, Score, Weather, etc.) has its own header, action buttons, and chrome. On a 1440px screen with the 56px rail + 420px inspector, the canvas is ~964px wide. With 2-column focus grid, each widget is ~470px wide — tight for complex widgets like Weather (4-day forecast tiles) or Score (dial + breakdown).

### D5: Inspector Panel Content Redundant with Focus Grid
The Weather inspector panel (`AT_INSPECTOR_TEMPLATE` → `WeatherFull`) shows similar data to the Weather focus card. The user sees the same temperature, wind, rain, UV in both places, creating visual redundancy.

### D6: No Progressive Disclosure for Advisory Severity
The advisory card shows 3 items always. When there are 0 high-severity advisories, the card still shows the same structure. The severity classification (`🚩|⚠️|❄️|🐻` regex) is binary (high/med) with no granularity.

---

## 5. Widget System Analysis

### 5.1 Focus Grid Widget Profiles
The focus grid uses `WidgetRegistry` with 3 profiles:
- `at-pre-deploy`: Insights, Score, Weather, Pitch
- `at-active`: Today, Timer, Map, Hydration, Pitch
- `at-complete`: Debrief, Insights, Score

Profile selection happens in `globalUpdateTripUI()` → `globalArrangeOverviewSections()` based on `tdTripConfirmState.tripState`.

### 5.2 Widget Mounting
Widgets are mounted via `WidgetRegistry.mountSlots(canvas)` which scans `[data-widget]` in the canvas. The focus grid template (`AT_FOCUS_GRID_TEMPLATE`) defines 11 widget slots:
- Visible: Insights, Score, Today, Timer, Weather, Gear, Pitch, Hydration
- Hidden by default: Map, Celestial, Debrief (inline `style="display:none"`)

### 5.3 Widget Lifecycle
1. `mountSlots(canvas)` scans `[data-widget]` and calls `mount(slotEl, props)`
2. Widgets set `slotEl.innerHTML` to their template
3. Profile-based visibility is NOT enforced at mount time — all widgets mount, then CSS/profiles hide non-matching ones
4. No `unmountSlots` call on mode transition (see B13)

### 5.4 Inspector Panel System
11 Full widgets mounted via individual `mount*Full()` calls:
- Journal, Weather, Insights, Today, Score, Celestial, Timer, Hydration, Gear, Map, Debrief, Pitch

Panel switching via `globalShowPanel(panelName)` which:
1. Queries `[data-panel-name]` in `.inspector`
2. Toggles `display:none` on each panel
3. Updates rail tab `aria-selected` + `tabindex`

---

## 6. Use Cases & Test Scenarios

### 6.1 First-Time Deploy (pre-deploy, no confirm)
**Flow:**
1. User clicks "DEPLOY MISSION" from Trip Designer
2. `globalDeployMission()` sets `tripState='active'` + persists
3. Shell mode flips to `'deployed'`
4. `globalActiveTripOnModeChange('deployed')` fires
5. Canvas renders with `AT_CANVAS_TEMPLATE`
6. Header shows trip title + route pills + weather block
7. Overview hero shows "Planning" badge + score ring
8. Stepper shows all steps as "Not started" / "Locked"
9. Deploy button shows "FINISH TRIP" (active state)
10. Focus grid: Today, Timer, Map, Hydration, Pitch
11. Briefing cards: Weather + Lunar expanded, others collapsed
12. Inspector opens with Journal panel active

**Test scenarios:**
- [ ] Canvas innerHTML contains AT_CANVAS_TEMPLATE content
- [ ] Header title shows "origin → destination" format
- [ ] Route pills populated from draft
- [ ] Overview badge shows "Active"
- [ ] Score ring shows computed weather score
- [ ] Stepper shows correct state labels
- [ ] Deploy button has 'active' class + "FINISH TRIP" label
- [ ] Focus grid contains 5 widgets (at-active profile)
- [ ] Briefing cards: Weather + Lunar expanded, others collapsed
- [ ] Inspector opens with Journal panel visible
- [ ] Journal input is enabled and functional

### 6.2 Pre-Deploy Flow (weather not confirmed)
**Flow:**
1. Trip created but weather not acknowledged
2. `tdTripConfirmState.weatherConfirmed = false`
3. Deploy button shows "REVIEW WARNINGS" (if warnings) or "CONTINUE"
4. Stepper shows Weather step as "Review"
5. Warning teaser visible if advisories exist

**Test scenarios:**
- [ ] Deploy button has 'pre-deploy' + 'review' classes
- [ ] Deploy button label shows "REVIEW X WARNINGS"
- [ ] Stepper Weather step shows "Review" + no 'done' class
- [ ] Warning teaser visible with correct advisory counts
- [ ] Clicking deploy button expands Advisory card + scrolls to it
- [ ] Clicking "Continue" (no warnings) calls `globalConfirmWeather()`

### 6.3 Active Trip (deployed, in progress)
**Flow:**
1. Trip is active, user is on trail
2. `tdTripConfirmState.tripState = 'active'`
3. Header shows elapsed time in Timer card
4. Overview shows "Active" badge + today's plan
5. Focus grid: Today, Timer, Map, Hydration, Pitch
6. Deploy button shows "FINISH TRIP"

**Test scenarios:**
- [ ] Timer card shows elapsed time since `mission_deployed_at`
- [ ] Today card shows Day 1 badge + segment info
- [ ] Focus grid matches at-active profile
- [ ] Deploy button label is "FINISH TRIP"
- [ ] Clicking "FINISH TRIP" calls `globalFinishMission()`
- [ ] Journal notes persist across re-renders
- [ ] Back-to-Dashboard button returns to dashboard

### 6.4 Trip Complete (post-debrief)
**Flow:**
1. User clicks "FINISH TRIP"
2. `globalFinishMission()` sets `tripState = 'complete'`
3. `globalUpdateTripUI()` re-hydrates
4. Debrief card becomes visible
5. Focus grid: Debrief, Insights, Score
6. Deploy button shows "VIEW SUMMARY"

**Test scenarios:**
- [ ] Debrief card visible with completion stats
- [ ] Focus grid matches at-complete profile
- [ ] Deploy button label is "VIEW SUMMARY"
- [ ] Clicking deploy button shows summary toast
- [ ] Timer card hidden (state === 'pre-deploy' check)

### 6.5 Briefing Card Expand/Collapse
**Test scenarios:**
- [ ] Clicking Weather card toggles expanded/collapsed
- [ ] Clicking Lunar card toggles expanded/collapsed
- [ ] Keyboard (Enter/Space) toggles card when focused
- [ ] Expanded state persists across page reload
- [ ] `aria-expanded` updates correctly
- [ ] Delegated handler doesn't fire on interactive elements inside cards
- [ ] Multiple rapid clicks don't cause state desync

### 6.6 Journal Notes
**Test scenarios:**
- [ ] Typing note + clicking Add saves to localStorage
- [ ] Enter key in input saves note
- [ ] Latest note appears in "Latest Note" card
- [ ] Notes survive page reload
- [ ] Notes limited to 50 entries (array slice)
- [ ] Empty input doesn't create empty note
- [ ] Note timestamp formatted correctly

### 6.7 Inspector Panel Switching
**Test scenarios:**
- [ ] Clicking rail tab switches inspector panel
- [ ] Active tab has `aria-selected="true"`
- [ ] Inactive tabs have `tabindex="-1"`
- [ ] Inspector scrolls to top on panel switch
- [ ] Default panel is 'journal' on mount
- [ ] Panel content hydrated from draft data

### 6.8 Weather Data Hydration
**Test scenarios:**
- [ ] Live weather data populates briefing card when available
- [ ] Fallback heuristic used when no weather service
- [ ] Sparkline renders with 4 data points
- [ ] Sparkline day labels are dynamic (not hardcoded Wed-Sat)
- [ ] Weather card summary reflects intensity-derived estimates
- [ ] Header weather block matches briefing card data

### 6.9 Lunar Phase Calculation
**Test scenarios:**
- [ ] Lunar phase computed from draft startDate
- [ ] Live `EnvironmentUtils.calculateMoonPhase` used when available
- [ ] Hand-rolled synodic fallback works when service unavailable
- [ ] Peak night calculated as midpoint of trip duration
- [ ] Illumination percentage formatted correctly

### 6.10 Advisory Derivation
**Test scenarios:**
- [ ] High intensity → high wind advisory
- [ ] Low intensity → mild conditions advisory
- [ ] Winter months → black-ice advisory
- [ ] Spring months → high creek crossing advisory
- [ ] Multi-day trips → cold snap advisory
- [ ] Team crew → bear canister advisory
- [ ] Minimum 3 advisories (padded with "Standard Conditions")
- [ ] `LogisticsEvaluator.prepare()` used when available

### 6.11 Trip State Transitions
**Test scenarios:**
- [ ] Pre-deploy → Active: deploy button transitions correctly
- [ ] Active → Complete: finish button shows debrief
- [ ] Complete → Active: re-deploy resets state
- [ ] State persisted to localStorage on each transition
- [ ] Stepper updates labels on state change
- [ ] Focus grid redistributes on state change
- [ ] Warning teaser updates on state change

### 6.12 Mode Transitions
**Test scenarios:**
- [ ] Deployed → Dashboard: canvas cleared, dashboard re-mounts
- [ ] Deployed → Designing: canvas cleared, designer mounts
- [ ] Deployed → Deployed (re-entry): canvas re-mounts cleanly
- [ ] Legacy `isMissionLocked` synced on mode flip
- [ ] `mission_deployed_at` written on deploy, removed on exit

---

## 7. Comparison with Mockup

### 7.1 Implemented
- Trip-card header with route pills + weather block ✓
- Overview hero with score ring + stepper ✓
- Warning teaser bar ✓
- Deploy button with state machine ✓
- 6 briefing cards (Weather, Lunar, Advisory, Sky, Trends, Pitches) ✓
- Focus grid with WidgetRegistry dispatch ✓
- Secondary grid (via `globalArrangeOverviewSections`) ✓
- Inspector panels (Journal, Weather, Insights, etc.) ✓
- Journal quick-add sidebar ✓
- Card expand/collapse with persistence ✓
- Delegated click handlers on briefing grid ✓
- Weather sparkline SVG ✓
- Sun arc SVG ✓
- Lunar phase calculation ✓
- Advisory derivation with severity classification ✓
- Climate trends bar chart ✓
- Campsite pitch recommendations ✓

### 7.2 Missing from Mockup
- **Overview metric cards** (Today's Plan, Gear Progress, Hydration, Route Map, Celestial): Templates exist in `AT_FOCUS_GRID_TEMPLATE` but the corresponding `ov-*` card IDs don't match the focus grid's `data-widget` slots. The mockup shows these as `.ov-card` elements in the focus grid, but the implementation uses WidgetRegistry-mounted widgets instead.
- **Gear Progress card with category breakdown**: The mockup shows per-category progress bars (Shelter, Sleep, Kitchen, Clothing). The implementation reads gear data but the UI rendering is incomplete.
- **Route Map card with SVG thumbnail**: The mockup shows a static SVG route map with pins. The implementation only binds data values, not the SVG itself.
- **Celestial tiles**: The mockup shows 3 interactive tiles (lunar/sun/stars). The implementation has `ov-celestial-card` in the focus grid but the card template isn't defined in `AT_FOCUS_GRID_TEMPLATE`.
- **Debrief card**: The mockup shows a comprehensive post-trip debrief with conditions comparison, stats, and actions. The implementation has `ov-debrief-card` but it's hidden by default (`style="display:none"`) and only shown when `tripState === 'complete'`.

### 7.3 Divergences
- Mockup shows focus cards as `.ov-card` elements with IDs like `ov-weather-card`, `ov-gear-card`, etc. Implementation uses `data-widget` attributes + WidgetRegistry.
- Mockup has a 5-step stepper with clickable steps. Implementation has the stepper but `trail` step has no action.
- Mockup shows the warning teaser below the stepper. Implementation nests it INSIDE the stepper div (B1).
- Mockup implies smoother panel transitions. Implementation uses instant `display:none` swaps.

---

## 8. Recommendations

### R1: Fix Malformed HTML in Overview Template
Move `.ov-hero-warn` outside the `.ov-stepper` div in `AT_OVERVIEW_TEMPLATE` (lines 314-358).

### R2: Remove Duplicate `globalShowToast` Export
Remove line 3448 — the function is already on `window` from GlobalCore.html.

### R3: Make Sparkline Day Names Dynamic
Replace hardcoded `['Wed', 'Thu', 'Fri', 'Sat']` with dates derived from `draft.startDate` + day offset.

### R4: Add Draft Validation
`atReadTripDraft()` should validate that the draft has at least `origin` or `activity` before returning it.

### R5: Fix Document Listener Leak
In `atWireHeaderMore`, add the document click listener once per page load (guard with `data-doc-wired-more`) or clean it up in an unmount function.

### R6: Implement `globalUnmountActiveTripView`
Add an unmount function that:
- Calls `WidgetRegistry.unmountSlots(canvas)`
- Removes document click listeners
- Clears briefing card timers
- Closes inspector

### R7: Enforce Profile Filtering at Mount Time
Instead of mounting all widgets then hiding non-profile ones, use `WidgetRegistry.mountProfile()` to mount only profile-relevant widgets.

### R8: Add Error Boundaries for Card Hydration
Wrap each `atHydrate*Card()` call in try/catch so one failing card doesn't block others.

**Status:** ✅ Completed — each card hydration is now wrapped individually.

### R9: Remove Dead Code
Delete `globalOverviewFocusIDs()` and `globalArrangeOverviewSections()` (B16) and `atInitFocusCardCollapse()` (B17) — they reference DOM elements that don't exist in the current template.

**Status:** ✅ Completed — removed `globalOverviewFocusIDs`, `globalArrangeOverviewSections`, `atInitFocusCardCollapse`, `globalReapplyCollapse`, and `OV_SECONDARY_ORDER`.

### R10: Fix Hardcoded Progress Bar
Derive progress from `draft.durationDays` + elapsed time instead of hardcoding `'65%'`.

**Status:** ✅ Completed — progress is derived from `atDeriveTripState()`.

### R11: Add Confirmation Dialog for "Finish Trip"
Before transitioning to `complete` state, show a confirmation dialog: "Mark this trip as complete? You can review your trip log afterward."

### R12: Add `aria-live` for Briefing Card State Changes
Wrap the briefing grid in an `aria-live="polite"` region so screen readers announce card expansions.

**Status:** ✅ Completed — added `#at-briefing-live-region` with `aria-live="polite"` and updated `atToggleBriefingCard` to announce changes.

### R13: Consolidate Warning Teaser Logic
Create a single `atUpdateWarningTeaser(canvas)` function called from both `atHydrateOverview` and `globalUpdateTripUI`.

### R14: Add Scroll Restoration on Re-mount
Capture `window.scrollY` before clearing canvas and restore after mount.

### R15: Guard Journal Input with Draft Check
Disable the journal input when `atReadTripDraft()` returns null (no active trip).

---

## 9. Key Files

| File | Lines | Role |
|---|---|---|
| `src/views/ActiveTripView.mjs` | 3451 | Main orchestrator: mount, briefing cards, focus grid, state machine |
| `src/views/ActiveTripView.html` | 4281 | Scoped CSS + inspector panel styles |
| `src/views/widgets/WidgetRegistry.mjs` | 635 | Widget slot dispatcher + profile system |
| `src/views/widgets/WidgetCatalogue.mjs` | 440 | Widget metadata registration |
| `proposal/active_trip_workspace_mockup.html` | 7179 | Visual reference design |
