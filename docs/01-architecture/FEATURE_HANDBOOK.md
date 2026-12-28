# Trip Dialed — Feature Handbook and Gap Audit

**Status:** source-based product documentation; implementation update current through the latest reliability, offline, mobile, consistency, and weather-status PRs
**Scope:** shipped behavior, cross-surface contracts, offline/mobile readiness, and suggested follow-up work  
**Source of truth:** `fixtures/plugin-surfaces.json5`, `src/`, `js/`, `docs/`, and the registered shell panels/widgets

> This document describes what the repository currently implements. Items under **Gaps and suggestions** are recommendations, not promises that the behavior already exists.

## Implementation update — reliability and consistency PRs

The following handbook recommendations have now been implemented:

- **Map lifecycle feedback:** `mapLeaflet.bootInlineMap()` reports waiting, loading, ready, and error states, retries transient missing-container conditions, and keeps caller-provided map containers authoritative.
- **Map transition safety:** `MapPanel` and `SavedRoutesPanel` pass their mounted containers explicitly, reset boot guards across panel transitions, rescue the shared modal before rerender/unmount, and invalidate map size as containers resize.
- **Map mobile layout:** the full MapPanel becomes a stacked map-plus-bottom-sheet layout below 560px; key map controls use 44px minimum touch height and header controls wrap safely.
- **Shared connection status:** MapPanel consumes `ConnectionMonitor` for offline and degraded-connection messaging without blocking map use.
- **Shared sync visibility:** the shell footer network popover displays pending offline mutations and updates live through `OfflineQueueService.onChange()`.
- **Plugin offline capability labels:** Preferences extension cards now expose `Offline ready`, `Cached read-only`, or `Needs connection` labels based on the owned surface and current local-first support.
- **Offline map preparation feedback:** Saved Routes map downloads now show an active progress affordance, report estimated coverage percentage, identify bounded/partial completion, and recover visibly to Retry on unavailable, empty, or failed cache warming.

These changes were validated with focused map, Saved Routes, MapPanel, shell, Preferences, weather, lint, UI-kit, plugin-mapping, and production-build checks. Visual device testing remains necessary for mobile breakpoints because no browser automation environment is available in this checkout.

---

## 1. Product at a glance

Trip Dialed is an expedition planning and field-use workspace. The main loop is:

1. **Dashboard** — see readiness, weather, gear, history, tips, inspiration, and other widgets.
2. **Plan a trip** — open Trip Designer, choose route/location, activity, crew, timing, and optional details.
3. **Review and deploy** — inspect weather, route, gear, risks, and readiness; create the active trip.
4. **Active Trip** — use the deployed trip canvas for navigation context, checkpoints, weather, gear, journal, timer, and field advice.
5. **Debrief and history** — complete the trip, review notes/statistics, and use the result to improve future plans.

The shell supports three primary modes:

| Mode | Purpose | Main surfaces |
|---|---|---|
| `dashboard` | Home and planning hub | Dashboard widgets, sidebar, Preferences |
| `designing` | Build or edit a trip | Trip Designer, route/map tools, planning panels |
| `deployed` | Use a prepared trip | Active Trip canvas, field widgets, deployed panels |

The right inspector is the main panel navigation surface. Panels follow the contract `{ mount, refresh, unmount }`; nested sub-panels stack over the current panel so users can configure something without losing context.

### Consistency rules

- Plugin ownership is cataloged in `fixtures/plugin-surfaces.json5`.
- Shared panels should use the shell inspector rather than creating independent drawers.
- User-facing strings need English and Spanish entries.
- Interactive controls should use native buttons/inputs, visible focus, ARIA state, and 44×44px touch targets.
- Generated files under `public/` are outputs; source changes belong in `src/`, `js/`, fixtures, or docs.
- Persisted data must use the existing storage adapters and keep migration/backward compatibility.

---

## 2. Main application surfaces

### 2.1 Dashboard

The Dashboard is the default overview and prioritizes a configurable widget grid. Widget placement/visibility is persisted through the canonical widget persistence contract. Widgets can provide compact summaries and open full panels or focused sub-panels.

Typical dashboard content includes:

- Trip readiness and score summaries.
- Weather/forecast and hydration.
- Gear checklist, gear closet, and optimizer entry points.
- Trip Dialer readiness guidance.
- Inspiration/discovery.
- Tips, history, stats, achievements, lunar/sky information, and sponsor content when enabled.

The dashboard also provides navigation into Trip Designer, Active Trip, Preferences, and plugin-specific panels.

**A card states an empty fact ONCE, in the body, with the action.** The Water Radar card (`NearbyTrailsWidget`, dashboard `#slot-water-radar`, Active Trip Water Radar) used to say "we have no waypoints" four times on one screen — the header chip `NO SOURCES TAGGED`, the (collapsed-only) mini capsule, a `Next Reliable Fill —` hero whose label, value and badge all claim a source that isn't there, and the list's own `No water waypoints on this route yet.` line under a hero line already saying it (user report: "we repeat that we don't have waypoints many times. remove duplicated info"). Now: the header renders no badge at all when there is nothing to state (its `NEXT/FIRST: n km` badge is a claim about a real source), the hero block is not rendered, the sources list is not rendered, and the card's ONE empty statement — `No points of interest on this route yet.` / the pre-trip `…tagged yet. Before you leave, tag water, shelter and camp on the route map.` (the list is every POI category, and the live copy carries no instruction: the route map is read-only from an active trip) — takes the hero's place in a `role="status"` box, so the empty state also carries what to do about it. The mini capsule keeps its own wording because the collapsed card hides the body: the two are never visible at once, which is the rule any new card should follow — one statement per VISIBLE state, not one per element. Pinned by `NearbyTrailsWidget.tests.js` (77/3, three pre-existing trip-scoped-intake failures; one stale copy pin fixed here) and read off the served app by `.freebuff/water-radar-empty-copy.cjs` (9/9 expanded + collapsed; 3/9 at HEAD).

**Suggestions**

- Add a first-run “recommended layout” that explains why each widget is present.
- Give every widget a consistent loading, empty, offline, and error state.
- Add a dashboard-wide “offline readiness” summary showing what is cached and what is stale. The shared footer now provides pending-sync visibility; a richer per-feature readiness view remains open.
- Verify that widget actions preserve focus and return users to the originating widget after closing a panel.

### 2.2 Preferences

Preferences is the configuration hub for:

- Basic preferences, units, language, font size, and color tint.
- Extensions/plugin enablement and tier status.
- API-key configuration through masked provider status and the API Keys panel.
- Notifications and notification types.
- Sound effects (on by default): one master toggle for every app sound — the
  notification chime, the trip's own start sound and its finish fanfare, the
  packing tick and the save/attention tones. The switch writes through `NotificationCenter`, which
  owns the app's single `AudioContext` and the `td_sound_enabled` key; the
  celebration confetti honors `prefers-reduced-motion` independently of it.
- Sidebar visibility, labels, and auto-hide behavior.
- Dedicated configuration cards for Inspiration, Activities, Network, and other extension-owned panels.

Extension tiles describe the plugin, tier, dependencies, owned surfaces, key status, and configuration path. The right inspector is used for deeper configuration.

**Suggestions**

- Add a single “Configuration health” view listing missing keys, disabled dependencies, stale cached data, and offline limitations.
- Make every extension tile show a compact “works offline?” capability badge.
- Add a reset-to-default action per extension, with an explicit preview of affected local settings.
- Ensure the Preferences hub remains usable at 320px and with long Spanish translations.

### 2.3 Trip Designer

Trip Designer is the planning workflow. It uses a progressive roadmap with sections for:

1. **Where** — origin, destination, stops, saved-route loading, route clearing, and map-related context.
2. **What** — activity and intensity, including the shared custom activity picker.
3. **Who** — crew and companions.
4. **When** — start date/time and duration, including recommended choices and the Start/End range picker.
5. **Details** — trip name, distance, notes, and optional description.

The designer includes an inspector-side trip summary, map preview, conditions/weather context, daylight information, route details, suggestions, and a sticky create/update action. It supports fresh trips, drafts/inspiration prefill, saved-route use, active-trip editing, reset, and a create/deploy handoff.

**A trip always owns a route.** Loading a route from the library ASSOCIATES it with the trip (`routeId` — the association *is* the route; no copy is written). Everything else gets a trip-owned record built from the manual chain (start → stops → destination, plus the activity type and its routing profile), so a purely manual trip — even one whose only point is the start — is not a special case downstream: the Active Trip hero, the MAP button, the Trip Route widget and the exporters all read one artefact instead of re-deriving an itinerary. The record is deliberately trip-LOCAL (no library id), so re-editing a trip UPDATES that record rather than creating another route; copying it into Saved Routes stays the explicit Save action.

The record is built from live designer state through `RouteUiHelpers.buildTripRoute`, and `RouteUiHelpers.resolveActiveRoute` resolves it as the trip's route (`source: 'inline'`) — the same resolution rule every route surface already used for loaded and calculated routes. Reopening a trip in the designer restores the record, and the draft persists the intermediate stops' **coordinates**, not only their labels, so an edit round-trip keeps the full chain instead of degrading to a straight start → end line.

**A library route survives the deploy → re-edit round-trip.** `routeId` IS the association (the trip writes no inline record for a loaded route), so reopening a deployed trip in the designer resolves that id through the ONE by-id owner (`RouteUiHelpers.findSavedRoute`, the Saved Routes list with its storage fallback) and re-applies it with the SAME `tdApplyRoute` the picker runs — the chip, the chain filled from the waypoints, the origin/destination coordinates and the map card's saved-route mode all come back. Without it the reopened designer only had the chain to draw and the Where section read as a hand-built route (deleted-out-of-the-library id → the manual chain stays, which is the honest reading of a trip whose route no longer exists).

**The hero distance chip rounds UP, on both heroes.** `atHeroDistanceLabel(km)` (`src/views/ActiveTripView.mjs`, exposed as `window.atHeroDistanceLabel`) is the only label for the `.ha-stat[data-stat="distance"]` badge — the Active Trip hero and the dashboard hero's mirror of the same chip both read it, so the two can never state the trip differently. It prints whole kilometres rounded UP (`209.32070000000002` → `210 km`, user decision: a trip distance must never read as less than it is), keeps one decimal below a kilometre so a real 0.4 km walk is not hidden as `0 km`, and answers `''` for an absent/invalid value so the chip hides as before. The unit and digit grouping come from `Units.formatDistance`, so the metric/imperial preference applies here like every other readout instead of a hard-coded `km`. Both writers used to print the STORED number raw (`String(draft.distance) + ' km'` — the reported `209.32070000000002 km`); a second local rounding is the bug this retires, and `ActiveTripView.tests.js` pins the ladder plus the fact that neither writer formats privately.

