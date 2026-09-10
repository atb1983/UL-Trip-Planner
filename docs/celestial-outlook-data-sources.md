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

## IPGeolocation Astronomy API — field-by-field audit

The API is already called by `AstroEventsService.fetchEvents()` (line 472). The response is rich but most fields are discarded. Here's exactly what we get vs. what we use.

### Full API response fields

| API field | Group | Currently parsed? | Stored in `enrichedSky`? | Used in UI? |
|---|---|---|---|---|
| `sunrise` | root | ✅ | — (via WeatherService) | ✅ Sun times |
| `sunset` | root | ✅ | — (via WeatherService) | ✅ Sun times |
| `solar_noon` | root | ✅ | `solarNoon` | ❌ Not rendered |
| `day_length` | root | ❌ Discarded | ❌ | ❌ |
| `sun_altitude` | root | ✅ | `sunAltitude` | ✅ CelestialOutlookPanel |
| `sun_azimuth` | root | ✅ | `sunAzimuth` | ✅ CelestialOutlookPanel |
| `sun_distance` | root | ❌ Discarded | ❌ | ❌ |
| `sun_status` | root | ❌ Discarded | ❌ | ❌ (polar day/night indicator) |
| `moonrise` | root | ✅ | — (via WeatherService) | ✅ Moon times |
| `moonset` | root | ✅ | — (via WeatherService) | ✅ Moon times |
| `moon_status` | root | ❌ Discarded | ❌ | ❌ (polar moon indicator) |
| `moon_phase` | root | ✅ | `moon.phase` | ✅ CelestialOutlookPanel |
| `moon_illumination_percentage` | root | ✅ | `moon.illumination` | ✅ CelestialOutlookPanel |
| `moon_altitude` | root | ✅ | `moon.altitude` | ✅ CelestialOutlookPanel |
| `moon_azimuth` | root | ✅ | `moon.azimuth` | ✅ CelestialOutlookPanel |
| `moon_distance` | root | ✅ | `moon.distance` | ❌ Not rendered |
| `moon_parallactic_angle` | root | ❌ Discarded | ❌ | ❌ |
| `moon_angle` | root | ❌ Discarded | ❌ | ❌ (angular size) |
| `night_begin` | root | ✅ | `night.start` | ❌ Not rendered |
| `night_end` | root | ✅ | `night.end` | ❌ Not rendered |
| `mid_night` | root | ❌ Discarded | ❌ | ❌ |
| `is_night` | root | ✅ | `night.isNight` | ❌ Not rendered |
| `morning.astronomical_twilight_begin` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.astronomical_twilight_end` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.nautical_twilight_begin` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.nautical_twilight_end` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.civil_twilight_begin` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.civil_twilight_end` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.blue_hour_begin` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.blue_hour_end` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.golden_hour_begin` | morning | ❌ Discarded | ❌ | ❌ |
| `morning.golden_hour_end` | morning | ❌ Discarded | ❌ | ❌ |
| `evening.golden_hour_begin` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.golden_hour_end` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.blue_hour_begin` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.blue_hour_end` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.civil_twilight_begin` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.civil_twilight_end` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.nautical_twilight_begin` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.nautical_twilight_end` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.astronomical_twilight_begin` | evening | ❌ Discarded | ❌ | ❌ |
| `evening.astronomical_twilight_end` | evening | ❌ Discarded | ❌ | ❌ |
| Solar eclipse | root | ✅ | — | ✅ Events list |
| Lunar eclipse | root | ✅ | — | ✅ Events list |

### Summary: 38 fields returned, 18 parsed, 9 actually used in UI

- **38** total fields in the API response (excluding location block)
- **18** currently parsed by `AstroEventsService.fetchEvents()` into `enrichedSky`
- **9** actually rendered in the UI (sunrise/sunset, moon phase/illumination/altitude/azimuth, sun altitude/azimuth, eclipses)
- **20** fields discarded at parse time (all twilight windows, golden/blue hour, parallactic angle, day length, moon distance, sun distance, midnight, etc.)
- **9** parsed but never rendered (solar noon, night begin/end, is_night, moon distance, sun azimuth — these go into `enrichedSky` but no widget reads them)

## The quick wins

The IPGeolocation Astronomy API already returns most of the missing sun/moon positional data. The API is already called in `AstroEventsService.fetchEvents()` (line 472) and the response is parsed into an `enrichedSky` object. However, many fields from the API response are discarded during parsing.

A single targeted change in `src/services/AstroEventsService.mjs` can expand the `enrichedSky` payload to include:

- `day_length` — daylight duration string (already in API response, not parsed)
- `sun_distance` — Earth-Sun distance in km (already in API response, not parsed)
- `sun_status` — polar day/night indicator (already in API response, not parsed)
- `moon_parallactic_angle` — useful for moon photography (already in API response, not parsed)
- `moon_angle` — moon's angular size (already in API response, not parsed)
- `moon_status` — polar moon indicator (already in API response, not parsed)
- `mid_night` — midnight time (already in API response, not parsed)
- `morning.*` and `evening.*` twilight / golden-hour / blue-hour windows — 12 fields (already in API response, not parsed)

**No new API call needed** — the data is already fetched but discarded. The `enrichedSky` object at line 490 of `AstroEventsService.mjs` is the single place to expand.

After expanding the payload, `SkyDataService.readSkyData()` and the UI widgets can surface these fields without any new API key or provider.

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
