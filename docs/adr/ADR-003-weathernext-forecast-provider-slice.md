# ADR-003 — WeatherNext forecast provider slice

- **Status:** Proposed — blocked on the access-shape confirmations in §6 before implementation.
- **Owner:** Engineering.
- **Date:** 2026-10-02.
- **Reference:** `src/services/weather-providers/IWeatherProvider.mjs`, `src/services/WeatherService.mjs`, `docs/trip-weather-envelope.md`, `docs/weather-live-fetch-unreachable-2026-09.md`, Google WeatherNext access-forecast guide (user's accepted application).

## Context

The app's live forecast arrives through exactly one provider: `OpenWeatherMapProvider` (OWM REST, per-user encrypted key via `getApiKey`/`user.apiKeys.openweather`), wrapped by `WeatherService` (constructor-injected provider, per-place TTL cache keyed on 3-decimal coordinates) and chosen once at boot in `ServiceRegistry.getWeatherService()` (`server/server.js`). Everything downstream — the `weather` RPC domain handler, the Conditions card, the trip-weather envelope, the gear engine — consumes only the **normalized** payload (`WeatherService._normalize` → days/hourly/`WeatherSlot`), never the provider or its key.

WeatherNext access was granted on 2026-10-02. It is an ML/NWP global forecast model delivered through **BigQuery / Earth Engine / GCS-Zarr** — gridded ensemble statistics, not a REST point-forecast API. The provider seam (`IWeatherProvider` + the throwing `BaseWeatherProvider`) was built for exactly this swap; the work is a new server-side provider plus a normalization adapter, not an endpoint change.

## Decision

A second provider behind the existing seam, server-side only, with an operator-level switch. Six parts:

1. **Server-only module.** The provider lives in `server/` (e.g. `server/weather/WeatherNextProvider.mjs`) and is registered on the server context like other server services — **not** in `src/services/weather-providers/`, which is browser-mirrored and a Google Cloud client must never ship to the browser bundle. Selected in `getWeatherService()`; the RPC handlers are untouched.

2. **Contract.** Implements `IWeatherProvider`. `fetch(location)` returns an **OWM-shaped envelope** `{ current, forecast: { list, city } }` synthesized from WeatherNext rows: each `list` item carries `dt` plus a `main`-shaped block, and `current` carries `name`, `id`, `dt`, `sys.sunrise/sunset` and `rain` — because `WeatherInteractor._normalize` (astro data, day processing, recent-precipitation detection) walks exactly those paths today and stays unchanged. `formatSlot(block)` normalizes one synthesized block to a `WeatherSlot` (the provider owns the translation, as the interface intends). `reverseGeocode` stays on the existing OWM/Nominatim path — WeatherNext has no geocoder. Optional `airPollution`/`dailyForecast16` answer `null` (callers already degrade on unsupported).

3. **Field mapping** — the operational data the app needs:

   | App needs | WeatherNext field | Notes |
   |---|---|---|
   | temp | `temperature_2m_mean` | verify units — public tables store Kelvin in some versions |
   | rain | `total_precipitation_mean` | mm accumulation per step |
   | wind / windDeg | `wind_speed_10m_mean` / `wind_direction_10m_mean` | direct |
   | humidity | `relative_humidity_2m_mean` | direct |
   | pressure | `msl_pressure_mean` | minor surface |
   | feels_like | — | derive (heat-index / wind-chill approximation) |
   | condition | — | derive from precipitation |
   | sunrise/sunset | — | `TripTimeAdvisor.sunTimesFor` (the app already owns the NOAA calculator) |
   | uvi, clouds | — | **not provided** → those surfaces paint `--`; no field invention |

4. **"Now" conditions: hybrid.** WeatherNext is a forecast model with no observed current state, so the "now" reading (the `current` slot, `recentRain`, isNight-now) comes from **OWM when its key exists**, with the forecast from WeatherNext. When OWM is absent, the nearest forecast step stands in for "now" and the current card says so. One provider-config read decides it; reversible.

5. **Switcher plumbing.** Operator-level env `WEATHER_PROVIDER=openweather|weathernext|auto` (default `auto`: weathernext when the Google credential is configured, else openweather). **Not** a per-user switcher in v1 — WeatherNext is a server credential, so a per-user toggle would really be "my OWM key vs the site's WeatherNext", which is a product decision recorded as a follow-up, not built now. The active engine is exposed in the masked provider-status DTO as `forecastEngine: 'openweather'|'weathernext'` so the UI can badge it — masked, no credential material.

6. **Cost/latency controls (fail closed).** Grid-snapped coordinates (0.1°), `forecast_time` window filters, **one batched query per envelope** (all route cells at once — the envelope fetches ~5 cells per trip), a BigQuery maximum-bytes-billed cap per query, and the existing per-place TTL cache as the primary defense. Latency is seconds vs OWM's ~200 ms; the app's loading states already cover cold fetches.

## Non-goals

Radar (WeatherNext has none — the app's radar is already provider-independent: RainViewer past-radar + Open-Meteo precipitation overlays); Earth Engine satellite imagery; per-user WeatherNext keys; geocoding via WeatherNext.

## Consequences

- New server dependency `@google-cloud/bigquery`; the service-account JSON is a server secret (env/secret manager, never per-user, never logged — same policy as `SESSION_SECRET`).
- Surfaces showing uvi/clouds degrade to `--` under WeatherNext.
- Google's WeatherNext terms must be checked for display attribution (OWM requires it; assume WeatherNext does too).
- Tests: provider unit tests over fixture rows (units, derived fields, batched-query shape), a `getWeatherService()` selection test (flag × credential matrix), and the `rpc-cache-policy` cross-check stays green (RPC methods unchanged).
- Rollback: remove the env flag → OWM default; no schema, storage, or RPC change to revert.

## 6. Open questions — confirm from the acceptance before implementing

1. Access shape: service account vs API key; is a direct REST endpoint available in the accepted tier (BigQuery is the documented default, not necessarily the only surface)?
2. Exact table/column names and units for the granted tier (the example's `temperature_2m_mean` et al., Kelvin vs Celsius).
3. Forecast horizon and step (hourly? 15 days?) and ensemble-percentile availability.
4. Quota/cost model (on-demand $/TB vs slots; any free-tier monthly allowance).
