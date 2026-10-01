# Live weather is unreachable from the browser — 2026-09

**Status: RESOLVED (superseded) — the finding was real, and the fix is a
transport change, not a browser one.** Both delegation seams this document
traces are now installed server-side, in `server/server.js`:

```js
// :116 — the live provider ALWAYS read this, and nothing had installed it, so
//        a user WITH a stored key still got scenario-shaped mock data.
globalThis.getApiKey = envKeyGetApiKey;      // Utils/EnvKey.mjs (ALS-aware)
// :120 — the 500/empty shell this document is about.
globalThis.httpFetch = envHttpFetch;         // Utils/Net.mjs
```

So the live read is reachable, and it is reachable **from the server**: the
browser calls `/api/rpc` → the `weather` domain handler → `WeatherService` →
the provider, which resolves `httpFetch` in the Node process where the seam
exists. The "browser never makes the call" framing still holds — the browser
never should, which is the point of the RPC boundary.

Two consequences that belong to the NEXT reader of this pipeline:

1. **The cache is process-wide and keyed by place — that matters more than it
   looks.** `WeatherService` is one instance per process
   (`ServiceRegistry.getWeatherService()`), shared by every user, and its key
   was `'ws_' + (name || 'unknown')` while the provider was asked with
   COORDINATES. An unnamed payload therefore collapsed every route cell onto one
   entry, and a shared label (`'My Location'`) collapsed unrelated places — for
   the whole TTL. Fixed in the same change as this note: the key is the place's
   coordinates (~110 m precision, the same rounding the provider's own caches
   use), the demo scenario rides the key so a mock answer can never be served to
   a live caller, and a payload with neither name nor coordinates is never
   cached at all. See `src/services/WeatherService.tests.mjs`.
2. **`Utils/Net.mjs` is still a legacy curl transport.** It carries a bounded
   `--max-time` and a 10 MB `maxBuffer`, so the two headline safety properties
   exist — but AGENTS §4.5 prefers `server/external-http.js` (bounded timeout,
   size cap, **redacted URL logging**, idempotent-only retries). Its error path
   did log the **whole URL**, which for the weather provider carries
   `appid=<user key>`: the credential went into the server log on every failed
   fetch. Now masked by `redactUrl()` (and pinned by `Utils/Net.tests.js`).
   Migrating the provider to `server/external-http.js` is the remaining
   follow-up — the transport is sync by design, which is why it was not folded
   into the async helper in this change.

**Original finding, kept because the measurement is still the explanation of
why the seam exists:**

**Question this answers:** *"Is it possible to get the weather using coordinates?"*
— the API contract says yes, and the answer in the app is **no**. Not for some
locations: for **all** of them. The browser never makes the call.

---

## The finding in one line

`OpenWeatherMapProvider` fetches through a `httpFetch` helper that only exists in
Node, so every browser call takes a hardcoded 500 fallback and returns nothing.

```js
// src/services/weather-providers/OpenWeatherMapProvider.mjs:47
function httpFetch(url, options = {}) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.httpFetch === 'function') {
    return globalThis.httpFetch(url, options);
  }
  return { getResponseCode: () => 500, getContentText: () => '' };  // ← every browser call
}
```

`globalThis.httpFetch` is **never assigned anywhere in the app.** The only real
implementation is `Utils/Net.mjs`, which imports `execFileSync` from
`child_process` and shells out to `curl` — a Node-only transport.

## The proof chain

Each step is verifiable; none of it needs a running app.

1. **Nothing defines it.**
   `grep -rnE "(globalThis|window)\.httpFetch[[:space:]]*=[^=]" src/ js/ Utils/` → **0**.
   (The `[^=]` matters: without it the pattern matches the `===` of a comparison
   and reports two false hits. The only two references in the tree are *reads* —
   `OpenWeatherMapProvider.mjs:48` and `WikiService.mjs:156`.)
2. **The built output has none either.** `grep -c httpFetch public/index.html` → `0`;
   the provider ships as `public/js/services/weather-providers/OpenWeatherMapProvider.mjs`
   and still contains the 500 fallback verbatim.
3. **So every call gets 500 + an empty body**, and the very next line is
   `JSON.parse(currentRes.getContentText())` — `JSON.parse('')` throws.
4. **The throw is caught and re-thrown** as `Failed to fetch weather data. (Details: …)`,
   so the provider's `fetch()` never returns a payload.
