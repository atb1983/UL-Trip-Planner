# Celestial Outlook Data Sources

## Purpose

Document what the Celestial Outlook surface can show today, where each piece of data comes from, what is missing, and what would be required to fill the gaps.

## Current architecture

| Layer | File | Responsibility |
|---|---|---|
| Browser panel | `src/panels/CelestialOutlookPanel.mjs` | Renders events + a small sun/moon times block |
| Detail markup | `src/components/CelestialOutlookPanel.html` | Mini-stats, next-up list, sky tiles, detail view |
| Service | `src/services/AstroEventsService.mjs` | Fetches + caches astronomical events |
| Presenter | `src/presenters/AstroEventsPresenter.mjs` | `getForecast()` returns events for the UI |
| Sky helper | `src/services/SkyDataService.mjs` | Reads sunrise/sunset/moon phase/illumination from many fallback sources |
| Storage | `localStorage td_astro_events_v3` | Persisted IPGeolocation payload used by some consumers |
| Server RPC | `server/rpc/astro.js` | `getAstroEventsData` allowlist + presenter delegation |

## Data we already have

| Sky Map field | Source in our code | Notes |
|---|---|---|
| Sunrise | OpenWeatherMap `sys.sunrise` / IPGeolocation astronomy | Already normalized in `WeatherService` and `SkyDataService` |
| Sunset | OpenWeatherMap `sys.sunset` / IPGeolocation astronomy | Same as above |
| Moon phase name | `LunarUtils` / `EnvironmentUtils` | Used by `SkyDataService`, `LunarPhasePresenter`, and the Celestial panel |
| Moon illumination % | `LunarUtils.lunarIllum()` | Same path as phase |
| Moonrise / moonset | OpenWeatherMap `current.moonrise/moonset` + `LunarUtils.lunarRiseSet()` | Multiple fallbacks already exist |
| Golden hour | OpenWeatherMap + `SkyDataService` fallback | Surfaces in some widgets today |
| Daylight duration | Computable from sunrise/sunset | Not currently rendered in Celestial Outlook |
| Eclipses | IPGeolocation Astronomy API | Parsed and surfaced as events |
| Meteor showers | astronomy-engine + annual almanac | Already computed in `_computeRealUpcomingEvents()` |
| Planet conjunctions | astronomy-engine | Computed, but currently filtered out of Celestial Outlook |
| NEO close approaches | NASA NeoWs | Already shown in the events list |

## Data we do NOT have yet

| Sky Map field | Status | Rough effort |
|---|---|---|
| Solar noon | Not exposed by OpenWeatherMap; IPGeolocation returns it but we do not parse it | Small IPGeolocation payload expansion |
| Sun azimuth at rise/set | IPGeolocation returns `sun_azimuth`; we discard it | Small payload expansion + UI row |
| Sun altitude at solar noon | IPGeolocation returns `sun_altitude`; we discard it | Small payload expansion + UI row |
| Civil / nautical / astronomical twilight begin/end | IPGeolocation returns `morning.*` / `evening.*` twilight fields; we discard them | Medium payload expansion + UI section |
| Blue hour begin/end | Same IPGeolocation source; we discard it | Small if twilight block is already added |
| Moon azimuth / altitude / distance / parallactic angle | IPGeolocation returns them; we only keep phase + illumination today | Medium payload expansion |
| Moon age / fraction | `LunarUtils.lunarFrac()` exists; age in days is not formatted for display | Small formatter addition |
| Moon highest-point time/altitude | Not in current sources | Medium: needs dedicated moon-altitude computation |
| Night begin / midnight | IPGeolocation returns `night_begin` and `mid_night`; we discard them | Small payload expansion |
| Dark-sky duration / best observing window | Computable from twilight + moon illumination, but not currently computed | Medium logic addition |
| Sun declination / celestial-pole altitude | Not in current APIs | Harder: needs dedicated sun-position math |
| Planet altitudes | Not in current APIs | Harder: needs star-chart / planet-position provider |
| Named deep-sky objects (NGC 7000, M 39, etc.) | Not in current APIs | Harder: needs star-catalog / planetarium API |

## The quick wins

The IPGeolocation Astronomy API already returns most of the missing sun/moon positional data. Right now `AstroEventsService.fetchEvents()` only uses that API to detect eclipses. The rest of the payload is ignored.

A single targeted change in `src/services/AstroEventsService.mjs` can parse and persist:

- `sun_azimuth`, `sun_altitude`, `sun_distance`, `solar_noon`, `day_length`
- `moon_azimuth`, `moon_altitude`, `moon_distance`, `moon_parallactic_angle`, `moon_angle`, `moon_status`
- `morning.*` and `evening.*` twilight / golden-hour / blue-hour windows
- `night_begin`, `night_end`, `mid_night`

Then `SkyDataService.readSkyData()` and `CelestialOutlookPanel` can surface those fields without any new API key or provider.

## API options for the harder fields

| Missing group | Option A | Option B | Notes |
|---|---|---|---|
| Planet altitudes / deep-sky positions | External planetarium API / star catalog | astronomy-engine extended computation | No existing provider in the app today |
| Sun declination / celestial-pole altitude | astronomy-engine sun-position math | New sun-position helper | astronomy-engine is already a dependency |
| Moon highest point | Dedicated moon-altitude sweep over the night | Accept IPGeolocation moon altitude as proxy | Proxy is usually good enough for UX |

## Recommendation

1. **Do not add a new API key requirement** for the quick wins.
2. Re-use the existing `IPGEOLOCATION_KEY` and expand the astronomy payload parsing in `AstroEventsService.mjs`.
3. Add a small `_parseAstronomyPayload()` helper that returns a normalized `{ sun, moon, twilight, night }` object.
4. Persist that object into `localStorage td_astro_events_v3` alongside the existing fields so all existing consumers (`SkyDataService`, `CelestialOutlookPanel`, `SkylineWidget`, `SkytimePanel`) can read the same enriched data.
5. For planet altitudes and deep-sky objects, file a follow-up proposal; those require either a new provider or a non-trivial local computation.

## Open questions

- Should the Celestial Outlook panel show all twilight windows, or only the most useful subset?
- Should we add a “Tonight’s sky” positional block (azimuth/altitude) or keep it event-focused?
- Do we want to show planet magnitudes/altitudes in the detail subpanel, or keep that in a future Planetarium view?
