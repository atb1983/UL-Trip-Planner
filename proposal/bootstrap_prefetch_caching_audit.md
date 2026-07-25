# Bootstrap, Prefetch & Caching Architecture — Deep Review

**Date:** 2026-07-25  
**Scope:** Client boot sequence, prefetching, cache layers, server-side TTL caches, force-refresh mechanics, cache telemetry  
**Status:** Current-state analysis + prioritized recommendations  

---

## 1. Current State: What Exists Now

### 1.1 Client-Side Boot Sequence

The app boots through a layered chain:

```
Browser → src/views/index-shell.html (DOMContentLoaded)
  → globalApplyPlugins()
  → requestIdleCallback(handleFirstRun)
      → API.rpc('hasUserGearData')  [welcome gate]
  → window.load (DashboardController.html)
      → Version check (localStorage.app_deployment_version vs CLIENT_VERSION_ID)
          → Mismatch → globalHardReset() + location.reload(true)
      → API.rpc('getLastMissionState')  [resume gate]
      → preFetchGearLogicData()  [fire-and-forget]
      → globalRefreshDashboardExtras()  [journal, stats, sponsor]
      → globalRevealAfterLoader()
  → Post-boot: globalUpdateStatusBadges() (60s interval)
```

**Key files:**
- `src/views/index-shell.html` — script includes + boot log
- `src/controllers/DashboardController.html` — primary orchestrator (~1859 lines)
- `src/onboarding/Onboarding_Handler.html` — first-run gate
- `src/shell/globalMountShell.mjs` — shell mount (no data fetching)

### 1.2 Data Fetching on Boot

| What | When | How |
|---|---|---|
| `hasUserGearData` | First run gate | `API.rpc` (no cache) |
| `getLastMissionState` | Every `window.load` | `API.rpc` (no cache) |
| `getGearData` | On trip plan/replan | `API.rpc` (heavy: weather + astro + gear compile) |
| `preFetchGearLogicData()` | After `getLastMissionState` | IndexedDB → RPC fallback (fire-and-forget) |
| `getCurrentWeather` (widgets) | Widget mount | `cachedRpc` (3h localStorage TTL) |
| `getAstroEventsData` (panel) | Panel mount | `cachedRpc` + localStorage fallbacks |

### 1.3 Caching Layers — Current Inventory

The app has **three distinct cache tiers**, but they are not unified:

#### Tier 1: Client localStorage TTL (`__app_cache`)
- **File:** `js/app-cache.mjs`
- **Backed by:** `window.localStorage` under key `__app_cache`
- **Default TTL:** 3 hours (10800s)
- **Access pattern:** Read-through, purge-expired-on-read
- **Used by:** `js/cached-rpc.mjs` — the canonical wrapper for all client RPCs
- **Telemetry:** **None.** Zero log lines. No cache-hit/miss visibility.

#### Tier 2: Client IndexedDB (gear library)
- **File:** `src/utils/GearDataImporter.html`
- **Backed by:** IndexedDB `GearDataDB` / `gearData` object store
- **TTL:** None (persistent until version mismatch or manual clear)
- **Used by:** `preFetchGearLogicData()` → `window.cachedRichGearLibrary` (in-memory mirror)
- **Telemetry:** `> [IMPORTER]` prefix logs on load/clear

#### Tier 3: Client in-memory TTL (session-only)
- **File:** `Utils/Cache.mjs` → `createTtlCache()`
- **Backed by:** `Map` (per-process, lost on reload)
- **Used by:** `src/services/AstroEventsService.mjs` (12h), `src/services/WeatherService.mjs` (15m via `APP_CONSTANTS.WEATHER.CACHE_TTL`), `src/presenters/LunarPhasePresenter.mjs` (10m), `src/repositories/GearRepository.mjs` (1h)
- **Telemetry:** Astro and Lunar log cache hits. Weather does not.

#### Tier 4: Server-side in-process TTL
- Same `createTtlCache()` shape, but lives inside the Node.js server process
- **Weather:** 15m TTL (`APP_CONSTANTS.WEATHER.CACHE_TTL`)
- **Astro:** 12h TTL (`ASTRO_CACHE_TTL_S = 43200`)
- **Gear (Mongo):** 1h TTL (`CACHE_TTL_SEC = 3600`) in `GearRepository._cache`
- **Geocode:** 6h TTL in `OpenWeatherMapProvider._geocodeCache`

### 1.4 Force-Refresh Mechanics

| Layer | Mechanism |
|---|---|
| `cachedRpc` | `opts.forceRefresh = true` bypasses `AppCache.get()` |
| `AppCache` | `delete(method, params)` + re-fetch |
| `createTtlCache` | `delete(key)` + re-fetch |
| `GearRepository` | `_cacheRemove(key)` after Mongo writes |
| `globalHardReset()` | Clears all localStorage, sessionStorage, IndexedDB, Cache API |
| `globalRefreshMissionData(forceRefresh)` | Passes through to `getGearData` RPC |

**Bug:** `src/panels/CelestialOutlookPanel.mjs:212` calls `window.cachedRpc('getAstroEventsData', loc, 'live', !!forceRefresh)`. Because `cachedRpc` only treats the **last** argument as `opts` if it has `forceRefresh` or `ttl` keys, the string `'live'` and boolean `!!forceRefresh` are forwarded as extra RPC args — the `forceRefresh` flag is **silently ignored**. Force-refresh from the Celestial panel never works.

### 1.5 Telemetry / Logging

| Component | Cache Hit Log | Cache Miss Log | Fetch Log |
|---|---|---|---|
| `AppCache` / `cached-rpc` | **None** | **None** | None |
| `AstroEventsService` | `> [ASTRO] Cache Hit: ...` | None | `> [ASTRO] Fetching ...` |
| `LunarPhasePresenter` | `> [LUNAR-PRESENTER] Cache Hit` | None | `> [LUNAR-PRESENTER] Computing ...` |
| `WeatherService` | None | None | `> [WeATHER]` prefix |
| `GearRepository` | None | None | `> [GEAR_REPO]` on failure only |
| `GearDataImporter` | None | None | `> [IMPORTER]` prefix |
| `preFetchGearLogicData` | None | None | None (fire-and-forget, no `.catch()`) |

**There is no unified cache telemetry.** A developer cannot answer "did this request hit localStorage or hit the network?" without instrumenting individual call sites.

---

## 2. Data Flow: Cold Boot → Dashboard Render

```
┌─────────────────────────────────────────────────────────┐
│  index-shell.html loads                                 │
│  ├── <head>: app-cache.mjs, cached-rpc.mjs,            │
│  │   GearLogicCore.mjs, ApiKeyManager.mjs               │
│  └── <body>: Shell.html + all includes                  │
└─────────────────────────────────────────────────────────┘
                    │ DOMContentLoaded
                    ▼
┌─────────────────────────────────────────────────────────┐
│  handleFirstRun()                                       │
│  ├── globalUpdateLoader(10, 'Booting Trip Planner')     │
│  ├── globalApplyPlugins()                               │
│  └── API.rpc('hasUserGearData')  ← NO CACHE             │
│      └── If no data → showImportSampleDataDialog()      │
└─────────────────────────────────────────────────────────┘
                    │ window.load
                    ▼
┌─────────────────────────────────────────────────────────┐
│  DashboardController boot                               │
│  ├── Version check → globalHardReset() if stale         │
│  ├── globalUpdateLoader(25, 'Loading workspace')        │
│  ├── Instant-resume: read cachedResult from localStorage│
│  ├── API.rpc('getLastMissionState')  ← NO CACHE          │
│  │   └── Hydrate cached trip or show empty state        │
│  ├── preFetchGearLogicData()  [FIRE-AND-FORGET]         │
│  │   ├── IndexedDB read → window.cachedRichGearLibrary  │
│  │   └── Version mismatch → GearDataImporter → RPC      │
│  ├── Hydrate dashboard extras (greeting, stats, etc.)   │
│  └── globalRevealAfterLoader()                          │
│      └── globalRefreshDashboardExtras()  [CALLED 4×]    │
└─────────────────────────────────────────────────────────┘
                    │ Post-boot
                    ▼
┌─────────────────────────────────────────────────────────┐
│  Steady state                                           │
│  ├── globalUpdateStatusBadges() + 60s interval          │
│  ├── Widgets mount → cachedRpc('getCurrentWeather')     │
│  ├── Celestial panel mount → cachedRpc('getAstro...')   │
│  └── User triggers plan → getGearData RPC               │
│      └── Server: Weather(15m) + Astro(12h) + Gear(1h)  │
└─────────────────────────────────────────────────────────┘
```

### 1.6 Server-Side `getGearData` Heavy Call

When the user plans a trip, `getGearData` triggers `MissionPlanner.plan()` which, on the server, calls:

1. `WeatherService.getWeatherData()` — OpenWeatherMap API or mock (15m in-process cache)
2. `WeatherCoordinator.reverseGeocode()` — IP geolocation or provider (cached in provider)
3. `AstroEventsService.fetchEvents()` — NASA NeoWs + IPGeolocation Astronomy (**12h in-process cache**, but `execFileSync('curl', ...)` blocks the event loop for ~400ms on cache miss)
4. `GearRepository._getValues()` — MongoDB queries (1h in-process cache)
5. `GearLogicService` — pure computation

