# Trip Weather Envelope

**Status:** implemented (Trip Designer Conditions card)
**Owner:** Trip Designer (`js/views/trip-designer/envelope.mjs`)
**Related:** `docs/celestial-outlook-data-sources.md`, `docs/active-trip-flow-specification.md`

## Problem

While designing a trip the user needs one thing: **what weather should I plan
for across the whole trip?** — the coldest low, warmest high, peak wind and the
hazards worth packing for. That is the answer for a short trip today, and it is
still the answer for a week-long trip.

Three things make "just forecast the waypoints" the wrong shape:

1. **Most waypoints are helpers.** A calculated route carries many dense sample
   points (close together, usually id-named). Their individual weather is noise.
2. **Only a few points are meaningful.** Cities, water sources, camps, summits —
   the points a user names and cares about.
3. **Time moves.** Today's forecast for waypoint A is irrelevant if the trip
   reaches waypoint B in three days. Each point must be sampled **when you are
   there**, not now.

## Design

The unit of a forecast is **(point, day)** — a point on the route, at the day
the trip is there. Everything else is derived from that.

### Two tiers

| Tier | Members | Purpose |
|---|---|---|
| **Envelope samples** | up to `TD_ENV_MAX_SAMPLES` (5) points spread evenly by along-route distance, always including the start and end | a robust min/max over the route; anonymous — never a UI chip |
| **Named nodes** | start + destination + notable waypoints (those carrying a `pointType`) | per-place detail at the point the user cares about |

A waypoint is **notable** when it carries a `pointType` (the shared
`RouteUiHelpers.POINT_TYPES` catalog: water, camp, summit, shelter, food, hazard,
landmark, viewpoint, trailhead). Dense helper samples carry no type and never
become nodes. Names vs ids are a presentation artifact and are **never** used to
classify.

### Time coupling

Each sample has an ETA day derived from its along-route distance, the trip's
pace and its start date:

```
dayIndex = floor((alongRouteKm / paceKmh) / 24)
```

The sample is read from the forecast **for that day**, so a week-long trip is
correct rather than today's weather projected forward.

### Lead time — the second axis of trust

The card has always tracked **age** (how long since we fetched). It said nothing
about **lead time** (how far the day is from now), and the two are not the same
question:

| Reading | Age | Lead | Trustworthy? |
|---|---|---|---|
| tomorrow, fetched a minute ago | fresh | 1 day | yes |
| tomorrow, fetched 9 hours ago | stale | 1 day | yes — still the best number that exists |
| day 14, fetched a minute ago | fresh | 14 days | **no** |

Re-fetching a far day buys freshness, not accuracy. So each entry is stamped
with a tier by `tdTripEnvelopeLeadTier(state, dayIndex)`:

- `actionable` — inside `TD_ENV_ACTIONABLE_LEAD_DAYS` (5). This is what the gear
  checklist is built from.
- `watch` — past it. The reading stays in the whole-trip range, in the hazard
  list and on the card; it just does not choose the gear.

An **undateable** trip (no usable `startDate`) returns `actionable`: an
unmeasurable lead time must never be the reason a cold night leaves the
checklist. Entries with no `tier` field count as actionable for the same reason.

The horizon number has exactly one owner — `TD_ENV_ACTIONABLE_LEAD_DAYS` in
`envelope.mjs`, exposed as `tdTripEnvelopeActionableLeadDays()`, which the gear
pack *asks* rather than re-declaring (the two-source weather bugs all came from
a second copy of a rule).

### Aggregation

`tdTripEnvelopeAggregate(entries)` folds `(sample, day)` readings into:

```js
{
  lo, hi,                       // coldest low / warmest high across the trip
  wind, windLo, windHi,         // peak wind (km/h) + its range
  rainLo, rainHi,               // precipitation-probability range
  humLo, humHi,
  days,                         // number of distinct trip days covered
  samples,                      // number of samples that contributed
  outOfRange,                   // samples whose ETA is past the forecast horizon
  // the actionable lead-time tier — the SAME readings, near days only:
  actionable: { lo, hi, wind, rain, days, entries },
  clusters,                     // distinct forecasts fetched
  shared,                       // places reading a forecast that is not their own
  hazards: [{ key, icon, level, min, max }],
  basis,                        // 'forecast' | 'mixed' | 'normals' | 'complete'
  entries,                      // per-sample readings (for tdTripEnvelopeRemaining)
  reanchored?, dropped?         // set when re-anchored after a check-in
}
```

