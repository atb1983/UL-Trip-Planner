# Weather Providers

**Status:** implemented, including the WeatherNext source (selectable from the Weather settings panel — see [WeatherNext](#weathernext-google-bigquery))
**Owner:** Engineering
**Last updated:** 2026-10-02

This document is the single source of truth for the weather layer: the provider abstraction, every built-in provider, the normalization contract, the trip-weather envelope, cache behavior, and the decision record that brought WeatherNext into the app.

---

## Table of contents

1. [Decision record](#decision-record)
2. [Architecture](#architecture)
3. [Provider contract](#provider-contract)
4. [OpenWeatherMap (default live)](#openweathermap-default-live)
5. [Mock (dev / test / demo)](#mock-dev--test--demo)
6. [WeatherNext (Google BigQuery)](#weathernext-google-bigquery)
7. [Normalization contract](#normalization-contract)
8. [Trip weather envelope](#trip-weather-envelope)
9. [Cache behavior](#cache-behavior)
10. [How to add a new provider](#how-to-add-a-new-provider)
11. [Operational notes](#operational-notes)

---

## Decision record

**What changed:** A second live provider was added behind the existing `IWeatherProvider` seam. The app previously had exactly one live provider — OpenWeatherMap (OWM) — and a synthetic Mock provider for dev/test. WeatherNext (Google DeepMind's ML/NWP global forecast, delivered through BigQuery) is now available as an optional second live source.

**Why the existing seam:** The provider abstraction (`IWeatherProvider` + `BaseWeatherProvider` + `WeatherInteractor.getProvider()`) was built in P6.0 precisely so a new forecast backend could be added without touching any consumer. Every surface — the Conditions card, the trip-weather envelope, the gear engine, the Forecast widget — reads only the **normalized** payload. It does not know which provider answered.

**What changed after the provider landed:** A switcher now exists. The **Weather settings** panel (`src/panels/WeatherConfigPanel.mjs`) lets the user choose the app's weather source — OpenWeatherMap (`live`) or WeatherNext (`weathernext`) — and persists the pick under `td_weather_source` (that panel is the key's one owner). Every weather surface passes the `'auto'` sentinel, which `js/cached-rpc.mjs` resolves through `window.getWeatherSource()` to the user's choice, so one pick moves the whole app. `getProvider(mode)` routes `'weathernext'` to the provider. All other modes behave exactly as before.

**Where WeatherNext fits:** OWM remains the default for day-to-day trip planning (~200 ms latency, free tier, per-user keys). WeatherNext is an optional research-grade layer: ensemble statistics, global coverage, no per-user key required (server-side service account). It is best suited for trips where the extra forecast horizon or probabilistic data is useful, not as a replacement for OWM's speed and simplicity.

**How WeatherNext was integrated:** The provider lives in `src/services/weather-providers/WeatherNextProvider.mjs` alongside OWM and Mock. It is **browser-safe by construction**: its `disabled` getter checks for `APP_CONSTANTS.WEATHER_NEXT.PROJECT_ID` and a valid server-installed access token (`globalThis.getWeatherNextAccessToken`). In the browser, both are absent, so `fetch()` returns `null` at the top and no Google Cloud code is ever reached. Server-side, `server/server.js` installs the token getter, which reads `GOOGLE_APPLICATION_CREDENTIALS`, builds a JWT assertion, exchanges it for a Bearer token, and caches it until expiry.

**Rollback:** Remove the `'weathernext'` branch from `WeatherInteractor.getProvider()` in `src/services/WeatherService.mjs`. OWM remains the default. No schema, storage, or RPC change to revert.

---

## Architecture

```
Client (widget / panel / RPC call)
  → /api/rpc weather domain handler
    → WeatherService.getWeatherData()
      → IWeatherProvider.fetch(location)
        → [OpenWeatherMap | Mock | WeatherNext]
```

### Key files

| Concern | File |
|---|---|
| Interface (JSDoc) | `src/services/weather-providers/IWeatherProvider.mjs` |
| Abstract base | `src/services/weather-providers/BaseWeatherProvider.mjs` |
| OpenWeatherMap provider | `src/services/weather-providers/OpenWeatherMapProvider.mjs` |
| Mock provider | `src/services/weather-providers/MockWeatherProvider.mjs` |
| WeatherNext provider | `src/services/weather-providers/WeatherNextProvider.mjs` |
| Factory + cache | `src/services/WeatherService.mjs` (`WeatherInteractor`) |
| DI wrapper | `src/services/WeatherService.mjs` (`WeatherService` class) |
| Server auth seams | `server/server.js` |
| RPC handler | `server/rpc/weather.js` |

### Provider selection

`WeatherInteractor.getProvider(mode)` returns the provider for a given mode string:

| Mode | Provider | When used |
|---|---|---|
| `'mock'` | `MockWeatherProvider` | Dev/test, demo scenarios |
| `'manual'` | Falls through to `WeatherInteractor` manual synthesis | User-entered temperature bucket |
| `'live'` | `OpenWeatherMapProvider` | Default live forecast |
| `'weathernext'` | `WeatherNextProvider` | Google WeatherNext BigQuery |
| `'auto'` (client sentinel) | resolved by `js/cached-rpc.mjs` to the user's pick | Every shipped weather surface |

The active mode is passed by the client in every `getWeatherForecast` / `getCurrentWeather` RPC call. The server does not choose for the client — the caller decides which source to ask. In practice the caller passes the `'auto'` sentinel and `js/cached-rpc.mjs` resolves it to the user's persisted choice (`window.getWeatherSource()` → `td_weather_source`, owned by `WeatherConfigPanel`); a caller may still pass an explicit mode, which is honored verbatim.

---

## Provider contract

Every provider must implement three methods:

| Method | Returns | Purpose |
|---|---|---|
| `fetch(location)` | `{ current, forecast } \| null` | Raw weather data. `null` when the provider is disabled. |
| `formatSlot(match, isRealTime)` | `WeatherSlot` | Normalize one raw forecast block to the canonical shape. |
| `reverseGeocode(lat, lon)` | `string` | Human-readable location name. |

`fetch()` **must not throw** when the provider is disabled. Return `null` so `WeatherInteractor.getWeatherData` can fall back to the demo path cleanly.

The provider can return data in **any raw shape**. `WeatherInteractor._normalize(rawData, provider)` reshapes it into the canonical payload. The only hard requirement is that `formatSlot()` can walk whatever `fetch()` returns.

---

## OpenWeatherMap (default live)

**File:** `src/services/weather-providers/OpenWeatherMapProvider.mjs`

The production live weather provider. Calls the OpenWeatherMap 2.5 API.

**Endpoints used:**
- `/data/2.5/weather` — current conditions
- `/data/2.5/forecast` — 5-day / 3-hour forecast
- `/geo/1.0/direct` — forward geocoding (preferred when key exists)
- `/geo/1.0/reverse` — reverse geocoding
- `/data/2.5/air_pollution` — air quality (optional)
- `/data/2.5/forecast/daily?cnt=16` — 16-day daily forecast (optional)
- Nominatim (OpenStreetMap) fallback for geocoding when OWM direct misses

**Auth:** Per-user encrypted API key stored in `user.apiKeys.openweather`. Resolved through `getApiKey('OPENWEATHER_KEY')` which reads the user's stored key (decrypted per-request by `server/utils/api-key-crypto.js`), falling back to the `OPENWEATHER_KEY` env var for developer accounts.

**Latency:** ~50–200 ms per call. Two sequential calls per forecast fetch (current + 5-day).

**Rate limits:** OWM free tier: 60 calls/minute, 1,000,000 calls/month. The app's per-place TTL cache (default 6 hours) keeps actual call volume low.

**Limitations:**
- The `/data/2.5/forecast` endpoint returns exactly 40 blocks (5 days × 8 per day). There is no query parameter to limit it to fewer days, so the envelope always receives the full 5-day window and discards days beyond its horizon internally.
- The separate `/data/2.5/forecast/daily?cnt=16` endpoint returns one daily summary per day (no intra-day blocks), so it cannot feed the envelope's `_processForecastDays` directly. It is available as `dailyForecast16()` but is not currently consumed by the trip envelope.
- No ensemble statistics or probabilistic forecasts.
- UV index (`uvi`) is only available via the paid One Call API; the 2.5 endpoints return `null` for `uvi`.
- Geocoding can miss small places; falls back to Nominatim.

**Configuration:**

| Env var / storage | Purpose |
|---|---|
| `OPENWEATHER_KEY` | Developer fallback key (server env) |
| `user.apiKeys.openweather` | Per-user encrypted key (set via the app's API key UI) |

No operator-level env vars are required — OWM is the default and works as soon as any key is present.

---

## Mock (dev / test / demo)

**File:** `src/services/weather-providers/MockWeatherProvider.mjs`

Generates deterministic synthetic weather data for eight scenarios:

| Scenario | Description |
|---|---|
| `clear` | Baseline, passing clouds |
| `bad` | Intermittent rain cells |
| `cold` | Freezing (−7…−1 °C), snow showers |
| `verycold` | Alpine night (−13…−7 °C), light snow + wind |
| `windy` | Strong sustained winds |
| `extreme` | Storm cells + survival windows |
| `night` | Cold + clear, starts at night |
| `heat` | Extreme heatwave (peak ~38°C) |

**Auth:** None. No network calls.

**Latency:** Negligible (in-process generation).

**Limitations:**
- Not real weather. Never shown to production users unless the live provider is disabled and no user key is configured (the app shows a "Demo" badge in that case).
- Scenario selection is per-location deterministic (same place always gets the same scenario until the user overrides it via the topbar dropdown).

**Configuration:** No configuration. The demo scenario can be overridden by setting `td_weather_mock_scenario` in localStorage, or by passing `mockScenario` in the RPC call.

**Selecting it as a source (developer only, 2026-12-02).** The Weather settings
panel offers `mock` beside the two live providers **to developer accounts only**,
and picking it renders a scenario pill whose popover lists the table above. The
choice is persisted under `td_weather_mock_scenario` — the key
`WeatherDemoState` reads first — so every weather surface rehearses the same
scenario, and the client cache is invalidated for both weather methods.
Enforcement is server-side: `server/rpc/weather.js` resolves `mode: 'mock'`
against the account (`isDeveloperUser`), and a non-developer, a missing mock
service, or a failing identity lookup all fall back to `live`. The synthetic
service is built lazily in `server/server.js` (`getMockWeatherService`) and never
receives a provider key.

---

## WeatherNext (Google BigQuery)

**File:** `src/services/weather-providers/WeatherNextProvider.mjs`

Queries the **WeatherNext 3** dataset (Google DeepMind global ensemble forecast) hosted on BigQuery. Uses the 0.1° gridded table (`weathernext_3_0_0_0p1deg`) which provides 19 surface variables at hourly lead times up to 360 hours.

**Reachability — a user picks it, and the server says whether it can be picked.** The Weather settings panel (`WeatherConfigPanel`) renders a **Weather source** radio group and owns `td_weather_source`; `window.getWeatherSource()` is its canonical reader. Every weather surface (the Forecast widget + full panel, the Active Trip hero, the topbar pill, the Conditions envelope) calls `cachedRpc('getWeatherForecast' | 'getCurrentWeather', loc, 'auto', false)`, and `js/cached-rpc.mjs` resolves `'auto'` to the user's pick before the RPC leaves the browser — one seam, so no surface carries its own copy of the rule. Selecting a source also invalidates `getCurrentWeather` / `getWeatherForecast` in the client cache (which is keyed by method + place, **not** by source) and emits `weather:source`.

**Availability is probed, not assumed.** The `getWeatherSources` RPC (weather domain handler) reports `{ sources: [{ id, available }] }`. `live` is available when the boot WeatherService's provider is not disabled; `weathernext` is available when the server-side provider is not disabled (PROJECT_ID + DATASET_ID set and an access token obtainable). Only a boolean crosses the wire — project id, dataset name and the service-account path stay server-side. The panel marks an unavailable source **Not configured** and disables it, except when it is the user's *current* pick: a disabled-and-checked radio would trap the user, so the current selection always stays selectable. The probe is a read-only server-config report and is deliberately **not** cached (`NOT_CACHEABLE`).

**Auth:** Server-side service account. `server/server.js` reads `GOOGLE_APPLICATION_CREDENTIALS` (path to a JSON service account key), creates a JWT assertion with `https://www.googleapis.com/auth/bigquery` scope, exchanges it for a Bearer token at `https://oauth2.googleapis.com/token`, and caches it until expiry. The token is exposed to the provider via `globalThis.getWeatherNextAccessToken`.

The service account must have `bigquery.read` permission on the dataset linked from the WeatherNext Analytics Hub listing.

**Data access pattern:**

1. Provider builds a bounding-box WKT polygon around the requested lat/lon (±0.05°).
2. Queries the latest `init_time` partition (the most recent forecast run).
3. Filters rows by `ST_INTERSECTS(geography_polygon, <bbox>)`.
4. Returns hourly rows up to `MAX_HOURS` (default 120h / 5 days, configurable).
5. Rows are normalized into the OWM-shaped `{ current, forecast }` envelope.

**SQL shape:**

```sql
SELECT
  UNIX_SECONDS(f.time) AS forecast_time,
  f.hours AS forecast_hour,
  f.temperature_2m_mean AS temp_k,
  f.temperature_2m_p50 AS temp_p50_k,
  f.temperature_2m_p10 AS temp_p10_k,
  f.temperature_2m_p90 AS temp_p90_k,
  f.wind_speed_10m_mean AS wind_mps,
  f.total_precipitation_1hr_mean * 1000 AS precip_mm_hr,
  f.relative_humidity_2m_mean AS rel_humidity_pct,
  f.cape_mean AS cape_jkg
FROM `PROJECT.DATASET.TABLE` AS t,
  t.forecast AS f
WHERE
  t.init_time = (SELECT MAX(init_time) FROM `PROJECT.DATASET.TABLE` WHERE init_time <= CURRENT_TIMESTAMP())
  AND ST_INTERSECTS(t.geography_polygon, ST_GEOGFROMTEXT('<bbox>'))
  AND f.hours <= MAX_HOURS
ORDER BY f.time ASC
```

The `_k` aliases are Kelvin: the SQL is a **raw projection**, and the provider's `_kToC` is the ONE place a temperature is converted. (Subtracting `273.15` here as well double-converted every reading to ≈ −261 °C.)

**Field mapping:**

| App needs | WeatherNext field | Notes |
|---|---|---|
| temp | `temperature_2m_mean` | Converted from Kelvin to °C in provider |
| feels_like | `temperature_2m_p50` | p50 ensemble percentile, K → °C |
| rain | `total_precipitation_1hr_mean` | mm/hr accumulation per step |
| wind | `wind_speed_10m_mean` | m/s → kph conversion in provider |
| humidity | `relative_humidity_2m_mean` | direct % |
| condition | derived | From precip + wind + temp thresholds |
| sunrise/sunset | derived | Fixed 06:00/20:00 offsets from forecast step |
| uvi | not provided | Surfaces paint `--` |
| clouds | derived | precip > 0.2 mm/hr → 80%, else 20% |
| tempMin/tempMax | derived | ±2°C from temp for the step |

**Latency:** ~200–800 ms per query (BigQuery REST API round-trip). Cold queries on a fresh partition can be slower; warm queries on cached partitions are faster. The 6-hour TTL cache means a second request for the same place hits the in-process cache, not BigQuery.

**Cost:** On-demand BigQuery pricing is ~$5/TB scanned. A single point query with partition pruning and column selection scans a few KB, so each query costs less than $0.001. The TTL cache is the primary cost control.

**Limitations:**
- No real-time "now" observations. WeatherNext is a forecast model. The `current` slot is the forecast step **nearest to now**, not an observed reading. There is no hybrid: `getProvider(mode)` resolves to exactly one provider per request, so a `'weathernext'` request gets WeatherNext for both current and forecast, and a `'live'` request gets OWM for both.
- No geocoding. `reverseGeocode` returns a `lat, lon` string.
- No air pollution, no 16-day daily forecast. `airPollution()` and `dailyForecast16()` return `null`.
- UV index and cloud cover are not directly provided. The provider derives clouds from precipitation threshold and sets `uvi: null` — surfaces that display UV paint `--`.
- Condition labels (`Clear`, `Rain`, `Storm`, etc.) are derived heuristically from temperature, precipitation, and wind. They are not model output.
- Sunrise/sunset are approximated as fixed offsets from the forecast step. For accurate solar times, the app's `TripTimeAdvisor.sunTimesFor` is used elsewhere.
- The 0.1° grid means a query returns one cell per step — not a point observation. A bbox of ±0.05° ensures the requested point falls inside the cell.
- BigQuery REST API responses larger than the `maxResults` cap (500 rows) would need pagination. A 5-day hourly query returns at most 120 rows, so this is not a practical limit today.
- If the BigQuery query times out (`timeoutMs: 30000`) or returns a `jobReference` instead of rows (very large result sets), the provider currently returns `null`. A poll loop on `jobs.getQueryResults` would be needed to handle that case — this is the likely follow-up once a real GCP project is available for testing.

**Configuration:**

| Env var | Config key | Required | Default |
|---|---|---|---|
| `WEATHER_NEXT_PROJECT_ID` | `APP_CONSTANTS.WEATHER_NEXT.PROJECT_ID` | yes (to enable) | — |
| `WEATHER_NEXT_DATASET_ID` | `APP_CONSTANTS.WEATHER_NEXT.DATASET_ID` | yes (to enable) | — |
| `WEATHER_NEXT_TABLE` | `TABLE` | no | `weathernext_3_0_0_0p1deg` |
| `WEATHER_NEXT_MAX_HOURS` | `MAX_HOURS` | no | `120` |
| `GOOGLE_APPLICATION_CREDENTIALS` | — | yes (for auth) | — |

These names are declared in `.env.example`. `src/utils/Config.mjs` reads them into `APP_CONSTANTS.WEATHER_NEXT` on the server through its `readEnv` helper; in the browser `process` does not exist, so every value falls back to its default (empty project/dataset) and the provider stays disabled — which is what keeps the BigQuery path off the client. Project and dataset must be set **together** (`server/env-contract.js` fails a half-configured pair, because a partial config only ever reports itself disabled).

The provider is **disabled** when `PROJECT_ID`, `DATASET_ID`, or a valid access token is missing. When disabled, `fetch()` returns `null` and the existing demo/mock fallback in `WeatherInteractor.getWeatherData` takes over — same behavior as OWM with no key.

**Attribution:** Historic experimental data is licensed under CC BY 4.0. Real-time experimental data is under the GDM Real-Time Weather Forecasting Experimental Data Terms of Use. The app's Terms/About must disclose both. If the provider is active, the UI should display an attribution line near the forecast.

---

## Normalization contract

All providers return raw data in their own shape. `WeatherInteractor._normalize(rawData, provider)` converts any provider's output into the canonical payload:

```js
{
  location: string,           // place name
  cityId: number,
  dt: number,                 // current reading Unix timestamp
  moonPhase: number,
  isNight: boolean,
  moonrise: string, moonset: string,
  tzOffset: number,
  sunrise: string, sunset: string,
  sunriseRaw: number, sunsetRaw: number,
  lastUpdated: string, lastUpdatedRaw: number, // provider's observation time
  fetchedAt: number,          // epoch ms when this app fetched the payload
  days: Day[],                // 5 days, each with hourly/peak/cold/start slots
  current: WeatherSlot,       // flattened current conditions
  astroEvents: []
}
```

Each `Day` has:
- `dateLabel`, `weekday`, `dt`
- `peak`, `cold`, `start` — `WeatherSlot` objects for the day's thermal extremes and start block
- `hourly: { slot: WeatherSlot, time: string, dt: number, delta: number }[]`
- `sunrise`, `sunset`, `sunriseRaw`, `sunsetRaw`
- `moonrise`, `moonset`, `moonPhase`
- `actualHigh`, `actualLow` — the day's true range from the blocks (+ current reading for today)

`WeatherSlot` is the canonical unit every UI surface consumes:

```js
{
  dt: number,           // Unix timestamp
  temp: number,         // °C, integer
  feel: string,         // "Feels like X°C"
  wind: number,         // kph, integer
  windDeg: number,      // 0–359°
  gust: number | null,  // kph
  rain: number,         // 0–100 (% probability)
  precipMm: number | null,  // mm of liquid precipitation per 3h block
  snowMm: number | null,    // mm of snow per 3h block
  visibility: number | null, // metres (fog < 1000)
  clouds: number,       // 0–100 (%)
  uvi: number | null,   // UV index
  humidity: number,     // 0–100 (%)
  condition: string,    // "Clear", "Rain", etc.
  thermalIcon: string,  // "🔥" / "🧊" / "🌡️"
  tempMin: number | null,
  tempMax: number | null
}
```

A provider's `formatSlot()` is the ONLY place that translates raw API fields into this shape. If a provider doesn't have a field (e.g. WeatherNext has no `uvi`), it returns `null` and the UI renders `--`.

### Amount vs probability (`precipMm`, `snowMm`)

`rain` is a **probability** — "will it rain" — and it cannot answer "how hard". The amount fields carry that second question and are deliberately separate:

| Field | Unit | Source | Null means |
|---|---|---|---|
| `rain` | % (0–100) | OWM `pop × 100` | — |
| `precipMm` | mm per **3h block** | OWM `rain["3h"]` (current reading: `rain["1h"] × 3`, so every consumer compares one unit); WeatherNext `precip_mm_hr × 3` | no amount was measured — **not** 0 mm |
| `snowMm` | mm per 3h block | OWM `snow["3h"]`; WeatherNext derives it from the same total when the block is sub-zero | no snow was stated |
| `visibility` | **metres** | OWM `/weather` `visibility` (forecast blocks carry none) | not measured |

Consumers that read the amount: the Trip Designer's Conditions card, the Active Trip score (bounded amount penalty beside the probability one, `PRECIP_THRESH`), the hero chips, the factual hazard rows, the Weather Detail warnings, the Weather Timeline's peak row, the Insights advisories, the trip envelope (`precipHi` / `actionable.precipMm`, raised as its own `precip` hazard), and the Gear Pack (`ctx.precipMm`, which feeds the engine's amount tier: `rain.advisoryMinMm` forces the shell, `rain.criticalMinMm` promotes it to the Full Technical Shell and adds the pack-liner role). Each of those treats a missing value as "not measured" and falls back to probability-only behaviour — never as zero.

**In the Trip Designer (one answer per line):** the Conditions rain tile keeps `60–80%` on its value line and states the amount on its own second line (`8 mm`), because a `· 8 mm` suffix under a percentage reads as a second probability. The wind tile follows the same shape: the steady wind on the value line, the scope's peak gust beneath it (`Gusts 38 km/h`, `designer.env.gusts`) — a provider that states no gust hides that line rather than printing `0`. Both sub-lines follow the card's SCOPE: the current slot on Now, the selected day's peak on a day, the window's peak on Trip (`tdEnvWindowAggregate` / `tdEnvDayAggregate` / `aggregateSubDayWeather` expose `gustHi` / `gust` for exactly this). In Quick Risks, a heavy-rain row carries its own `· 8 mm`, and a block whose CHANCE stays under 60% while its volume reaches 5 mm gets a row of its own (`Heavy rain volume up to 12 mm around 14:00`, `designer.env.risk.precipVol`) instead of borrowing a probability it does not have. The whole-trip strip adds `💧 8 mm` beside its wind reading, and each day chip states that day's own `chance · amount` in its accessible name while its visible label stays the one-line `D1 WED`. The card's own aggregates carry the peak: `tdEnvWindowAggregate` (day slots **and** hourly blocks) and `tdEnvDayAggregate` both expose `precipMm`, `null` when the payload states none. `WeatherHazards.aggregateSubDayWeather` exposes `precipMm`/`snowMm` the same way. The envelope's `precip` hazard uses the 💧 glyph (the chance row owns 🌧️), so a card that renders hazards as bare icons never prints one route's rain twice.

---

## Trip weather envelope

**Status:** implemented (Trip Designer Conditions card)
**Owner:** Trip Designer (`js/views/trip-designer/envelope.mjs`)

### Problem

While designing a trip the user needs one thing: **what weather should I plan for across the whole trip?** — the coldest low, warmest high, peak wind and the hazards worth packing for. That is the answer for a short trip today, and it is still the answer for a week-long trip.

Three things make "just forecast the waypoints" the wrong shape:

1. **Most waypoints are helpers.** A calculated route carries many dense sample points (close together, usually id-named). Their individual weather is noise.
2. **Only a few points are meaningful.** Cities, water sources, camps, summits — the points a user names and cares about.
3. **Time moves.** Today's forecast for waypoint A is irrelevant if the trip reaches waypoint B in three days. Each point must be sampled **when you are there**, not now.

### Design

The unit of a forecast is **(point, day)** — a point on the route, at the day the trip is there. Everything else is derived from that.

#### Two tiers

| Tier | Members | Purpose |
|---|---|---|
| **Envelope samples** | up to `TD_ENV_MAX_SAMPLES` (5) points spread evenly by along-route distance, always including the start and end | a robust min/max over the route; anonymous — never a UI chip |
| **Named nodes** | start + destination + notable waypoints (those carrying a `pointType`) | per-place detail at the point the user cares about |

A waypoint is **notable** when it carries a `pointType` (the shared `RouteUiHelpers.POINT_TYPES` catalog: water, camp, summit, shelter, food, hazard, landmark, viewpoint, trailhead). Dense helper samples carry no type and never become nodes. Names vs ids are a presentation artifact and are **never** used to classify.

#### Time coupling

Each sample has an ETA day derived from its along-route distance, the trip's pace and its start date:

```
dayIndex = floor((alongRouteKm / paceKmh) / 24)
```

The sample is read from the forecast **for that day**, so a week-long trip is correct rather than today's weather projected forward.

#### Lead time — the second axis of trust

The card has always tracked **age** (how long since we fetched). It said nothing about **lead time** (how far the day is from now), and the two are not the same question:

| Reading | Age | Lead | Trustworthy? |
|---|---|---|---|
| tomorrow, fetched a minute ago | fresh | 1 day | yes |
| tomorrow, fetched 9 hours ago | stale | 1 day | yes — still the best number that exists |
| day 14, fetched a minute ago | fresh | 14 days | **no** |

Re-fetching a far day buys freshness, not accuracy. So each entry is stamped with a tier by `tdTripEnvelopeLeadTier(state, dayIndex)`:

- `actionable` — inside `TD_ENV_ACTIONABLE_LEAD_DAYS` (5). This is what the gear checklist is built from.
- `watch` — past it. The reading stays in the whole-trip range, in the hazard list and on the card; it just does not choose the gear.

An **undateable** trip (no usable `startDate`) returns `actionable`: an unmeasurable lead time must never be the reason a cold night leaves the checklist. Entries with no `tier` field count as actionable for the same reason.

The horizon number has exactly one owner — `TD_ENV_ACTIONABLE_LEAD_DAYS` in `envelope.mjs`, exposed as `tdTripEnvelopeActionableLeadDays()`, which the gear pack *asks* rather than re-declaring (the two-source weather bugs all came from a second copy of a rule).

#### Aggregation

`tdTripEnvelopeAggregate(entries)` folds `(sample, day)` readings into:

```js
{
  lo, hi,                       // coldest low / warmest high across the trip
  wind, windLo, windHi,         // peak wind (km/h) + its range
  rainLo, rainHi,               // precipitation-probability range
  precipLo, precipHi,           // precipitation-AMOUNT range (mm per 3h block)
  humLo, humHi,
  days,                         // number of distinct trip days covered
  samples,                      // number of samples that contributed
  outOfRange,                   // samples whose ETA is past the forecast horizon
  // the actionable lead-time tier — the SAME readings, near days only:
  actionable: { lo, hi, wind, rain, precipMm, days, entries },
  clusters,                     // distinct forecasts fetched
  shared,                       // places reading a forecast that is not their own
  hazards: [{ key, icon, level, min, max }],
  basis,                        // 'forecast' | 'mixed' | 'normals' | 'complete'
  entries,                      // per-sample readings (for tdTripEnvelopeRemaining)
  reanchored?, dropped?         // set when re-anchored after a check-in
}
```

`lo`/`hi` stay the WHOLE trip (far days included) so the advisory surfaces lose nothing; `actionable` is the narrower band the packing list is built from. `clusters` and `shared` are **derived** from the entries, so a re-anchored envelope keeps them true.

`precipHi` / `actionable.precipMm` are the AMOUNT half of the rain band (mm per 3h block, the `WeatherSlot` unit) and travel beside the probability for the reason given above: a 20% chance of 12 mm is a soaking, an 80% chance of 0.4 mm is not. A reading that states no amount contributes nothing (an envelope never invents a `precipHi`), and when the amount crosses `TD_ENV_HAZ.precipMm` (5 mm) the hazard list gains its own `precip` row — distinct from the probability-driven `rain` row, so the card says WHICH question the route fails.

Hazard keys (`freeze`, `heat`, `wind`, `rain`) use the canonical thresholds in `js/views/trip-designer/envelope.mjs` (`TD_ENV_HAZ`), which are kept in sync with `TD_WT_HAZ` in `environment.mjs` and `WT_HAZ` in `WeatherTimelineWidget.mjs`.

#### What pins the two rules that matter most

`TripDesignerView.tests.js` carries an **end-to-end** group for the junction these two rules meet at: it mounts a week-long, five-location trip starting in three days, lets the designer publish its own envelope from a stubbed forecast (one cell per place, a −9 °C cold snap on the last day), and then loads the REAL `GearPackCore.mjs` into its own vm context **over the designer's `window`** to ask what band the pack would choose. It asserts all four facts at once: the whole-trip range keeps the cold snap, the hazards and the warning list carry it as an advisory, the card names the near-window band, and the pack packs for the near days. Mutation-proved in both halves — remove the lead-time tier and **9** assertions fail (the pack reads −9 °C); make the pack read `env.lo`/`env.hi` instead of `env.actionable` and the **3** junction assertions fail.

#### Cost — reuse, and reuse that is stated

The unit of reuse is a **cluster**, not a grid cell. `tdTripEnvelopeClusters()` groups samples within `TD_ENV_REUSE_KM` (50 km) of a cluster's **anchor** and the cluster is fetched once, at the anchor's own coordinates.

- **Anchored, never chained.** Membership is tested against the anchor, not the previous sample: two 40 km hops must not collapse a 90 km route into one reading. Cluster keys are therefore deterministic for a trip, which is what makes the fetch and its cache entry reproducible.
- **The key is the point's own coordinates** (`tdTripEnvelopePointKey`), never a snapped grid cell — a snapped key would throw away the marker's true position in the request, and it would not match the entry the fetch writes.
- **Reuse is labelled.** An entry carries `sharedWith` / `sharedFrom`, and the card's footnote states "{n} nearby places share one forecast" — a range built from one place's weather looks identical to one built from four, so the card has to say which it is.
- **Bounded fetch**: one `getWeatherForecast` call per cluster (≤ the sample cap), through the existing cached RPC path. A 40-waypoint route costs at most a handful of requests, and repeating a visit costs none.

#### Coverage, and what a refresh fetches

"Does the place I am looking at have a forecast" and "has the TRIP got one for every route cell it reads" are different facts — the shown place can be fresh while three route cells have nothing. `tdEnvTripForecastCoverage(state)` answers the second, per cell:

- `fresh` — a device copy inside its declared TTL;
- `stale` — a copy that expired or aged out;
- `missing` — nothing on the device;
- `gaps` — stale + missing: exactly what a refresh has to fetch, and nothing more.

A trip wholly past the forecast horizon is **complete**, not a gap: no fetch can answer it, and a control that can only fail is not a control. The coverage measures the SAME params the envelope fetch sends (`tdEnvForecastCellParams`), so the thing measured is the thing written.

The card has ONE refresh control, so it refreshes the trip: `tdEnvRefreshTripForecast` fetches the gaps plus the shown place (through the card's own path, which owns the mirror write and the freshness stamp), then recomputes the envelope — and because the gap fetch has just written every cell, that recompute costs **no further network call**. Pressing it twice costs nothing the second time. The control's label/visibility/disabled state are re-derived on every paint from the freshness state and the coverage; the click wiring owns only what a click does.

#### Beyond the forecast horizon

A sample whose ETA day falls past the provider's horizon is counted in `outOfRange` and renders an honest "beyond forecast" state. Envelope figures are computed from the in-range samples only; no data is fabricated.

#### No map layer

Weather is **not** shown on the route map. The envelope is presented in the Conditions card (and any card that opts in) as text: a lo–hi range, peak wind, and hazard chips. This is deliberate — see the discussion in the task history; a map weather layer was explicitly ruled out of scope.

### Surfaces

| Surface | What it shows |
|---|---|
| Trip Designer Conditions card (`#td-env-envelope`) | the trip envelope strip: `lo–hi°C · wind · basis · out-of-range · shared reuse · near-day band` |
| Conditions card header chip (`#td-env-stale-badge`) | the card's ONE refresh control: the ↻ glyph and the status copy in one pill, visible for a stale shown payload, trip-wide coverage gaps, or whenever a refresh can act; its click refreshes the trip |
| Deployed-trip handoff (`td_shell_designer_draft.tripEnvelope`) | the envelope is persisted so downstream cards can reuse it without refetching |
| Conditions Preview (briefing panel) | reuses the same card template + envelope strip |
| Gear Pack (`_getWeather` in `GearPackCore.mjs`) | the checklist's band: the envelope's `actionable` half, unioned with the place-based sources |

### API

Pure, testable (`globalThis`, bundled with the other Trip Designer helpers):

- `tdTripEnvelopeSamples(state, opts)` — evenly-spaced envelope samples.
- `tdTripEnvelopeNamedNodes(state, opts)` — start + destination + typed POIs.
- `tdTripEnvelopeEtaDay(state, distKm, paceKmh)` — ETA day index.
- `tdTripEnvelopePointKey(lat, lon)` — the stable per-point identity (the cluster key AND the RPC argument).
- `tdTripEnvelopeClusters(samples, opts)` — the 50 km reuse clusters.
- `tdTripEnvelopeLeadDays(state, dayIndex)` — whole days from now to that trip day.
- `tdTripEnvelopeLeadTier(state, dayIndex)` — `'actionable'` | `'watch'`.
- `tdTripEnvelopeActionableLeadDays()` — the horizon, for other modules to ask.
- `tdTripEnvelopeAggregate(entries, thresholds)` — the envelope object; also carries `entries` (the per-sample readings) so a surface can re-anchor.
- `tdTripEnvelopeHazards(reading, thresholds)` — hazard rows for one reading.
- `tdTripEnvelopeSeasonalNormals(state, samples)` — the seasonal-normals fallback for a trip past the forecast horizon (`basis: 'normals'`).
- `tdTripEnvelopeResolve(forecastEnv, normalsEnv)` — picks the envelope and labels its basis (`forecast` / `mixed` / `normals`).
- `tdTripEnvelopeRemaining(env, checkins, opts)` — re-anchors to the remaining route after a check-in (drops the samples already walked).
- `tdTripEnvelopeSummary(env)` — localized display strings for the card.

Integration (needs the RPC cache, lives in `environment.mjs`):

- `tdEnvFetchTripEnvelope(state, opts)` — bounded cluster fetch + aggregate, stored on `window.__tdTripEnvelope`.
- `tdEnvForecastCellParams(lat, lon)` — the ONE params shape for a route cell (deliberately not `tdEnvLocCacheParams`, which keys a PLACE by coords *and* name; measuring that shape would report every cell missing).
- `tdEnvTripForecastCoverage(state)` — fresh / stale / missing per cluster.
- `tdEnvTripForecastNeedsRefresh(state)` — the ↻ gate (false with no transport, so the control is never a dead click).
- `tdEnvRefreshTripForecast(canvasEl, state)` — fetch the gaps + the shown place, recompute, re-derive; resolves to the coverage measured AFTER.

### Scenario catalogue

Every scenario is a point on four axes. The envelope's behaviour must be *defined* on all of them, not just the happy middle.

| Axis | Values |
|---|---|
| **Lead time (T)** | starting now · in 1–3 d · within horizon (≤5–7 d) · near edge (5–16 d) · beyond horizon (>16 d) |
| **Duration (D)** | sub-day · 1 day · 2–3 d · 4–7 d · 8–16 d · expedition (>16 d) |
| **Spread (S)** | single point · start+destination · few nodes · many waypoints (helpers) |
| **Phase (P)** | designing · deployed (not started) · in progress · overdue/completed |

#### A. Designing (before the trip)

**S1 — Single point, starting now.** One location, no route. Fetch the latest current forecast for that point. The envelope collapses to that point's today; the strip is redundant with the card and may stay hidden. **Show:** the latest forecast.

**S2 — Start + destination, starting now.** Two nodes, same day. One batched call when the nodes are within the 50 km reuse radius, two when they are not. **Show:** the envelope over both points for today; per-node detail for each, with the shared reading labelled when the nodes reused one forecast.

**S3 — Start + destination, starting in 2 weeks.** The trip window is past the ~16-day horizon. **Fetch:** nothing useful — do not fabricate. **Show:** an honest "beyond forecast" state plus seasonal/climate normals (the existing deterministic seasonal fallback), with copy that says the forecast opens as the start approaches. **Rule:** the envelope auto-refreshes when the start date enters the horizon.

**S4 — 2-week trip starting tomorrow, 3 destinations.** The core hard case. Forecast covers ~days 1–5; days 6–14 are beyond the horizon. Two different answers depending on the surface:
- **Envelope:** computed from the in-horizon samples (days 1–5, across all three destinations *as reached*); `outOfRange` counts the later samples. The strip notes "N beyond forecast".
- **Per-node detail:** a node reached inside the horizon shows its real forecast at its ETA day; a node reached after it shows "beyond forecast".
**Rule:** never extend an in-horizon day's data to a later day — an ETA past the horizon is out of range, full stop.

**S5 — Multi-day trip starting within the horizon.** The normal case: samples spread evenly, each read at its ETA day, aggregated to the trip envelope (implemented).

**S6 — Sub-day trip (a few hours) today.** Delegate to the existing sub-day window aggregate (`WeatherHazards.aggregateSubDayWeather`) — the envelope is day-grained and adds nothing. **Rule:** the envelope strip hides when the trip is shorter than a day.

**S7 — No route geometry.** No `routeWaypoints`, so no samples. **Show:** the existing single-location Conditions card only; no envelope strip.

**S8 — Weather plugin off / provider unreachable.** **Fetch:** none. **Show:** the envelope strip hidden (never an "—" strip), and the trip score falls back to the intensity heuristic exactly as it does today.

#### B. During the trip (deployed / active)

**S9 — Trip starts.** Current location = start. The active trip shows *now* weather for the start; the envelope still summarises the whole trip.

**S10 — Moving current location (the check-in question).** *Does the user have to check in to move the active trip's current location?*

**Yes — an explicit check-in is the trigger, with GPS as an assist.** The app already has the pieces: the Trip Route card's check-in row and `td_wp_checkins` (route-scoped records that feed `PaceEngine.checkInPace`). Extend that record to be the **progress pointer**:

- The active trip's "current location" = the **last checked-in node**, or the start until the first check-in.
- A check-in advances the pointer; the envelope re-anchors to the **remaining** route and drops days already past.
- **GPS assist (optional, never required):** when the user is within a small radius of the next node for a sustained moment, offer/auto-record the check-in. Auto-promotion must be conservative — never move the pointer far ahead on a single noisy fix.
- **Why not automatic-only:** off-trail detours, no signal, and battery all make pure-GPS progress unreliable; a manual check-in is the user's authority, and it doubles as the pace source the widgets already use.

**S10b — Per-day departure plan (the timeline's "when should I leave, each day?").** The trip-level advice answers one question once: `recommendedDepart` = sunrise at the *start* place on the *start* date, plus a buffer (0 for high-effort activity, 15 min when that day is ≥ 28 °C, else 60), with camp = sunset and return = the last day's sunset. That is right for a day trip and wrong by day 3 of a 4-day trip: the sun times belong to the trailhead, the heat buffer to the trailhead's weather, and nothing knows the user is behind.

`js/trip-day-plan.mjs` is the ONE per-day plan (pure: the caller injects the clock and the sun-times function; no DOM, no sun math of its own). It decides, per calendar day of the trip:

- **Sunrise from the day's own START point, sunset from its own END point** (`lat`/`lon` and `latEnd`/`lonEnd`) — the envelope's own day-slices (`tdTripEnvelopeEtaDay` over `__tdTripEnvelope.entries`) supply both, so day 3 is advised for day 3's place. Sun times resolve through the canonical place-aware seam (`SkyDataService.computeSunTimesForDate`), then `TripTimeAdvisor.sunTimesFor`, then the designer's home-place date-only helper — never a second solar implementation.
- **The day's own stretch**: hours of work = that day's km ÷ the app's walking base (`PaceEngine.DEFAULT_BASE_KPH`, or a real check-in pace when one exists). A stretch that cannot fit in daylight starts EARLIER than sunrise (floor 04:00) and says so; a start that still cannot close the gap reports `dayTooLong` instead of advising an impossible one.
- **The day's own heat** (its high, not the start day's) sets the buffer; rain and wind become advisory NOTES — a daily aggregate never moves the clock.
- **`endKind`**: `camp` mid-trip, `return` on the last day (and on a quick out-and-back or an overnight trip, per its shape).

**Deployed ≠ departed.** `mission_deployed_at` marks the trip LIVE; `td_wp_checkins` marks real movement. While a live trip has not moved, the plan is a **comparison** rather than a forecast: it reports the plan's own start against the clock and where leaving NOW lands the day's end (after dark when it lands past sunset) — no silent re-pin of the recommendation to "now", and the depart row keeps that sentence even once the row itself re-pins to "Best depart" (`_futureEvents`), because "the ideal window has passed" is the wrong thing to tell someone standing at the trailhead.

Surfaces: the Weather Timeline (mini + full) renders it per day; the day roster stamps each day's own start/camp/return and carries the plan object so a row can name the day it is talking about.

**S11 — Horizon advances mid-trip.** A day that was "beyond forecast" at deploy time comes into range. **Rule:** re-fetch the newly-in-range days on the normal refresh cadence (or on check-in) and fill them in; the strip drops its "beyond forecast" note as coverage grows.

**S12 — Deviation / skipped node.** The user checks in at a node that isn't the next one (or skips ahead). **Rule:** the pointer jumps to the checked-in node; the envelope recomputes over the remaining route from there. Skipped nodes' forecasts are dropped, not kept.

**S13 — Overdue / completed.** Past the trip's end window, the envelope drops past days and shows the completed/overdue state; no forward forecast beyond the trip.

**S14 — Offline.** **Fetch:** none. **Show:** the last cached envelope with an "as of …" timestamp (the same freshness contract the Conditions card already uses); refresh on reconnect.

**S15 — Route deleted after deploy.** The envelope is persisted in the deployed handoff (`tripEnvelope`), so the trip card still renders its weather even though the saved route is gone — this is exactly why the envelope rides in the draft instead of being recomputed from `routeId`.

#### C. Cross-cutting rules

- **Never fabricate beyond the horizon.** Out-of-range samples are counted and labelled; they contribute nothing to `lo/hi/wind`.
- **Re-anchor on progress, not on wall-clock alone.** Check-ins move the remaining-route window; that is the difference between "the trip's weather" and "some place's weather".
- **One refresh cadence.** Fetch on the existing cache TTL, on explicit refresh, on reconnect, on check-in, and when the start enters the horizon.
- **Timezone.** ETAs and day boundaries are local to the trip; store the offset with the trip so "day 3" means the traveller's day 3.
- **Score.** Envelope hazards deduct once (never double-counted against the selected-location branch); beyond-horizon days never contribute penalties.

#### Open decisions

1. **Check-in vs GPS by default** — recommend manual check-in as authoritative, GPS as a *suggestion* only (S10).
2. **Auto-refresh horizon window** — *resolved for the manual path:* a refresh fetches the **coverage gap** (missing + stale cells, plus the shown place), never the whole trip, so the question of when to re-fetch is answerable without a schedule. Still open: whether an app-open / reconnect event should trigger that same gap refresh automatically for a deployed trip.
3. **Expedition (>16 d)** — cap the envelope at the horizon and show normals for the rest, or withhold the envelope entirely for the far segment?
4. **Deviation without check-in** — if the user is clearly off-route (GPS) but never checks in, do we re-anchor automatically or stay on the plan?

### Non-goals

- Per-waypoint weather for helper samples (explicitly not useful).
- A weather raster/overlay on the route map.
- Sub-day (hourly) envelope aggregation — the envelope is day-grained.
- Live re-routing of the trip when the user deviates (check-ins record progress; they do not rewrite the planned route).

---

## Cache behavior

`WeatherInteractor` maintains a per-process TTL cache (`_weatherDataCache`) keyed by:

```
weather_v9_{type}_{placeKey}[_{scenario}]
```

Where:
- `{type}` is `mock`, `live`, or `weathernext`
- `{placeKey}` is `lat,lon` at 3-decimal precision (~110 m), or the normalized place name
- `{scenario}` is appended for mock/demo entries only

The cache is **shared by every user and every surface** in the process. A request for the same place within the TTL window (default 6 hours, configurable via `WeatherConfigPanel` → `td_weather_cache_ttl`) returns the cached payload without calling the provider.

The server-side `WeatherService` DI instance has its own per-instance cache with the same key shape. The disk-persistence opt-in (`WEATHER_CACHE_FILE`) writes the instance cache to a JSON file on every `put()` so a server restart doesn't cold-cache every request.

**Cache poisoning guard:** A payload with neither name nor coordinates is never cached (key would be `null`). This prevents the "My Location" collision between unrelated places that shipped in an earlier version.

**Operational history — cache key and transport:**

- The cache key was originally name-based (`'ws_' + (name || 'unknown')`), which collapsed every route cell with a missing or shared label (e.g. `'My Location'`) onto one entry for the whole TTL. It was changed to coordinate-based (`lat,lon` at 3-decimal precision) after that collision was measured in production. The demo scenario rides its own key suffix so a mock answer can never be served to a live caller. See `docs/weather-live-fetch-unreachable-2026-09.md` for the full postmortem.
- The provider's transport migrated from `Utils/Net.mjs` (a synchronous `child_process.execFileSync` curl wrapper that logged full request URLs including `appid=<user key>` to the server log on every failed fetch) to server-side RPC via `server/external-http.js`. The browser never calls the provider directly; it calls `/api/rpc` → `WeatherService` → provider, and the provider resolves `globalThis.httpFetch` only in the Node process where `server/server.js` installs it. The remaining follow-up is migrating `Utils/Net.mjs` itself to `server/external-http.js`; until then it is a legacy sync transport bounded by `--max-time` and a 10 MB `maxBuffer`.

---

## How to add a new provider

1. Create a new file in `src/services/weather-providers/` extending `BaseWeatherProvider`.
2. Implement `fetch(location)`, `formatSlot(match, isRealTime)`, and `reverseGeocode(lat, lon)`.
3. `fetch()` must return `null` when the provider is disabled (no API key, no credential, etc.) — never throw.
4. Return data in **any raw shape**; `_normalize` will reshape it. The only requirement is that `formatSlot()` can walk whatever `fetch()` returns.
5. Add the provider to the `import`/`export` block in `src/services/WeatherService.mjs`.
6. Add a new mode discriminator in `WeatherInteractor.getProvider(mode)`.
7. Add the mode to the cache key logic in `getWeatherData()` (the `type` variable).
8. If the provider needs server-side auth, install a `globalThis` seam in `server/server.js` (same pattern as `getWeatherNextAccessToken`). The provider must be safe to load in the browser — its `disabled` getter must return `true` when the seam is absent.
9. Add tests in `src/services/weather-providers.tests.js`: disabled-state short-circuit, `formatSlot` canonical shape, `reverseGeocode` behavior, and the static `|| {}` / `?? {}` source check.
10. Update this document.

---

## Operational notes

### Debugging

- Provider log prefix: `[WXN]` for WeatherNext, `[WEATHER]` for OWM, `[GEOCODE-OWM]` for OWM geocoding, `[AIRPOLL-OWM]` for air pollution, `[DAILY16-OWM]` for 16-day forecast.
- `data.rawOpenWeatherMapData` is attached to the normalized payload for debugging (even when WeatherNext is the provider — the field name is historical).
- `data.isDemo` is `true` when the active provider is disabled or when `weatherMode === 'mock'`.
- `data.demoScenario` carries the resolved mock scenario name when in demo mode.

### Disabled fallback

When the active provider returns `null` (disabled, network error, or empty result), `WeatherInteractor.getWeatherData` falls back to `WeatherDemoState.getMockProvider()` and serves deterministic synthetic data for the resolved demo scenario. The UI shows a "Demo" badge when `isDemo === true`.

### Security

- Service account keys are server secrets. `GOOGLE_APPLICATION_CREDENTIALS` is a file path — the JSON key material must not appear in logs, error messages, or client responses.
- BigQuery queries are parameterized by coordinates — no user-controlled string interpolation reaches the SQL beyond the bbox WKT (which is built from fixed-precision floats, not raw user input).
- The BigQuery REST API is called server-side only. The provider never ships to the browser bundle.

### Known limitations

| Limitation | Provider | Workaround / status |
|---|---|---|
| No UV index | WeatherNext | UI shows `--` |
| No air quality | WeatherNext | OWM air pollution endpoint not reachable from WeatherNext mode |
| No geocoding | WeatherNext | `reverseGeocode` returns `lat, lon` |
| Derived conditions may not match observed | WeatherNext | Heuristic mapping from precip/wind/temp |
| No real-time "now" observation | WeatherNext | None. `current` is the forecast step nearest to now; there is no OWM+WeatherNext hybrid (`getProvider(mode)` picks one provider per request) |
| 30s query timeout may be insufficient for large bboxes | WeatherNext | `timeoutMs` is configurable; poll loop on `jobs.getQueryResults` not yet implemented |
| OWM free-tier rate limits | OpenWeatherMap | TTL cache is the primary mitigation |

---

## Related

- `docs/weather-live-fetch-unreachable-2026-09.md` — the server-side auth seams (`getApiKey`, `httpFetch`) that make live weather reachable
- `src/services/weather-providers/IWeatherProvider.mjs` — the JSDoc interface contract
- `src/services/weather-providers/BaseWeatherProvider.mjs` — abstract base class
