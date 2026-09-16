# Celestial Outlook Data Sources

## Remaining PRs (2026-09-10)

Implementations landed this session: the enrichedSky quick wins, planet
altitude curves + deep-sky "Visible Tonight" (see
`docs/celestial-planet-altitudes-proposal.md`), and the Starlink fleet /
re-entry / pass-prediction pipeline below. Outstanding before this work is
considered shipped:

1. **i18n keys (EN + ES)** for all new strings (panel deep-sky + Starlink
   sections, Near Events satellite events, insights).
2. **InsightsWidget satellite-passes insight** — "Tonight's satellite
   passes" when `getStarlinkData` predicts passes.
3. **Validation** — run `npm test`, `npm run lint`, the window-namespace /
   gas-style / mirror-pair audits (baseline regenerated for the new
   `window.ObservationCatalog` + `window.StarlinkDataService` bridges),
   and `npm run build`.

## Remove IPGeolocation.io dependency (new)

The app currently requires two API keys: OpenWeather (weather + geocoding)
and IPGeolocation (astronomy data + IP geolocation fallback). The IPGeolocation
key is **not needed** for the core “My location” flow — that uses browser-native
geolocation + OpenWeather reverse geocoding.

The only real ipgeolocation.io API call is `AstroEventsService.fetchEvents()`
which fetches `/astronomy` for sun/moon/twilight data. This can be replaced
with local computation using the existing `astronomy-engine` dependency.

See `docs/celestial-outlook-remove-ipgeolocation-proposal.md` for the full
analysis, desktop/mobile flow breakdown, and 5-PR removal plan.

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
| Constellation catalogue | `src/services/CelestialCatalogue.mjs` | Shared constellation/grade catalogue + `resolveSunTimes()` for the Celestial & Sky card (`CelestialWidget`) and inspector (`CelestialFullWidget`); reads the same sun/moon sources as the panel so the surfaces cannot disagree |
| Storage | `localStorage td_astro_events_v3` | Persisted IPGeolocation payload used by some consumers (also read by `CelestialCatalogue.resolveSunTimes`) |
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
| `midnight` | root | ❌ Discarded | ❌ | ❌ |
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
| `solar_eclipse` | root | ✅ | — | ✅ Events list |
| `lunar_eclipse` | root | ✅ | — | ✅ Events list |

### Summary: 44 fields returned, 14 parsed into `enrichedSky`, 6 rendered from `enrichedSky`

- **44** total fields/entries in the API response table (excluding location block)
- **14** currently parsed by `AstroEventsService.fetchEvents()` into `enrichedSky`: `sunAltitude`, `sunAzimuth`, `solarNoon`, `twilight.{astronomical,nautical,civil}`, `moon.{altitude,azimuth,distance,phase,illumination}`, `night.{start,end,isNight}`
- **6** actually rendered from `enrichedSky` in the UI: sun altitude/azimuth, moon phase/illumination/altitude/azimuth
- **27** fields discarded at parse time: `day_length`, `sun_distance`, `sun_status`, `moon_parallactic_angle`, `moon_angle`, `moon_status`, `midnight`, all 10 `morning.*` twilight/golden/blue-hour fields, all 10 `evening.*` twilight/golden/blue-hour fields
- **5** parsed into `enrichedSky` but never rendered: `solarNoon`, `night.start`, `night.end`, `night.isNight`, `moon.distance`
- Sunrise/sunset/moonrise/moonset are parsed from the API but routed through the WeatherService/SkyDataService path, not through `enrichedSky`.

## The quick wins

The IPGeolocation Astronomy API already returns most of the missing sun/moon positional data. The API is already called in `AstroEventsService.fetchEvents()` (line 472) and the response is parsed into an `enrichedSky` object. However, many fields from the API response are discarded during parsing.

A single targeted change in `src/services/AstroEventsService.mjs` expanded the `enrichedSky` payload (lines 490–520) to include:

- `dayLength`, `sunDistance`, `sunStatus` — daylight duration, Earth-Sun distance, polar day/night indicator
- `moonParallacticAngle`, `moonAngle`, `moonStatus` — moon photography angle, angular size, polar moon indicator
- `midnight` — local midnight timestamp
- `morning.*` and `evening.*` — all 20 twilight/golden-hour/blue-hour begin/end timestamps

