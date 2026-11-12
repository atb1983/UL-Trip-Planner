# Trip Itinerary Schedule Contract (timed stops + overnight camps)

**Status:** additive foundation (2026-11-12). Defines where explicit per-stop timing and overnight/camp itinerary data lives so surfaces can render a consistent ordered timeline when such data exists. This does **not** make per-stop scheduling or overnight camp planning fully authored yet; it provides the contract + storage + read seam.

## Purpose

TODO 146/234 need a way to represent:
- **Timed stops**: planned departure/arrival times for specific route points (start, intermediate stops, destination, return).
- **Overnight / camp itinerary**: which nights are spent on trail and where/when camp/pitch happens, as explicit schedule steps (not just derived day-plan advice).

Until now, timing in route surfaces was mostly derived (trip start/end, route duration/distance heuristics, `trip-day-plan` per-day advice) and no persisted per-stop schedule model existed.

## Storage / owner

- **Persisted in:** the deployed Trip Designer draft blob at `td_shell_designer_draft` (resolved via `window.tdDraftKey()` / `DESIGNER_DRAFT_KEY` seam). Same blob is synced/cached via existing draft save/read flows (`saveTripDraft` / `getTripDraft`, `AppCache`) because it is part of the draft object.
- **Single deploy writer:** `js/views/trip-designer/wiring.mjs` `createHandler` (builds the deployed draft). It copies `itinerarySchedule` from designer state when present (additive, optional). No other writer should invent a conflicting schedule; non-owner edits must go through the same draft/patch seams and preserve unknown schedule fields.
- **State field:** `state.itinerarySchedule` in `js/views/trip-designer/state.mjs` (designer in-memory state), additive optional.
- **Readers:** any surface that renders route/timeline/check-in context may read via `js/trip-itinerary-schedule.mjs` helpers (`readTripItinerarySchedule`, `scheduleStopForWaypoint`, etc.). Readers must treat absence/malformed data as "no explicit schedule" and fall back to existing derived timing behavior.

## Shape

Top-level draft field:

```js
draft.itinerarySchedule = {
  version: 1,
  // Optional explicit stop schedule entries, in route/itinerary order where possible.
  stops: [
    {
      // Identity: prefer stable waypoint/point id when available; fall back to route index.
      waypointId: 'wp-0' | 'wp-return' | '<id>', // optional string
      index: 0,                                  // optional 0-based route/waypoint index
      name: 'Trailhead',                         // optional display label
      kind: 'start' | 'stop' | 'destination' | 'return' | 'camp' | 'resupply' | 'checkpoint',
      // Explicit planned times (local intent). ISO 8601 with offset or local datetime string;
      // null/omitted means not explicitly scheduled.
      plannedDepartureAt: '2026-11-12T07:30:00',
      plannedArrivalAt: null,
      dayIndex: 0,                               // optional 0-based trip day
      notes: ''                                  // optional short note
    }
  ],
  // Optional explicit overnight/camp itinerary steps (supplements per-day advice).
  overnightCamps: [
    {
      nightIndex: 0,                             // 0 = first night on trail
      dayIndex: 0,                               // trip day the camp belongs to
      waypointId: 'wp-3',                        // optional associated waypoint/camp stop
      name: 'Lakeside camp',                     // optional
      plannedArriveBy: '2026-11-12T18:30:00',    // optional explicit camp/pitch-by time
      plannedDepartAt: '2026-11-13T07:00:00',    // optional next-morning departure
      notes: ''                                  // optional
    }
  ]
}
```

### First-class route/stop model fields (additive)

`draft.route.waypoints[]` entries may carry first-class schedule fields so timing can live with the stop/route model (and be preserved by route edits/imports that keep waypoint objects):

- `plannedDepartureAt` (or aliases `departureAt`, `scheduledDepartureAt`, `departAt`)
- `plannedArrivalAt` (or aliases `arrivalAt`, `scheduledArrivalAt`, `arriveAt`)
- `dayIndex`
- `kind`
- `scheduleNotes` (or `notes`)

When `itinerarySchedule` is derived, waypoint-level fields take precedence for matching stops; derived timing fills only missing values. Explicit `draft.itinerarySchedule` written by the owner remains authoritative for the schedule blob, but future authoring/model flows should keep waypoint fields and schedule entries consistent.

All fields are optional. Unknown fields must be preserved by readers/writers that copy the draft.

## Semantics

- **Explicit vs derived:** values in `itinerarySchedule` are explicit schedule data when present. Surfaces must label them as planned/scheduled when shown and must not fabricate explicit times; when absent, continue using existing best-effort derivations (start/end, route duration/leg distance ETAs, `trip-day-plan`) with current labeling.
- **Stop identity:** match by `waypointId` first (including special ids like `wp-return` where applicable), then by `index`, then best-effort by name. A schedule entry may apply even if route geometry changes slightly; surfaces should degrade gracefully if no matching waypoint exists.
- **Overnight camps:** `overnightCamps` describe explicit camp/pitch steps for overnight trips. They complement (do not replace) `trip-day-plan` advice and existing check-in/resupply markers. A camp can also be represented as a `kind: 'camp'` stop when tied to a waypoint.
- **Compatibility:** older drafts without `itinerarySchedule` remain valid. Adding the field must not break existing readers. No migration rewrite is required; missing/invalid schedule is treated as absent.

## Migration / evolution

- **Version:** `version: 1`. Future changes that alter meaning should bump version and keep readers tolerant of v1/absent.
- **Migration:** none required (additive optional field). If an authored schedule UI is added later, it should write this shape via the designer/wiring owner path.
- **Removal:** if deprecated, stop writing, keep readers tolerant for old drafts, and remove only after stored drafts age out per repo policy.

## Vertical slice (this change)

- Contract documented here.
- `wiring.mjs` persists `state.itinerarySchedule` into the deployed draft when present.
- `js/trip-itinerary-schedule.mjs` provides pure normalization/read helpers.
- `ActiveTripFullWidget` route timeline shows explicit planned departure/camp-pitch times from `itinerarySchedule` for matching stops/camps when data exists (falls back to existing derived timing otherwise).
