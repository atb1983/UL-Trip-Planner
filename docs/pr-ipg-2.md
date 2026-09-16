# PR-IPG-2: Replace ipgeolocation astronomy with local astronomy-engine computation

## Scope

Remove the `api.ipgeolocation.io/astronomy` API call from `AstroEventsService` and replace it with local computation using the existing `astronomy-engine` dependency.

## Files changed

| File | Change |
|---|---|
| `src/services/AstroEventsService.mjs` | Remove `/astronomy` fetch (line ~631). Rewrite `_parseAstronomyPayload` as a local computation function that uses `astronomy-engine` to compute sun/moon altitude, azimuth, twilight, golden hour, moon phase, etc. Preserve the same `enrichedSky` shape so all consumers are unaffected. |

## What stays the same

- The `enrichedSky` object shape — all existing consumers (`CelestialOutlookPanel`, `SkyDataService`, `NearEventsWidget`) read the same keys
- `localStorage td_astro_events_v3` schema — same fields, just computed locally instead of parsed from API response
- `getSunTimes()`, `computeHourDurations()`, and all other consumers — no changes needed

## What changes

- `fetchEvents()` no longer calls `api.ipgeolocation.io/astronomy`
- `_parseAstronomyPayload()` becomes a synchronous local computation (or a small async wrapper if astronomy-engine needs async)
- The 1.2s IP fallback timeout in `SetLocationPicker.doGps()` can be removed or repurposed (the fallback was a hardcoded NYC placeholder, not an actual IP lookup)

## astronomy-engine capabilities needed

| Field | astronomy-engine source |
|---|---|
| Sun altitude/azimuth | `Body.Sun` observer position |
| Moon altitude/azimuth/distance | `Body.Moon` observer position |
| Moon phase/illumination | `SearchMoonQuarter` or moon phase computation |
| Twilight times (civil/nautical/astronomical) | astronomy-engine twilight functions |
| Golden hour / blue hour | Derived from twilight + sun altitude thresholds |
| Day length / solar noon | Derived from sunrise/sunset twilight times |
| Moon parallactic angle | Computable from moon altitude + observer latitude |

## Risk

Medium — changes the primary data source for celestial events. Must ensure computed values match or exceed ipgeolocation accuracy.

## Validation

- `npm test` — all AstroEventsService tests pass
- `npm run lint` — no lint errors
- Verify `CelestialOutlookPanel` sun/moon times are unchanged (or improved) vs. current ipgeolocation values
- Verify `NearEventsWidget` observation targets still render correctly
- Compare computed twilight times against ipgeolocation for 5 test locations/dates — delta should be < 2 minutes
