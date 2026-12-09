# Offline Capability Audit — 2026-10

**Question this answers:** "does the app work offline?" — one measured answer for the whole app, replacing per-surface uncertainty.

> The inline comments that cite `offline-app proposal §N` refer to removed proposal docs (`docs/offline-app-proposal.md`, `offline-map-caching-proposal.md`, removed in `be065f71`). This document is the current reference; prefer citing it.

**Re-measure with:** `node .freebuff/offline-app-audit.cjs` (headless Chromium against built `public/` via `e2e/harness.mjs`; normal online visit → cut network → reload).

---

## 1. What Works (Measured)

| Layer | Mechanism | State | PR / Commit |
|-------|-----------|-------|-------------|
| **App shell + modules + styles** | `src/sw.js` service worker, `precachesShellDocument`, `warmShellGraph` (the document's whole module/style/asset graph), `precacheShellModules`, measured dev-vs-production module list (`js/offline-cache.mjs` `SHELL_MODULE_PATHS`) | ✅ works — shell boots offline with every module, from a SINGLE online visit | `c8f14ea5` (proposal), `dae7b393` (RPC cache policy), `7fb07139` (stale-data hints), `9086fa3e` (Cached data sub-panel), `952a9c47` (SW cache version bump), cold-start fix (2026-11-28) |
| **Leaflet tiles** | tile cache (cache-first + background fill) + `OfflineMapAction` warm | ✅ works (per-area, user-initiated; zoom window auto-fit via `js/offline-readiness.mjs`) | `f82ac76a` (proposal), `307c5210` (page-owned download job), `f66712ea` (store tiles from page), `ddfef05b` (register SW at `/sw.js`) |
| **RPC reads (37 declared methods)** | `js/cached-rpc.mjs` TTL store + `js/rpc-cache-policy.mjs` table | ✅ works — all user-private reads cached under per-user scope | `dae7b393` (one RPC cache policy, scoped offline), `7fb07139` (stale-data hints, per-user scoped cache) |
| **Non-RPC boot endpoints (6)** | `js/api-endpoint-policy.mjs` + `apiGet` in `js/api.service.mjs` | ✅ works — 0 failed requests on offline boot | `cba723cc` (stop offline boot from firing /api reads it cannot complete) |
| **Offline writes** | `js/offline-outbox.mjs` (IndexedDB + localStorage fallback, idempotency keys, Background Sync relay) | ✅ works — queued: `trip.save`, `mission.save`, `crew.save`, `crew.delete`, `crew.reorder` | `63813cb6` (durable outbox — save trips offline), `7fb07139` (outbox mission.save + metered guard), `5ae7cf3e` (Background Sync), `b29b726d` (offline add/edit queued, D6), `cc7e350d` (offline refused delete, D10), `d8ab948b` (crew write refused = reported, not announced saved) |
| **Identity, units, theme** | identity snapshot (`td_identity_snapshot`) + versioned local storage (`TripDialedStorage`) | ✅ works | `43683c63` (offline mode — identity snapshot + non-blocking banner) |
| **Offline readiness verdict** | `js/offline-readiness.mjs` — measured forecast age, tile coverage, trip data | ✅ works — single verdict seam for all surfaces | `f7238c5c` (readiness blocker names remedy), `5cb13995` (gear-optimizer readiness card) |

---

## 2. The ONE Policy Table (RPC)

`js/rpc-cache-policy.mjs` — single declaration for **both** cache paths:
- `js/cached-rpc.mjs` — TTL/dedup wrapper (permissive default for undeclared)
- `js/api.service.mjs` (`API.rpc`) — **strictly fail-closed**: only declared methods stored/served offline

**Rule:** a method belongs here **only if**:
1. **READ-ONLY** (no `save`, `add`, `delete`, `update`, `import`, `set`, `reset`, `copy`, `toggle`, `reorder`, `seed`, `bulk`, `edit`)
2. **No secrets** — payload is user's own data or public location/weather data
3. **User-owned** → `private: true` + `scope: 'user'` (per-user scope hash, `AppCache.scopeToUser`)

**Declared methods (37):**
- **Public/location-based** (11): `getCurrentWeather`, `getWeatherForecast`, `getAirPollution`, `getDailyForecast16`, `getAstroEventsData`, `getStarlinkData`, `reverseGeocode`, `getIpLocation`, `getLunarForecastData`, `searchUnsplash`, `validateLocation`
- **Shared catalogue** (1): `getGearLibraryFull`
- **User-private** (25): `getFavoritePlaces`/`getFavouritePlaces`, `getLastMissionState`, `getMissionState`, `hasUserGearData`, `getGearData`, `getAllGearHtml`, `getCategoryValuesServer`, `getSleepLogicData`, `getClothingLogicData`, `getUserLogicRules`, `getCrewMembers`, `getUserProfileStats`, `getPluginTiers`, `getEnrichedRecentLocations`, `listPois`, `getGearItems`, `getTripDraft`

**NOT_CACHEABLE** (7, with reasons): `getImportProgress`, `getSheetUrl`, `getInspirationData`, `getAdventureNarrative`, `getShortAdventureNarrative`, `getWeatherSources`

**Enforcement:** `js/rpc-cache-policy.tests.js` cross-checks against server allowlist (`server/rpc-schemas.js`) — new read-shaped method fails until declared or excluded. **PR:** `dae7b393`

---

## 3. Per-User Scoping — The Half That Made It Work

Private entries live under `AppCache.scopeToUser(email)` (stable hash, no PII in keys).

**The bug (fixed):** `scopeToUser` was called only from `/api/auth/check` **success** path. Offline = no pass = unscoped store = all private reads refused.

**Fix (two load-bearing details):**
1. Reads snapshot **outside** `if (!window.__userIdentity)` guard — scope doesn't depend on identity mirror
2. Runs only when `!AppCache.isUserScoped()`, and `scopeToUser('')` refuses empty email — fail-closed

Sign-out wipes snapshot + resets scope → shared device safe. **PR:** `43683c63` (identity snapshot), `dae7b393` (scoped offline)

---

## 4. The Endpoint Half (Non-RPC `/api/*`)

`js/api-endpoint-policy.mjs` — companion table for reads NOT over `/api/rpc`.

**Three behaviours:**
| Behaviour | What helper does offline | Declared endpoints |
|-----------|-------------------------|-------------------|
| `cache` | Stores response on success; serves last-known copy after connection failure + announces `stale-data` event with real age | `/api/auth/preferences`, `/api/auth/api-key-status` |
| `silent` | **No request at all** — rejects with tagged `OFFLINE` error (`.offline = true`), caller's local fallback answers | `/api/auth/check`, `/api/auth/csrf`, `/api/health`, `/api/user/profile-stats` |
| `live` | Never short-circuited — failure IS the answer | `/api/health/live` (OfflineGate probe) |

**Why each:**
- **Identity (`check`) = silent** — offline identity snapshot is the ONE store; HTTP copy = drift
- **Health = silent** — `{db:true}` cached offline would paint badge green while offline; monitor owns paint
- **CSRF = silent** — no server to accept mutation; Origin/Referer check still guards browser requests
- **Preferences + API-key status = cache** — user's own settings, masked status map (never credentials); localStorage mirror = reconciliation source
- **Profile-stats = silent** — no server route; component falls back to `API.rpc('getUserProfileStats')` (declared cacheable)

**Measured (`.freebuff/offline-app-audit.cjs`):**
| Metric | Before | After |
|--------|--------|-------|
| Failed requests on offline boot | `{api: 5}` | `{}` |
| Declared boot reads attempted | 5 (`check`×3, `health`×2) | **0** |
| Console errors on that boot | 5 (incl. `Failed to fetch user info`) | **0** |
| Endpoint copies stored by normal visit | none | `/api/auth/preferences`, `/api/auth/api-key-status` |

**PR:** `cba723cc`

---

## 5. Offline Write Queue (`js/offline-outbox.mjs`)

**Supported kinds (5):**
- `trip.save` → `saveTripDraft` (designer save + association reconcile)
- `mission.save` → `saveMissionState` (deploy/finish)
- `crew.save` → `saveCrewMember`
- `crew.delete` → `deleteCrewMember`
- `crew.reorder` → `reorderCrewMembers`

**Design:**
- **Storage:** IndexedDB (`tripdialed.outbox` / `items`) primary, localStorage fallback (private mode)
- **Idempotency:** client-generated `idempotencyKey` (`trip.save::active` — server upserts by `{userId, draftKey}`)
- **Replay:** `flush()` sequential through `window.API.rpc` (allowlisted), self-wired to `ConnectionMonitor.onChange('online')` + boot + Background Sync (`td-outbox-flush` tag)
- **Cleanup:** `clear()` on sign-out — user data never survives logout
- **Quota handling:** emits `PluginEventBus('offline-outbox','quota-error')` — surfaces can toast "not enough storage"
- **Metered warning:** emits `metered-flush` when replay occurs on `saveData` or `2g`/`slow-2g`

**PRs:** `63813cb6` (durable outbox), `7fb07139` (mission.save + metered guard), `5ae7cf3e` (Background Sync), `b29b726d` (D6), `cc7e350d` (D10), `d8ab948b` (crew writes)

---

## 6. Service Worker (`src/sw.js`)

**Strategies (all TOTAL — never reject `respondWith`):**
- `/api/*` → **network-only** (never cached)
- Tiles (OSM, OpenTopoMap, Esri, Open-Meteo, RainViewer) → **cache-first + background fill** (verified `image/*` before store, rebuilt as `Response` type `default` for no-cors `<img>`)
- Product photos (a gear closet item's remote picture, any retailer CDN) → **cache-first**, opaque responses included (the host sends no CORS headers), capped at 240 entries; the page evicts an entry its `<img>` could not paint (`td-evict-image`). The worker caches a photo by FETCHING it, and that fetch is governed by the `/sw.js` response's own CSP — so the worker response is served with the scoped `connect-src https:` variant (`applyCspHeaders(res, env, { workerPhotoFetch: true })`). Without it every photo came back `504 Offline (photo not cached)` in 0 ms on an online machine, because retailer hosts cannot be enumerated and the page list carries none (user report 2026-12-09).
- Static assets (`/js`, `/styles`, `/vendor`, `/fragments`, `/assets`, `/img`) → **stale-while-revalidate**
- Shell modules (`/src/utils/Config.mjs`, `Theme.mjs`, `WeatherGrades.mjs`) → **static** but **ONLY outside dev** (probe `/@vite/client` at install; dev modules = live, never cached)
- Shell document (`/`) → **network-first** (offline reload boots app), and any navigation URL the worker has no entry for falls back to it (an app-shell fallback, so `/index.html` or a deep link boots the app instead of the offline page)
- Backdrop artwork (`/assets/svg/wallpaper 2.svg`) → precached at install

**Cold start — the "restart the app with no server" path.** User report: *"the app works offline but I restart the app (and no server is running) it doesn't work at all."* Three separate defects, each measured in a real browser (build, one online visit, kill the server, reopen):

1. **The shell graph was never cached by a normal visit.** Static is stale-while-revalidate, which only stores a response to a request the worker CONTROLLED — and the page that registers the worker is not controlled. A single visit therefore left `td-static` with the document and the root-level modules and no `/js/` file at all: the offline restart got the shell HTML and an empty module graph (`window.CONFIG` absent, no widget mounted). `warmShellGraph` now walks the graph from the document at install (and on the first controlled navigation, which covers a signed-out install where `/` answered the landing page). It resolves relative specs against the body's own URL — the built shell writes `src="js/api.service.mjs"` and `href="styles/theme.css"` — follows a module's own imports, verifies every body as the file it claims to be, stays out of `/src/`, and is bounded (400 files / 64 MB) and quiet.
2. **A restarted worker lost the dev-vs-production verdict.** `shellModuleCaching` is module state, so after the browser relaunches the worker it starts `false` with no install/activate to re-measure — `/src/utils/Config.mjs` then classifies `network-only`, and with no server running the app never boots. `shellModuleWhileUnknown` answers a shell-module request from the cache when it is there (only a production install ever pins those URLs) and from the network otherwise, never storing while the verdict is unknown; one cheap probe settles it for the rest of the generation.
3. **Only `/` was cached.** `/index.html` met the minimal offline page. `networkFirst` now falls back to the precached scope document for any navigation.

Measured after the fix (all four shapes — single visit, browser restart on the same profile, restart with no internet at all, and a boot at `/index.html`): `window.CONFIG` + `#shell` + 18 widgets render with the server dead. `src/sw.tests.js` §5d pins each part.

**Background Sync:** relays `td-outbox-flush` → posts message to client → page runs `OfflineOutbox.flush()`

**Push plumbing:** `push` + `notificationclick` handlers (server provider pending)

**PRs:** `c8f14ea5` (proposal), `dae7b393` (RPC cache policy), `ddfef05b` (register SW at `/sw.js`), `f66712ea` (store tiles from page), `952a9c47` (SW cache version bump)

---

## 7. Offline Readiness Verdict (`js/offline-readiness.mjs`)

**Single measured answer** for "will this trip's important info be there with no signal?"

**Exports:**
- `readForecast(params)` → `{ state: 'saved'|'outdated'|'none', ts, ageMs, ttlMs, data }` — measured from **store entry** (not fetch wall-clock)
- `readTripData()` → `{ routes, pois, saved }` — local-first count (routes + POIs)
- `fitZoomWindow(bbox)` → `{ minZoom, maxZoom, fitZoom }` — "zoom to fit" policy (area-sized, not fixed 12–16)
- `estimateArea(bbox)` → `{ tiles, bytes, tooLarge, minZoom, maxZoom, fitZoom }` — priced at fit window
- `readMapArea(bbox)` → `{ state: 'ready'|'partial'|'missing'|'unknown'|'empty', tiles, bytes, cached, missing, missingBytes }` — REAL SW tile coverage
- `verdict({ forecast, map })` → `{ level: 'ready'|'partial'|'none'|'empty', missing: [], outdated }` — single seam for all surfaces

**Key fixes vs. old surfaces:**
- Forecast age = store timestamp (`_storeTs` preferred over `_fetchedAt`) — cache hits don't read "updated just now"
- Map area = fit zoom window (long trip priced at 7–12, not 12–16 → 11 MB not 1.7 GB)
- Coverage = per-tile counts from SW, priced same way as estimate

**PRs:** `f7238c5c` (readiness blocker names remedy), `5cb13995` (gear-optimizer readiness card)

---

## 8. Still Open (Deliberate)

| Gap | Status | Rationale |
|-----|--------|-----------|
| **Writes fail-closed outside outbox** | Open | Only 5 mutations queued. Other mutations reject offline; surfaces mirroring locally (preferences, widget layout) keep change on device, don't sync. |
| **Stale banner per-surface** | Partial | `PluginEventBus('cached-rpc','stale-data')` fires with real age + method/endpoint; not every consumer renders it yet. |
| **TTL = not a purge** | Open | Store is TTL-driven on read; mutation does not invalidate. `invalidation` field documents what *should* purge — mutation-aware purge is follow-up. |
| **Offline identity = device-historic, no expiry** | Accepted | Snapshot (`td_identity_snapshot`) recorded on successful `/api/auth/check`. Device with no prior online auth has no identity offline → private reads refused (fail-closed, app reads empty). No expiry, no refresh path, wiped only on sign-out. |
| **Comprehensive plugin capability classification** | In progress | `plugin-surfaces.json5` supports `offlineCapability` (`offline-ready`, `cached-readonly`, `queued-edits`, `connection-required`, `demo`); Preferences consumes it where declared. Existing entries need full classification. |
| **Cold-start offline boot** | Resolved (2026-11-28) | The shell, its graph and the document now come from the cache on a relaunch with no server (see §6). Remaining: boot *work* that awaits the network still runs on every boot — it degrades to local data, it just costs time. |

---

## 9. Enforcement (Gates)

| Test / Tool | What It Guards | PR / Commit |
|-------------|----------------|-------------|
| `js/rpc-cache-policy.tests.js` | Table shape, fail-closed helpers, server-allowlist cross-check, offline-boot scoping rule (fails with `ModalsController.html` reverted) | `dae7b393` |
| `js/api.service.tests.js` | `API.rpc` cache-through end-to-end + `apiGet` contract (silent short-circuit, cached copy + stale event, HTTP/timeout never masked, undeclared path ungated, `live` probe never gated, private-scope refusal) | `dae7b393`, `cba723cc` |
| `js/api-endpoint-policy.tests.js` | Endpoint table shape + exclusion reasons + **call-site cross-check** (every `fetch('/api/...')` in repo must be declared or excluded) | `cba723cc` |
| `js/cached-rpc.tests.js` | Wrapper contract on shared table | `dae7b393` |
| `js/offline-cache.tests.js` | SW classifier logic + `SHELL_MODULE_PATHS` vs `vite.config.mjs` mirror | `c8f14ea5`, `dae7b393` |
| `.freebuff/offline-app-audit.cjs` | Real offline boot: module cache, `/api/rpc` reads served, per-endpoint attempt tally | `1e7d5304`, `da109695` |
| `AGENTS.md §8` | Contract recorded for future changes | — |

---

## 10. Quick Verification Checklist

After any change touching offline paths:

- [ ] `npm test` passes (all offline-related test suites)
- [ ] `node .freebuff/offline-app-audit.cjs` → 0 failed requests, 0 console errors on offline boot
- [ ] New RPC read method → declared in `js/rpc-cache-policy.mjs` (or explicitly in `NOT_CACHEABLE`)
- [ ] New `/api/*` GET endpoint → declared in `js/api-endpoint-policy.mjs` (or `NOT_OFFLINE_SAFE`)
- [ ] New mutation → added to `OfflineOutbox.KIND_METHODS` if it should queue offline
- [ ] New tile host → added to `js/offline-cache.mjs` `TILE_HOST_PATTERNS` (test fails if missing)
- [ ] New shell module → added to `SHELL_MODULE_PATHS` (test cross-checks `vite.config.mjs`)
- [ ] New shell graph member (a `/js`, `/styles`, `/fragments`, `/assets`, `/vendor` file) → referenced from the document or an imported module, so `warmShellGraph` finds it; a member only reached from `/src/` or a CDN is NOT warmed and will miss on a cold start