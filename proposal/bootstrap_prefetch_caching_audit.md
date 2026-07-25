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

## 8. Summary

**The strategy is sound.** Multi-tier caching with domain-appropriate TTLs (12h astro, 15m weather, 1h gear, 3h generic RPC) is the correct architecture for this app. The problems are **implementation gaps**, not design flaws:

- **No telemetry** makes the cache a black box
- **Broken force-refresh** (Celestial panel args bug) breaks the user's ability to get fresh data
- **Redundant boot fetches** waste server resources and slow initial load
- **Uncoordinated invalidation** means imported gear can serve stale data
- **`execFileSync`** is a scalability time bomb

Fix the P0 items first (they're 1-2 line changes each), then add telemetry, then unify the cache layers. The app will go from "works but opaque" to "fast, observable, and correct."