`lo`/`hi` stay the WHOLE trip (far days included) so the advisory surfaces lose
nothing; `actionable` is the narrower band the packing list is built from.
`clusters` and `shared` are **derived** from the entries, so a re-anchored
envelope keeps them true.

Hazard keys (`freeze`, `heat`, `wind`, `rain`) use the canonical thresholds in
`js/views/trip-designer/envelope.mjs` (`TD_ENV_HAZ`), which are kept in sync with
`TD_WT_HAZ` in `environment.mjs` and `WT_HAZ` in `WeatherTimelineWidget.mjs`.

### What pins the two rules that matter most

`TripDesignerView.tests.js` carries an **end-to-end** group for the junction
these two rules meet at: it mounts a week-long, five-location trip starting in
three days, lets the designer publish its own envelope from a stubbed forecast
(one cell per place, a −9 °C cold snap on the last day), and then loads the REAL
`GearPackCore.mjs` into its own vm context **over the designer's `window`** to ask
what band the pack would choose. It asserts all four facts at once: the whole-trip
range keeps the cold snap, the hazards and the warning list carry it as an
advisory, the card names the near-window band, and the pack packs for the near
days. Mutation-proved in both halves — remove the lead-time tier and **9**
assertions fail (the pack reads −9 °C); make the pack read `env.lo`/`env.hi`
instead of `env.actionable` and the **3** junction assertions fail.

### Cost — reuse, and reuse that is stated

The unit of reuse is a **cluster**, not a grid cell. `tdTripEnvelopeClusters()`
groups samples within `TD_ENV_REUSE_KM` (50 km) of a cluster's **anchor** and the
cluster is fetched once, at the anchor's own coordinates.

- **Anchored, never chained.** Membership is tested against the anchor, not the
  previous sample: two 40 km hops must not collapse a 90 km route into one
  reading. Cluster keys are therefore deterministic for a trip, which is what
  makes the fetch and its cache entry reproducible.
- **The key is the point's own coordinates** (`tdTripEnvelopePointKey`), never a
  snapped grid cell — a snapped key would throw away the marker's true position
  in the request, and it would not match the entry the fetch writes.
- **Reuse is labelled.** An entry carries `sharedWith` / `sharedFrom`, and the
  card's footnote states "{n} nearby places share one forecast" — a range built
  from one place's weather looks identical to one built from four, so the card
  has to say which it is.
- **Bounded fetch**: one `getWeatherForecast` call per cluster (≤ the sample
  cap), through the existing cached RPC path. A 40-waypoint route costs at most
  a handful of requests, and repeating a visit costs none.

### Coverage, and what a refresh fetches

"Does the place I am looking at have a forecast" and "has the TRIP got one for
every route cell it reads" are different facts — the shown place can be fresh
while three route cells have nothing. `tdEnvTripForecastCoverage(state)` answers
the second, per cell:

- `fresh` — a device copy inside its declared TTL;
- `stale` — a copy that expired or aged out;
- `missing` — nothing on the device;
- `gaps` — stale + missing: exactly what a refresh has to fetch, and nothing more.

A trip wholly past the forecast horizon is **complete**, not a gap: no fetch can
answer it, and a control that can only fail is not a control. The coverage
measures the SAME params the envelope fetch sends (`tdEnvForecastCellParams`),
so the thing measured is the thing written.

The card has ONE refresh control, so it refreshes the trip: `tdEnvRefreshTripForecast`
fetches the gaps plus the shown place (through the card's own path, which owns the
mirror write and the freshness stamp), then recomputes the envelope — and because
the gap fetch has just written every cell, that recompute costs **no further
network call**. Pressing it twice costs nothing the second time. The control's
label/visibility/disabled state are re-derived on every paint from the freshness
state and the coverage; the click wiring owns only what a click does.

### Beyond the forecast horizon

A sample whose ETA day falls past the provider's horizon is counted in
`outOfRange` and renders an honest "beyond forecast" state. Envelope figures are
computed from the in-range samples only; no data is fabricated.

### No map layer

Weather is **not** shown on the route map. The envelope is presented in the
Conditions card (and any card that opts in) as text: a lo–hi range, peak wind,
and hazard chips. This is deliberate — see the discussion in the task history;
a map weather layer was explicitly ruled out of scope.