**No new API call needed** — the data is already fetched but discarded. The `enrichedSky` object at line 490 of `AstroEventsService.mjs` is the single place to expand.

After expanding the payload, `SkyDataService.readSkyData()` and the UI widgets can surface these fields without any new API key or provider.

### Golden-hour and blue-hour duration methods

`AstroEventsService.computeHourDurations(enrichedSky)` (added 2026-09-10) computes minute durations from the morning/evening begin/end timestamps:

- `goldenHours.morningMinutes` — morning golden-hour duration
- `goldenHours.eveningMinutes` — evening golden-hour duration
- `blueHours.morningMinutes` — morning blue-hour duration
- `blueHours.eveningMinutes` — evening blue-hour duration

Returns `{ morningMinutes: 0, eveningMinutes: 0 }` for each window when the timestamps are missing or unparseable. Consumers: `CelestialOutlookPanel`, `NearEventsWidget`, or any widget that wants to display "Golden hour: 28 min".

## API options for the harder fields

| Missing group | Option A | Option B | Notes |
|---|---|---|---|
| Planet altitudes / deep-sky positions | External planetarium API / star catalog | astronomy-engine extended computation | No existing provider in the app today |
| Sun declination / celestial-pole altitude | astronomy-engine sun-position math | New sun-position helper | astronomy-engine is already a dependency |
| Moon highest point | Dedicated moon-altitude sweep over the night | Accept IPGeolocation moon altitude as proxy | Proxy is usually good enough for UX |

## Recommendation

1. **Do not add a new API key requirement** for the quick wins.
2. Re-use the existing `IPGEOLOCATION_KEY` and expand the astronomy payload parsing in `AstroEventsService.mjs`.
3. The `enrichedSky` expansion is done (2026-09-10): morning/evening twilight/golden/blue-hour fields, `dayLength`, `sunDistance`, `sunStatus`, `moonParallacticAngle`, `moonAngle`, `moonStatus`, `midnight` are now parsed inline in `fetchEvents()`.
4. `computeHourDurations(enrichedSky)` computes golden-hour and blue-hour durations in minutes from the parsed timestamps.
5. For planet altitudes and deep-sky objects, file a follow-up proposal; those require either a new provider or a non-trivial local computation.

## Open questions

- Should the Celestial Outlook panel show all twilight windows, or only the most useful subset?
- Should we add a "Tonight's sky" positional block (azimuth/altitude) or keep it event-focused?
- Do we want to show planet magnitudes/altitudes in the detail subpanel, or keep that in a future Planetarium view?

---

## Starlink satellite data — implemented (2026-09-10)

### What Starlink data is now shown

| Card | Description | Source (as built) | Status |
|---|---|---|---|
| **Fleet stats** | Total launched, currently in orbit, re-entered | CelesTrak SATCAT `records.php?NAME=STARLINK&FORMAT=JSON&MAX=20000` (includes decayed objects) | ✅ implemented |
| **Upcoming re-entries** | Starlink objects currently predicted to decay (fireball-class) | CelesTrak `gp.php?SPECIAL=DECAYING&FORMAT=JSON` filtered to `STARLINK*` | ✅ implemented |
| **Pass predictions** | Best Starlink passes over the user's location in the next 24h | CelesTrak TLE group + `sgp4` npm package (SGP4 propagation) | ✅ implemented |
| **Next launch** | Scheduled Starlink launches visible from the user's location | NextSpaceflight / SpaceX manifest (scrape or API) | ❌ not implemented — deferred (external manifest scraping; no clean API) |
| **Train tracker** | Recent launch clusters (before orbit raising) — the brightest "satellite trains" | CelesTrak `GROUP=starlink` + launch date filter | ❌ not implemented — deferred (needs LAUNCH_DATE cross-reference + brightness model) |

### Public APIs (no auth required — as built)