**One distance formatter for every readout — and now one READING too.** The Details pill, the section peek and the summary row print `tdFormatRouteDist` (→ `Units.formatDistance`, one decimal below 100 km), not the stored number: a calculated route stores full precision (`7.7242`), and printing it raw made the pill disagree with the Saved Routes list (`7,7 km`) and the map card. The two surfaces that STATE the trip's distance — the summary's Distance row and the Details pill — also share `tdTripDistanceLabel(state)` (`js/views/trip-designer/form.mjs`), which is the ONE answer to "what distance does this trip have?": the trip's own `state.distance` first (written by the Details picker, the suggested presets and an applied route), else the manual chain measured through `RouteUiHelpers.orderedTripPoints` (the same chain resolver the map card and the offline area use). They used to answer it separately — the summary re-parsed `originLat/destinationLat` → `originObj/destinationObj` → raw coordinate strings → `destinations` itself — so a chain that only the canonical resolver could see read "Optional" on the row while the pill showed kilometres. `''` means "no distance", and each caller owns its empty copy ("Optional" vs "No distance set"). Same rule for the trip-shape label — `tdDurationLabel(days, durationSource)` carries the shape, so an overnight plan never reads as "⚡ Quick Trip · 14h".

**One trip-length vocabulary: hours below a day, whole days above it.** `TripSummaryChips.formatDuration(days)` is the ONE formatter for "how long is this trip" — the trip-summary chip row, the designer's summary Duration row, the ✨ trip-preview sentence and the deploy toast all read it (the designer reaches it through `tdFormatDuration`, `js/views/trip-designer/form.mjs`, which is why that include is ordered before its consumers; `tdFormatDurationHours` is the same function under its older name). It replaced the stored day FRACTION being printed as copy: an overnight plan whose sunrise landed 25h out read `1.06d`, the preview sentence read "for 1.06 days", the toast read "0.1d" and a picker-confirmed 54h trip read `2.24d` (user request: "do not say 1.06d … we need a better format"). Under a day the answer is whole HOURS (`Math.round(days * 24) + 'h'`), a day or more is whole DAYS with singular/plural (`1 day` / `2 days`) — and that `Math.round` is deliberately the same day count the trip's END derives from (`tdTripEndDate`), so no surface can state a length and an ending that disagree about how many days the trip has. A non-positive or absent length returns `''` rather than `0h`. Where a surface ALSO states the type label, the tail is dropped when the label already counts the trip (`tdDurationTypeInfo(...).statesLength` — `Day Trip`, `2-Day Trip`), because there the length would be said twice; the labels that carry no length (⚡ Quick Trip, 🌙 Overnight, Multi-Day Trek, Extended Trek) keep it, since it is the only number on the row. Pinned in `TripSummaryChips.tests.js` / `TripDesignerView.tests.js` and verified in the served app by `.freebuff/trip-length.cjs`.

**Every section has ONE filled rule — not three.** The section badges, the Trip Summary rows and the required-field counter all answer "is this field answered?" through `tdFieldFilled` (`js/views/trip-designer/required.mjs`). It carries the three rules that were once split across files: a nameless custom activity is not an answer (the Active Trip briefing renders a generic "Custom activity" label instead of the user's own name — graceful but lossy), a start date in the past is not one either (the Create CTA stays disabled until the user picks a future start), and `durationDays` keeps its numeric floor (`DURATION_MIN`, one hour — `1/24` — matching the 📐 Start & End picker's 60-minute minimum span; it was `0.1` day, which silently widened any confirmed short range to 2.4 h). A surface that reads a different definition of "filled" is how a section badge claimed `✓ Set` while the counter below it still read `4/5 required`: the row's class came from the value itself, the counter came from the canonical rule, and the two disagreed. The summary rows' `val` (the text the user reads) and the `complete` class now read the same predicate: an unnamed custom activity shows `Pending`, not the generic label, and the counter reflects it.

**The ✏️ Custom chip opens a drawer, not a state.** Clicking the custom activity chip when no definition exists opens the pack drawer; it does NOT select the activity yet (and cancelling the drawer is a true cancel — nothing selected, nothing pending, the What badge stays incomplete). This is how a cancelled drawer left a phantom `activity: 'custom'` with no name — a value the deploy gate rejects while the chip (and, before, the badge) claimed the section was set. The save handler (`tdApplyCustomActivity`) is the ONE place that writes the custom activity into state. A SAVED definition selects immediately on chip-click (the drawer opens on it for editing).

**Reset sweeps every stop slot, not the first five.** `tdClearForm` (`js/views/trip-designer/form.mjs`) wipes every `destination-<n>``Name/Lat/Lon` key that exists, rather than iterating a hand-written range — the trip's stop ceiling is 15, and the old loop left slots 6+ of the previous trip's data for the next stop that landed there.

**The trip's NAME travels with its provenance.** `tdRestoreTripName` (`js/views/trip-designer/draft.mjs`) restores a trip name and its `tripNameAuto` flag together. The flag is not decoration: it says whether the name is a placeholder the autofill derived ("Outing in Toledo") or a name the user — or a loaded route — owns. A restore that wrote `st.tripName` without the flag left whatever the mount's own autofill pass set (`true`), so the restored name was then read as a placeholder, and `tdApplyRoute` (a loaded route is applied AFTER the name on the edit path) saw "this trip has no name" and took the route's name instead. Both halves travel together at every restore site, like the duration's shape does (`tdRestoreDuration`).

**Both heroes carry the SAME merged pills.** `date + duration` (`data-chip-pair="when"`) and `activity · intensity · distance` (`data-chip-pair="activity-dist"`) each render as ONE pill on the Active Trip hero AND the Dashboard hero — the dashboard markup is the reference. `atSyncChipPairs` (`src/views/ActiveTripView.mjs`, shared by both rows) derives each pair's visibility from its children and renders the pair as one plain tone (the per-pair colour tint was removed — it signalled nothing a reader could act on); it runs LAST in the AT hydration, after `TripSummaryChips.syncChips` and the ha-stat hydration, so a pair's state reflects its children's final `hidden`. The Active Trip hero's markup had lost the `activity-dist` wrapper while its own comment promised it, so one deployed trip read as a single pill on the dashboard and three flat chips on the Active Trip; the two rows now render the same shape (`.freebuff/hero-chip-pair.cjs` reads both rows out of the served app, and ActiveTripView.tests.js pins them together).