## Surfaces

| Surface | What it shows |
|---|---|
| Trip Designer Conditions card (`#td-env-envelope`) | the trip envelope strip: `lo–hi°C · wind · basis · out-of-range · shared reuse · near-day band` |
| Conditions card header chip (`#td-env-stale-badge`) | the card's ONE refresh control: visible for a stale shown payload **or** trip-wide coverage gaps, and its click refreshes the trip |
| Deployed-trip handoff (`td_shell_designer_draft.tripEnvelope`) | the envelope is persisted so downstream cards can reuse it without refetching |
| Conditions Preview (briefing panel) | reuses the same card template + envelope strip |
| Gear Pack (`_getWeather` in `GearPackCore.mjs`) | the checklist's band: the envelope's `actionable` half, unioned with the place-based sources |

## API

Pure, testable (`globalThis`, bundled with the other Trip Designer helpers):

- `tdTripEnvelopeSamples(state, opts)` — evenly-spaced envelope samples.
- `tdTripEnvelopeNamedNodes(state, opts)` — start + destination + typed POIs.
- `tdTripEnvelopeEtaDay(state, distKm, paceKmh)` — ETA day index.
- `tdTripEnvelopePointKey(lat, lon)` — the stable per-point identity (the
  cluster key AND the RPC argument).
- `tdTripEnvelopeClusters(samples, opts)` — the 50 km reuse clusters.
- `tdTripEnvelopeLeadDays(state, dayIndex)` — whole days from now to that trip day.
- `tdTripEnvelopeLeadTier(state, dayIndex)` — `'actionable'` | `'watch'`.
- `tdTripEnvelopeActionableLeadDays()` — the horizon, for other modules to ask.
- `tdTripEnvelopeAggregate(entries, thresholds)` — the envelope object; also
  carries `entries` (the per-sample readings) so a surface can re-anchor.
- `tdTripEnvelopeHazards(reading, thresholds)` — hazard rows for one reading.
- `tdTripEnvelopeSeasonalNormals(state, samples)` — the seasonal-normals
  fallback for a trip past the forecast horizon (`basis: 'normals'`).
- `tdTripEnvelopeResolve(forecastEnv, normalsEnv)` — picks the envelope and
  labels its basis (`forecast` / `mixed` / `normals`).
- `tdTripEnvelopeRemaining(env, checkins, opts)` — re-anchors to the remaining
  route after a check-in (drops the samples already walked).
- `tdTripEnvelopeSummary(env)` — localized display strings for the card.

Integration (needs the RPC cache, lives in `environment.mjs`):

- `tdEnvFetchTripEnvelope(state, opts)` — bounded cluster fetch + aggregate,
  stored on `window.__tdTripEnvelope`.
- `tdEnvForecastCellParams(lat, lon)` — the ONE params shape for a route cell
  (deliberately not `tdEnvLocCacheParams`, which keys a PLACE by coords *and*
  name; measuring that shape would report every cell missing).
- `tdEnvTripForecastCoverage(state)` — fresh / stale / missing per cluster.
- `tdEnvTripForecastNeedsRefresh(state)` — the ↻ gate (false with no transport,
  so the control is never a dead click).
- `tdEnvRefreshTripForecast(canvasEl, state)` — fetch the gaps + the shown place,
  recompute, re-derive; resolves to the coverage measured AFTER.

## Scenario catalogue

Every scenario is a point on four axes. The envelope's behaviour must be
*defined* on all of them, not just the happy middle.

| Axis | Values |
|---|---|
| **Lead time (T)** | starting now · in 1–3 d · within horizon (≤5–7 d) · near edge (5–16 d) · beyond horizon (>16 d) |
| **Duration (D)** | sub-day · 1 day · 2–3 d · 4–7 d · 8–16 d · expedition (>16 d) |
| **Spread (S)** | single point · start+destination · few nodes · many waypoints (helpers) |
| **Phase (P)** | designing · deployed (not started) · in progress · overdue/completed |

### A. Designing (before the trip)

**S1 — Single point, starting now.** One location, no route. Fetch the latest
current forecast for that point. The envelope collapses to that point's today;
the strip is redundant with the card and may stay hidden. **Show:** the latest
forecast.

