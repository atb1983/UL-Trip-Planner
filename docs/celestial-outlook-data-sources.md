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
| Starlink satellite fleet stats (launched / in orbit / re-entered) | Not in current sources | Medium: public API integration |
| Starlink pass predictions (train visibility for user location) | Not in current sources | Medium: SGP4 propagation from TLE data |
| Upcoming Starlink re-entries (visible fireballs) | Not in current sources | Medium: public re-entry tracking data |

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
- Should we add a "Tonight's sky" positional block (azimuth/altitude) or keep it event-focused?
- Do we want to show planet magnitudes/altitudes in the detail subpanel, or keep that in a future Planetarium view?

---

## Starlink satellite data — proposed improvements

### What Starlink data could we show?

| Card | Description | Source |
|---|---|---|
| **Fleet stats** | Total launched, currently in orbit, deorbited/decayed | CelesTrak catalog, Space-Track.org, or Jonathan McDowell |
| **Upcoming re-entries** | Visible Starlink re-entries (fireball-class) over the next 7 days | CelesTrak GP catalog filtered by `DECAYED` status + imminent decay dates |
| **Pass predictions** | When Starlink satellites (or a recent train) are visible from the user's location | CelesTrak TLEs + SGP4 propagation |
| **Next launch** | Scheduled Starlink launches visible from the user's location | NextSpaceflight / SpaceX manifest (scrape or API) |
| **Train tracker** | Recent launch clusters (before orbit raising) — the brightest "satellite trains" | CelesTrak `GROUP=starlink` + launch date filter |

### Public APIs (no auth required)

| Provider | Endpoint | Notes |
|---|---|---|
| **CelesTrak** | `https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json` | Full catalog with TLEs, epoch, orbital elements, decay dates. Free, no auth. |
| **CelesTrak (TLE)** | `https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle` | Two-line element sets for SGP4 propagation. |
| **CelesTrak (status)** | Filter by `OBJECT_STATUS` in GP catalog | `ACTIVE` = in orbit, `DECAYED` = re-entered, `MISSING` = lost tracking. |
| **Jonathan McDowell** | `planet4589.org` | The most accurate Starlink fleet counts (launched / in orbit / deorbited / lost). Manually curated. Best source for summary stats. |
| **Space-Track.org** | `https://www.space-track.org/` | Full US Space Command catalog. Free account required. Has decay dates + launch dates. |
| **NextSpaceflight** | `https://nextspaceflight.com/launches` | Upcoming SpaceX launch manifest with dates and orbit info. Scrape-friendly. |

### Authenticated APIs (if deeper data needed)

| Provider | Auth | Notes |
|---|---|---|
| **Space-Track.org** | Free account (`/Ajax/Authenticate`) | More accurate decay dates than CelesTrak for edge cases. |
| **CelesTrak (analytics)** | None yet, but rate-limited | Bulk downloads may need rate-limit handling. |

### Implementation approach

**Fleet stats card** (quick win — no SGP4 needed):
1. Fetch CelesTrak Starlink catalog (JSON) once per day, cache in `localStorage`.
2. Count objects by `OBJECT_STATUS`: `ACTIVE` = in orbit, `DECAYED` = re-entered.
3. Add a `StarlinkDataService` (`src/services/StarlinkDataService.mjs`) that:
   - Fetches + caches the catalog (daily TTL).
   - Returns `{ total, inOrbit, reEntered, lastUpdated }`.
   - Exposes a `getReEntries(daysAhead)` method filtering objects with imminent `DECAY_DATE`.

**Re-entry predictions** (medium effort):
1. Filter catalog for objects where `DECAY_DATE` is within the next 7 days.
2. Cross-reference with user location for visibility (re-entry fireballs are visible over a ~500km radius from the ground track).
3. Surface as events in the NearEventsFullWidget alongside meteors and eclipses.

**Pass predictions** (harder — needs SGP4):
1. Port or use an existing JS SGP4 propagator (e.g. `sgp4` npm package, or a lightweight inline implementation).
2. For each Starlink satellite, propagate orbit to the next 24h from the user's lat/lon.
3. Filter for passes where altitude > 10° and sun is below horizon (satellite illuminated by sun, user in darkness).
4. Surface as events in NearEventsFullWidget with pass time + max altitude + direction.

### Integration points

| Surface | What to show |
|---|---|
| **NearEventsFullWidget** | "Starlink train visible" event when a recent launch cluster passes overhead; re-entry fireball events |
| **CelestialOutlookPanel** | Fleet stats summary card (total launched / in orbit / re-entered) |
| **InsightsWidget** | "Tonight's satellite passes" insight when Starlink passes are predicted |
| **SkylineWidget / SkytimePanel** | Starlink pass times alongside sunrise/sunset/moonrise |

### Open questions

- Do we want to show fleet-wide stats (total launched since inception) or only tonight's pass predictions?
- Should we track individual Starlink trains by launch date, or group all "recent (< 30 days) launches" as one "train" category?
- How often should the catalog refresh? (Daily is sufficient for fleet stats; pass predictions need real-time TLEs.)