5. **`WeatherService` turns that into silence:**
   ```js
   if (!rawData) return null;              // WeatherService.mjs:302
   data.isDemo = !provider || provider.disabled || weatherMode === 'mock';   // :305
   ```
   `isDemo` is set only on the **success** path, so a failed live fetch is
   indistinguishable from "no forecast yet".

## The inversion that made this confusing

`get disabled() { return !getApiKey("OPENWEATHER_KEY"); }` (`:103`)

| state | path taken | what the user sees |
|---|---|---|
| **No key** | provider disabled → `MockWeatherProvider` | demo data **with a "Demo data" badge** |
| **Key configured** | live path → 500 → silent `null` | fallback temperature, `--°` hi/lo, **no badge, no message** |

**Configuring a key makes the app quieter and no more accurate.** This is the
whole reason the symptom looked selective: the demo path is the only one that
ever returns data, and it only runs when there is *no* key.

## Blast radius

Every surface that derives from the trip forecast is reading the fallback, not
the weather:

- the hero weather cell (`.ha-tel-wx`) and its hi/lo;
- the Conditions card and its hazard list;
- the Trip Score (weather is 85% of the blend);
- the gear engine's weather context (wind/rain triggers);
- `hasLive === false` in `atHydrateHeroWeather`, which is the branch where the
  **fabricated** values come from — the intensity-derived temperature
  (`atDeriveTemp`: 21/15/**10** °C by effort grade) and, until `2090c937`, a
  **severe "High winds — gust risk on exposed ridges" advisory** derived from the
  trip's *activity* (`run`/`cycle` grade as `high`).

That last one is worth remembering: the fake wind bell was not a separate bug.
It was this hole, rendered.

### What still works

- **`js/point-forecast.mjs`** — the waypoint popover. It uses the browser's
  native `fetch` (with an injectable `fetchImpl`), hits Open-Meteo, and is
  coordinate-only by design. **This is the pattern the fix should follow.**
- **Server-side** `/api/providers/*` — `server/api/providers.routes.mjs` already
  carries an OpenWeather adapter with a `buildUrl`, and resolves the key there.
- **Mock/demo mode** — intentionally.

## How to confirm in ten seconds

In the browser console, after loading a trip:

```
[REVGEO-OWM] reverseGeocode: lat=… lon=… apiKeyPresent=true apiKeyPreview=abc123…
Failed to fetch weather data. (Details: …)
```

`apiKeyPresent=true` plus a `Failed to fetch` is this bug. There will be **no
429** — that was my first hypothesis and it was wrong; the 429 hypothesis only
fits a transport that exists.

## The fix, when we do it

Route the provider's calls **server-side** and resolve the key there. The repo is
already shaped for it: `/api/providers/*` exists with an OpenWeather adapter, and
`js/api.service.mjs` already has the browser-capable `apiGet` for `/api/*` reads.

**Do not** patch this with a synchronous-XHR shim. The call sites are synchronous
(`httpFetch(url)` then immediately `getResponseCode()`), `fetch` is async, and
sync XHR is deprecated and main-thread-blocking — in a path that runs on every
widget mount. A quiet wrong answer is what we are trying to remove; replacing it
with a deprecated blocking call would be a lateral move.

### Sequenced follow-ups

1. **Route the provider server-side** — makes live weather actually work.
2. **Make the failure visible** — a real "couldn't reach the weather service"
   state beside the existing Demo badge, so a null is never silent again. (Do
   this *after* 1, so there is a success path to show; before it, the app stops
   lying but is still not useful.)
3. **Then** the two-waypoint work: the harsh-end rule with a 50 km reuse
   threshold (`haversineKm` already exists at `js/route-ui-helpers.mjs:72`).
   Blocked on 1 — building a two-endpoint weather feature on a transport that
   never returns data would be untestable.

### Note on the forecast range (asked alongside this)

Unrelated to the failure, and already fixed in `dad4bf6e`: the widgets were
capping the render at 5 days while the provider fetches 16
(`data/2.5/forecast/daily?cnt=16`). The cap is now one exported constant,
`FORECAST_DAYS_SHOWN = 16`. The **hourly** horizon is a separate and much smaller
limit — the 3-hourly endpoint returns 5 days on the free tier — so days 6–16 are
day cards *without* an hourly strip, which every reader already guards.