**S2 — Start + destination, starting now.** Two nodes, same day. One batched
call when the nodes are within the 50 km reuse radius, two when they are not.
**Show:** the envelope over both points for today; per-node detail for each, with
the shared reading labelled when the nodes reused one forecast.

**S3 — Start + destination, starting in 2 weeks.** The trip window is past the
~16-day horizon. **Fetch:** nothing useful — do not fabricate. **Show:** an
honest "beyond forecast" state plus seasonal/climate normals (the existing
deterministic seasonal fallback), with copy that says the forecast opens as the
start approaches. **Rule:** the envelope auto-refreshes when the start date
enters the horizon.

**S4 — 2-week trip starting tomorrow, 3 destinations.** The core hard case.
Forecast covers ~days 1–5; days 6–14 are beyond the horizon. Two different
answers depending on the surface:
- **Envelope:** computed from the in-horizon samples (days 1–5, across all three
destinations *as reached*); `outOfRange` counts the later samples. The strip
notes "N beyond forecast".
- **Per-node detail:** a node reached inside the horizon shows its real
forecast at its ETA day; a node reached after it shows "beyond forecast".
**Rule:** never extend an in-horizon day's data to a later day — an ETA past the
horizon is out of range, full stop.

**S5 — Multi-day trip starting within the horizon.** The normal case: samples
spread evenly, each read at its ETA day, aggregated to the trip envelope
(implemented).

**S6 — Sub-day trip (a few hours) today.** Delegate to the existing sub-day
window aggregate (`WeatherHazards.aggregateSubDayWeather`) — the envelope is
day-grained and adds nothing. **Rule:** the envelope strip hides when the trip
is shorter than a day.

**S7 — No route geometry.** No `routeWaypoints`, so no samples. **Show:** the
existing single-location Conditions card only; no envelope strip.

**S8 — Weather plugin off / provider unreachable.** **Fetch:** none. **Show:**
the envelope strip hidden (never an "—" strip), and the trip score falls back
to the intensity heuristic exactly as it does today.

### B. During the trip (deployed / active)

**S9 — Trip starts.** Current location = start. The active trip shows *now*
weather for the start; the envelope still summarises the whole trip.

**S10 — Moving current location (the check-in question).** *Does the user have to
check in to move the active trip's current location?*

**Yes — an explicit check-in is the trigger, with GPS as an assist.** The app
already has the pieces: the Trip Route card's check-in row and `td_wp_checkins`
(route-scoped records that feed `PaceEngine.checkInPace`). Extend that record to
be the **progress pointer**:

- The active trip's "current location" = the **last checked-in node**, or the
  start until the first check-in.
- A check-in advances the pointer; the envelope re-anchors to the **remaining**
  route and drops days already past.
- **GPS assist (optional, never required):** when the user is within a small
  radius of the next node for a sustained moment, offer/auto-record the
  check-in. Auto-promotion must be conservative — never move the pointer far
  ahead on a single noisy fix.
- **Why not automatic-only:** off-trail detours, no signal, and battery all make
  pure-GPS progress unreliable; a manual check-in is the user's authority, and
  it doubles as the pace source the widgets already use.

**S10b — Per-day departure plan (the timeline's "when should I leave, each
day?").** The trip-level advice answers one question once: `recommendedDepart`
= sunrise at the *start* place on the *start* date, plus a buffer (0 for
high-effort activity, 15 min when that day is ≥ 28 °C, else 60), with camp =
sunset and return = the last day's sunset. That is right for a day trip and
wrong by day 3 of a 4-day trip: the sun times belong to the trailhead, the heat
buffer to the trailhead's weather, and nothing knows the user is behind.

`js/trip-day-plan.mjs` is the ONE per-day plan (pure: the caller injects the
clock and the sun-times function; no DOM, no sun math of its own). It decides,
per calendar day of the trip:

- **Sunrise from the day's own START point, sunset from its own END point**
  (`lat`/`lon` and `latEnd`/`lonEnd`) — the envelope's own day-slices
  (`tdTripEnvelopeEtaDay` over `__tdTripEnvelope.entries`) supply both, so day 3
  is advised for day 3's place. Sun times resolve through the canonical
  place-aware seam (`SkyDataService.computeSunTimesForDate`), then
  `TripTimeAdvisor.sunTimesFor`, then the designer's home-place date-only
  helper — never a second solar implementation.
- **The day's own stretch**: hours of work = that day's km ÷ the app's walking
  base (`PaceEngine.DEFAULT_BASE_KPH`, or a real check-in pace when one exists).
  A stretch that cannot fit in daylight starts EARLIER than sunrise (floor
  04:00) and says so; a start that still cannot close the gap reports
  `dayTooLong` instead of advising an impossible one.
- **The day's own heat** (its high, not the start day's) sets the buffer; rain
  and wind become advisory NOTES — a daily aggregate never moves the clock.