The client also independently calls `cachedRpc('getCurrentWeather', ...)` from widgets, which hits the same server-side `getCurrentWeather` RPC (backed by `WeatherService.getWeatherData()`). This creates a **parallel fetch** pattern: `getGearData` already computed weather, but widgets re-request it (though `cachedRpc`'s 3h localStorage layer prevents the actual network call).

---

## 3. Honest Assessment: Does It Make Sense?

### What Makes Sense

1. **Multi-tier caching is the right shape.** localStorage TTL for cross-session persistence, in-memory TTL for intra-session speed, IndexedDB for large immutable payloads (gear library). This matches how production PWAs handle offline-first data.

2. **TTL values are reasonable for the domain.**
   - Celestial/astro events change slowly → 12h is appropriate
   - Gear library is admin-controlled → 1h is safe
   - Weather is time-sensitive → 15m is correct
   - Generic RPCs → 3h is a sensible default

3. **Version-based hard reset** (`globalHardReset()` on `CLIENT_VERSION_ID` mismatch) is a clean migration safety net.

4. **Server-side caches prevent redundant external API calls.** The `createTtlCache` pattern on the server means concurrent `getGearData` requests from different users share the same in-process weather/astro results.

### What Does NOT Make Sense (or is broken)

1. **No unified cache telemetry.** You cannot answer "did the dashboard load from cache or network?" without adding console.log statements. This is a black box.

2. **Redundant heavy fetches on boot.**
   - `preFetchGearLogicData()` loads the full gear library (IndexedDB → RPC) independently of `getGearData`.
   - `getGearData` also reads `GearRepository.getMasterGearValues()` (server-side 1h cache).
   - These are **uncoordinated cache layers** for the same data. If the user plans a trip immediately after boot, the gear library may be fetched twice.

3. **`globalRefreshDashboardExtras()` runs 4+ times on boot.** Each call re-reads `journalRepo.getAll()`, re-renders lifetime stats, last adventure, and sponsor slideshow. Pure waste.

4. **Client-side cache invalidation gaps.**
   - IndexedDB gear cache is never invalidated when the server gear changes (only on version mismatch).
   - `__app_cache` (localStorage) is never explicitly invalidated on data mutations — only on version mismatch via `globalHardReset()`.
   - If a user imports new gear, the server-side `GearRepository._cache` is invalidated (Mongo write hook), but the client-side IndexedDB and `__app_cache` are not.

5. **Celestial panel force-refresh is broken.** The `cachedRpc` call at `src/panels/CelestialOutlookPanel.mjs:212` passes `'live'` and `!!forceRefresh` as positional args, but `cachedRpc` only inspects the **last** argument for `opts` keys. The `forceRefresh` flag is consumed as an extra RPC arg, and the actual `opts.forceRefresh` is never set. The cache TTL always applies.

6. **`lastApiResult` dual-binding bug.** `GlobalCore.html:97` declares `let lastApiResult = null` (module-scope lexical binding). `JournalView.html:93-94` reads/writes `window.lastApiResult` (a different global binding). `HydrationService.mjs:44` writes `window.lastApiResult = hydrated`. These are **three separate bindings**. Writes to one do not update the others. This causes stale-state desync between dashboard and journal.

7. **Server-side `execFileSync` blocks the event loop.** `AstroEventsService.fetchEvents()` uses `child_process.execFileSync('curl', ...)` for NASA + IPGeolocation calls. On a cache miss, this blocks the Node.js event loop for ~400ms. Under concurrent `getGearData` requests, they serialize.

8. **No client-side timeout on `getGearData`.** `api.service.mjs`'s `fetch('/api/rpc', ...)` has no `AbortController`. A slow server response hangs the UI indefinitely.

9. **`getLastMissionState` is a stub.** Every returning user gets the "fresh visitor" branch. Resume/mission-state UX is degraded.

10. **Fire-and-forget with no error boundary.** `preFetchGearLogicData()` at `DashboardController.html:317` has no `.catch()`. If it fails, `window.cachedRichGearLibrary` stays `[]` and the gear closet shows empty with no error indication.

---

## 4. Recommendations (Prioritized)

### P0 — Fix Before Any Other Work (Production-blocking)

| # | Issue | Recommendation | Files |
|---|---|---|---|
| 1 | **Celestial force-refresh broken** | Fix the `cachedRpc` call to pass opts as the last argument: `window.cachedRpc('getAstroEventsData', loc, { mode: 'live', forceRefresh: !!forceRefresh })`. The `'live'` string should be inside the opts object or passed as a named param. | `src/panels/CelestialOutlookPanel.mjs:212` |
| 2 | **`lastApiResult` dual-binding** | Standardize on `window.lastApiResult` everywhere, or export a getter/setter from `GlobalCore.html` and update all consumers. Do not have both `let` and `window.` bindings. | `src/utils/GlobalCore.html:97`, `src/views/JournalView.html:93`, `src/services/HydrationService.mjs:44` |
| 3 | **No client-side timeout on `getGearData`** | Add `AbortController` with a 60s timeout to `api.service.mjs`'s `fetch('/api/rpc', ...)`. Show a toast on timeout. | `js/api.service.mjs:108-113` |
| 4 | **`execFileSync` blocks event loop** | Migrate `AstroEventsService.fetchEvents()` to `util.promisify(child_process.execFile)` or native `fetch()` with `AbortController`. The "cascading async into MissionPlanner" concern is outdated — `MissionPlanner.plan()` is already `async`. | `src/services/AstroEventsService.mjs:107` |

### P1 — Cache Coherence (High Impact)

| # | Issue | Recommendation | Files |
|---|---|---|---|
| 5 | **No unified cache telemetry** | Add a `window.__cacheLog` bus (or reuse `window.__bootLog`) in `app-cache.mjs` and `cached-rpc.mjs` that logs `[CACHE] HIT method=... key=...` / `[CACHE] MISS method=... key=...` / `[FETCH] method=...`. This is a 10-line change with huge debugging value. | `js/app-cache.mjs`, `js/cached-rpc.mjs` |
| 6 | **Redundant gear library fetches** | Coordinate `preFetchGearLogicData()` and `getGearData` through a shared client-side gear cache signal. After `preFetchGearLogicData()` resolves, set a flag (`window._gearLibraryReady = true`) that `process()` can check to skip redundant work, OR have `getGearData` return a signal that the gear data is already warm. | `src/controllers/DashboardController.html:317`, `src/controllers/DashboardController.html:1112` |
| 7 | **Client-side cache invalidation gap** | When `GearDataImporter.loadGearData()` succeeds (server RPC → IndexedDB), also invalidate the server-side `GearRepository._cache` for the user's sheets. Expose a lightweight `invalidateGearCache(userId)` RPC or have the import flow call `API.rpc('invalidateGearCache', { userId })`. | `src/utils/GearDataImporter.html`, `server/server.js` |
| 8 | **`globalRefreshDashboardExtras()` called 4× on boot** | Deduplicate with a `window._dashboardExtrasRefreshed` flag, or move the call to a single post-render point. | `src/controllers/DashboardController.html:418,547,582,609,618` |
| 9 | **`preFetchGearLogicData()` fire-and-forget** | Add `.catch(err => console.warn('[BOOT] preFetchGearLogicData failed:', err))` and a fallback so `window.cachedRichGearLibrary` is at least `[]` (not `undefined`). | `src/controllers/DashboardController.html:317` |

### P2 — Architecture Improvements (Medium Impact)

| # | Issue | Recommendation | Files |
|---|---|---|---|
| 10 | **`getLastMissionState` stub** | Implement per-user mission state persistence in MongoDB (or at least `localStorage`). Even a simple `td_last_mission_state` localStorage read/write would beat the current "always fresh visitor" path. | `server/server.js:2347-2354`, `src/controllers/DashboardController.html:310` |
| 11 | **Redundant widget weather fetches** | When `getGearData` returns, cache the weather slice in `window.lastApiResult.weather` and have widgets read from there first, falling back to `cachedRpc('getCurrentWeather')` only on miss. | `src/views/widgets/ConditionsWidget.mjs`, `src/views/widgets/NearEventsWidget.mjs` |
| 12 | **No HTTP cache headers on RPC** | Add `Cache-Control: public, max-age=300` (5m) to `/api/rpc` responses for idempotent GET-equivalent RPCs. For `getGearData` (POST), skip this — it's too large and user-specific. | `server/server.js` (RPC handler) |
| 13 | **Uncoordinated TTLs across layers** | Create a single `src/config/cache-ttls.mjs` (or extend `Config.mjs`) that defines all TTLs in one place. Currently: `AppCache` default 3h (hardcoded), `WeatherService` 15m (from `Config.mjs`), `AstroEventsService` 12h (hardcoded constant), `GearRepository` 1h (hardcoded constant), `LunarPhasePresenter` 10m (hardcoded class property). | `js/app-cache.mjs`, `src/services/WeatherService.mjs`, `src/services/AstroEventsService.mjs`, `src/repositories/GearRepository.mjs`, `src/presenters/LunarPhasePresenter.mjs` |

### P3 — Nice-to-Have (Low Urgency)

| # | Issue | Recommendation | Files |
|---|---|---|---|
| 14 | **`localStorage` quota exhaustion is silent** | When `AppCache` catches a quota error and clears the cache, log a warning: `console.warn('[CACHE] localStorage quota exceeded — cleared __app_cache')`. | `js/app-cache.mjs:62-68` |
| 15 | **No service worker / Cache API usage** | The app clears service workers in `globalHardReset()` but never populates them. For a PWA-like offline experience, consider caching the shell HTML + critical assets via a minimal service worker. This is deferred per roadmap but worth noting. | `src/controllers/SystemController.html:414-459` |
| 16 | **Boot sequence is order-dependent but not declarative** | Consider a `BOOT_STEPS` array in `DashboardController.html` that declares each step's loader percentage, dependency, and error handler. This makes the boot sequence self-documenting and easier to reorder. | `src/controllers/DashboardController.html` |

---

## 5. Proposed Unified Cache Architecture

### 5.1 Design Goals

1. **Single source of truth for TTLs** — no more hardcoded `43200` scattered across files.
2. **Unified telemetry** — every cache read logs HIT/MISS/FETCH with method + key + age.
3. **Coordinated invalidation** — when data changes on the server, the client cache is invalidated through a single hook.
4. **Graceful degradation** — if `cachedRpc` fails, the app shows a toast and retries, not a blank screen.
5. **Respect the 44×44px / no-inline-styles / `ulAsyncState()` standards** — all cache-related UI uses the project's established patterns.

### 5.2 Proposed Layer Stack

```
┌─────────────────────────────────────────────────────┐
│  UI Layer (views, widgets, panels)                  │
│  ─────────────────────────────────────────────────  │
│  Calls: cachedRpc(method, params, opts)             │
│         ulAsyncState() for loading/empty/error       │
└─────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  Client Cache Bus (new: js/cache-bus.mjs)            │
│  ─────────────────────────────────────────────────  │
│  - Unified telemetry: window.__cacheLog              │
│  - Coordinated invalidation hooks                    │
│  - TTL registry (single source of truth)             │
│  - Wraps: AppCache (localStorage) + createTtlCache   │
└─────────────────────────────────────────────────────┘
          │                    │
          ▼                    ▼
┌──────────────────┐  ┌──────────────────────────────┐
│  AppCache         │  │  createTtlCache (in-memory)  │
│  (localStorage)   │  │  (Map, per-session)          │
│  TTL: 3h default  │  │  TTL: per-method             │
│  Cross-session    │  │  Session-only                │
└──────────────────┘  └──────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  Server RPC (/api/rpc)                              │
│  ─────────────────────────────────────────────────  │
│  - Server-side createTtlCache (shared across users) │
│  - Weather: 15m, Astro: 12h, Gear: 1h              │
│  - Cache-Control headers on idempotent responses    │
└─────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────┐
│  External APIs (OpenWeather, NASA, IPGeolocation)   │
│  Rate-limited, expensive, TTL-aligned               │
└─────────────────────────────────────────────────────┘
```

### 5.3 Unified TTL Registry

```js
// js/cache-ttls.mjs  (or Config.mjs extension)
export const CACHE_TTLS = {
  getCurrentWeather:      900,    // 15m — weather changes fast
  getAstroEventsData:     43200,  // 12h — celestial events are stable
  getLastMissionState:    0,      // 0 = never cache (always fresh)
  hasUserGearData:        0,      // 0 = never cache
  getGearData:            0,      // 0 = never cache (heavy, user-specific)
  reverseGeocode:         21600,  // 6h — location names rarely change
  getGearLibraryFull:     3600,   // 1h — gear library is admin-controlled
};
```

### 5.4 Cache Bus (Pseudocode)

```js
// js/cache-bus.mjs
const CACHE_TTLS = { /* from above */ };
const listeners = [];

export function onInvalidate(method, callback) {
  listeners.push({ method, callback });
}

export function invalidate(method, params) {
  AppCache.delete(method, params);
  // Notify in-memory caches too
  listeners.filter(l => l.method === method).forEach(l => l.callback(params));
  __cacheLog('INVALIDATE', method, params);
}

export function cachedRpc(method, params, opts = {}) {
  const ttl = opts.ttl ?? CACHE_TTLS[method] ?? DEFAULT_TTL;
  const cacheKey = buildKey(method, params);
  
  if (!opts.forceRefresh) {
    const cached = AppCache.get(method, params);
    if (cached !== null) {
      __cacheLog('HIT', method, cacheKey, AppCache.getTimestamp(method, params));
      return Promise.resolve(cached);
    }
  }
  
  __cacheLog('MISS', method, cacheKey);
  return API.rpc(method, params)
    .then(data => {
      AppCache.put(method, params, data, ttl);
      __cacheLog('STORE', method, cacheKey, ttl);
      return data;
    })
    .catch(err => {
      __cacheLog('FAIL', method, cacheKey, err.message);
      throw err;
    });
}
```

### 5.5 Invalidation Flow

```
User imports gear
  → GearDataImporter.loadGearData() succeeds
  → API.rpc('invalidateGearCache', { userId })
  → Server clears GearRepository._cache for user
  → Client clears AppCache entries for getGearLibraryFull
  → Client clears IndexedDB GearDataDB (optional: version bump instead)
  → Next getGearLibraryFull call fetches fresh data
```

---

## 6. Implementation Plan (Suggested Order)

### Sprint 1 — Fix Broken Mechanics (P0)
1. Fix `cachedRpc` call in `CelestialOutlookPanel.mjs:212`
2. Fix `lastApiResult` dual-binding
3. Add `AbortController` timeout to `getGearData` client call
4. Migrate `AstroEventsService.fetchEvents()` from `execFileSync` to `promisify(execFile)`

### Sprint 2 — Cache Telemetry (P1)
5. Add `__cacheLog` to `app-cache.mjs` and `cached-rpc.mjs`
6. Add cache-hit logs to `WeatherService` and `GearRepository`
7. Verify existing `> [ASTRO]` and `> [LUNAR-PRESENTER]` logs are consistent

### Sprint 3 — Cache Coherence (P1)
8. Deduplicate `globalRefreshDashboardExtras()` calls
9. Add `.catch()` to `preFetchGearLogicData()`
10. Coordinate gear library prefetch with `getGearData`
11. Implement `invalidateGearCache` RPC + client hook

### Sprint 4 — Architecture (P2)
12. Create unified `CACHE_TTLS` registry
13. Implement `cache-bus.mjs` (or merge into `cached-rpc.mjs`)
14. Add `Cache-Control` headers to idempotent RPCs
15. Replace `getLastMissionState` stub with real persistence

### Sprint 5 — Polish (P3)
16. Add quota-exceeded warning to `AppCache`
17. Consider service worker for shell assets
18. Declarative boot sequence

---

## 7. Verification Checklist

After each sprint, run:

```bash
# Verify cache telemetry is visible in console
npm run dev
# Open DevTools → Console → look for [CACHE] HIT/MISS/STORE/FAIL

# Verify no duplicate fetches on boot
# Look for: [FETCH] getGearLibraryFull should appear at most once

# Verify force-refresh works from Celestial panel
# Open Celestial → click Refresh → should see [CACHE] MISS + fresh data

# Verify no dual-binding issues
# Set a trip → reload → check dashboard AND journal show same lastApiResult

# Verify no event-loop blocking
# Run load test: npm run test:load
# Look for event-loop lag spikes > 50ms (should be zero after execFileSync removal)
```

---

## 8. External API Integrations — Inventory & Gaps

### 8.1 Current State

The app integrates with **9 external APIs** across client and server:

| API | Side | Cache | Key Required | TTL |
|---|---|---|---|---|
| OpenWeatherMap (weather + reverse geocode) | Server | 6h geocode, 15m weather | Yes | — |
| NASA NeoWs (astro events) | Server | 12h in-process | No (`DEMO_KEY`) | 43200s |
| IPGeolocation (IP geo + astronomy) | Both | **None** | Yes | — |
| OpenRouteService (foot routing) | Client | **None** | Yes | — |
| Unsplash (image search) | Server | **None** | Yes | — |
| Wikipedia (opensearch + REST) | Both | 24h (added in this PR) | No | 86400s |
| Overpass API (OSM discovery + overlays) | Both | 6h server, per-session client | No | — |
| Nominatim (geocoding suggestions) | Both | 6h (shared with OWM) | No | — |
| Resend (email delivery) | Server | No | Yes | — |

**URL-only links (no API calls):** Google Maps, TheSkyLive, NASA Eyes, Wikidata.

### 8.2 Caching Gaps

| API | Gap | Impact |
|---|---|---|
| Unsplash `searchUnsplash()` | No cache | Every journal regeneration triggers a new API call |
| OpenRouteService routes | No cache | Route preview adjustments cause repeated calls |
| IPGeolocation | No cache | `WeatherCoordinator` and `AstroEventsService` call it independently — 2 calls for the same IP |
| NASA Astro | Cached, but `execFileSync` blocks event loop on miss | ~400ms blocking per cache miss |
| OpenWeatherMap | Cached, but `execFileSync` blocks event loop on miss | ~200ms blocking per cache miss |

### 8.3 Server-Side `execFileSync` Blocking

All server-side external API calls use `Utils/Net.mjs#httpFetch` which shells out to `curl` via `child_process.execFileSync`. This blocks the Node.js event loop for the duration of each call:

- OpenWeatherMap: ~200ms
- NASA NeoWs: ~200ms
- IPGeolocation: ~150ms
- Unsplash: ~100ms
- Nominatim: ~150ms

Under concurrent `getGearData` RPCs, these serialize. The "MissionPlanner cascade" excuse is outdated — `MissionPlanner.plan()` is already `async`. Migration to native `fetch()` + `AbortController` is safe and necessary.

### 8.4 Dead Config

`src/utils/Config.mjs:97` defines `OPEN_AI: 'https://api.openai.com/v1/chat/completions'` but no code calls it. Either remove it or wire it up.

### 8.5 Recommendations

| Priority | API | Fix |
|---|---|---|
| P1 | Unsplash | Add 24h TTL cache to `JournalService.searchUnsplash()` via `WikiService` pattern |
| P1 | OpenRouteService | Add 1h route cache keyed by `(origin, destination, profile)` |
| P2 | IPGeolocation | Add 1h shared cache; dedupe between `WeatherCoordinator` and `AstroEventsService` |
| P2 | All server-side APIs | Migrate `httpFetch` from `execFileSync` to native `fetch()` + `AbortController` |
| P3 | OpenAI | Remove dead config or implement |
| P3 | API key validation | Centralize in `ApiKeyManager.mjs` (currently scattered across `Preferences.html`) |

---

## 9. Precache vs Lazy-Load Strategy (Detailed Recommendations)

### 9.1 Current Behavior

The app currently does **aggressive precaching** on boot:

| Step | Where | What | Timing |
|---|---|---|---|
| `handleFirstRun()` | `index-shell.html` | `API.rpc('hasUserGearData')` | DOMContentLoaded |
| `window.load` | `DashboardController.html:310` | `API.rpc('getLastMissionState')` | window.load |
| `window.load` | `DashboardController.html:317` | `preFetchGearLogicData()` (fire-and-forget) | window.load |
| `window.load` | `DashboardController.html:418,547,582,609,618` | `globalRefreshDashboardExtras()` × 4 | window.load |
| Post-boot | `DashboardController.html` | `globalUpdateStatusBadges()` + 60s interval | window.load |

**Problems:**
- `preFetchGearLogicData()` is fire-and-forget with no `.catch()`. On failure, `window.cachedRichGearLibrary` stays `[]` and the gear closet shows empty.
- It loads the full gear library through IndexedDB → RPC, but `getGearData` (triggered by immediate trip planning) also loads gear data through a separate server-side cache. **Two uncoordinated cache layers for the same data.**
- `globalRefreshDashboardExtras()` runs 4+ times on boot, each time re-reading `journalRepo.getAll()`, re-rendering lifetime stats, last adventure, and sponsor slideshow.
- The dashboard loader stays visible until all boot steps complete. Heavy precache = slow first paint.

### 9.2 Recommended Hybrid Strategy

The right model is **progressive enhancement**, but with an important correction:
**dashboard widgets are not "optional" — they mount on dashboard reveal and fetch their own data.**

Widgets that fetch data on mount:
- `ConditionsWidget` → `cachedRpc('getCurrentWeather')`
- `PitchWidget` → `cachedRpc('getCurrentWeather')`
- `NearEventsWidget` / `NearEventsFullWidget` → `cachedRpc('getCurrentWeather')` + `cachedRpc('getAstroEventsData')`
- `MapWidget` → `window.API.rpc('searchUnsplash')`

This means **weather and astro events are Tier 2 data** — they're needed by dashboard widgets, not just panels. The strategy must precache them in idle to avoid redundant widget RPCs.

```
┌─────────────────────────────────────────────────────────┐
│ TIER 1 — Critical (blocking, < 50ms each)               │
│ Must complete before dashboard reveal                    │
├─────────────────────────────────────────────────────────┤
│ • Version check (localStorage comparison)                │
│ • getLastMissionState (lightweight RPC, ~20ms)           │
│ • Instant-resume from localStorage                       │
└─────────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────┐
│ DASHBOARD REVEAL                                         │
│ (user sees UI, widgets mount, can interact immediately)  │
└─────────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────┐
│ TIER 2 — Likely (requestIdleCallback, non-blocking)      │
│ Runs after reveal, prevents redundant widget RPCs        │
├─────────────────────────────────────────────────────────┤
│ • globalRefreshDashboardExtras() [once, deduplicated]    │
│ • preFetchGearLogicData() [only if no active trip]       │
│ • Current weather [precache for Conditions/Pitch/NearEvents widgets] │
│ • Astro events [precache for NearEvents widget]          │
│ • Home location reverse geocode (if coords, no name)     │
└─────────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────┐
│ TIER 3 — Optional (lazy, on-demand)                      │
│ Only fetched when user triggers the feature              │
├─────────────────────────────────────────────────────────┤
│ • Wikipedia summary → when MapWidget renders             │
│ • Unsplash image → when journal/dashboard needs image    │
│ • ORS directions → when user clicks "Show route"         │
│ • Discovery scan → when user opens Discovery panel       │
└─────────────────────────────────────────────────────────┘
```

### 9.3 Data Classification

| Data | Tier | Rationale | Current Behavior | Target Behavior |
|---|---|---|---|---|
| `getLastMissionState` | 1 | Needed for instant-resume, lightweight | Precached on boot | Keep precache, add 30s timeout |
| Version check | 1 | Prevents stale payloads | Precached on boot | Keep as-is |
| Current weather | 2 | Needed by ConditionsWidget, PitchWidget, NearEventsWidget on mount | Fetched independently by each widget (3+ RPCs) | Precached once in idle, widgets read from `cachedRpc` |
| Astro events | 2 | Needed by NearEventsWidget/NearEventsFullWidget on mount | Fetched independently by widget (12h cache) | Precached once in idle, widget reads from `cachedRpc` |
| Gear library (`preFetchGearLogicData`) | 2 | Needed for gear closet, but not for first paint; 1h server cache makes repeat cheap | Fire-and-forget precache | `requestIdleCallback` after reveal, only if no active trip |
| `globalRefreshDashboardExtras` | 2 | Journal/stats/sponsor — nice to have but not critical | 4× on boot | Once, deduplicated, in idle callback |
| Home location reverse geocode | 2 | Needed for greeting + status badge | Fetched inline in GPS flow | Precached in idle callback if coords exist but name is missing |
| Wikipedia summary | 3 | Only needed for MapWidget | Fetched on widget mount (24h cache) | Keep lazy — cache TTL makes it cheap when triggered |
| Unsplash image | 3 | Only needed for journal/dashboard background | Fetched on every journal generation | Cache 24h TTL, lazy on widget mount |
| ORS directions | 3 | Only needed when user clicks "Show route" | Fetched on every route preview adjustment | Cache 1h TTL, lazy on button click |
| Discovery scan | 3 | Only needed when user opens Discovery panel | Fetched on panel open (6h cache) | Keep lazy — cache TTL makes it cheap when triggered |
| Status badges (`/api/health`) | 2 | Needed for connection/location/data badges | Every 60s interval | Keep as-is |

### 9.3.1 Dashboard Widget Data Dependencies

Several dashboard widgets fetch their own data on mount, creating redundant RPCs:

| Widget | Data Fetched | Calls | Redundancy |
|---|---|---|---|
| `ConditionsWidget` | `getCurrentWeather` | 1 RPC | Duplicates `NearEventsWidget` weather call |
| `PitchWidget` | `getCurrentWeather` | 1 RPC | Duplicates `ConditionsWidget` weather call |
| `NearEventsWidget` | `getCurrentWeather` + `getAstroEventsData` | 2 RPCs | Weather duplicates Conditions/Pitch; astro is standalone |
| `NearEventsFullWidget` | `getCurrentWeather` + `getAstroEventsData` | 2 RPCs | Same as NearEventsWidget |
| `MapWidget` | `searchUnsplash` | 1 RPC | Standalone, no duplication |
| `WeatherFullWidget` | Reads `window.lastApiResult.weather` | 0 RPCs | Correct — uses already-fetched data |
| `GearChecklistWidget` | Reads `window.lastApiResult` | 0 RPCs | Correct — uses already-fetched data |

**Impact:** On first visit (or cache miss), the dashboard triggers 4-5 weather RPCs + 2 astro RPCs from widgets alone, on top of any `getGearData` RPC that also computed weather server-side.

**Fix:** Precached weather + astro in Tier 2 idle callback. Widgets call `cachedRpc` as before, but hit the precached localStorage entry instead of making network calls.

### 9.4 Implementation Guide

#### 9.4.1 Deduplicate `globalRefreshDashboardExtras()`

**Current:** Called 4 times on boot (lines 418, 547, 582, 609, 618 in `DashboardController.html`).

**Fix:** Add a `window._dashboardExtrasRefreshed` flag:

```js
function globalRefreshDashboardExtras() {
  if (window._dashboardExtrasRefreshed) return;
  window._dashboardExtrasRefreshed = true;
  // ... existing body ...
}
```

**Impact:** Eliminates 3 redundant journal reads + 3 redundant stat re-renders + 3 redundant sponsor slideshow renders.

#### 9.4.2 Protect `preFetchGearLogicData()`

**Current:** Fire-and-forget at `DashboardController.html:317`.

**Fix:** Add `.catch()` + move to idle callback:

```js
if (typeof window.preFetchGearLogicData === 'function') {
  requestIdleCallback(function() {
    window.preFetchGearLogicData().catch(function(err) {
      console.warn('[BOOT] preFetchGearLogicData failed:', err);
    });
  }, { timeout: 2000 });
}
```

**Impact:** Errors are visible in console; gear closet shows empty state instead of silently failing. Doesn't block dashboard reveal.

#### 9.4.3 Precached Weather in Idle

**Current:** Fetched on-demand by each widget independently.

**Fix:** Precached once in idle callback with `cachedRpc` 3h TTL:

```js
requestIdleCallback(function() {
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(function(pos) {
      var loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      window.cachedRpc('getCurrentWeather', loc, { ttl: 10800 })
        .catch(function() { /* silent — widgets will fetch on-demand */ });
    }, function() { /* silent — user denied GPS */ }, { timeout: 5000 });
  }
});
```

**Impact:** When user opens the Conditions widget 2 seconds later, `cachedRpc` hits the 3h localStorage cache. Zero network call.

#### 9.4.4 Precached Reverse Geocode

**Current:** Fetched inline in GPS flow + 3 other call sites.

**Fix:** If home coords exist but name is missing, precache the name in idle:

```js
requestIdleCallback(function() {
  var coords = window.globalLocationStore.getHomeLocation();
  if (coords && coords.coords && !coords.name) {
    window.cachedRpc('reverseGeocode', coords.coords, { ttl: 21600 })
      .then(function(res) {
        if (res && res.name) {
          window.globalLocationStore.setHomeLocation(coords.coords, res.name);
        }
      })
      .catch(function() { /* silent */ });
  }
});
```

**Impact:** Dashboard greeting shows "Good Morning, Madrid" instead of "Good Morning" on first load. No extra RPC when user later opens the location panel.

#### 9.4.5 Precached Weather + Astro Events in Idle

**Current:** Fetched on-demand by each widget independently. `ConditionsWidget`, `PitchWidget`, and `NearEventsWidget` each call `cachedRpc('getCurrentWeather')`. `NearEventsWidget` and `NearEventsFullWidget` each call `cachedRpc('getAstroEventsData')`. On first visit or cache miss, this is 4 weather RPCs + 2 astro RPCs.

**Fix:** Precached once in idle callback. Widgets keep their `cachedRpc` calls — they'll hit the precached localStorage entry:

```js
requestIdleCallback(function() {
  var home = window.globalLocationStore.getHomeLocation();
  if (!home || !home.coords) return;
  var loc = { lat: home.coords.lat, lon: home.coords.lon, name: home.name || '' };
  
  // Precache weather for ConditionsWidget, PitchWidget, NearEventsWidget
  window.cachedRpc('getCurrentWeather', loc, { ttl: 10800 })
    .catch(function() { /* silent — widgets will fetch on-demand if this fails */ });
  
  // Precache astro events for NearEventsWidget, NearEventsFullWidget
  window.cachedRpc('getAstroEventsData', loc, 'live', { ttl: 43200 })
    .catch(function() { /* silent */ });
}, { timeout: 2000 });
```

**Impact:** 6 widget RPCs collapsed to 0 on repeat visits (all hit `cachedRpc`'s 3h/12h localStorage cache). On first visit, 6 RPCs collapsed to 2. Dashboard widgets render instantly from cache.

#### 9.4.6 Deduplicate Widget RPCs via Shared Precached State

**Current:** Each widget calls `cachedRpc` independently. Even with caching, the first visit triggers parallel RPCs that hit the same server-side cache.

**Fix (follow-up):** After the idle precache in 9.4.5 completes, store the result in a shared `window._prefetchedWeather` / `window._prefetchedAstro` object. Widgets check this first before calling `cachedRpc`:

```js
// In DashboardController.html idle callback
window._prefetchedWeather = { loc: loc, ts: Date.now() };
window._prefetchedAstro = { loc: loc, ts: Date.now() };

// In widget mount
function _getWeather(loc) {
  if (window._prefetchedWeather && window._prefetchedWeather.ts > Date.now() - 300000) {
    return Promise.resolve(window._prefetchedWeather.data);
  }
  return window.cachedRpc('getCurrentWeather', loc, 'live', false);
}
```

**Impact:** Eliminates even the parallel RPC window on first visit. Widgets get data synchronously from the shared prefetch object.

#### 9.4.7 Lazy Wikipedia (Already Correct)

**Current:** Fetched on MapWidget mount with 24h cache via `WikiService`.

**Keep:** This is already the right pattern. No change needed.

#### 9.4.8 Cache Unsplash

**Current:** `JournalService.searchUnsplash()` calls Unsplash API on every journal generation. No cache.

**Fix:** Add 24h TTL cache via `createTtlCache`:

```js
// In JournalService.mjs
const unsplashCache = createTtlCache();
const UNSPLASH_CACHE_TTL_S = 86400;

searchUnsplash(query) {
  const cacheKey = 'unsplash:' + String(query).toLowerCase().trim();
  const cached = unsplashCache.get(cacheKey);
  if (cached !== null) return cached;
  // ... existing API call ...
  if (url) unsplashCache.put(cacheKey, url, UNSPLASH_CACHE_TTL_S);
  return url || '';
}
```

**Impact:** Regenerating a journal entry 5 times = 1 API call instead of 5.

#### 9.4.8 Cache OpenRouteService Routes

**Current:** Fetched on every route preview adjustment. No cache.

**Fix:** Add 1h TTL cache keyed by `(origin, destination, profile)`:

```js
// In MapView.html or a dedicated RouteService
const routeCache = createTtlCache();
const ROUTE_CACHE_TTL_S = 3600;

function fetchRouteCached(origin, destination, profile) {
  var key = [origin.lat, origin.lon, destination.lat, destination.lon, profile].join('|');
  var cached = routeCache.get(key);
  if (cached !== null) return Promise.resolve(cached);
  // ... existing API call ...
  routeCache.put(key, result, ROUTE_CACHE_TTL_S);
  return Promise.resolve(result);
}
```

**Impact:** User adjusts route start point 3 times = 1 API call instead of 3.

#### 9.4.9 Dedupe IPGeolocation

**Current:** `WeatherCoordinator.getIpLocation()` and `AstroEventsService` both call IPGeolocation independently.

**Fix:** Add shared 1h cache. Since both run server-side, a module-level `createTtlCache` in `WeatherCoordinator` (or a new `IpGeoCache.mjs`) works:

```js
// In WeatherCoordinator.mjs
const ipGeoCache = createTtlCache();
const IP_GEO_CACHE_TTL_S = 3600;

getIpLocation() {
  const cached = ipGeoCache.get('ip_location');
  if (cached !== null) return cached;
  // ... existing API call ...
  ipGeoCache.put('ip_location', result, IP_GEO_CACHE_TTL_S);
  return result;
}
```

**Impact:** A single `getGearData` call that needs both weather and astro events now makes 1 IP geo call instead of 2.

### 9.5 Boot Sequence Redesign

**Current boot sequence:**
```
DOMContentLoaded
  → globalUpdateLoader(10, 'Booting')
  → globalApplyPlugins()
  → requestIdleCallback(handleFirstRun)
      → API.rpc('hasUserGearData')  [blocks loader to 35%]
      → [if no data] showImportSampleDataDialog()
      → hideLoaderOnce()

window.load
  → version check → globalHardReset() if stale
  → globalUpdateLoader(25, 'Loading workspace')
  → API.rpc('getLastMissionState')  [blocks loader to 50%]
  → preFetchGearLogicData()  [fire-and-forget, blocks nothing]
  → globalRefreshDashboardExtras()  [×4, blocks nothing]
  → globalRevealAfterLoader()  [reveals dashboard]
  → globalUpdateStatusBadges()  [starts 60s interval]
```

**Recommended boot sequence:**
```
DOMContentLoaded
  → globalUpdateLoader(10, 'Booting')
  → globalApplyPlugins()
  → requestIdleCallback(handleFirstRun)
      → API.rpc('hasUserGearData')  [blocks loader to 35%]
      → [if no data] showImportSampleDataDialog()
      → hideLoaderOnce()

window.load
  → version check → globalHardReset() if stale
  → globalUpdateLoader(25, 'Loading workspace')
  → API.rpc('getLastMissionState')  [blocks loader to 50%, 30s timeout]
  → instant-resume from localStorage
  → globalRevealAfterLoader()  [reveals dashboard at 50%]
  
Post-reveal (requestIdleCallback, timeout 2000ms):
  → globalRefreshDashboardExtras()  [once, deduplicated]
  → preFetchGearLogicData()  [only if no active trip, with .catch()]
  → cachedRpc('getCurrentWeather', homeCoords)  [precache for widgets]
  → cachedRpc('getAstroEventsData', homeCoords, 'live')  [precache for NearEvents widget]
  → cachedRpc('reverseGeocode', homeCoords)  [if coords exist, no name]
  
Steady state:
  → globalUpdateStatusBadges()  [60s interval]
  → All other data fetched on-demand with caching
```

**Key changes:**
1. Dashboard reveals at 50% instead of waiting for precache
2. `preFetchGearLogicData()` runs in idle callback, not blocking reveal
3. `globalRefreshDashboardExtras()` runs once, not 4×
4. Weather + reverse geocode precached in idle if likely needed
5. Everything else lazy-loads on demand

#### 9.5.1 Loading Indicator — Keep, But Make It Faster

The app has a full-screen loader (`globalUpdateLoader` + `globalRevealAfterLoader`) that covers boot. **Keep it**, but change what it waits for.

**Current behavior:**
- Loader covers `hasUserGearData` + `getLastMissionState` + `preFetchGearLogicData` + `globalRefreshDashboardExtras`
- Dashboard reveals at 80-100% (after all precache completes)
- User stares at loader for 1-3s on cold boot

**Recommended behavior:**
- Loader covers ONLY Tier 1 steps: version check + `getLastMissionState` + instant-resume
- Dashboard reveals at ~40-50% (dashboard chrome + widget skeletons visible)
- `preFetchGearLogicData` + `globalRefreshDashboardExtras` + weather/astro precache run in idle callbacks AFTER reveal
- Widgets show their own skeletons while idle callbacks warm the cache

```
Loader timeline (current):
  0%   → page load
  10%  → 'Booting Trip Planner'
  25%  → 'Loading workspace'
  35%  → hasUserGearData resolved
  50%  → getLastMissionState resolved
  [delay: preFetchGearLogicData runs]
  [delay: globalRefreshDashboardExtras × 4]
  80%  → dashboard hydrated
  100% → reveal

Loader timeline (recommended):
  0%   → page load
  10%  → 'Booting Trip Planner'
  25%  → 'Loading workspace'
  35%  → hasUserGearData resolved
  50%  → getLastMissionState resolved + instant-resume
  50%  → REVEAL (dashboard chrome + widget skeletons visible)
  
  Post-reveal idle callbacks:
    → globalRefreshDashboardExtras() [journal, stats populate]
    → preFetchGearLogicData() [gear library warms]
    → cachedRpc weather/astro [widget data warms]
    → Widgets transition from skeleton → populated
```

**Why keep the loader at all:**
- Script parsing on 3G can take 500ms+. A loader prevents flash of unstyled content.
- The 2 RPC calls (`hasUserGearData`, `getLastMissionState`) take ~20-50ms each on a good connection, but can be 200ms+ on slow networks.
- The loader provides a visual "something is happening" signal during the only blocking phase.

**Why reveal earlier:**
- The dashboard chrome (hero, widget slots, sidebar) is static HTML — it can render instantly.
- Widgets that need data show skeletons, not empty states.
- The user can start interacting (click sidebar, open panels) while idle callbacks warm caches.
- Perceived performance is dramatically better even if actual time-to-data is the same.

**Implementation:**

```js
// In DashboardController.html window.load handler
function bootSequence() {
  globalUpdateLoader(25, 'Loading workspace');
  
  API.rpc('getLastMissionState')
    .then(function(state) {
      globalUpdateLoader(50, 'Ready');
      hydrateDashboard(state);
      return globalRevealAfterLoader(); // reveals at 50%
    })
    .then(function() {
      // Post-reveal idle callbacks — do NOT touch the loader
      requestIdleCallback(function() {
        globalRefreshDashboardExtras(); // deduplicated
        preFetchGearLogicData(); // with .catch()
        precacheWeatherAndAstro(); // for widgets
        precacheReverseGeocode(); // for greeting
      }, { timeout: 2000 });
    });
}
```

**Loader CSS:**
- Keep the existing loader overlay
- Reduce max opacity from 0.95 to 0.85 so the dashboard chrome shows through slightly (progressive reveal feel)
- Add a 300ms fade-out transition on `hideLoaderOnce()` so the dashboard appears smoothly

**Edge case — slow network:**
If `getLastMissionState` takes > 5s, the loader should show a "Still loading..." subtext with a retry button. This is a 10-line addition to the loader template.

**Edge case — first visit (no gear data):**
`hasUserGearData` may trigger `showImportSampleDataDialog()` which is a modal. The loader should hide before the modal appears, not after. This is already the behavior — `hideLoaderOnce()` is called before the modal is shown.

### 9.6 Metrics to Validate

After implementing the hybrid strategy, verify:

| Metric | Target | How to Measure |
|---|---|---|
| Time to first paint | < 1.5s on 3G | Chrome DevTools Performance tab |
| Time to interactive | < 2.5s on 3G | Chrome DevTools Performance tab |
| Boot RPC count | ≤ 2 (`hasUserGearData`, `getLastMissionState`) | DevTools Network tab |
| Boot loader percentage at reveal | 50% (not 80-100%) | `globalUpdateLoader` calls |
| Post-reveal idle callbacks | ≤ 3 | Console log `[IDLE]` markers |
| Cache hit rate (cachedRpc) | > 70% after first visit | Add `[CACHE]` telemetry (see §P1 recommendation #5) |
| Duplicate `globalRefreshDashboardExtras` calls | 0 | `window._dashboardExtrasRefreshed` flag |
| Fire-and-forget errors caught | 100% | `.catch()` on all idle callbacks |

### 9.7 When to Precache vs Lazy-Load — Decision Matrix

| Question | If Yes → Precache | If No → Lazy Load |
|---|---|---|
| Is the data needed for the dashboard to render correctly? | Precache (Tier 1) | — |
| Is the data needed for > 50% of user sessions? | Precache in idle (Tier 2) | — |
| Is the data needed for < 50% of sessions? | — | Lazy load (Tier 3) |
| Is the data expensive to compute (> 100ms)? | Precache in idle, not blocking | — |
| Is the data cheap to compute (< 100ms) and cacheable? | Lazy load with cache | — |
| Does the data change on every app launch? | Lazy load, short TTL | — |
| Does the data change rarely (hours/days)? | Precache with long TTL | — |
| Is the data user-specific (can't share cache)? | Precache after auth | — |
| Is the data anonymous (can share cache)? | Precache earlier, longer TTL | — |

### 9.8 Dev-Only Fetch Telemetry (Console Logging)

To make the cache observable, add a **dev-only fetch logger** that prints structured lines for every data fetch. This should only be active when `globalThis.currentUser.isDeveloper` is true, so production users never see it.

#### 9.8.1 Format

Use the existing `window.__bootLog` pattern with a new `[FETCH]` stage. The format is:

```
🌐 [FETCH] method=getCurrentWeather cache=HIT latency=2ms size=4.2KB
🌐 [FETCH] method=getAstroEventsData cache=MISS→network latency=380ms size=12.1KB
🌐 [FETCH] method=getGearData cache=MISS→network latency=1240ms size=284.5KB
🌐 [FETCH] method=reverseGeocode cache=HIT latency=0ms size=0.3KB
```

Fields:
- `method` — RPC method name or API endpoint
- `cache` — `HIT` (localStorage or in-process cache) or `MISS→network` (fresh API call)
- `latency` — wall-clock time from request start to response complete, in ms
- `size` — response body size in KB, rounded to 1 decimal. `0KB` for empty/null responses. Estimated from `Content-Length` header when available; falls back to `JSON.stringify(result).length / 1024` for RPC responses.

#### 9.8.2 Where to Instrument

Instrument these touch-points:

| Touch-point | File | What to log |
|---|---|---|
| `cachedRpc()` | `js/cached-rpc.mjs` | Every call: method, cache hit/miss, latency, size |
| `API.rpc()` | `js/api.service.mjs` | Every call: method, latency, size |
| `AppCache.get()` / `AppCache.put()` | `js/app-cache.mjs` | Read/write to localStorage TTL cache |
| `createTtlCache().get()` / `.put()` | `Utils/Cache.mjs` | Read/write to in-process TTL cache |
| `WikiService.search()` / `getSummary()` | `src/services/WikiService.mjs` | Wikipedia API calls |
| `JournalService.searchUnsplash()` | `src/services/JournalService.mjs` | Unsplash API calls |
| `fetchNearbyLocations()` | `server/overpass-discovery.mjs` | Overpass API calls |
| Widget mount data fetches | `src/views/widgets/*.mjs` | Each widget's `cachedRpc` or `API.rpc` call on mount |

#### 9.8.3 Implementation: `js/fetch-logger.mjs`

Create a small utility that wraps the existing `window.__bootLog`:

```js
// js/fetch-logger.mjs
(function () {
  'use strict';

  var STAGE = 'FETCH';
  var ICON = '🌐';
  var enabled = false;

  function _isDev() {
    if (typeof globalThis === 'undefined') return false;
    var u = globalThis.currentUser;
    return !!(u && u.isDeveloper);
  }

  function _formatSize(bytes) {
    if (!bytes || bytes <= 0) return '0KB';
    var kb = bytes / 1024;
    return kb < 1 ? Math.round(kb * 10) / 10 + 'KB' : Math.round(kb * 10) / 10 + 'KB';
  }

  function _log(method, cacheStatus, latencyMs, sizeBytes) {
    if (!enabled) return;
    var msg = 'method=' + method
      + ' cache=' + cacheStatus
      + ' latency=' + latencyMs + 'ms'
      + ' size=' + _formatSize(sizeBytes);
    if (typeof window.__bootLog === 'function') {
      window.__bootLog(STAGE, msg);
    } else if (typeof console !== 'undefined' && console.log) {
      console.log(ICON + ' [' + STAGE + '] ' + msg);
    }
  }

  // Public API
  window.__fetchLogger = {
    enable: function() { enabled = _isDev(); },
    isEnabled: function() { return enabled; },
    
    logFetch: function(method, latencyMs, sizeBytes) {
      _log(method, 'MISS→network', latencyMs, sizeBytes);
    },
    
    logCacheHit: function(method, latencyMs, sizeBytes) {
      _log(method, 'HIT', latencyMs, sizeBytes);
    },
    
    logCacheWrite: function(method, sizeBytes) {
      _log(method, 'WRITE', 0, sizeBytes);
    },
    
    measure: function(method, fn, getSize) {
      // Wraps a function and logs its execution
      var start = performance.now();
      var result = fn();
      var latency = Math.round(performance.now() - start);
      var size = 0;
      if (getSize && result) {
        try { size = getSize(result); } catch (_) { size = 0; }
      }
      _log(method, 'MISS→network', latency, size);
      return result;
    }
  };

  // Auto-enable on load if dev user
  if (_isDev()) {
    enabled = true;
    if (typeof window.__bootLog === 'function') {
      window.__bootLog('FETCH', 'Dev telemetry enabled (isDeveloper=true)');
    }
  }
})();
```

#### 9.8.4 Integration Points

**`js/cached-rpc.mjs`** — wrap the cache check and RPC call:

```js
// After cache check:
if (!forceRefresh && cached !== null) {
  window.__fetchLogger && window.__fetchLogger.logCacheHit(method, 0, _sizeof(cached));
  return Promise.resolve(cached);
}

// After RPC success:
rpcPromise.then(function(data) {
  window.__fetchLogger && window.__fetchLogger.logFetch(method, latency, _sizeof(data));
  // ... cache + resolve
});
```

**`js/app-cache.mjs`** — log `AppCache.get()` hits and `AppCache.put()` writes:

```js
get: function(method, params) {
  var entry = store[key];
  if (entry) {
    window.__fetchLogger && window.__fetchLogger.logCacheHit(method, 0, _sizeof(entry.data));
    return entry.data;
  }
  return null;
},
put: function(method, params, data, ttlSeconds) {
  // ...
  window.__fetchLogger && window.__fetchLogger.logCacheWrite(method, _sizeof(data));
}
```

**Widgets** — wrap their `cachedRpc` calls:

```js
var start = performance.now();
window.cachedRpc('getCurrentWeather', args, 'live', false)
  .then(function(data) {
    var latency = Math.round(performance.now() - start);
    window.__fetchLogger && window.__fetchLogger.logCacheHit('getCurrentWeather', latency, _sizeof(data));
  });
```

#### 9.8.5 Size Estimation Helper

For RPC responses (objects), use:

```js
function _sizeof(obj) {
  if (!obj) return 0;
  try {
    return Math.round(JSON.stringify(obj).length / 1024 * 10) / 10;
  } catch (_) { return 0; }
}
```

For `fetch()` responses, use the `Content-Length` header when present:

```js
var size = 0;
var cl = response.headers.get('Content-Length');
if (cl) size = parseInt(cl, 10);
```

#### 9.8.6 Gating

The logger is **completely inert** for non-dev users:

- `window.__fetchLogger.enable()` checks `globalThis.currentUser.isDeveloper` on load
- All `window.__fetchLogger` calls are guarded with `&& window.__fetchLogger` so they're no-ops if the IIFE didn't initialize
- The IIFE runs synchronously in `index-shell.html` `<head>`, before any module loads
- Zero overhead when disabled: the `&&` short-circuit means the function body never executes

#### 9.8.7 Example Console Output

For a returning user with warm caches:

```
🌐 [FETCH] method=getLastMissionState cache=MISS→network latency=24ms size=2.1KB
🌐 [FETCH] method=getCurrentWeather cache=HIT latency=0ms size=4.2KB
🌐 [FETCH] method=getAstroEventsData cache=HIT latency=0ms size=12.1KB
🌐 [FETCH] method=reverseGeocode cache=HIT latency=0ms size=0.3KB
```

For a new user with cold caches:

```
🌐 [FETCH] method=getLastMissionState cache=MISS→network latency=24ms size=2.1KB
🌐 [FETCH] method=getCurrentWeather cache=MISS→network latency=210ms size=4.5KB
🌐 [FETCH] method=getAstroEventsData cache=MISS→network latency=380ms size=12.1KB
🌐 [FETCH] method=getGearData cache=MISS→network latency=1240ms size=284.5KB
🌐 [FETCH] method=searchUnsplash cache=MISS→network latency=95ms size=0.1KB
```

For a developer forcing refresh:

```
🌐 [FETCH] method=getCurrentWeather cache=MISS→network latency=205ms size=4.5KB
🌐 [FETCH] method=getAstroEventsData cache=MISS→network latency=375ms size=12.1KB
```

This immediately answers: what was fetched, from where, how long it took, and how big the response was.

#### 9.8.8 Follow-up: Aggregate Stats

Once the logger is in place, add a `window.__fetchStats` aggregator that tracks:

- Total fetches by method
- Cache hit rate per method
- Average latency per method
- Total bytes transferred

Expose it via `window.__fetchStats.dump()` so developers can type it in DevTools and see a summary table. This is a 30-line addition on top of the logger.

---

## 10. Widget Loading States, Button States & Cache Correctness

### 10.1 Current State

| Element | Loading / Disabled State |
|---|---|
| `MapWidget` | ✅ Has `loading` param + spinner HTML |
| `ConditionsWidget` | ❌ No loading state — renders empty, then populates |
| `PitchWidget` | ❌ No loading state — renders empty, then populates |
| `NearEventsWidget` | ❌ No loading state — renders empty, then populates |
| `NearEventsFullWidget` | ❌ No loading state — renders empty, then populates |
| `Create Trip` button | ❌ No loading state (correct — it's instant navigation) |
| `Resume Trip` button | ❌ No loading state (correct — it's instant navigation) |
| `Resume Draft` button | ⚠️ Has `aria-disabled` when no draft, but no visual disabled styling |
| `ulAsyncState()` | ❌ Not implemented anywhere — exists only in `AGENTS.md` and `proposal/` docs |

### 10.2 Widget Loading States

**Rule:** A widget that fetches data asynchronously MUST show a skeleton or loading indicator for its data-bound elements, not an empty state. The widget chrome (header, container) renders immediately; only the data-bound content waits.

**Current broken pattern:**

```js
// ConditionsWidget — renders empty template, then populates
slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);  // user sees empty
cachedRpc('getCurrentWeather', args).then(function(data) {
  // populate data-bind spans
});
```

**Correct pattern (MapWidget already does this):**

```js
// 1. Render skeleton template immediately
slotEl.innerHTML = applyI18n(SKELETON_TEMPLATE, locale);

// 2. Kick off async fetch
cachedRpc('getCurrentWeather', args, 'live', false)
  .then(function(data) {
    // 3. Populate data-bound spans
    setText('temp-value', data.temp);
    setText('condition-icon', data.condition);
  })
  .catch(function(err) {
    // 4. On error, show retry state
    slotEl.innerHTML = applyI18n(ERROR_TEMPLATE, locale);
  });
```

**Which widgets need this:**

| Widget | Data-Bound Elements | Skeleton Needed? | Template to Add |
|---|---|---|---|
| `ConditionsWidget` | Temperature, humidity, wind, condition icon | ✅ Yes | `SKELETON_TEMPLATE` with `.skeleton-block` spans for each value |
| `PitchWidget` | Pitch recommendation text, confidence | ✅ Yes | `SKELETON_TEMPLATE` with `.skeleton-text` spans |
| `NearEventsWidget` | Event count, next event name/date | ✅ Yes | `SKELETON_TEMPLATE` with `.skeleton-block` + `.skeleton-text` |
| `NearEventsFullWidget` | Same as NearEventsWidget | ✅ Yes | Same as NearEventsWidget |
| `MapWidget` | Already has loading state | ✅ Keep as-is | — |
| `WeatherFullWidget` | Reads `window.lastApiResult.weather` synchronously | ❌ No | — |
| `GearChecklistWidget` | Reads `window.lastApiResult` synchronously | ❌ No | — |
| `LastAdventureWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `LifetimeStatsWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `InspirationWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `TipsWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `TripQuickWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `TripPrepWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `TodayWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `LunarPhaseWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `GearClosetWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `MissionTipsWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `AchievementsWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `FavouritesRotorWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `DiscoveryRotorWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `SupportWidget` | No data fetch | ❌ No | — |
| `SponsorWidget` | Reads `localStorage` synchronously | ❌ No | — |
| `UserLocationWidget` | Reads `globalLocationStore` synchronously | ❌ No | — |

**Skeleton CSS already exists** in `src/styles/styles/_skeleton.css`. Use `.skeleton-block` for values and `.skeleton-text` for labels. Do NOT add new skeleton CSS classes — reuse the existing ones.

### 10.3 Button Loading / Disabled States

#### 10.3.1 Create Trip (`#dashboard-btn-plan-new`)

**Current:** Always enabled. Clicking it calls `startNewTrip()` → `globalShellMode.set('designing')`.

**Assessment:** This is correct. `Create Trip` is a navigation action, not a data-dependent action. It's instant. Disabling it while "data loads" creates a stuck button with no recovery path.

**Action:** Keep as-is. No loading state needed.

#### 10.3.2 Resume Trip (`#dashboard-btn-resume-trip`)

**Current:** Always enabled. Clicking it calls `globalShellMode.set('deployed')`.

**Assessment:** This is also correct for the same reason — it's instant mode switching. However, if the active trip workspace itself needs to load heavy data, the user sees a flash of empty workspace. That's a separate issue (the workspace should show its own loading state).

**Action:** Keep as-is for the button itself. If the deployed workspace needs data, it should show its own loading indicator.

#### 10.3.3 Resume Trip Click Spinner (UX Polish)

**Current:** No visual feedback on click. If the mode switch takes > 100ms (e.g., workspace hydration), the user might click again.

**Fix:** Add a 500ms debounce spinner on click:

```js
resumeCta.addEventListener('click', function() {
  var btn = this;
  var originalHtml = btn.innerHTML;
  btn.innerHTML = '<span class="btn-spinner" style="margin:0;width:14px;height:14px;border-width:2px;"></span>';
  btn.disabled = true;
  setTimeout(function() {
    window.globalShellMode.set('deployed');
    btn.innerHTML = originalHtml;
    btn.disabled = false;
  }, 500);
});
```

**Impact:** Prevents double-clicks. Spinner disappears once mode switch completes (or after 500ms fallback).

#### 10.3.4 Resume Draft (`#dashboard-btn-resume`)

**Current:** Has `aria-disabled="true"` when no draft exists, but the button still looks clickable (no visual `.disabled` class, no `cursor: not-allowed`).

**Fix:** Add visual disabled state:

```js
if (!hasDraft) {
  resumeBtn.setAttribute('aria-disabled', 'true');
  resumeBtn.classList.add('disabled');  // NEW
  resumeBtn.style.opacity = '0.5';
  resumeBtn.style.cursor = 'not-allowed';
  resumeBtn.style.pointerEvents = 'none';
} else {
  resumeBtn.removeAttribute('aria-disabled');
  resumeBtn.classList.remove('disabled');
  resumeBtn.style.opacity = '';
  resumeBtn.style.cursor = '';
  resumeBtn.style.pointerEvents = '';
}
```

**CSS rule to add:**

```css
#dashboard-btn-resume.disabled {
  opacity: 0.5;
  cursor: not-allowed;
  pointer-events: none;
}
```

### 10.4 Cache Correctness Guarantees

A cache is only useful if it's **correct**. The following invariants must hold:

#### 10.4.1 TTL Enforcement

| Cache | Invariant | Risk if Broken |
|---|---|---|
| `AppCache` (localStorage) | Entries MUST expire after their TTL | Stale weather shown for days |
| `createTtlCache` (in-process) | Entries MUST auto-expire on read | Memory leak, stale gear data |
| `astroCache` | 12h TTL enforced | Celestial events from last week shown |
| `GearRepository._cache` | 1h TTL enforced | User imports new gear, sees old list |
| `OpenWeatherMapProvider._geocodeCache` | 6h TTL enforced | Wrong location name after move |

**Enforcement:** `createTtlCache.get()` already auto-deletes expired entries. `AppCache.get()` calls `_purgeExpired()` on every read. These are correct. The risk is in call sites that bypass these helpers (e.g., `localStorage.getItem('td_astro_events')` in `CelestialOutlookPanel.mjs` reads raw localStorage without TTL check).

**Fix:** All localStorage reads for cached data MUST go through `AppCache.get()` or check `td_astro_events_ts` against the TTL. Raw `localStorage.getItem()` without timestamp validation is a correctness bug.

#### 10.4.2 Cache Key Stability

Cache keys MUST be deterministic for the same input:

| Cache | Key Formula | Stable? |
|---|---|---|
| `AppCache` | `method + '::' + JSON.stringify(params, sortedKeys)` | ✅ Yes |
| `astroCache` | `ASTRO_EVENTS_CACHE_<mode>_<locId>` | ⚠️ Depends on `locId` stability |
| `_weatherDataCache` | `CACHE_VERSION_<type>_<locKey>` | ✅ Yes |
| `GearRepository._cache` | `<userId>::<sheetName>` | ✅ Yes |
| `lunarCache` | `lunar_<utcDay>_<loc>_<mode>` | ⚠️ `loc` must be stable string |

**Risk:** If `locId` or `locKey` is computed from floating-point coordinates without rounding, `41.41` and `41.41000000000001` produce different keys. This splits the cache and causes redundant API calls.

**Fix:** All location-based cache keys MUST round lat/lon to 3 decimal places (~110m precision) before stringifying. This is already done in `OpenWeatherMapProvider._geocodeCache` (line 35: `lat.toFixed(3) + ',' + lon.toFixed(3)`) — enforce the same pattern everywhere.

#### 10.4.3 Cache Invalidation Correctness

When data changes, the cache MUST be invalidated atomically:

| Event | Cache to Invalidate | Current Behavior |
|---|---|---|
| User imports new gear | `GearRepository._cache` (server), IndexedDB (client) | Server invalidates ✅, client does NOT ❌ |
| User changes home location | `reverseGeocode` cache for old coords | Not invalidated ❌ |
| User changes destination | Weather cache for old destination | Not invalidated ❌ |
| Version update | ALL caches | `globalHardReset()` clears everything ✅ |
| Force refresh from Celestial panel | `astroCache` + `AppCache` for astro | Broken (args bug) ❌ |

**Atomicity rule:** Invalidation MUST be all-or-nothing. Partial invalidation (e.g., clearing server cache but not client IndexedDB) creates a window where the client serves stale data while the server serves fresh data.

#### 10.4.4 Cache Stampede Prevention

Under concurrent requests for the same uncached data, all requests hit the network simultaneously. This is a **cache stampede**.

**Example:** User opens dashboard → 5 widgets call `cachedRpc('getCurrentWeather')` simultaneously → cache miss → 5 parallel RPCs → server processes 5 identical weather requests.

**Current mitigation:** `cachedRpc` is synchronous on the client (returns a Promise), so all 5 calls resolve from the same Promise chain. But on the server, each RPC is a separate HTTP request, and `getCurrentWeather` is called 5 times.

**Fix:** Add a **request deduplication** layer in `cachedRpc`:

```js
var inFlight = {};

function cachedRpc(method, params, opts) {
  var key = buildKey(method, params);
  
  // Dedupe concurrent requests for the same key
  if (inFlight[key]) return inFlight[key];
  
  var promise = _doFetch(method, params, opts);
  inFlight[key] = promise;
  promise.then(function() { delete inFlight[key]; });
  promise.catch(function() { delete inFlight[key]; });
  
  return promise;
}
```

**Impact:** 5 simultaneous widget RPCs for weather → 1 actual network call, 4 Promise resolves from the same response.

#### 10.4.5 Cache Poisoning Prevention

A cache entry MUST NOT be written if the fetch failed:

```js
// WRONG — caches null/undefined on failure
AppCache.put(method, params, data, ttl);  // data could be null

// CORRECT — only cache on success
if (data !== null && data !== undefined) {
  AppCache.put(method, params, data, ttl);
}
```

**Current behavior:** `cached-rpc.mjs:96-101` only calls `put` inside the `.then()` success handler, which is correct. But `AppCache.put()` itself doesn't validate — it's the caller's responsibility.

**Fix:** Add a guard in `AppCache.put()`:

```js
put: function(method, params, data, ttlSeconds) {
  if (data === null || data === undefined) return;  // Don't cache nulls
  // ...
}
```

### 10.5 Unit Test Plan

This is the most critical part of the app. Every cache layer, prefetch decision, and widget loading state MUST be tested.

#### 10.5.1 Test Structure

```
tests/
├── unit/
│   ├── cache/
│   │   ├── app-cache.tests.js        ← localStorage TTL cache
│   │   ├── cached-rpc.tests.js       ← RPC cache wrapper
│   │   ├── ttl-cache.tests.js        ← createTtlCache() in-memory cache
│   │   └── cache-bus.tests.js        ← unified cache bus (when implemented)
│   ├── services/
│   │   ├── WikiService.tests.js      ← Wikipedia search + summary + URL builder
│   │   ├── WeatherService.tests.js   ← weather fetch + cache
│   │   ├── AstroEventsService.tests.js ← astro fetch + cache
│   │   └── LocationCoordinator.tests.js ← resolve, validate, reverse geocode
│   ├── widgets/
│   │   ├── ConditionsWidget.tests.js ← skeleton → populated flow
│   │   ├── PitchWidget.tests.js      ← skeleton → populated flow
│   │   ├── NearEventsWidget.tests.js ← dual-fetch → populated flow
│   │   └── MapWidget.tests.js        ← loading → populated flow (already exists?)
│   ├── boot/
│   │   ├── boot-sequence.tests.js    ← staged init, loader percentages
│   │   └── prefetch.tests.js         ← idle callback scheduling, deduplication
│   └── api/
│       ├── OpenRouteService.tests.js ← route cache
│       └── Unsplash.tests.js         ← image search cache
```

#### 10.5.2 `app-cache.tests.js` (localStorage TTL Cache)

| Test | Assertion |
|---|---|
| `put` then `get` within TTL | Returns same data |
| `put` then `get` after TTL expires | Returns `null` |
| `put` with `null` data | Does not write entry |
| `get` on missing key | Returns `null` |
| `delete` removes specific entry | Other entries preserved |
| `clear` removes all entries | Store is empty |
| `_purgeExpired` removes only expired entries | Fresh entries preserved |
| Quota exceeded → clear + retry | Does not throw |
| `getTimestamp` returns epoch ms | Within 1s of `put` time |
| `getTimestamp` returns `null` for expired entry | Entry is deleted |

#### 10.5.3 `cached-rpc.tests.js` (RPC Cache Wrapper)

| Test | Assertion |
|---|---|
| First call → cache miss → RPC invoked | `API.rpc` called once |
| Second call within TTL → cache hit | `API.rpc` NOT called, returns cached data |
| Call with `forceRefresh: true` → bypasses cache | `API.rpc` called despite existing cache |
| Concurrent calls for same method → deduplicated | `API.rpc` called once, both promises resolve |
| Custom `ttl` in opts | Entry expires at custom TTL |
| RPC failure → not cached | Next call invokes `API.rpc` again |
| `_sizeof` helper | Correctly estimates object size in KB |
| Dev-only logger activation | Logger disabled when `isDeveloper=false` |
| Dev-only logger activation | Logger enabled when `isDeveloper=true` |

#### 10.5.4 `ttl-cache.tests.js` (In-Memory TTL Cache)

| Test | Assertion |
|---|---|
| `put` then `get` within TTL | Returns value |
| `put` then `get` after TTL | Returns `null`, entry deleted |
| `get` on missing key | Returns `null` |
| `delete` removes entry | Subsequent `get` returns `null` |
| `put` with default TTL (600s) | Entry expires at ~10m |
| Concurrent `put` + `get` | No race condition |

#### 10.5.5 `WikiService.tests.js`

| Test | Assertion |
|---|---|
| `search('Yosemite')` → returns URL | URL contains `wikipedia.org` |
| `search('')` → returns `''` | Empty string, no API call |
| `search` result cached | Second call within 24h returns same result without API call |
| `getSummary('Yosemite_Valley')` → returns object | Has `summary`, `thumbnail`, `url` |
| `getSummary` result cached | Second call within 24h returns cached |
| `getSummary` for disambiguation page | Returns `null` |
| `buildWikiUrl('en:Yosemite_Valley', null)` | Returns `https://en.wikipedia.org/wiki/Yosemite_Valley` |
| `buildWikiUrl(null, 'Q12345')` | Returns `https://www.wikidata.org/wiki/Q12345` |
| `buildWikiUrl(null, null)` | Returns `null` |
| `clearCache()` | All entries removed |

#### 10.5.6 `LocationCoordinator.tests.js` (when implemented)

| Test | Assertion |
|---|---|
| `resolve({ lat: 40.41, lon: -3.70 })` | Returns coords + reverse-geocoded name |
| `resolve("Madrid, ES")` | Returns geocoded coords + name |
| `resolve(null)` | Returns IP fallback or null |
| `validateCoords(40.41, -3.70)` | Returns `{ valid: true }` |
| `validateCoords(NaN, -3.70)` | Returns `{ valid: false, error: '...' }` |
| `validateCoords(100, -3.70)` | Returns `{ valid: false }` (lat > 90) |
| `setHomeLocation({ lat, lon }, "Madrid")` | Persists to localStorage, emits event |
| `setHomeLocation` with invalid coords | No write, no emit |
| `getHomeLocation()` before any set | Returns `null` |
| `getHomeLocation()` after set | Returns `{ coords, name }` |
| `reverseGeocode` twice within 6h | Second call hits cache |
| `captureGps()` with permission denied | Throws with error code 1 |
| `captureGps()` with timeout | Throws with error code 3 |

#### 10.5.7 Widget Loading State Tests

**Pattern for all async widgets:**

| Test | Assertion |
|---|---|
| Mount with no data → renders skeleton | `slotEl.innerHTML` contains `.skeleton-block` or `.skeleton-text` |
| Mount with cached data → renders populated | `slotEl.innerHTML` contains data values, NOT skeleton |
| Mount with cached data → no `cachedRpc` call | `cachedRpc` not invoked (or invoked but hits cache) |
| Mount with fresh data → skeleton → populated | After promise resolves, skeleton replaced with data |
| Mount with fetch error → error state | `slotEl.innerHTML` contains retry button/message |
| Retry click → re-fetches | `cachedRpc` called again |

**Widget-specific tests:**

| Widget | Specific Assertions |
|---|---|
| `ConditionsWidget` | Skeleton has 4 `.skeleton-block` spans (temp, feels, humidity, wind); populated has correct `data-bind` values |
| `PitchWidget` | Skeleton has 2 `.skeleton-text` spans; populated has pitch text + confidence |
| `NearEventsWidget` | Skeleton has `.skeleton-block` for count + `.skeleton-text` for next event; populated has event count + next event name |
| `MapWidget` | Existing loading param renders spinner; populated renders image + summary |

#### 10.5.8 Button State Tests

| Test | Assertion |
|---|---|
| `Resume Draft` with no draft | Button has `aria-disabled="true"`, `.disabled` class, `opacity: 0.5`, `pointer-events: none` |
| `Resume Draft` with draft present | Button has no `aria-disabled`, no `.disabled`, opacity normal, pointer-events auto |
| `Create Trip` click | `globalShellMode.set('designing')` called immediately |
| `Resume Trip` click | `globalShellMode.set('deployed')` called after 500ms spinner |
| `Resume Trip` double-click within 500ms | Second click ignored (button disabled) |

#### 10.5.9 Boot Sequence Tests

| Test | Assertion |
|---|---|
| `handleFirstRun` → `hasUserGearData` RPC | Called exactly once on DOMContentLoaded |
| `window.load` → `getLastMissionState` RPC | Called exactly once |
| `window.load` → `preFetchGearLogicData` | Called in idle callback, not blocking reveal |
| `globalRefreshDashboardExtras` called 4× | Actually called once (deduplication flag works) |
| Dashboard reveal loader percentage | ≤ 50% before reveal |
| Post-reveal idle callbacks | ≤ 3 scheduled |

#### 10.5.10 Integration Test: Full Boot → Widget Render

Simulate a full boot sequence with mocked `API.rpc` and `localStorage`:

```
1. DOMContentLoaded
   → handleFirstRun() → API.rpc('hasUserGearData') → resolve({ hasData: true })
   → hideLoaderOnce()

2. window.load
   → version check (match)
   → API.rpc('getLastMissionState') → resolve({ weather: {...} })
   → instant-resume from localStorage
   → globalRevealAfterLoader() → dashboard visible

3. Post-reveal idle callbacks fire
   → globalRefreshDashboardExtras() → journal rendered
   → preFetchGearLogicData() → gear library cached
   → cachedRpc('getCurrentWeather') → weather cached
   → cachedRpc('getAstroEventsData') → astro cached

4. Widgets mount
   → ConditionsWidget: skeleton → populated from cache (0 RPCs)
   → PitchWidget: skeleton → populated from cache (0 RPCs)
   → NearEventsWidget: skeleton → populated from cache (0 RPCs)
   → MapWidget: loading → populated from cache (0 RPCs)

Assertions:
  - Total API.rpc calls during boot: ≤ 2
  - Total cachedRpc calls after boot: 4 (precache) + 4 (widgets, all HIT)
  - No uncached widget RPCs
  - Dashboard visible within 1.5s (simulated)
```

### 10.6 Test Execution

All tests run via `npm test`. The existing test infrastructure uses:

- **Test runner:** Node.js native (`node file.tests.js`)
- **Assertion library:** Custom `tester` pattern (see `js/api.service.tests.js`)
- **Mocking:** Manual stub functions (no Jest/Vitest)

**New tests must follow the same pattern.** No new test framework. Add `.tests.js` files alongside the source files they test, or in the `tests/unit/` hierarchy if the project adopts one.

### 10.7 Cache Correctness Checklist (Pre-Deploy)

Before any release, verify:

- [ ] All `localStorage` reads for cached data go through `AppCache.get()` or check timestamps
- [ ] No raw `localStorage.getItem('td_astro_events')` without TTL validation
- [ ] All cache keys round coordinates to 3 decimal places
- [ ] `AppCache.put()` rejects `null`/`undefined` values
- [ ] `invalidateGearCache` RPC clears both server and client caches
- [ ] `forceRefresh` bypasses both `AppCache` and `createTtlCache`
- [ ] `preFetchGearLogicData()` has `.catch()` with visible error logging
- [ ] `globalRefreshDashboardExtras()` deduplication flag is set
- [ ] All async widgets show skeleton before populated state
- [ ] `Resume Draft` visual disabled state matches `aria-disabled`
- [ ] `Create Trip` / `Resume Trip` buttons never disabled
- [ ] `Resume Trip` click spinner prevents double-click
- [ ] Dev-only fetch logger is inert for non-dev users
- [ ] `window.__fetchLogger` calls guarded with `&&` short-circuit
- [ ] No cache stampede on concurrent widget RPCs (deduplication active)

---

## 11. MongoDB ↔ Cache ↔ localStorage Interaction

### 10.1 Current State

MongoDB is the **server-side source of truth** for all persistent data. The client never talks to MongoDB directly — it goes through `/api/rpc`. The data flow is:

```
MongoDB (source of truth)
  ↓
Server-side repositories (GearRepository, TripLogsRepository, etc.)
  ↓ Server-side createTtlCache (in-process, per-user or global)
  ↓
/api/rpc
  ↓
Client cachedRpc (localStorage TTL cache)
  ↓
Client in-memory cache (createTtlCache, session-only)
  ↓
Widgets / panels / views
```

**Key files:**
- `server/server.js:1077-1096` — MongoDB connection + ping
- `server/server.js:72-84` — MongoStore session cache (14-day TTL)
- `src/repositories/GearRepository.mjs` — gear sheets, 1h TTL cache, invalidated on write
- `src/repositories/TripLogsRepository.mjs` — trip logs, no server-side cache
- `src/repositories/AchievementRepository.mjs` — achievements, localStorage cache
- `src/repositories/UserStatsRepository.mjs` — stats, in-memory cache
- `src/stores/appDataStore.mjs` — favourite places, in-memory + localStorage fallback
- `src/utils/GearDataImporter.html` — IndexedDB gear cache

### 10.2 MongoDB Connection & Session Cache

**Connection:**
- Mongoose connects to MongoDB Atlas on server boot (`server.js:1077-1096`)
- Connection is **required** — server aborts if `MONGO_URI` is missing
- Retry logic: up to 50 attempts with 100ms delay (~5s total)
- Ping on connect to verify deployment reachability

**Session cache:**
- `MongoStore.create({...})` at `server.js:72` — stores Express sessions in MongoDB
- 14-day TTL, lazy connect on first session write
- Sessions survive server restarts

**Gap:** No client-side indication when MongoDB is unavailable. If MongoDB goes down after boot, the server returns 500s for all RPCs, but the client shows stale cached data with no warning.

### 10.3 Server-Side Repository Caching

| Repository | MongoDB Collection | Cache | TTL | Invalidation |
|---|---|---|---|---|
| `GearRepository` | `sheets` | `createTtlCache` (Map) | 1h (3600s) | `_cacheRemove(key)` on write |
| `TripLogsRepository` | `trip_logs` | **None** | — | — |
| `AchievementRepository` | `gear_logic_rules` + computed | `localStorage` (`td_achievements`) | Until manual refresh | `refresh()` clears cache |
| `UserStatsRepository` | computed from `trip_logs` | In-memory `_cache` | Until manual refresh | `_cache(result)` on compute |
| `ClimateTrendsRepository` | computed from `trip_logs` | In-memory `_cache` | Until manual refresh | `_cache(snapshot)` on compute |
| `FavoritePlacesRepository` | `favorite_places` | In-memory + `localStorage` fallback | Until manual refresh | `refresh()` clears memory cache |

**What works well:**
- `GearRepository` has the most mature cache: 1h TTL, per-user keys, explicit invalidation on every write operation (`saveCustomItem`, `modifyGearItem`, `addGearItem`, `editGearItem`, `bulkModify`, `seedCategory` all call `_cacheRemove`)
- `AchievementRepository` uses localStorage as a persistent cache with explicit `refresh()` method

**What's broken or missing:**
- `TripLogsRepository` has **no server-side cache**. Every `getAll()` call hits MongoDB. For a user with 500+ trip logs, this is a full collection scan on every dashboard render.
- `UserStatsRepository` and `ClimateTrendsRepository` cache in memory but have **no TTL**. The cache lives until server restart or manual `refresh()`. If a user completes a new trip, the stats don't update until they manually refresh or the server restarts.
- No unified cache invalidation signal. When `GearRepository` invalidates its cache, `TripLogsRepository` doesn't know. When a new trip is saved, `UserStatsRepository` doesn't know to invalidate.

### 10.4 Client-Side MongoDB-Backed Data

The client accesses MongoDB data through RPCs. Here's what's cached where:

| Data | MongoDB Source | Client Cache | TTL | Stale? |
|---|---|---|---|---|
| Gear library (clothing, sleep, master) | `sheets` collection | IndexedDB (`GearDataDB`) + `window.cachedRichGearLibrary` | Until version mismatch | ⚠️ Yes — client not invalidated on server write |
| Trip logs (history) | `trip_logs` collection | `localStorage` (`trip_dialed_pastLogs_cache`) | **None** | ⚠️ Yes — never invalidated |
| Achievements | Computed from `trip_logs` | `localStorage` (`td_achievements`) | Until `refresh()` | ⚠️ Yes — stale after new trip |
| User stats | Computed from `trip_logs` | In-memory + `localStorage` | Until `refresh()` | ⚠️ Yes — stale after new trip |
| Favourite places | `favorite_places` collection | In-memory + `localStorage` fallback | Until `refresh()` | ⚠️ Yes — stale after add/remove |
| Mission state | **Should be** `trips` collection | `localStorage` (`lastApiResult`) | **None** | ✅ `getLastMissionState` is a stub, so this doesn't work |
| Gear logic overrides | `gear_logic_rules` collection | `localStorage` (`td_gear_logic_overrides`) | Until manual clear | ⚠️ Yes — stale after server-side rule change |

### 10.5 The Critical Gap: MongoDB → Client Cache Invalidation

**This is the biggest correctness gap in the app.**

When data changes in MongoDB, the client cache is **never notified**. The invalidation chain is broken at every link:

```
MongoDB write (user imports gear, completes trip, adds favourite)
  ↓
Server-side repo invalidates its in-process cache ✅
  ↓
Server returns success to client ✅
  ↓
Client localStorage / IndexedDB NOT invalidated ❌
  ↓
Client continues serving stale data on next load ❌
```

**Concrete examples:**

1. **User imports new gear:**
   - Server: `GearDataImporter.loadGearData()` → MongoDB write → `GearRepository._cacheRemove()` ✅
   - Client: IndexedDB `GearDataDB` NOT cleared ❌
   - Next boot: `preFetchGearLogicData()` reads stale IndexedDB → `window.cachedRichGearLibrary` has old data

2. **User completes a trip:**
   - Server: `JournalService.saveLog()` → MongoDB write ✅
   - Client: `trip_dialed_pastLogs_cache` NOT updated ❌
   - Dashboard: `TripHistoryWidget` shows old trip list until manual refresh

3. **User earns an achievement:**
   - Server: `AchievementRepository.computeFromLogs()` → detects new badge ✅
   - Client: `td_achievements` NOT updated ❌
   - Achievements widget shows stale badge count

4. **User changes home location:**
   - Server: `reverseGeocode` cache updated ✅
   - Client: `AppCache` entry for old coords NOT invalidated ❌
   - Dashboard greeting shows old location name until TTL expires

### 10.6 Recommended Invalidation Architecture

The invalidation chain MUST be atomic. When MongoDB data changes, every cache layer from server to client must be notified.

#### 10.6.1 Server-Side: Publish Invalidation Events

When a repository write succeeds, emit an invalidation event:

```js
// In GearRepository.mjs (after _cacheRemove)
const invalidations = [
  { method: 'getGearLibraryFull', params: { userId: this.userId, sheetName } },
  { method: 'getMasterGearValues', params: { userId: this.userId } }
];
// Send to client via RPC response header or WebSocket
```

**Simpler approach:** Return `invalidate` hints in the RPC response:

```js
// RPC response shape
{
  "data": { ... },
  "invalidate": [
    { "method": "getGearLibraryFull", "params": { "userId": "123" } },
    { "method": "getCurrentWeather", "params": { "lat": 40.41, "lon": -3.70 } }
  ]
}
```

The client `API.rpc()` wrapper reads `invalidate` and clears matching `AppCache` entries.

#### 10.6.2 Client-Side: React to Invalidation Hints

```js
// In api.service.mjs — after every RPC response
response.then(function(data, headers) {
  var invalidate = headers.get('X-Cache-Invalidate');
  if (invalidate) {
    try {
      var entries = JSON.parse(invalidate);
      entries.forEach(function(entry) {
        window.AppCache && window.AppCache.delete(entry.method, entry.params);
      });
    } catch (_) { /* best-effort */ }
  }
  return data;
});
```

**Alternative (simpler):** Include `invalidate` in the response body:

```js
// In DashboardController.html process() after getGearData
if (r && r.invalidate) {
  r.invalidate.forEach(function(entry) {
    window.AppCache && window.AppCache.delete(entry.method, entry.params);
  });
}
```

#### 10.6.3 Client-Side: Proactive Invalidation on Write

For client-initiated writes, invalidate immediately:

```js
// When user saves gear
function globalSaveGearItem(item) {
  return API.rpc('saveGearItem', item)
    .then(function() {
      // Invalidate all gear caches
      window.AppCache && window.AppCache.delete('getGearLibraryFull', { userId: currentUserId });
      window.AppCache && window.AppCache.delete('getMasterGearValues', { userId: currentUserId });
      // Clear IndexedDB
      return GearDataImporter.clearCache();
    });
}
```

### 10.7 MongoDB Failure Modes

| Failure | Current Behavior | Impact | Fix |
|---|---|---|---|
| MongoDB unreachable at boot | Server aborts (`bootLog('DB', 'Failed to connect...')`) | App doesn't start | ✅ Correct — loud failure |
| MongoDB drops after boot | All RPCs return 500 | Client shows stale data or errors | Add MongoDB health check to `globalUpdateStatusBadges()` |
| MongoDB slow query (> 5s) | Request hangs until timeout | UI freezes | Add `AbortController` timeout on all RPCs |
| MongoDB connection pool exhausted | New connections queued | Requests pile up | Monitor pool usage in `globalUpdateStatusBadges()` |
| Session lost (MongoStore TTL expired) | User forced to re-login | Data loss if unsaved | Warn user before session expires |

**Current gap:** No client-side indication that MongoDB is down. The client should show a "Server unavailable" banner when `/api/health` or a lightweight MongoDB ping RPC fails.

### 10.8 Session Cache (MongoStore)

```
MongoStore (MongoDB-backed session store)
  ├── Collection: sessions (in MongoDB)
  ├── TTL: 14 days
  ├── Lazy connect: only creates collection on first session write
  └── Contains: userId, apiKeys, preferences, csrf token
```

**Interaction with client cache:**
- Session data (API keys, user tier) is read from `req.session` on every RPC
- Client never caches session data directly — it reads from `window.currentUser` (set by server on page load)
- If session expires, `currentUser` becomes null → client shows landing page

**Gap:** Session TTL (14 days) is longer than the client's `cachedRpc` TTL (3h default). If a user's API keys change mid-session, the client serves stale keys from `AppCache` until the 3h TTL expires. The session is fresh, but the cache is stale.

**Fix:** When `currentUser.apiKeys` change, invalidate all `AppCache` entries that depend on those keys (e.g., `getCurrentWeather`, `getAstroEventsData`).

### 10.9 Data Flow Diagram: MongoDB to Widget

```
MongoDB
  │
  │ findOne / aggregate
  ▼
GearRepository._getValues()
  │
  │ _cacheGet() → hit? → return cached
  │ miss? ↓
  │ MongoDB query
  │ _cachePut() → store in createTtlCache (1h)
  ▼
getGearData RPC (/api/rpc)
  │
  │ MissionPlanner.plan() orchestrates
  ▼
Server response
  │
  │ cachedRpc stores in AppCache (3h localStorage)
  ▼
Client cachedRpc
  │
  │ window._prefetchedWeather / window._prefetchedAstro
  ▼
Widget mount
  │
  │ reads from window._prefetchedWeather OR cachedRpc
  ▼
User sees data
```

**Every arrow in this chain is a potential cache invalidation point.**

### 10.10 Unit Tests for MongoDB ↔ Cache Interaction

#### 10.10.1 GearRepository Tests

| Test | Assertion |
|---|---|
| First `_getValues('Clothing')` → MongoDB hit + cache put | `collection.findOne` called, `_cachePut` called |
| Second `_getValues('Clothing')` within 1h → cache hit | `collection.findOne` NOT called, returns cached |
| After `saveCustomItem` → cache invalidated | `_cacheGet` returns null |
| After `_cacheRemove` → subsequent call hits MongoDB | `collection.findOne` called again |
| Cache entry expires after 1h | `_cacheGet` returns null, `collection.findOne` called |

#### 10.10.2 TripLogsRepository Tests

| Test | Assertion |
|---|---|
| `getAll()` after server restart | Returns all logs from MongoDB |
| `getAll()` result cached in `localStorage` | Subsequent reads hit localStorage |
| New trip saved → `getAll()` returns updated list | MongoDB has new doc, localStorage updated |
| MongoDB unavailable → `getAll()` throws | Error propagates to client |

#### 10.10.3 Client-Side Invalidation Tests

| Test | Assertion |
|---|---|
| Server returns `invalidate` hint → `AppCache.delete` called | Correct method/params cleared |
| Gear save → IndexedDB cleared + `AppCache` cleared | Both caches empty after save |
| Session API key change → `AppCache` cleared for weather/astro | Stale API key not used |
| `globalHardReset()` → all caches cleared | `localStorage`, `sessionStorage`, IndexedDB, `AppCache` empty |

#### 10.10.4 Failure Mode Tests

| Test | Assertion |
|---|---|
| MongoDB connection fails at boot | Server logs error, exits process |
| MongoDB drops mid-request | RPC returns 500, client shows error toast |
| Session expires | Client detects `currentUser` null, redirects to landing |
| Slow MongoDB query (> 5s) | RPC times out, client shows timeout toast |

### 10.11 Cache Correctness Checklist (MongoDB-Specific)

- [ ] `GearRepository._cache` invalidated on every write (`saveCustomItem`, `modifyGearItem`, `addGearItem`, `editGearItem`, `bulkModify`, `seedCategory`)
- [ ] `TripLogsRepository` has server-side cache (currently missing)
- [ ] `UserStatsRepository` cache has TTL (currently infinite)
- [ ] `ClimateTrendsRepository` cache has TTL (currently infinite)
- [ ] Client IndexedDB invalidated when server gear changes
- [ ] Client `trip_dialed_pastLogs_cache` updated after new trip saved
- [ ] Client `td_achievements` refreshed after achievement computation
- [ ] RPC responses include `invalidate` hints for cross-layer cache clearing
- [ ] Session API key change triggers client-side cache invalidation
- [ ] MongoDB failure shows "Server unavailable" banner on client
- [ ] `globalUpdateStatusBadges()` includes MongoDB connectivity check
- [ ] All repository tests cover cache hit, miss, expiry, and invalidation

---

## 12. Summary

**The strategy is sound.** Multi-tier caching with domain-appropriate TTLs (12h astro, 15m weather, 1h gear, 3h generic RPC) is the correct architecture for this app. The problems are **implementation gaps**, not design flaws:

- **No telemetry** makes the cache a black box
- **Broken force-refresh** (Celestial panel args bug) breaks the user's ability to get fresh data
- **Redundant boot fetches** waste server resources and slow initial load
- **Uncoordinated invalidation** means imported gear can serve stale data
- **`execFileSync`** is a scalability time bomb
- **Aggressive precache without coordination** — the app loads everything upfront instead of progressively, AND dashboard widgets trigger redundant RPCs because weather/astro aren't precached for them
- **No loading states** — async widgets flash empty content; buttons lack disabled/loading feedback
- **Loader waits for idle work** — the full-screen loader blocks until `preFetchGearLogicData` + `globalRefreshDashboardExtras` complete, adding 1-3s of perceived wait time for no reason
- **Cache correctness not guaranteed** — no TTL enforcement on raw localStorage reads, no stampede prevention, no poisoning guards
- **Zero unit tests** for cache, prefetch, WikiService, widgets, and boot sequence — the most critical part of the app has no safety net
- **MongoDB ↔ cache invalidation gap** — server-side writes invalidate server cache but never notify the client, so localStorage/IndexedDB serves stale data indefinitely

Fix the P0 items first (they're 1-2 line changes each), then redesign the boot sequence to reveal the dashboard earlier with widget skeletons, then add widget loading states and button feedback, then add cache correctness guards, then write the unit tests, then add telemetry, then unify the cache layers, then fix the MongoDB invalidation chain. The app will go from "works but opaque" to "fast, observable, correct, and tested."