| Provider | Endpoint | Notes |
|---|---|---|
| **CelesTrak SATCAT** | `https://celestrak.org/satcat/records.php?NAME=STARLINK&FORMAT=JSON&MAX=20000` | Full Starlink catalog **including decayed objects** (the `GROUP=starlink` feed excludes them). Has `OBJECT_TYPE`, `LAUNCH_DATE`, `DECAY_DATE`. Response ~4.5MB. |
| **CelesTrak TLE** | `https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=TLE` | Two-line element sets (~10.7k sats, ~1.8MB) for SGP4 propagation. **Note:** `FORMAT=JSON` on `gp.php` returns no data for this group; use TLE + parse. |
| **CelesTrak DECAYING** | `https://celestrak.org/NORAD/elements/gp.php?SPECIAL=DECAYING&FORMAT=JSON` | Objects currently predicted to decay (imminent re-entries). ~113 objects total, ~44 Starlink. |
| **Jonathan McDowell** | `planet4589.org` | Still the most accurate curated fleet counts; not wired — SATCAT covers it. |
| **Space-Track.org** | `https://www.space-track.org/` | Not wired (needs free account auth). |
| **NextSpaceflight** | `https://nextspaceflight.com/launches` | Not wired (train tracker + next-launch deferred). |

### Implementation approach (as built)

**Server-owned service — `server/services/StarlinkDataService.js` (CommonJS):**
1. **Fleet stats:** fetch the full SATCAT STARLINK-name feed (12h in-memory cache); count payloads (`OBJECT_TYPE === 'PAY'`) by `DECAY_DATE` presence → `{ total, inOrbit, reEntered, lastUpdated }`.
2. **Re-entries:** from the DECAYING feed, keep `STARLINK*` objects (the SATCAT decay column only lists already-decayed objects, not imminent ones). Returns name + NORAD ID + epoch, top 8.
3. **Pass predictions:** fetch the TLE group (2h in-process TLE cache), then run a **two-phase SGP4 scan** to keep cost bounded:
   - Coarse: 5-min grid over the next 24h for all ~10.7k sats, gate on elevation > 3°.
   - Fine: 20s refinement inside each candidate window, tracking peak elevation / azimuth / time above 10°.
   - Filter: peak elevation ≥ 10°, observer sun elevation < −6° (darkness), and satellite sunlit (Earth-shadow cylinder test).
   - Result: top 8 passes `{ name, noradId, timeMs, time, maxElev, azimuth, durationMin }`, cached per rounded 0.5° lat/lon cell for 6h.
   - Full-fidelity sweep would be ~10s; the coarse/fine split lands at ~3–4s for a cold cache.
4. **Transport:** all fetches go through `server/external-http.js` (bounded timeouts, response-size caps, retries, redacted logging). No ad hoc fetch.
5. **RPC:** `getStarlinkData(lat, lon)` — allowlisted in `server/rpc-schemas.js` (reuses `latLonArgs`), claimed by the astro domain handler (`server/rpc/astro.js`), lazy singleton injected in `server.js`.

**Browser service — `src/services/StarlinkDataService.mjs`:**
- Calls `window.cachedRpc('getStarlinkData', lat, lon, { ttl })` (policy: 12h client TTL, public, deduped).
- Persists a local snapshot (`td_starlink_data_v1`) so the panel renders instantly on revisit and degrades gracefully offline.
- Attaches the documented `window.StarlinkDataService` bridge; loaded in `index-shell.html`.

**UI surfaces:**
- **CelestialOutlookPanel** — fleet stats card (Launched / In orbit / Re-entered) + next passes (name, time, peak altitude, compass direction, duration) + re-entry list. Placeholder filled async on mount; cached snapshot renders on first paint. The cached passes/re-entries are also promoted into the panel's shared event collection as `satellite` events, so they appear in the chart/grid/table views and under the **Starlink** filter chip and Type group (a cold first-ever open has no snapshot → no satellite rows until the next mount, when the async fetch has written the cache).
- **NearEventsFullWidget** — retired (2026-09). Its near-events list is gone; the Celestial Outlook panel above is now the single sky surface (the retired panel's Starlink passes/re-entries lived in its own event list, and the dashboard `NearEventsWidget` card taps through to the Celestial inspector panel).
- **InsightsWidget** — "Tonight's satellite passes" insight (🚧 in progress).

### Open questions (deferred)

- Fleet-wide stats (launched since inception) vs. only tonight's passes — **both** are shown.
- Train tracking by launch date — deferred; pass predictions cover the visible-passes use case.
- Catalog refresh cadence — SATCAT 12h, TLEs 2h (CelesTrak's update cadence), passes 6h per location cell. Real-time TLEs are available on a shorter poll if wanted.