- **`endKind`**: `camp` mid-trip, `return` on the last day (and on a quick
  out-and-back or an overnight trip, per its shape).

**Deployed ≠ departed.** `mission_deployed_at` marks the trip LIVE;
`td_wp_checkins` marks real movement. While a live trip has not moved, the plan
is a **comparison** rather than a forecast: it reports the plan's own start
against the clock and where leaving NOW lands the day's end (after dark when it
lands past sunset) — no silent re-pin of the recommendation to "now", and the
depart row keeps that sentence even once the row itself re-pins to "Depart now"
(`_futureEvents`), because "the ideal window has passed" is the wrong thing to
tell someone standing at the trailhead.

Surfaces: the Weather Timeline (mini + full) renders it per day; the day roster
stamps each day's own start/camp/return and carries the plan object so a row can
name the day it is talking about.

**S11 — Horizon advances mid-trip.** A day that was "beyond forecast" at
deploy time comes into range. **Rule:** re-fetch the newly-in-range days on the
normal refresh cadence (or on check-in) and fill them in; the strip drops its
"beyond forecast" note as coverage grows.

**S12 — Deviation / skipped node.** The user checks in at a node that isn't the
next one (or skips ahead). **Rule:** the pointer jumps to the checked-in node;
the envelope recomputes over the remaining route from there. Skipped nodes'
forecasts are dropped, not kept.

**S13 — Overdue / completed.** Past the trip's end window, the envelope drops
past days and shows the completed/overdue state; no forward forecast beyond the
trip.

**S14 — Offline.** **Fetch:** none. **Show:** the last cached envelope with an
"as of …" timestamp (the same freshness contract the Conditions card already
uses); refresh on reconnect.

**S15 — Route deleted after deploy.** The envelope is persisted in the deployed
handoff (`tripEnvelope`), so the trip card still renders its weather even though
the saved route is gone — this is exactly why the envelope rides in the draft
instead of being recomputed from `routeId`.

### C. Cross-cutting rules

- **Never fabricate beyond the horizon.** Out-of-range samples are counted and
  labelled; they contribute nothing to `lo/hi/wind`.
- **Re-anchor on progress, not on wall-clock alone.** Check-ins move the
  remaining-route window; that is the difference between "the trip's weather"
  and "some place's weather".
- **One refresh cadence.** Fetch on the existing cache TTL, on explicit
  refresh, on reconnect, on check-in, and when the start enters the horizon.
- **Timezone.** ETAs and day boundaries are local to the trip; store the offset
  with the trip so "day 3" means the traveller's day 3.
- **Score.** Envelope hazards deduct once (never double-counted against the
  selected-location branch); beyond-horizon days never contribute penalties.

### Open decisions

1. **Check-in vs GPS by default** — recommend manual check-in as authoritative,
   GPS as a *suggestion* only (S10).
2. **Auto-refresh horizon window** — *resolved for the manual path:* a refresh
   fetches the **coverage gap** (missing + stale cells, plus the shown place),
   never the whole trip, so the question of when to re-fetch is answerable
   without a schedule. Still open: whether an app-open / reconnect event should
   trigger that same gap refresh automatically for a deployed trip.
3. **Expedition (>16 d)** — cap the envelope at the horizon and show normals for
   the rest, or withhold the envelope entirely for the far segment?
4. **Deviation without check-in** — if the user is clearly off-route (GPS) but
   never checks in, do we re-anchor automatically or stay on the plan?

## Non-goals

- Per-waypoint weather for helper samples (explicitly not useful).
- A weather raster/overlay on the route map.
- Sub-day (hourly) envelope aggregation — the envelope is day-grained.
- Live re-routing of the trip when the user deviates (check-ins record progress;
  they do not rewrite the planned route).
