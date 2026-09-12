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
  hazards: [{ key, icon, level, min, max }]
}
```

Hazard keys (`freeze`, `heat`, `wind`, `rain`) use the canonical thresholds in
`js/views/trip-designer/envelope.mjs` (`TD_ENV_HAZ`), which are kept in sync with
`TD_WT_HAZ` in `environment.mjs` and `WT_HAZ` in `WeatherTimelineWidget.mjs`.

### Cost

- **Dedupe by grid cell** (`tdTripEnvelopeCellKey`, 0.25° ≈ 27 km): close helper
  points collapse to one reading. Nearby waypoints share the same cell.
- **Bounded fetch**: one `getWeatherForecast` call per *unique cell* (≤ the
  sample cap), all through the existing cached RPC path (server-owned provider
  calls, `ttl`-cached). A 40-waypoint route still costs at most a handful of
  requests, and repeated visits cost none.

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
| Trip Designer Conditions card (`#td-env-envelope`) | the trip envelope strip: `lo–hi°C · wind · hazard chips` |
| Deployed-trip handoff (`td_shell_designer_draft.tripEnvelope`) | the envelope is persisted so downstream cards can reuse it without refetching |
| Conditions Preview (briefing panel) | reuses the same card template + envelope strip |

## API

Pure, testable (`globalThis`, bundled with the other Trip Designer helpers):

- `tdTripEnvelopeSamples(state, opts)` — evenly-spaced envelope samples.
- `tdTripEnvelopeNamedNodes(state, opts)` — start + destination + typed POIs.
- `tdTripEnvelopeEtaDay(state, distKm, paceKmh)` — ETA day index.
- `tdTripEnvelopeCellKey(lat, lon)` — grid-cell dedupe key.
- `tdTripEnvelopeAggregate(entries, thresholds)` — the envelope object.
- `tdTripEnvelopeHazards(reading, thresholds)` — hazard rows for one reading.
- `tdTripEnvelopeSummary(env)` — localized display strings for the card.

Integration (needs the RPC cache, lives in `environment.mjs`):

- `tdEnvFetchTripEnvelope(state, opts)` — bounded multi-cell fetch + aggregate,
  stored on `window.__tdTripEnvelope`.

## Non-goals

- Per-waypoint weather for helper samples (explicitly not useful).
- A weather raster/overlay on the route map.
- Sub-day (hourly) envelope aggregation — the envelope is day-grained.