**The journey band (Plan → Brief → Depart) is ONE component on BOTH surfaces.** `src/components/PrepSteps.mjs` (classic include beside TripSummaryChips/HeroRing, ONE global `window.TripPrepSteps`) is the only owner of the strip: a surface states the stage it is AT — the Trip Designer is `brief`, the Active Trip is `depart` — and the done/current split is DERIVED from that index, so the band cannot ship classes that disagree with its own stage. It rides each surface's canvas head row beside the surface title (`Trip Designer · Plan → Brief → Depart`, `Current Trip · Plan ✓ → Brief ✓ → Depart`) and is OUTSIDE the designer's collapsible preview panel: as the panel's first child it was hidden by collapsing the panel (the trip's stages vanished with it) and it shared the panel's top-right corner with its collapse toggle (measured 12×28px overlap). The Active Trip — the surface where step 3 actually happens — had no band at all. Each head's lead/title group is the flexible slot and WRAPS, and below 640px takes a full row, so a narrow canvas drops the band under the title instead of overrunning the row (measured at 375px before the fallback: the band spilled 41px past the head's right edge). Accessibility contract: `role="list"` with a translated name and one `listitem` per stage, `aria-current="step"` on the current stage (the CSS keys the accent tint off that SAME attribute, so paint cannot drift from meaning), and a completed stage wears a visible ✓ plus an `.sr-only` word — "done" is never colour-only. Nothing in the band is focusable; the surface's own CTAs navigate. The designer resolves it lazily at mount (`tdResolvePrepSteps` — its import graph is hoisted above the include block), the Active Trip reads it at module-eval. Pinned by `PrepSteps.tests.js` and the designer suite; verified in the served app by `.freebuff/prep-steps-verify.cjs`.

**✨ Triggers lives in the Trip Summary card.** The control (and its popover) answers "what is driving this trip" while those inputs are still being edited: activity + intensity, the trip SHAPE (overnight → Pitch Guide), gear pack + journal on/off, the measured weather tags, warning severity and the route state. `js/views/trip-designer/triggers.mjs` owns the ONE builder (`tdBuildTripTriggers`, pure over `(state, risks)` — the warning row reads the caller's `tdEnvDeriveRisks` list) and the ONE wiring (`tdWireTriggers`, filled on OPEN from the live state, released by `tdUnwireTriggers` on unmount). The summary head's own toggle ignores clicks on it, so the pop never collapses the card it belongs to. It was previously carried TWICE by the Active Trip (Briefing head + an injected widget-head copy); that deployed surface is retired — do not re-add a triggers control there.

**🌙 Overnight is a SHAPE, and it sits before ⛺ 2-Day.** Both the WHEN section's quick chip row (`.td-when-segments`) and the range picker's duration row (`trng-presets-duration`) carry it one slot before the 2-day option, because it is the option *between* a single day and a two-day trip: one night out, back as soon as the next day's sun is up. Pressing it stores the span to that sunrise as the ordinary `durationDays` (so the countdown, envelope and gear advice keep working off one number) and flags the SHAPE in `state.durationSource = 'overnight'`; `tdOvernightEndDate`/`tdOvernightDays` own the anchor and read the sun time from the canonical calculator (`tdComputeSunTimes` → `TripTimeAdvisor.sunTimesFor`), never an inline sunrise estimate. Nothing downstream may re-derive "back at sunrise" from the rounded length.

**The recommended start/return pills name the DAY.** `tdEnvRelativeDayLabel(iso)` returns `''` for today (a bare clock time is unambiguous), `tomorrow` for the next day and otherwise the short calendar date — never a countdown, because "in 2 days 15:38" read as a duration instead of naming the day a multi-day trip's return belongs to. The value is `"<day> HH:MM"` and the apply handler pulls the clock time back out **by shape** (`/(\d{1,2}:\d{2})/`), so the two are a contract: change the order and the applied ISO silently inherits the day word.

**The Conditions card's day strip leads with an ALL chip, and the scope is one resolver.** A multi-day trip's `#td-env-day-strip` opens with the ALL pill; it is the WINDOW scope ("Variable conditions across the window" + every trip day's hazards, each tagged with its calendar day), and the day chips narrow from it to ONE day (that day's own high/low, wind, rain, humidity and its own condition caption/icon). `tdEnvPreviewDayIndex(state)` (`environment.mjs`) is the ONE answer to "which day is on screen" — a 0-based trip-day index, or `-1` for the window — and the chip highlight, `tdEnvPreviewDate`, the banner/values and `tdEnvWeatherRisks` all read it, so the highlighted chip and the numbers under it cannot disagree. Its counterpart `tdEnvDayAggregate(state, wxRaw, wxAll, dayIndex)` returns the SAME shape as `tdEnvWindowAggregate` (`days` is the scope's own day count: `1` = one day), which is what lets the card switch scope without switching code; it reads the day's slots AND its hourly list, and returns `null` when the payload cannot describe that day so the card stays un-narrowed rather than borrowing a window range. Selecting the trip's FIRST day is a real selection — the ALL chip is what means "no narrowing", so a day-1 tap must not clear the stored day (that made ALL and day 1 the same state). A stored day outside the trip window is dropped. Pinned by `TripDesignerView.tests.js` and verified in the served app by `.freebuff/env-day-scope.cjs`.

**The Conditions card's location bar states each thing ONCE, on ONE line** — the place, and nothing about the cache. `#td-env-loc-row` is a merged bar with a single status row and the guidance strip beneath it, and that row holds the place text, the location chips and the ↻ control side by side (user request: "consolidate and remove duplicated text and save some height" — the chips used to sit on their own row under a line whose only content was their caption). With a SINGLE location the line names the place, because then it is the only place statement on the card; with a location CHOICE the line carries NOTHING, because the pressed chip states the place one element away and repeating it (as a second name, or as the `Forecast location` caption that replaced it) was pure duplication — the words survive only as the chip group's accessible name (`designer.env.loc.aria`, carried as `data-i18n-aria-label`). `tdEnvLocHasChoice(state)` (`js/views/trip-designer/environment.mjs`) is the ONE answer to "is there a choice?", asked by both halves: the chip row hides without one (re-healing a stale selection key to the first option exactly as the selector heals it in state), and the status line decides from it whether a place is even needed. The status copy (`No forecast yet`) outranks the place in every mode and rides it only when no chip states it. The strip's own copy names no place either — the chip beside it does — and its title + desc share one line while they fit. Nothing here reports freshness at all — no cache copy, no cache-state tint, no age — the "will I have this with no signal, and is it current?" question belongs to the **Offline & freshness** card, which MEASURES it (the AppCache entry's real age, the service worker's tile coverage) and sits LAST in the side column as the trip's closing verdict. The card's own header keeps the one Stale badge for a genuinely old payload. Each chip carries ONE name: the origin chip shows a stroke home icon and reads `My Location` when its label is the generic home sentinel (the role word beside a label that already says it) and only spells out `Home — Madrid` when the place has a name of its own, and no chip stores its label a second time as an `aria-label` (a button with visible text is named by that text).

**The ↻ control is offered exactly when it can act, and every click reports an outcome.** User report: "I click on refresh and nothing happens." Two halves had drifted: `tdEnvRenderFreshness` hid the button from `tdWeatherLive()` alone while `tdRefreshForecastForLocation` also required `state.forecastSource === 'live'` and a usable place/RPC bridge, so a deck with a key in one store and a non-live source in the other showed a ↻ whose every click returned early — no fetch, no repaint, nothing. Both halves now ask `tdForecastRefreshAvailable(state)` (`js/views/trip-designer/weather.mjs`: live source + live weather + a resolvable place + the RPC bridge), the RENDER pass owns the visibility (so a source/key/place change lands on the next paint — Reset flips the source to `''` and the button goes with it) and the wire pass only listens; the header Stale chip asks the same predicate and disables itself rather than hiding, because it is status copy rather than an affordance. The other half is the outcome: `tdFetchRealForecast` records `window.__tdForecastError` (`{ reason, selKey, locKey, at }`) on every failing settle path and clears it when a fetch starts or an answer lands, and `tdRefreshEnvironmentPreview` paints a `td-env-empty--error` strip ("Refresh failed" / "Check your connection, then tap Refresh to try again.") — shown even while a payload for that place is on screen, because then the honest report is that the REFRESH failed and the last known forecast still renders. It is scoped to the SELECTED location, so switching places drops a failure the user did not ask this place to have. A failing fetch used to repaint the guidance sentence that was already there, which is why a failed attempt and a dead button looked identical.

**A weather fetch never edits the trip's WHERE chain.** `tdResolveForecastPayloadArgs` writes its geocoded coordinates back into the START POINT's `originLat/Lon` (so this fetch and every later cache key describe the same place) **only when the start point is the selected forecast location**; with a destination or waypoint selected it writes nothing. Measured in the served app before the guard: one ↻ on a name-only DESTINATION parked that place's coords on `originLat/Lon` and moved the user's start point (38.98,-3.93 became 39.16,-4.68). Placing a named WHERE point is `tdPlaceNamedTripPoints`' job — with its own attempt ledger and its own no-invalidation rule — not the weather fetch's.

**The Offline & freshness card collapses, and remembers.** Its `.td-insp-head` IS the disclosure — `role="button"`, `tabindex="0"`, `aria-expanded`, `aria-controls="td-off-body"`, the shared `.td-sec-chevron`, and the body hidden under `.collapsed` — the same pattern the Conditions / sun / Quick-Risks cards use, so there is one disclosure vocabulary in this view and no native `<details>`. The VERDICT badge stays in the header on purpose: a collapsed card must still answer "can I leave the signal behind?", and only the rows + the Re-check foot hide. `js/views/trip-designer/offline.mjs` owns all of it — `tdSetOfflineCard` (one writer of the class + `aria-expanded`, plus the persisted key), `tdToggleOfflineCard` (flips from what the header SAYS, never from a second mirror) and `tdRestoreOfflineCardState` (reads `td_offline_collapsed` and never writes it) — mirroring the presets banner's owner, including its `'true'`/`''` encoding. `tdRestoreOfflineCardState` runs at mount (`mount.mjs`, next to `tdRestorePresetsBannerState`) because the canvas is rebuilt on a step switch while the key is not, and it applies BOTH directions so a reused card cannot keep a class the persisted state no longer asks for. The header owes the 44px touch floor under `@media (max-width: 720px), (pointer: coarse)` — it IS the control — while desktop keeps the dense card-head row. The card also condenses ITSELF when the verdict becomes "Ready offline": `_paintVerdict` compares the freshly computed level with the level it painted last (`card._tdOffLastVerdictLevel`) and, on a ready transition, collapses through `tdSetOfflineCard` — the one owner, so the persisted key moves with it. This is a transition, not a standing rule: a user who expands the ready card keeps it open through later repaints, and the next return to ready condenses it again. The stale downgrade (ready → Needs re-cache) is applied first, so a cache that no longer covers the trip never auto-collapses. Pinned by `TripDesignerView.tests.js` (markup hooks, the one-writer contract, the key's encoding, and click/Enter/Space + remount behaviour) and verified in the real app by `.freebuff/td-offline-toggle.cjs`.

**The Offline card sizes a route-only trip from the route it already draws.** `tdTripCacheBbox` (`js/views/trip-designer/map.mjs`) and `_tripLocations` (`offline.mjs`) read the trip's named coordinate fields first; when a trip was built by APPLYING A ROUTE it can name both ends and hold no `originLat`/`destinationLat` of its own — the points live on the route. Both now fall back to `RouteUiHelpers.resolveActiveRoute(state, { coordsOnly: true })`, the same chain resolver the map preview plots, so the map row and the forecast targets describe the route instead of answering "No location" / "Add a location to size the area" / "Not saved yet". The fallback runs only when the named fields produced nothing, so a normal trip's bbox and target count cannot change; the coordinate dedupe already folds a round trip's repeated origin into one place. Pinned by `offline.tests.mjs` (a route-only state becomes forecast targets, the loop dedupes, the offline signature follows).

**Suggestions**

- Add a persistent progress checklist that distinguishes required, optional, and unavailable-offline fields.
- Make route geometry and named waypoints visibly distinct from straight-line fallback connections.
- Add an explicit “offline plan” mode that allows cached maps and local trip creation without failed network spinners.
- Test every section with keyboard-only navigation and screen readers; progressive disclosure must not hide the next required action.

### 2.4 Active Trip

Active Trip is the deployed field workspace. It provides a trip canvas with context-aware cards/widgets for:

- Route/map and waypoint check-in.
- Weather, forecast timeline, alpine conditions, water radar, and hydration.
- Gear checklist, gear pack, pack weight, and gear optimizer context.
- Trip Insights & Warnings, Trip Score, Trail Tips, and Advice.
- Timer, Today, Elevation Profile, journal, debrief, and trends.
- Trip Route (mini map of the trip's loaded route / start → destination → waypoints, with jump-to-waypoint pills + distance/ascent/duration stats).
- Celestial/sky and Pitch Guide features where enabled.

Active Trip is designed to keep mission-critical information visible while allowing optional cards to be configured through the plugin/widget system.

**The Live Conditions card owns its day pills.** The `All / D1 · … / D2 · …` row renders INSIDE `[data-atf-card="conditions"]` (user request — as a sibling above it, it read like a tab-level filter), and it narrows that card: the range cells (Hi/Lo) come from the selected day, and Wind/Rain become that day's own maxima (`_atfDayWindRain` — start/peak/cold + hourly slots) instead of the live reading. Only the un-narrowed live card reads "now"; selecting the trip's FIRST in-window day (D1 — the day the trip is running on), or All, keeps the now hero plus the sun/hourly/hazard enrichment, while D2+ drops "now" entirely. A day's range is widened — never invented — by its own representative slots: the provider's 3-hour list starts at "now", so a late-evening read of today can collapse `actualHigh`/`actualLow` onto one number (the reported "Hi 16 / Lo 16" beside a 16° now), and `_atfDayRangeHigh`/`_atfDayRangeLow` take max()/min() with that same day's `peak`/`cold` readings. The card's late-weather re-render re-reads the selected pill from the slot (`slotEl.__atfBriefDay`), so a fill that lands after the panel mounted cannot silently reset the card to All.

**"Open full map" opens the FULL map panel.** The status card's button delegates to the canonical Active Trip opener `window.globalOpenActiveTripMap` (ActiveTripView) — the same seam the deployed rail's MAP tool and the Trip Dialer use — which owns the trip's route record, geocodes its coordinate-less stops first, and mounts the MapPanel `readOnly` with `{ push: true, fullscreen: true }`. Only when no Active Trip view is mounted does the widget fall back to its own points through `mapLeaflet.openReadOnlyLocationsMap(..., { fullscreen: true })`; that helper forwards `fullscreen` as a SHELL mount option (and strips it from the panel props), which is what keeps the reader out of the right rail. A second map opener in this card is a defect, not a shortcut.

**The Quick Log's completion ring is the way INTO the journal, and its fraction is the canonical one.** The ring states the day's completion ONCE (nothing else in the card repeats the figure) and is a real button: it opens the journal at the first section still missing (`props.jumpSec` → `mountJournalFull`, which reuses the quick-jump pills' one `_jfJumpToSection`), so a user reading "1/10" lands on the section that would make it 2. The fraction itself comes from `window.JournalService.sectionStatusForDay` — the card used to carry its own eight hand-rolled predicates and its own denominator, so the same day reported one figure here and another in the journal, and a filled Hydration section read DONE in the editor while its Quick Log pill stayed blank. No target (every section done, or the canonical model not up yet) → the ring stays a plain readout, never a button that opens nowhere; and with no canonical answer yet it reads "—" rather than a fabricated "0/9" for a journal that actually has ten sections.

**The Active Trip's tabs are the side strip's tabs.** A live trip's side panel mounts the full widget with `{ embedded: true }`; the widget then omits its own `.atf-tabs-bar` (its Status pane duplicated the side Briefing), and the side strip carries **Briefing · Timeline · Route & Stops**. One activator (`slot.__atfActivateTab`) switches the pane — the strip's route button reveals the Active Trip panel, mounts the widget when empty, and activates route through that same seam. Do not reintroduce a second tab row on trail.

**The ✨ Triggers control belongs to the Trip Designer.** The deployed chrome used to carry it twice (the Briefing head wrap plus an injected copy in the Active Trip widget head). Both are retired: the rows describe *planning* inputs, so they live with the sections that set them (Trip Designer §2.3). A new "what is driving this trip" affordance on this surface is a duplicate, not a feature.

**The briefing timeline is one row per FACT, in the user's order.** Trip created renders FIRST — above the conditions door and the pre-departure checks — because it is the first thing the user did. A night is an INTERVAL, not an instant: the camp row sits at the evening it is pitched and the night ENDS on its own "Leave camp" row at the plan's own `plannedDepartAt`, never as an `until` suffix. On a round trip a homecoming stop at the origin (an ETA) replaces the `Return to …` row, and an ETA at a place the plan camps is dropped because the camp row already says where that night is spent; the rule reads the PLAN, not the draft's `roundTrip` flag, and a post-pass applies it to rows from both the schedule and the raw-contract bootstrap. A schedule marked `_derived` is recomputed (it is a heuristic); an authored one is authoritative. The dots are ONE vocabulary: a row that HAPPENED (Trip created, Trip started, a completed check) is a filled pill, struck through and check-marked; a row still ahead is the same pill, EMPTY (outline); a passed planned start keeps its amber late state, and pending checks use the amber outline. The stamp column is 92px (a 13-character `Nov 16 · 13:36`), the pill column 10px, both gaps 10px, so the pill is centred rather than overflowing into the clock. Pinned by `ActiveTripView.tests.js` (created-first order, done/pending classes, Leave camp at the planned departure, the flag-less and bootstrap dedupe cases).

**Suggestions**

- Add a “field essentials” profile that guarantees route, weather, water, safety, and emergency actions remain visible.
- Separate stale/offline data from live data with a consistent timestamp and source label on every card.
- Add a one-tap “save field note/check-in offline” confirmation with sync status.
- Verify landscape phone layouts, glove-friendly controls, and recovery after the device resumes from sleep.

### 2.5 Saved Routes and MapView

Saved Routes owns route records, route selection, route preview, route creation, and route actions. A saved route may include:

```text
id, name, activity, difficulty, distance, duration, ascent,
waypoints[{lat, lon, name, type, notes}], transportMode,
createdAt, routeFeature, offline-cache metadata
```

Available route actions include:

- Edit route in the full MapPanel.
- Rename inline.
- Duplicate.
- Delete with confirmation.
- Use in a trip.
- Export GPX.
- Export printable PDF.
- Export PDF map overview/detailed variants.
- Download/delete the route’s offline map cache.

MapPanel supports new-route drawing, saved-route editing, read-only route/location viewing, waypoint markers, route geometry, base-layer selection, overlays, GPX import/export, point details, elevation context, and save/update flows. Its More menu also exports the **recorded GPS trail** (the `td_gps_breadcrumbs` breadcrumb, `GpsTrail.exportTrackGpx`) as a GPX track — the same export the Active Trip wrap-up *Share & Export* menu offers, owned by the recorder in `js/gps-trail.mjs`.

The shared map module is one public surface — `window.mapLeaflet` — delivered in two load steps. The classic core include `src/components/mapLeaflet.js` owns the map boot entry point, Leaflet lazy-loading, base layers, the singleton inline-map boot/modal, waypoint markers and the deep `openMap` entrypoint; the ESM seams under `js/components/map-leaflet/` (`routes` · `tile-cache` · `overlays` · `exporters` · `preview` + `surface.mjs`) own route geometry, cache warming/coverage, overlays, GPX/PDF export and the canonical preview, and the shell module block reaches them through `index.mjs`. The seams *extend* the core's object in place — `surface.mjs`'s `provide()` skips any member the core (or a test stub) already defines — so every consumer keeps reading the same members. The classic include must stay ABOVE the module block: a missing surface throws loudly rather than shipping half a map API. Inline map callers should pass their own mounted container; this is essential because several surfaces can contain an element named `#map-inline-container` during transitions.

**The basemap list has ONE source.** `MAP_CONFIG.tiles` (`src/utils/Config.mjs`) declares every basemap *and* how it is presented — `name`, `label` (short picker label, falls back to `name`), `icon` (optional; absent renders label-only) — and `mapLeaflet.tileOptions()` (the `tile-cache` seam) is what any surface OFFERING a choice renders, in config order. Drawing stays `mapLeaflet.createBaseLayer(L, mapLeaflet.activeTileId())`. Adding a basemap is therefore a config-only edit: no surface carries a tile id, label or icon list, and there is no second default (`defaults.tileId` is gone — the FIRST entry of `tiles` is the default, and a persisted `mp_activeTile` that is no longer configured adopts it). The one deliberate exception is the service worker's cache-first host allowlist (`TILE_HOST_PATTERNS`, `js/offline-cache.mjs`): it stays explicit because it is a caching boundary a map-config edit must not widen on its own, and `js/offline-cache.tests.js` fails with the tile id until the new host is added there.

**Canonical map preview.** Every compact preview renders through one contract on the same module: `mapLeaflet.mapPreviewHtml(opts)` produces the host markup (`mp-cond-map map-readonly` + `#map-inline-container` by default — the class pair and host id ARE what MapView.html / MapPanel.css key their inline-chrome rules on), `mapLeaflet.bootMapPreview(opts)` mounts the shared `#map-view-modal` into it, and `mapLeaflet.expandMapPreview(opts)` / `collapseMapPreview()` own the preview ⇄ fullscreen flip (re-parent, style reset, Escape + native ✕, size refresh). No surface hand-writes a host div or duplicates the flip. A preview that must keep its OWN Leaflet instance — it can be on screen next to the inspector Map panel, and the modal singleton can only live in one container at a time — passes `id: null` and draws through `mapLeaflet.renderMiniRouteMap(opts)` / `destroyMiniRouteMap(host)` instead. For ONE place rather than a route line, the sibling is `mapLeaflet.renderLocationPreview({ host, lat, lon, label })` / `destroyLocationPreview(host)`: same canonical host markup, private `L.map()`, the shared basemap layer for the user's `activeTileId()` (so a downloaded/topo-warmed area still paints) and the canonical `mapview-loc-pin` marker instead of a waypoint chip. Its consumers are the Favourites / Discovery detail previews and the dashboard (and Active Trip) "My Location" card, which passes `interactive: false` because the whole card is one tap target — the pin must not offer a pointer cursor for nothing — and relies on the card's own name line + `role="img"` aria-label for the place name, since the canonical pin carries no text by contract (that is what makes a location preview unable to read as a route marker, or as a "3"). A preview must never paint a fixed tile-server raster as a CSS `background-image`: that ignores the basemap preference and renders an empty box offline — the Favourites / Discovery detail previews did exactly that until they moved onto this seam. When such a preview needs more than a polyline (per-waypoint markers, popups, check-in re-marking on refresh), it still takes the canonical host markup and drives its own `L.map()` on it — the Trip Route widget's shape — rather than hand-writing a div or duplicating the shared box rules: `.mp-cond-map` in `src/panels/MapPanel.css` owns the height, border, background and `pointer-events`, and a local height or border would win the cascade and defeat it. Note that `pointer-events: none` on that box blocks pan/zoom on the container but NOT the pins — Leaflet's own `.leaflet-marker-icon.leaflet-interactive` rule re-enables pointer events on them, so a marker click handler on a "passive" preview is live code.

**A preview measures its own host — the host never schedules a nudge.** Leaflet caches the container size ONCE at creation, and its only automatic re-measure is the browser's own `resize` event, so a preview that was created while its host was hidden (`display:none` — a collapsed widget, a closed sheet, a subpanel that is about to open) draws into a 0×0 box and reads to the user as a CUT-OFF map until the window happens to be resized. DashboardView collapses widget slots BEFORE their widgets mount, so this is the *normal* dashboard path, not an edge case. `renderLocationPreview` therefore repairs itself: one `ResizeObserver` per host fires on the display:none → laid-out-box transition (no re-render and no window resize needed), and the reuse path re-checks the box on every call for engines without `ResizeObserver`. Both re-apply the STORED view after `invalidateSize()`, because invalidateSize alone re-centres on the old box and the place drifts by half the delta. Timed `setTimeout(… invalidateSize …, 50/200/450)` retries at a call site are the retired pattern this replaces — a preview that needs one is a preview whose host never told it the box changed.

An observation is still a signal that has to arrive, so a host that OWNS a deterministic one must use it: the dashboard Map widget registers a `WidgetRegistry` `onStateChange` and re-renders its preview through the seam on every non-mini state, which covers its own collapse/expand whatever the engine does with observations (the observer stays for ancestor-driven hides). See `docs/map-preview-consistency-audit-2026-09.md` §5.5b.

**A private preview expands into the read-only Map panel.** That thumbnail is deliberately non-interactive (`renderMiniRouteMap` disables dragging, scroll/double-click/touch zoom and keyboard), so the shared Trip Map Preview card carries a VISIBLE ⛶ expand button (`[data-bind="canvas-map-expand"]`) — user request, superseding the earlier "no ⛶ button" decision — and keeps the whole map surface tappable. Both run the host's ONE drill-in (`tdOpenCanvasMapReadOnly` in the Trip Designer, `atOpenCanvasMapReadOnly` in the Active Trip), which mounts the `map` panel `readOnly: true` fullscreen at the applied route, else the trip's own chain, else the live preview coordinates. The button is shown only while the drill-in has a target AND the host passed `handlers.onExpand` (same rule as calculate/save — a button that cannot open anything is worse than none), it stops propagation so one press opens one map, and it is 32px with a 44px hit area. The drill-in reads the route off the card at call time, so the button can never open a route the card has already replaced.

Consumers: MapPanel (condensed), SetLocationPicker (its ⛶ expand), SetLocationPanel (place-details thumbnail), SavedRoutesPanel (route preview + draw mode, `variant: 'readonly'`), TripMapPreviewCard (private canvas mini-map), TripRouteWidget (private route instance on the shared host), and the place-details previews in FavouritesPanel / DiscoveryPanel (private single-place instances — their subpanels STACK, so the Add/Edit subpanel's picker preview can sit underneath them). The dashboard Map widget's `dash-map-preview` is one of these private single-place instances (it migrated onto `renderLocationPreview`); it is the ONE consumer that must also repair itself when its card is expanded, because a collapsed card hides the host with `display:none` — so its `WidgetRegistry` lifecycle carries an `onStateChange` that re-renders the preview through the same seam call on every non-mini state (see `docs/map-preview-consistency-audit-2026-09.md` §5.5b). The `sl-map-expanded` class the picker used to own is retired in favour of `map-preview-expanded`, whose chrome-suppression rule lives with the other shared inline-map rules in `src/panels/MapPanel.css`. That in-panel ⛶ is also why the SHEET-level ⛶ is hidden while the `set-location` panel is mounted (InspectorSlot's per-panel fullscreen rule, alongside the Full-widget and arcade-game ones): the picker is a compact form, and the only thing in it worth enlarging already owns its own expand into the canonical fullscreen overlay — the sheet toggle only spread the form across a wider sheet. It is keyed on the panel id, so the next ordinary panel restores the toggle.

**Map preview route action bar.** The Trip Map Preview card (`.td-canvas-map-actions`, between the map and the route-details strip) carries what the preview is drawing — distance · duration · stops, or "Straight line" + the shared haversine for a manual trip's own chain — then the actions: **Calculate route** (routes the trip's chain through the shared `MapRouter` seam and applies the result inline, no library write), **Download map / 💾 Cached** (a toggle over the REAL service-worker tile cache), and **Save to Routes** (the explicit library write). Calculate and save call handler functions the host supplies through `TripMapPreviewCard.refresh(rootEl, state, route, handlers)`; a host that supplies none gets those buttons hidden rather than dead.

**The one offline-map flow.** Download / "💾 Cached" lives in exactly one place: the shared `window.OfflineMapAction` controller (`src/components/OfflineMapAction.mjs`, inlined before its consumers). It reads coverage through `mapLeaflet.isRouteCached`, warms a missing area with `mapLeaflet.warmRouteTiles` (zoom 12–16, 2000-tile cap), and deletes through `mapLeaflet.clearRouteCache` behind the shared confirmation dialog — one warm/read/toggle implementation, one toast matrix, one set of labels. It re-reads the cache at most once per target signature per 30s, so a host that refreshes on every keystroke does not hammer the Cache API, and a warm that fails paints "↻ Retry" rather than silently reverting to "Download map".

**The viewport warms itself, and the screenful ahead of it.** `mapLeaflet.autoCacheViewport(map)` (tile-cache seam) binds once per map and, on every settled `moveend`/`zoomend`, quietly stores the tiles the reader is looking at — current zoom + one level (the level a pinch asks for), ≤240 tiles, ONE URL per tile — the `{s}` subdomain Leaflet itself picks (`_getSubdomain()` = `subdomains[abs(x + y) % n]`), which the manual area download now follows too, so a saved area stores one image per tile instead of the same image under a/b/c, re-verified as images and stored in the same versioned SW tile cache. On a pan it also warms the LOOK-AHEAD box: the padded box shifted by 0.6 of itself in the direction of travel (not widened both ways), with its next zoom level, capped inside the same 240 tiles after the visible box — so the strip the drag is about to reveal is already stored. Direction comes from the previous settled box: a first settle, a zoom, a movement under 1% of a viewport or a jump over four viewports (a search, not a drag) predicts nothing. It is a background accelerator, never a gate: deduped per session, per-area cooled down for 10 minutes, quiet (no diagnostics), and skipped entirely on Save-Data, a 2G-class link, offline, a hidden tab, offline support switched off, or when Cache Storage is unavailable. The MapView modal asks for it on creation and every basemap switch warms the new layer, so panning back to an area already looked at paints from the service worker instead of the network.

**The price is on the action, before the click.** `mapLeaflet.countTilesForBbox(bbox, opts)` counts a bbox's tiles with the same window helper `tilesForBbox` expands into URLs (so a quoted coverage can never disagree with what the warm fetches), `mapLeaflet.routeBbox` gives the area, and the controller turns that into `~7.4 MB` — the size from a documented average tile size (`AVG_TILE_BYTES`, overridable per host). Coverage reads as a SHARE of the area, not a tile count: a bbox past the warm's `maxTiles` cap shows `~60% · ~35 MB` (rounded `tiles / total`, which can only land in 1–99% on that branch). The tile counts are still on the estimate object for callers that need the raw numbers — they are just not what the control says, because the counts ran the CTAs out to a width they did not need. The cost paints into a host `hint` node (its own sub-line on the panels' narrow controls, inline next to the button on the card), is always readable as `data-cache-estimate`, rides the action's `title`/`aria-label`, repeats in the "Caching…" toast, and disappears the moment the area is stored (the click deletes then, so size is no longer the question).

Hosts bind it with `OfflineMapAction.create({ button, label, hint, getTarget, t, toast })`, or `OfflineMapAction.attach({ getButton, label: '[data-cache-label]', progress: '[data-cache-progress]', hint: '[data-cache-hint]', … })` when the host re-renders its control (panels rebuild innerHTML, so the button is a new element each render — `attach` rebinds and re-resolves the selector paint targets). Host hooks: `getTarget()` (null when nothing is drawable), `optsFor(target, api)` (the tile/zoom window a saved route was warmed with), `hasDownloadMarker(target)` (the SW tile cache is shared with ordinary browsing, so only a target the user really downloaded may claim coverage), `onMissingTarget`, `onStateChange`, and `onSettled(target, outcome)` (persist the route's cache hint — `outcome.ok` is true only for a warm that verified real storage — then re-check list badges). `hideWhenUnavailable` / `hideWhenNoTarget` decide whether a host hides the control or keeps a visible one that explains itself; `bind: false` leaves activation to a delegated handler; `activeClass` toggles a host class while stored.

Consumers: the Trip Map Preview card's route action bar (`create`, download needs no host support, nothing is persisted), the Map panel's More → Download map item (`attach`, `bind: false` — the popover's delegated handler drives `toggle()`, and only a successful download records the saved route's tile hint; **editable mounts only** — the item is not rendered in a read-only viewer, and neither is the controller attached there, because warming an area writes to the route's record), and the Saved Routes detail CTA (`attach`, marker-gated). The panel-local `_downloadRouteMap` / `_deleteRouteCache` / `_downloadCurrentMap` / `_deleteCurrentMapCache` copies are gone — reintroducing one is a regression, and both panel suites assert their absence.

**One coverage reader for the badges.** The 💾/⚠️ route badges (Saved Routes list rows `[data-cache-route]`, the trip designer's route picker `[data-td-cache-route]`) are painted by `OfflineMapAction.hydrateBadges({ root, selector, attr, resolveRoute, optsFor, hasDownloadMarker, baseClass, keys, t })` — the same module, so no surface calls `mapLeaflet.isRouteCached` on its own and the same route is read once however many lists render it. Each host declares only what is genuinely its own: the badge selector/attribute, its `baseClass` (`sr-cache-badge` / `td-route-row-cache-badge`), its i18n keys, and its route lookup. The reader applies the shared marker gate (`hasDownloadMarker` — the SW tile cache also holds ordinary browsing, so an undownloaded route is hidden *without* a read), reads with the window the route was actually warmed with (`optsFor` → persisted `mapCacheTileId` / `mapCacheZoomMin` / `mapCacheZoomMax`, else the active basemap over 12–16), and writes `💾 cached` / `⚠️ partial` / hidden. A read that rejects resets the badge instead of claiming coverage, and a host without the bridge (a sandbox inlining only the surface) gets hidden badges, never a broken paint.

**The service worker's strategy must never fail a request.** `src/sw.js` classifies every GET (via the tested `js/offline-cache.mjs`) into tiles / static / shell / network-only, and each strategy is TOTAL: it always settles `respondWith` with a real `Response`. A rejected `respondWith` is what the browser reports as *"A ServiceWorker intercepted the request and encountered an unexpected error"* (blink: `kPromiseRejected`) and the request dies outright — so cache failures are never allowed to escape: `openCache` / `matchQuietly` / `putQuietly` degrade to the network, `putQuietly` attaches its own handler to the write (a full tile cache, i.e. QuotaExceededError during an offline warm, is routine), and `settleWithResponse` wraps every strategy as a second layer that ends in a body-less 504 rather than a dead event. The tile path additionally has to return a response its CALLER can use: every Leaflet tile request is a no-cors `<img>`, and a `cors` response may not answer one — so the verified body is rebuilt as a `new Response()` (type `default`, valid for no-cors/cors/same-origin alike) and stored in that shape, and a non-image answer (OSM's HTML over-zoom / rate-limit page) is returned as a body-less status (502, or the upstream error) instead of handing an HTML body to an image request. `CACHE_VERSION` is bumped whenever the SHAPE of what the worker stores changes, so activate's sweep purges entries the new worker cannot serve (the tile rebuild was one such bump); the page-side warm/coverage helpers key off `OfflineCache.TILE_CACHE`, so they follow automatically. The one `/src/` surface that is cacheable is the shell's root-level ESM entries (`/src/utils/Config.mjs` + Theme.mjs, the build's mirror): outside dev they are build output and an offline boot cannot start without them, while inside dev the same URLs are live Vite modules. The worker never guesses — it probes `/@vite/client` at install (a dev server answers its HMR client with JavaScript) and passes that answer to the classifier as `{ shellModules }`, which is `true` only for an explicit production verdict; install then precaches the entries so the first offline boot works, and an inconclusive probe stays off and is retried on activate. Behavioural coverage lives in `src/sw.tests.js` (real `sw.js` in a vm sandbox with a mock Cache API/fetch).

**Trip Route has a compact card and a full panel.** The Active Trip's `TripRouteWidget` card is the thumbnail (180px preview, five stat chips, waypoint pills); `TripRouteFullWidget` is the roomy inspector panel — the same route drawn at 210px, a four-tile stat matrix, and per-waypoint rows carrying their cumulative km plus the check-in state. The card is ONE tap target: a whole-card tap calls `globalOpenWidgetFullPanel('TripRoute')` (the two-step the Score / Gear Optimizer / Hydration cards use, with a direct-mount fallback), the waypoint pills and check-in action own their own taps, and the ⋯ menu keeps its own. The root deliberately does NOT carry `role="button"`/`tabindex` — its body contains real buttons and nesting them inside a button is invalid ARIA — so the keyboard path lives on the map hero (`.tr-map-stack`), which contains no controls and so CAN be a button. Both surfaces read the same three seams (the trip-route assembler, `RouteUiHelpers.computeRouteStats` + its formatters, `WaypointCheckins`) and the same `RouteUiHelpers.TRANSPORT_*` vocabulary, so the card and the panel can never disagree about the route or its mode. Panel titles for Full variants are mapped in `InspectorSlot`'s `TITLES`/`ICONS` (otherwise the raw registry name reads "Trip Route Full"), and `WidgetsPanel`'s `_SLOT_TO_WIDGET_NAME` needs the slot→name entry or the gallery's Full/Compact toggle stays disabled — that map is what both the real preview mount and `_hasFullWidget` resolve through.

**A stop pin is a DOOR to that stop's row — and the seam that draws it only announces it.** The numbered chip sits on the shared preview seam (`syncMiniRouteStops`), so it appears on every private preview that hands over `stops:`; what a press MEANS is therefore not decided per preview. `announceStopPress` fires one bubbled `td-stop-pin-click` on the host carrying the chip's own ORDINAL (its position in the whole chain — the number the chip paints, and the only identity a chip and a waypoint row state the same way), the chain index and the stop's name. `TripRouteFullWidget` owns the single document-level listener that answers it: it reveals that stop's row in the mounted panel (flash, then the focus moves to **that row's check-in**, `preventScroll`); a stop already checked in has no button, so the row itself takes the focus. Only when no panel carries the row does it call `globalOpenWidgetFullPanel('TripRoute')` — re-mounting a panel that is already showing the route would rebuild the Leaflet preview under the user, and `mountPanel()` is synchronous so there is nothing to poll. The chip's own DOM click is `stopPropagation()`-ed on the way out because it sits inside hosts that are themselves one big tap target (the designer's preview card opens the Map panel from a press anywhere on it) — without that, one press opened two panels. Nothing about this makes the chip a control: it keeps `role="img"` plus its spoken name (still carrying the stop's name, day and arrival time), and the keyboard path to a check-in stays the row list below, which is a real list of real buttons. Two traps this replaced: the press details were captured with a `var` inside the drawing loop, so all three chips announced the LAST stop, and the pointer cursor was a second `marker.on('add', …)` — on a handler list that replaces rather than appends, that ate the pin's accessible name. See `docs/map-preview-consistency-audit-2026-09.md` §5.8.

**One answer to "is that a name or just coordinates?"** A location whose name *is* its coordinates — `(no-server-geocoder) 38.9839, -3.9305`, what the server stores when reverse-geocoding fails — is not a place name. `GlobalLocationStore` owns the canonical predicates: `stripGeocoderFallbackName` (drops the internal marker — it is plumbing, never copy), `isCoordLikeName` (a decimal pair, with or without the marker/degree signs), and `placeLabel` (the string a surface may show as a NAME, `''` when there is none, so callers fall back to their own generic copy instead of echoing coordinates as if they named a place). The pair separator is a comma/semicolon by design — every surface renders one as `"lat, lon"` — so two space-separated numbers inside a real place name are not mistaken for a coordinate label. Consumers: the dashboard Map widget's pin glyph and name line (adopted), plus the topbar location badge in `ChromeMounts`, the set-location picker and MapPanel, which still carry private copies of the regex to converge onto it. A surface that skips the predicate treats coordinates as a name: the Map widget painted `3` on its pin — the first character of `38.9838, -3.9305` — which reads as a stray waypoint/count badge on a card that shows only the user's location.

**Suggestions**

- Replace the shared DOM id with a generated/container-scoped identifier where practical; duplicate IDs remain a fragile legacy boundary.
- Add an explicit map lifecycle status UI: loading Leaflet, waiting for container, loading tiles, ready, offline, and failed/retry.
- Persist and restore the viewport only when it belongs to the same route, otherwise fit the route deterministically.
- Add route geometry integrity checks before save/export and clearly label straight-line fallback versus calculated geometry.
- Add browser tests for rapid panel transitions: Saved Routes → MapPanel → back → another route.

---

### 2.6 Shell chrome clocks — one format preference

The app has ONE clock-format preference: `td_clock_24h` (only the string `'0'` means 12-hour AM/PM; an absent key is 24h). The **footer datetime pill owns it** — tapping the pill (or Enter/Space) flips the format, persists it, and repaints both chrome readouts in the same tick (`_footerClockIs24h` / `_footerClockSet24h` in `ChromeMounts`, with the shared `_clockPrefIs24h` reader beside them).

Two readouts follow it, and neither may decide the format for itself:

| Readout | 24h | 12h | Rendered by |
|---|---|---|---|
| Footer clock (`#footer-datetime .footer-datetime-time`) | `08:19:30` | `8:19:30 PM` | `_footerClockParts` |
| Topbar sunrise/sunset (`#topbar-weather #tw-sunrise` / `#tw-sunset .tw-time`) | `08:12` | `8:12 AM` | `_fillTopbarSunTimes` → `_formatSunDisplay` |

`_formatSunDisplay` normalizes its input to an hour + minute pair — `'8:19 PM'` as `_computeSunTimes` emits it, or a bare `'13:05'`, which it reads as a 24-hour clock — and hands the pair to `TripTimeAdvisor.TimeFormat.formatHM` when the shell has that formatter, because that is the ONE function that knows the preference. Its inline branch is the partial-boot mirror of the same two branches, so it must pad the hour and keep (or derive) the meridiem: the 12h branch used to drop the meridiem it had just parsed, and the pill printed a bare `8:12` for an 8:12 AM sunrise and `8:19` for an 8:19 PM sunset — ambiguous about which end of the day they meant, and as if the toggle had no effect on the topbar. Both readouts' tooltips repeat the painted time, so the format is never the only cue.

Status worth knowing before touching this: the shell does not currently load `src/utils/TripTimeAdvisor.mjs` (no include directive and no `/js/utils/` module tag — it is `GlobalLocationStore` + `LunarUtils` only), so the delegated half of that routing is dormant today and the inline mirror is what actually renders. The mirror is therefore the contract that has to be right, and a new clock readout should read `_clockPrefIs24h()` (or `TimeFormat` once it is loaded) rather than inventing a format.

---

## 3. Plugin catalogue

The catalog defines **25** plugin entries and their owned surfaces (corrected 2026-09-29: this line previously said 26; `fixtures/plugin-surfaces.json5` is the authority and declares 25 — see `docs/AUDIT_SEPT_2026.md` §18). The table below summarizes the actual ownership contract; a surface may be a sidebar tab, dashboard/Active Trip widget slot, panel, designer surface, badge, or notification group.

### System and core

#### System Core — system

Always-on application infrastructure. Owns support and notes widgets, several Active Trip baseline cards (Timer, Debrief, Today), designer context, and safety-critical notification plumbing.

**Suggestions:** expose a system diagnostics page for storage, service worker, queue, cache, and last-sync health; keep safety notifications available even when optional insight UI is disabled.

#### Status Bar — system

Meta-gate for status badges such as location, data quality, and connection state.

**Suggestions:** make badge ownership and meta-gating visible in Preferences; never rely on color alone for offline/degraded status.

#### Ultralight Loadout Toggle — system

Controls the Comfort/Ultralight loadout choice in gear-related planning.

**Suggestions:** show the active mode in Dashboard, Trip Designer, and Active Trip with one consistent label and persistence explanation.

### Planning and field utilities

#### Trip Dialer — basic

Dashboard and Active Trip widgets for adaptive mission control, departure readiness, trail suggestions, and readiness radar.

**Suggestions:** provide a compact “why this recommendation?” explanation and an offline fallback based on the last prepared trip.

#### Trip Insights — basic

Active Trip Trip Insights & Warnings and Trip Score widgets, tactical warnings, gear logic advice, and safety highlights. (The deployed Smart Insights rail tab was removed — user request; the widget, the AT-25 inspector panel and the Trip Score it owns remain.)

**Suggestions:** distinguish safety-critical advice from optional coaching; show the data timestamp and rule inputs used to produce each warning.

#### Travel Tips — basic

Dashboard Tips widget plus Active Trip Trail Tips and Advice widgets.

**Suggestions:** cache the last useful tips locally, avoid repeating advice, and provide a “not relevant” control for noisy recommendations.

#### Adventure Team — pro

Dashboard/designing Crew sidebar entries and Crew inspector panel for people, pets, weights, and roster management.

**Suggestions:** add an offline roster snapshot and clear sync conflict handling for edits made by multiple devices.

#### Activities Customisation — pro

Preferences/Extensions configuration for enabled activities and the custom activity definition shared with Trip Designer. The Activities panel also links to the shared custom activity pack panel.

**Suggestions:** preview how an activity changes gear, hydration, energy, and route recommendations before saving; validate custom names and intensity consistently in both locales. Activities now provides an impact preview explaining hydration, energy, and gear effects; route-specific preview and stricter localized validation remain open.

#### Stats — pro

Dashboard Stats widget, Active Trip Trends widget, and Stats inspector panel.

**Suggestions:** provide an offline-first local summary and explain when totals are pending server synchronization. Stats now labels its local summary and pending-sync limitation; server freshness and per-total provenance remain open.

#### Achievements — pro

Dashboard Achievements widget and Achievements inspector panel.

**Suggestions:** make achievement progress available offline and queue completion events safely for later sync. Achievements now labels device-available progress; queued completion-event handling remains open.

#### Sponsor Slideshow — basic

Dashboard Sponsor widget displaying sponsored gear recommendations.

**Suggestions:** disclose sponsorship consistently, respect reduced motion, and provide a data-saver/offline placeholder rather than repeatedly fetching media. Sponsor cards disclose sponsorship through the SPONSORED pill and the card's accessible name; the per-card "media may be unavailable offline" status line was removed (user request), so data-saver-specific media suppression remains fully open.

### Weather and environment

#### Weather Forecast — basic

Deployed Weather Detail and Hydration sidebar tabs; Dashboard Weather Window and Hydration widgets; Active Trip Alpine Conditions, Timeline, and Water Radar widgets; Weather and Hydration panels. Includes severe-weather, temperature, precipitation, hydration, freeze, lightning, and electrolyte notifications according to tier/settings.

**Suggestions:** show forecast age/source on every weather surface; cache the trip window; degrade to a clearly labeled last-known/demo state when offline; avoid blocking planning when weather is unavailable. The normal WeatherFullWidget exposes shared availability/freshness status (the legacy cfw-panel surface, TodayWeatherFullWidget, is retired — the topbar weather pill now opens the same Forecast Detail panel as the dashboard Forecast widget); full source attribution and trip-window caching remain open.

#### Pitch Guide — pro

Deployed Pitch Guide sidebar/panel, Active Trip Pitch Guide widget, campsite simulator, wind/cold guidance, surface scenarios, and camp-comfort notifications.

**Suggestions:** make sample-data versus live-weather inputs unmistakable; provide a manual wind/temperature input for offline field use.

### Sky and astronomy

#### Celestial Outlook — pro

Dashboard Celestial Outlook sidebar and Near Events widget; Active Trip Celestial panel; Near Events configuration panel; celestial event notifications.

**Suggestions:** cache the trip-window event data and show calculation date/location; provide a lightweight offline ephemeris summary.

#### Lunar Forecast — pro

Dashboard Lunar Forecast sidebar/widget and Lunar inspector panel with moon-phase and night-hike information.

**Suggestions:** preserve the next relevant phase offline and label timezone/location assumptions. Lunar Forecast now discloses that phase data is calculated locally and times use the device timezone; location-specific accuracy remains open.

#### Sky Map — pro

Dashboard Skytime sidebar and Skyline widget; Skytime inspector panel with night-sky timelines and stargazing guidance.

**Suggestions:** provide a static offline sky summary and reduce animation/data use under Data Saver.

### Places and navigation

#### IP Geolocation — basic

Location status/badge and Set Location inspector. Helps resolve a starting location and timezone.

**Suggestions:** show the source and precision of the location; keep manual coordinate entry fully usable when the API or network is unavailable. Set Location now shows source/precision guidance and explicitly preserves manual coordinate entry offline; provider-specific precision remains open.

#### Favourite Locations — pro

Dashboard/designing Favourites sidebar and Favourites inspector for saved places.

**Suggestions:** make saved locations available offline with explicit local/server sync state; validate coordinates and names at import boundaries. Favourites now labels local availability and pending sync changes; import-boundary validation and conflict handling remain open.

#### Discovery — pro

Dashboard Discovery sidebar and Inspiration widget; Discovery inspector and Inspiration configuration panel. Supports nearby places, landmarks, curated inspiration, and destination suggestions.

**Suggestions:** cache the user’s last results, show provider/source attribution, and offer a “use cached suggestions” path offline. Discovery now labels cached suggestions versus offline unavailability; provider attribution and an explicit cached-results action remain open.

#### In-App Map — pro

Dashboard Routes sidebar, deployed Route Map sidebar, Map Preview and Routes widgets, the Active Trip Trip Route card (route + waypoint check-in) and Elevation Profile widgets, MapPanel, SavedRoutesPanel, map overlays, route calculation, route cache, GPX/PDF export, and route notifications.

**Suggestions:** prioritize reliability and transparent lifecycle states; add offline route editing and a route-cache coverage map; ensure map controls remain usable at 320px and in landscape.

### Gear and packing

#### Gear Manager — pro

Dashboard Gear, Pack Optimizer, Gear Checklist, Gear Closet, and Gear Optimizer surfaces; deployed Gear Checklist; designing Gear Closet; Active Trip Gear Pack; Gear Closet and Gear Optimizer panels. Supports item taxonomy, weight classification, layering, suggestions, swaps, checklists, and pack analysis.

**A confirmation is bound to the pack it was given for.** `td_active_trip_confirm_state.packedComplete` records that the user signed the pack off; `packedChecklistSig` records WHICH pack: a semantic signature of the sorted packed row names plus the ghost-packed rows (a row packed but not yet in the closet is still packed). Both writers stamp it — `GearPackCore._persistConfirm` and ActiveTripView's `globalFinishPacking` (through the existing `gearPackChecklistProgress.signature` bridge, no new global). A boot re-read that re-serializes or re-orders the same checklist therefore leaves the confirmation alone; a real edit is FORCED to reopen the review from `gearPackChecklistMutation`, because adopting a ghost changes no checklist text yet is a pack change. A confirmation written before this field existed is stamped once at load with the pack it covered. The pre-departure check is also done when the pack's own count is complete (`packedN >= packTotal`, 27/27), not only when the explicit Confirm bar set the flag; the explicit confirm still settles a pack with rows deliberately left unticked, and the "x of y packed" label is only shown while the pack is genuinely outstanding.

**Suggestions:** expose one shared “current kit” identifier across all surfaces; show offline mutation queue state beside edits; add import/export recovery guidance.

### Connectivity and settings

#### Network Control — pro

Network status/data badges and Network configuration panel. Supports unrestricted, WiFi-only, and Flight Mode/offline behavior, bandwidth tracking, cellular gating, and local network telemetry.

**Suggestions:** show which features are currently unavailable under each mode; add a per-feature data budget and a one-tap “prepare this trip offline” action.

#### Notifications — pro

Notification settings and notification feed panels, plus notification/status badge surfaces. Owns trip-day reminders, event reminders, achievement alerts, and related notification configuration.

**Suggestions:** group alerts by safety, planning, engagement, and marketing; provide a global quiet-hours setting and offline queued-delivery explanation. Notifications now explains that scheduled safety/planning alerts remain available offline and provides opt-in quiet-hours start/end controls; category grouping and actual delivery suppression remain open.

### History and journal

#### Trip & Search History — basic

Dashboard Trip History sidebar/widget and History/Trip History inspector panels for archived trips and recent coordinate searches.

**Suggestions:** make history searchable offline; show what has and has not synchronized; provide export/delete controls with clear retention semantics.

#### Trip Journal — pro

Active Trip Trip Journal widget for day-by-day notes, moods, and highlights.

**Suggestions:** make journal entry creation offline-first with queued sync, autosave indicators, attachment size limits, and recovery after a tab crash.

---

## 4. Offline readiness audit

### Existing strengths

- Network Control supports WiFi-only and Flight Mode/offline gates.
- Connection monitoring exposes online/offline/degraded state.
- Offline-aware fetch, cached RPC, service worker, tile cache, and mutation/outbox services exist.
- Saved route maps can warm and clear tile caches using real cache coverage checks.
- Gear mutations and other user changes can use the offline queue.
- GPX/PDF generation can operate locally once route data is present.
- Active Trip and planning surfaces have multiple local persistence paths.

### Completion status

The documented reliability batch is substantially implemented, but the handbook is **not fully closed out**. Preferences now exposes capability labels in both extension cards and detail panels, weather and Celestial expose freshness/availability status, the shared footer exposes pending and failed sync, and the outbox has focused quota/replay recovery coverage. Remaining gaps are deliberate follow-ups: browser/device verification, a canonical machine-readable capability matrix for every panel, quota-specific map-cache handling, sync conflicts, cold-start offline boot, and complete freshness/source metadata for all remote surfaces.

### Gaps to close

1. **Unified offline contract:** plugin metadata now supports canonical `offlineCapability` values (`offline-ready`, `cached-readonly`, `queued-edits`, `connection-required`, or `demo`), and Preferences consumes the value when present. Existing entries still need to be classified comprehensively.
2. **Freshness semantics:** weather shows an explicit availability/current-update status and uses provider timestamps when supplied; Celestial now shows cached update time when available and an unavailable fallback. Discovery and other remote-derived cards still need source, cache age, and demo-data distinction.
3. **Queue observability:** the shared footer now shows the pending-sync count, live queue changes, and failed queued items awaiting retry; conflict resolution and per-item error detail remain to be implemented. The outbox already has regression coverage for quota failures and failed replay.
4. **Cache preparation:** “Download map” now reports live tile progress, coverage percentage, bounded partial completion, and failure/retry states. Tile warming is bounded on every axis it can stall on — a per-tile fetch deadline and the overall download deadline — and reports a timeout with Retry rather than staying in-flight. The page stores each verified tile itself (fetch → image check → Cache API write into the cache the service worker reads), so a worker that exists but is not controlling the document is no longer a failure; a device with no Cache Storage / service-worker support fails closed with its own message, and a failed attempt keeps saying why on the Retry control. Estimated size and quota-specific messaging remain open.
5. **Cold-start behavior:** the app should open a prepared trip offline without waiting for network-dependent boot work.
6. **Recovery tests:** outbox quota exhaustion and failed replay have focused coverage; browser restart, service-worker update, and partially cached-route recovery still need browser/device coverage.
7. **Sensitive local data:** review journal, location, crew, and route storage against the threat model; provide clear account/device reset behavior.

### Recommended offline capability labels

Use one consistent vocabulary:

- **Offline ready** — required data is cached and the surface is usable.
- **Cached read-only** — last-known data is available but edits need connectivity.
- **Queued offline edits** — changes are local and awaiting sync.
- **Needs connection** — no safe local fallback exists.
- **Demo/sample** — displayed data is not live and must never appear live.

---

## 5. Mobile and responsive audit

The intended targets include 320px/375px phones, 768px tablets, 1024px small laptops, and desktop widths. Current shell work includes a mobile bottom tab bar, safe-area handling, inspector slide-over behavior, reduced-motion support, and touch-target hardening, but visual QA and several edge cases remain important.

### Cross-app mobile requirements

- Keep core actions at least 44×44px.
- Avoid horizontal overflow at 320px and 375px.
- Support portrait and landscape.
- Respect safe-area insets.
- Preserve focus and back navigation when panels stack.
- Avoid hover-only controls; provide tap and keyboard alternatives.
- Ensure map controls do not cover route/waypoint content.
- Keep long translated labels readable without clipped buttons.
- Support reduced motion and low-bandwidth/data-saver states.

### Priority mobile gaps

1. Full visual pass at 320, 375, 768, and landscape widths.
2. Map gestures and controls with one hand and without accidental route-point placement.
3. Saved Routes action menu positioning near viewport edges and virtual keyboards.
4. Trip Designer sticky CTA and section expansion while the keyboard is open.
5. Active Trip card ordering and emergency actions on narrow screens.
6. Focus restoration after closing nested inspector panels.
7. Offline/retry banners that do not obscure field controls.

---

## 6. Suggested consistency program

### P0 — reliability and safety

- Add shared panel state components for loading, cached, offline, error, retry, and empty states.
- Add a map lifecycle state machine and browser tests for rapid mount/unmount/navigation. The shared boot helper now exposes lifecycle states and bounded retries; full browser transition coverage remains recommended.
- Add a central offline readiness/sync center. The shared footer is the current shipped entry point for pending-sync visibility; a dedicated per-feature center remains recommended.
- Verify all safety-critical warnings remain available or are explicitly marked unavailable.

### P1 — cross-surface coherence

- Generate a human-readable plugin/surface matrix from `plugin-surfaces.json5` during documentation/build checks; Preferences now consumes the canonical offline capability field where declared.
- Standardize titles, icons, status labels, timestamps, and CTA wording across Dashboard, Preferences, Trip Designer, and Active Trip.
- Make each plugin’s full panel, widgets, settings, and offline capability discoverable from one place.
- Add cross-surface contract tests for plugin disablement, tier locking, and stale data.

### P2 — polish and discovery

- Contextual suggestions already adapt to planning stage and support dismissal; the Trip Dialer now also explains why a suggestion is shown. Add snooze controls and richer per-rule explanations next.
- Add first-run tours for Dashboard, Trip Designer, Active Trip, map, gear, and offline preparation.
- Add export/import/recovery documentation inside relevant panels.

---

## 7. Validation checklist for future feature work

### Behavior

- Does the feature have one owner and one persistence contract?
- Does it work from its compact widget, full panel, and relevant main flow?
- What happens when the plugin is disabled, the user is Basic, data is stale, or the network is unavailable?

### Accessibility and mobile

- Can it be completed with keyboard and touch?
- Does every icon-only control have an accessible name?
- Are loading, empty, error, permission, offline, and retry states visible?
- Does it work at 320px, 375px, tablet, desktop, and landscape widths?

### Offline

- Is the data cached, queued, read-only, or connection-required?
- Is freshness visible?
- Can the user retry or recover without losing local work?

### Engineering

- Is the source file canonical and the generated output regenerated?
- Are English and Spanish strings present?
- Are user-controlled values escaped at output boundaries?
- Are focused tests and the relevant build/audit gates included?

---

## 8. Source references

- Plugin ownership: `fixtures/plugin-surfaces.json5`
- Shell and panel contracts: `src/shell/`, `src/panels/`
- Dashboard: `src/views/DashboardView.mjs`, `src/views/widgets/`
- Trip Designer: `src/views/TripDesignerView.html`, `js/views/trip-designer/`
- Active Trip: `src/views/ActiveTripView.mjs`, `src/views/active-trip/`
- Map: `src/components/mapLeaflet.js`, `src/panels/MapPanel.mjs`, `src/panels/SavedRoutesPanel.mjs`
- Offline/network: `js/offline-cache.mjs`, `js/offline-outbox.mjs`, `src/services/OfflineQueueService.mjs`, `src/panels/NetworkConfigPanel.mjs`
- Mobile: `docs/mobile-app-plan.md`, `docs/mobile-shell-audit.md`, `docs/browser-support-matrix.md`
- Security/architecture: `docs/architecture-security-legacy-audit-2026-08.md`
---

## 9. Detailed implementation guides

The following focused material was consolidated from the former standalone feature guides and remains the detailed reference for these subsystems. The handbook above is the canonical cross-app/product summary.

### 9.1 Gear Closet

Gear Closet spans the Dashboard gear widgets, the condensed inspector summary, and the full-screen `GearClosetPanel`. The full panel supports Card, Grid, and List views, category grouping, weight distribution, item detail subpanels, edit/clone/delete actions, tag healing, dual-unit formatting, CSV/LighterPack import, presets, and Base/Worn/Consumable classification. Gear mutations use the app data store and offline queue where available.

**Implementation references:** `src/panels/GearClosetPanel.mjs`, `src/views/widgets/GearPackWidget.mjs`, `src/views/widgets/GearOptimizerWidget.mjs`, `src/services/GearKit.mjs`, `server/rpc/gear-items.js`.

**Suggestions:** keep one canonical kit identifier across Closet, Optimizer, Dashboard, and Active Trip; show queued-sync/conflict state beside edits; test drag/drop and detail actions at narrow mobile widths. The current implementation already shares GearKit vocabulary; queue/conflict UI remains open.

### 9.2 Gear Optimizer

Gear Optimizer evaluates actual closet items across temperature bands, activities, clothing layers, sleep reuse, weather conditions, trip style, and weight targets. It offers Manual, Recommended, and Ultralight modes, coverage-gap indicators, recommendations, swap choices, and weight impact.

Its ⋯ overflow menu also opens the **shared Trip Dialed Recommendations digest** (the same modal as the Gear Closet's ⋯ menu) — a read-only summary of the closet: weight snapshot + backpack verdict, Clothing band × activity coverage, top gaps, and **duplicates / "things to sell"** candidates with a **Select in closet** action. See `docs/gear-duplicates-to-sell.md` for the flagging rules.

**Implementation references:** `src/panels/GearOptimizerPanel.mjs`, `src/services/GearKit.mjs`, `src/components/GearSwapDialog.mjs`, `src/panels/GearClosetPanel.mjs` (shared recommendations digest).

**Suggestions:** explain recommendation inputs and safety assumptions; make simulator state recoverable offline; avoid presenting a recommendation as a guarantee when weather or gear data is stale. The panel already shares simulator calculations with GearKit; an explicit input-summary panel and persisted simulator draft remain open.

### 9.3 Network Control

Network Control combines `WindowNetworkMonitorService`, `ConnectionMonitor`, the Network configuration panel, footer telemetry, and Network Stats. It supports unrestricted, WiFi-only, and Flight Mode/offline operation; local bandwidth categories; connection/latency status; data-saving behavior; and offline mutation/outbox integration.

**Implementation references:** `src/services/WindowNetworkMonitorService.mjs`, `src/services/ConnectionMonitor.mjs`, `src/panels/NetworkConfigPanel.mjs`, `src/components/NetworkStats.html`, `js/offline-cache.mjs`, `js/offline-outbox.mjs`.

**Suggestions:** centralize a per-feature capability matrix; expose pending queue and failed-sync details; show cache age and estimated download size before starting large offline preparation.

### 9.4 Shared modals and Escape ownership

The shared modal (`js/shared-modal/core.mjs`, `window.globalShowSharedModal`) owns its keypress: the topmost overlay closes on Escape, and
`InspectorSlot._handleKeydown` must never act on a keypress a dialog already handled. The two listeners are both bound on `document`, and the
shell's is bound **lazily when the inspector opens** — so a dialog shown earlier (any modal opened before the sheet) handles the same Escape first
and removes itself. By the time the shell's step-1 "is a visible dialog open?" guard runs, nothing is left to see, and step 3 collapsed the rail
sheet underneath a dialog the user was only closing (the Saved Routes "Route details" modal losing its restored focus was the symptom).

The shell therefore decides from the **event's origin**, not from the DOM at handler time: an Escape whose `target.closest()` resolves to a
`.shared-modal-overlay` / `[role="dialog"]` (excluding the rail sheet itself) is that dialog's keypress and returns immediately —
`closest()` walks a **detached** subtree, so the origin is still knowable after the overlay is gone, and the check is order-independent.
`.freebuff/sr-route-details-modal.cjs` drives it end-to-end in the built app (open modal → Escape → modal closed, sheet still fullscreen, focus
back on the trigger); `src/shell/shell.tests.js` pins both branches (owned Escape leaves the sheet fullscreen, unowned Escape still collapses it).

### 9.5 Canonical side drawer

`src/components/SideDrawer.mjs` + `src/components/SideDrawer.css` are the canonical collapsible /
auto-hiding right sidebar extracted from the Gear Optimizer's Active Trip Simulator drawer. Use the
`td-side-drawer-layout` / `td-side-drawer` classes, the `data-td-side-drawer` button attributes, and
the `window.SideDrawer` helpers (`layoutClass`, `drawerClass`, `readState`, `writeState`, `bind`).
The drawer comes first in DOM order (above content on narrow screens), pins sticky on the left side at ≥1100px,
collapses to a full-height 54px rail, and auto-hides to a subtle right-arrow reveal button until
pointer hover or keyboard focus enters its header/body. Activating the reveal arrow opens and pins
the drawer. Width is themeable via `--td-side-drawer-width-min`, `--td-side-drawer-width-max`, and
`--td-side-drawer-rail-width`. `src/components/SideDrawer.tests.js` pins the API and CSS contract.

## 10. Documentation ownership

- **Product overview and cross-surface behavior:** this handbook.
- **Plugin ownership contract:** `fixtures/plugin-surfaces.json5`.
- **Detailed widget/panel specifications:** focused specifications such as `docs/trip-guide-widget-spec.md`.
- **Architecture/security/legacy policy:** architecture and threat-model documents.
- **Per-plugin defect ledger:** `docs/AUDIT_SEPT_2026.md` — what is *wrong* in each plugin, with file:line evidence and the PR that fixes it. The ownership contract stays `fixtures/plugin-surfaces.json5`, the catalogue stays this handbook, and this handbook’s §3 “Suggestions” are not findings.
- **Roadmaps and audits:** retain their separate status and do not treat proposed behavior as shipped behavior.

When a focused guide conflicts with this handbook or the source code, update the focused guide or mark its claim as historical/proposed; do not silently preserve contradictory “current” claims.

