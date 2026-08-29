# Offline Map Caching for Saved Routes — Design Proposal

**Status:** Proposal — not yet implemented. **Reviewed 2026-08:** §0 updated with two material corrections (opaque-response SW caching, cache-name export) that block any warming; the companion offline trip flow is sketched in §13.  
**Target panel:** `SavedRoutesPanel` (map preview + draw mode)  
**Scope:** Proactive tile cache warming per saved route + UI affordances

---

## 0. Preconditions (must be fixed before implementation)

The following issues are blockers for the feature as specified. Each must be resolved before any warming logic ships.

### 0.1 Vendor Leaflet (fixes supply-chain + offline init)

**Problem:** `src/components/mapLeaflet.js` loads Leaflet 1.9.4 from `https://unpkg.com` (CSS at line 116, JS at line 152). The service worker (`src/sw.js:124`) classifies all cross-origin non-tile requests as `network-only`. This means offline, the map library never loads — warmed tiles are useless because Leaflet never initializes.

**Fix:** Vendor Leaflet into the project's static assets (e.g., `public/vendor/leaflet/` or a dedicated `vendor/` directory). The SW's `STATIC_CACHE` strategy (stale-while-revalidate) will then cache it automatically on first load. This also closes the supply-chain exposure flagged in AGENTS §3.6 ("no third-party CDN scripts without review").

**Files to change:** `src/components/mapLeaflet.js` (point to local path), build pipeline (copy vendor assets), possibly `src/sw.js` (if the vendor path needs static-cache inclusion).

### 0.2 Subdomain enumeration for `{s}` tile hosts

**Problem:** OSM and OpenTopoMap tile templates use `{s}` (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`, `Config.mjs:276,283`). Leaflet expands this to `a`, `b`, or `c` at runtime. A naive warm helper that substitutes a single subdomain caches only 1/3 of the tiles; the other two subdomains still 504 offline.

**Fix:** `warmRouteTiles` and `warmTilesForBbox` must enumerate all subdomains for tile IDs that contain `{s}`:
- OSM: `a`, `b`, `c`
- OpenTopoMap: `a`, `b`, `c`
- Esri: no `{s}` — single host, no enumeration needed

The URL template parser should detect `{s}` and expand it before generating the tile coordinate list.

### 0.3 CORS-safe tile warming

**Problem:** The proposal's step 5 says "`fetch()` each tile URL through the normal network path." In page context, `fetch()` defaults to CORS mode. OSM (`tile.openstreetmap.org`) and Esri (`server.arcgisonline.com`) tile servers do not send `Access-Control-Allow-Origin` headers. A CORS-mode `fetch()` receives an opaque response (`type: 'opaque'`, `status: 0`), and `res.ok` evaluates to `false` — the warm helper's `if (res.ok) cache.put(...)` silently skips every tile.

**Critical finding (2026-08 review):** the same `res.ok` guard also breaks the CURRENT service worker. `src/sw.js` `cacheFirst` only stores `if (res && res.ok)`. A tile request intercepted from an `<img>` is `mode: 'no-cors'`, so the SW's internal `fetch(request)` returns an opaque response (`ok: false`, `status: 0`) — the guard drops it. Consequence: **the "tiles the user already viewed online are available offline" claim (§1) is not true today** for any cross-origin tile host, and any warm strategy that relies on the SW's existing cache-first path silently caches nothing.

**Fix (two correct options — order matters):**
- **(a) SW change — store opaque tile responses.** In the `tiles` branch of `cacheFirst`, cache the response even when opaque: `if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());`. Opaque responses are storable in CacheStorage and are served back by `cache.match` (keyed by URL), so both the warm path AND normal panning-online start caching. This is the *only* way the `<img>` preload option works.
- **(b) Page-driven `no-cors` fetch + direct `cache.put()`.** `fetch(url, { mode: 'no-cors' })` from page context returns an opaque response the page can store itself via `caches.open(TILE_CACHE).put(url, res)` — legal in CacheStorage and **works today without any SW change**. The helper cannot read the body, but it doesn't need to; it only needs the tile in the cache.

**Recommendation:** Fix the SW with (a) — it also repairs the existing browse-to-cache behavior — then warm with hidden `<img>` preloads (or (b)). Do not ship warming until (a) is in, or nothing gets cached.

### 0.4 Cache name exposure

**Problem:** The proposal references `caches.open('TILE_CACHE')` (lines 255, 343), but the actual cache name is versioned: `src/sw.js:25` defines `VERSION = '2026-08-2'`, and line 28 defines `TILE_CACHE = 'td-tiles-' + VERSION` → `'td-tiles-2026-08-2'`. This is a private `const` inside the SW — never exported to page context. The warm helper's `cache.match()` against `'TILE_CACHE'` will never hit.

**Fix:** Export the cache name to page context. **A service worker has no `window`** — it cannot set `window.__TILE_CACHE_NAME` from `activate` (worker global scope; there is no `window` object). Options:
- **Preferred:** Define the versioned cache name as a shared constant in `js/offline-cache.mjs` (e.g. `export const TILE_CACHE = 'td-tiles-' + VERSION`). The SW already imports that module, and the module already bridges to page context as `window.OfflineCache` — so page code reads `window.OfflineCache.TILE_CACHE` with zero new plumbing, and it can never drift from the SW's `VERSION`.
- **Alternative:** A small inline script in `index-shell.html` derives the name from a shared VERSION constant.
- **Fallback:** Enumerate `td-tiles-*` via `caches.keys().then(names => names.filter(n => n.startsWith('td-tiles-')))` and check each one. Works without any export but is slower.

### 0.5 Badge must derive from cache truth, not metadata alone

**Problem:** The route-list / trip-designer badge (sections 3.1, 10.1) shows 💾 based solely on whether `mapCachedAt` exists on the route object. This produces:
- **False negatives:** tiles exist from online browsing but `mapCachedAt` is null → no badge
- **False positives:** `mapCachedAt` is set but tiles were quota-evicted → badge shows but map is blank offline

**Fix:** The badge must query the actual SW cache. The warm helper should expose a `isRouteCached(route)` method that:
1. Computes the route's bbox → tile URL set
2. Opens the real tile cache (by name, see 0.4)
3. Checks coverage via `cache.match()` against each tile URL
4. Returns `'cached'` / `'partial'` / `'missing'` / `'stale'`

The readiness banner (§12.5) already does this correctly. The route-list / trip-designer badges should use the same logic, not just the timestamp.

---

## 1. Current state

The app already has offline tile infrastructure:

- **Service worker** (`src/sw.js`) serves tiles **cache-first** for known tile hosts (OSM, OpenTopoMap, Esri satellite/terrain, Open-Meteo, RainViewer).
- **Classifier** (`js/offline-cache.mjs`) defines which hosts get cache-first strategy.
- **Result:** tiles the user has *already viewed online* are available offline. But a saved route opened in a new area shows blank tiles until the user browses that region while online.

**Gap:** no proactive cache warming. The panel cannot guarantee a saved route is viewable offline on first open.

---

## 2. What "offline map" means here

We are **not** building a full offline vector-tile platform (that is a separate architectural decision per `docs/trail-features-completeness-audit.md`).  
We are building:

1. **Cache warming** — pre-fetch the raster tile set covering a saved route's bounding box at configurable zoom levels.
2. **Cache indicator** — show the user which routes have warm caches.
3. **Download button** — let the user trigger warming + show progress/storage impact.
4. **Offline-aware rendering** — when the map is offline and tiles are cached, the route preview works. When not cached, show a clear degraded state.

---

## 3. Proposed UI

### 3.1 Route list item — cache indicator

Add a small indicator to each `.sr-course-item` when its route has a warm cache:

```html
<span class="sr-cache-badge cached" title="Available offline">💾</span>
```

States (derived from actual cache query, not metadata timestamp — see §0.5):

| State | Icon | Title | Meaning |
|-------|------|-------|---------|
| `cached` | 💾 | Available offline | All tiles for this route's bbox are in the SW cache |
| `partial` | ⚠️ | Partial offline coverage | Some tiles cached, some missing |
| `stale` | 🕐 | Cache may be outdated | Warm but >30 days old |
| `caching` | ⏳ | Caching map… | Download in progress |
| (none) | — | — | No offline tiles |

The badge lives to the right of the route meta row (`distance · duration · relative time`).

### 3.2 Detail panel — download action

In `.sr-detail-actions`, add a **Download map** button (or insert into the existing overflow menu):

```html
<button type="button" class="ul-cta ul-cta--ghost" id="sr-cache-btn">
  ⬇️ Download map
</button>
```

When tapped:

1. Button disables + shows spinner / "Caching…" label.
2. Panel calls `window.mapLeaflet.warmRouteTiles(route, opts)`.
3. On completion: toast "Map cached for offline use", badge flips to 💾, button becomes "✓ Cached" (disabled).
4. On failure: toast error, button re-enables with "Retry".

### 3.3 Degraded state (offline + no cache)

If the user opens a route preview while offline and tiles are not cached:

- The map area renders a **fallback surface** instead of blank grey. Detection should key off Leaflet `tileerror` events (not just `navigator.onLine`), because `navigator.onLine` can be true while the SW is actively returning 504 placeholders for uncached tiles.
  ```html
  <div class="sr-map sr-map--offline-missing">
    <div class="sr-offline-fallback">
      <div class="sr-offline-ico">📡</div>
      <div class="sr-offline-title">No map data</div>
      <div class="sr-offline-desc">Connect to the internet and tap Download map to cache this area.</div>
      <button type="button" class="ul-cta ul-cta--primary" id="sr-cache-btn-fallback">
        Download map
      </button>
    </div>
  </div>
  ```
- The rest of the detail panel (stats, elevation, actions) remains fully usable.

---

## 4. Technical approach

### 4.1 New helper: `mapLeaflet.warmRouteTiles(route, opts)`

Attach to the existing sanctioned `window.mapLeaflet` bridge.

**Signature:**

```js
window.mapLeaflet.warmRouteTiles(route, {
  minZoom: 12,   // default: cover walking/hiking detail
  maxZoom: 17,   // default: topo/satellite max usable
  tileId: 'osm', // respect the active base layer
  onProgress: function (done, total) {},
  onComplete: function (cachedCount, failedCount) {},
  onError: function (err) {}
})
```

**Implementation outline:**

1. Compute route bounding box from waypoints (or `routeFeature` geometry).
2. Convert bbox → tile coordinate range at each zoom level (`minZoom` → `maxZoom`).
3. Enumerate subdomains for tile IDs that contain `{s}` (OSM: `a`/`b`/`c`; OpenTopoMap: `a`/`b`/`c`; Esri: none — see §0.2).
4. For each tile coordinate + subdomain combination, construct the URL using the active tile layer's URL template.
5. **Warm via hidden `<img>` preload** (not `fetch()` — see §0.3). For each tile URL, create a detached `<img>` element, set `img.src = tileUrl`, and let the browser request it through the network. The SW's `cacheFirst` handler intercepts the `GET` and stores the tile in `TILE_CACHE`. Track completion via `img.onload` / `img.onerror`.
6. Report progress via `onProgress`. Batch requests (e.g. 8 concurrent) to avoid saturating the network.
7. On completion, persist `mapCachedAt` timestamp + zoom range + tileId on the route object (used as a hint; badge derives from actual cache query — see §0.5).

**Storage estimate:**

| Zoom range | Approx tiles per 10km route | Approx size |
|------------|-----------------------------|-------------|
| 12–14 | 30–80 | 1–3 MB |
| 12–16 | 150–400 | 5–15 MB |
| 12–17 | 250–700 | 10–30 MB |

Default should be **12–16** (good detail, reasonable size). Let the user pick in settings if needed.

### 4.2 Route schema extension

Add to each saved route:

```js
{
  // ... existing fields ...
  mapCachedAt: null,        // timestamp of last successful warm
  mapCacheZoomMin: 12,      // min zoom level cached
  mapCacheZoomMax: 16,      // max zoom level cached
  mapCacheTileId: 'osm'     // which base layer was cached
}
```

No new localStorage key. The field lives on the existing `td_saved_routes` record.

### 4.3 Cache staleness

Treat a cache as **stale** when `mapCachedAt` is > 30 days old. Stale caches still work offline, but the badge state should be derived from an actual cache query (see §0.5), which will surface stale tiles as missing/partial if the SW has evicted them.

### 4.4 Cache name access

The SW defines the tile cache as a private `const` (`src/sw.js:28`): `TILE_CACHE = 'td-tiles-' + VERSION` (currently `'td-tiles-2026-08-2'`). The warm helper and badge logic need this name to open and query the cache.

**Fix:** Export the cache name to page context via a shared constant in `js/offline-cache.mjs` (already imported by the SW and bridged as `window.OfflineCache`). A service worker has no `window`, so it cannot set a page global itself — see §0.4.

The warm helper and `isRouteCached()` must use this real name — the literal `'TILE_CACHE'` referenced in earlier draft sections does not exist.

### 4.5 Service worker — one required change: store opaque tile responses

The existing `cacheFirst` strategy in `src/sw.js` already handles tile caching for the known tile hosts, but only for `res.ok` responses — see §0.3. Cross-origin tile responses are opaque (`ok: false`), so the tiles branch must also store opaque responses (`if (res && (res.ok || res.type === 'opaque')) cache.put(...)`). Without this change, neither panning-online nor the warm helper populates the cache. The `<img>` preload then drives the same code path the user would trigger by panning the map online — no other SW strategy changes needed.

**Required change:** Leaflet vendoring (see §0.1). Once Leaflet is a same-origin static asset, the SW's `STATIC_CACHE` (stale-while-revalidate) covers it automatically. No SW code change needed for this — just add the vendor files to the build pipeline so they land in `public/`.

---

## 5. Files to change

| File | Change |
|------|--------|
| `src/components/mapLeaflet.js` | Add `warmRouteTiles(route, opts)` to the `window.mapLeaflet` surface |
| `src/panels/SavedRoutesPanel.mjs` | Cache button, cache badge, offline-fallback state, route schema fields |
| `src/panels/SavedRoutesPanel.css` | `.sr-cache-badge`, `.sr-map--offline-missing`, button states |
| `js/i18n-dict.mjs` | EN + ES strings for new UI labels |
| `docs/` | This proposal + any ADR |

No changes to `src/sw.js` or `js/offline-cache.mjs` unless a new tile host is introduced.

---

## 6. Edge cases & constraints

| Edge case | Handling |
|-----------|----------|
| **User is offline when they tap Download** | Button shows error toast immediately; no fetch attempted. |
| **Route has no waypoints / <2 points** | Disable cache button; tooltip "Add waypoints first". |
| **Route bbox spans a huge area** | Cap max tiles (e.g. 2000 tiles ≈ 30 MB). Show warning toast if exceeded. |
| **User switches base layer after caching** | Cache is per-`tileId`. Switching layer shows "Download map" again for the new layer. Stale caches for old layers get cleared on next successful warm. |
| **Storage quota exceeded** | With `<img>` preload the quota error surfaces as an SW-side failure → the SW returns the 504 fallback → `img.onerror` fires → the tile counts as failed; surface toast "Not enough storage — try a smaller zoom range". |
| **Service worker not registered** (HTTP dev, old browser) | Feature degrades gracefully: button is hidden or disabled, no crash. |
| **Route is deleted while caching** | Abort via route-id check on each batch; stop if route no longer exists in store. |
| **Panel unmounts mid-cache** | Keep a reference to the abort/timeout in module state; clean up in `unmount`. |

---

## 7. Non-goals (explicit)

- No bundled offline vector tiles.
- No offline routing / turn-by-turn (that is the platform decision flagged in the trail-features audit).
- No cross-route shared cache with eviction policy (use per-route timestamps; user can delete routes to free tiles).
- No change to the SW's security posture (`/api/*` stays network-only).

---

## 8. Implementation order

1. **Preconditions (§0):**
   - 0.1 Vendor Leaflet into project static assets, update `mapLeaflet.js` to use local path, update build pipeline
   - 0.2 Export `TILE_CACHE` name from SW to page context
   - 0.3 Subdomain enumeration helper for `{s}` tile hosts
2. **`mapLeaflet.warmRouteTiles` + `warmTilesForBbox` + `checkCacheCoverage` + `isRouteCached`** — pure helpers, unit-testable in isolation. Use `<img>` preload, not `fetch()`.
3. **Route schema fields** — add `mapCachedAt` / zoom / tileId to `saveRoute` + `_saveRoutes`.
4. **UI: cache badge** — show 💾 / ⚠️ / 🕐 / ⏳ in course list + trip designer route rows, derived from `isRouteCached()` (not timestamp).
5. **UI: download button** — detail panel action + offline-fallback state + trip designer "Cache map" button.
6. **UI: readiness banner** — trip designer WHERE section warning with tile count + storage estimate.
7. **Tests** — warm logic (mocked img preload), badge state transitions, coverage check, offline degraded state.
8. **i18n** — EN + ES strings.
9. **Validation** — `npm test`, `npm run lint`, `npm run build`, `check:mirror-pairs`.

---

## 9. Open questions

1. **Default zoom range** — 12–16 feels right for hiking, but trail runners may want 17+. Should this be user-configurable or fixed?
2. **Cache eviction** — should the app proactively evict tiles for deleted routes? The SW's `TILE_CACHE` is a single shared cache; deleting a route's data from localStorage does not remove its tiles from CacheStorage. Acceptable for v1; a future cleanup job could enumerate routes and prune unreferenced tiles.
3. **Battery / data warning** — warming 200+ tiles on cellular can use 10–30 MB. Should we warn on metered connections?

---

## 10. Trip designer integration

### 10.1 Where the cache badge appears

The trip designer has two surfaces that surface saved routes:

**Route Picker Drawer** (`#td-route-picker` → `#td-route-list` → `.td-route-row`)  
This is where the cache badge belongs. Each route row rendered by `tdBuildRouteRow()` (`js/views/trip-designer/map.mjs:81`) should include the same 💾 / ⚠️ / 🕐 / ⏳ indicator (derived from `isRouteCached()`, not metadata — see §0.5), placed at the end of `.td-route-row-meta` (after the `stops` stat). This keeps the badge scannable without disrupting the row's existing layout.

```html
<span class="td-route-row-cache-badge cached" title="Available offline">💾</span>
```

**Suggested Preset Chips** (`#td-suggested-presets`)  
No badge needed here. These chips are personalized destination suggestions derived from saved routes, not route selections. Showing a cache badge on a chip that represents a destination (not a specific route geometry) would be misleading.

### 10.2 Trip designer map — offline-aware rendering

The trip designer's map (`#td-map`) uses the same `mapLeaflet` singleton and therefore the same SW tile cache. When the user is offline:

- If the viewed area overlaps with any previously cached tiles (from any route warm, or from the user browsing online), the map renders normally.
- If the area has no cached tiles, the map shows the SW's 504 fallback (blank tile placeholders). We should detect this state and surface a subtle banner: *"Map data not available offline — open a saved route and tap Download map to cache this area."*

No separate "cache this area" button is needed in the trip designer for v1 — the user can open the Saved Routes panel, select any route covering the area, and warm from there. (A standalone area-cache button is a reasonable v2 addition.)

---

## 11. Tile deduplication across routes

### 11.1 Physical storage — already deduplicated

The SW's `TILE_CACHE` is a single CacheStorage entry keyed by tile coordinates (`{z}/{x}/{y}`). If route A's 20km radius and route B's waypoints share the same tile coordinates, **the tile is stored once**. Warming route B after route A is essentially free for overlapping tiles — the `fetch()` hits the network, but the SW writes the same cache entry; no duplicate bytes.

### 11.2 Warm deduplication — skip already-cached tiles

Yes. `warmRouteTiles` should check the SW cache before preloading to avoid unnecessary network requests. The implementation:

1. Open the tile cache by its real name (see §0.4): `caches.open(window.OfflineCache.TILE_CACHE)` — or enumerate all `td-tiles-*` caches as fallback.
2. For each tile URL, call `cache.match(request)`.
3. If `match` returns a `Response`, skip the preload (count as "already cached").
4. If `match` returns `undefined`, create a hidden `<img>` with `src = tileUrl` to trigger the SW's `cacheFirst` handler.

This means warming route B after route A reports progress like "200 tiles (150 already cached, 50 preloaded)" — accurate and efficient.

### 11.3 UI implication — shared cache, per-route badges

Both routes show 💾 because both have `mapCachedAt` set **and** the cache query confirms their bbox tiles are present. The badge derives from actual cache truth (see §0.5), not from the timestamp alone. The user doesn't need to know that the physical tiles are shared — the badge means "this route's area is available offline," which is true regardless of which route caused the tiles to land in the cache.

---

## 12. Area caching for active trips (no saved route)

### 12.1 The scenario

The user is planning a trip in the trip designer. They haven't selected a saved route — they're placing waypoints manually. While online, they pan the map around the trip's start point. Later, they go offline and want to see the map around that area.

Today, if they browsed that area online, the SW already cached those tiles. The map works offline. If they didn't browse it, it's blank.

### 12.2 Proposed solution — "Cache trip area" action

Add a lightweight **Cache map** button to the trip designer's WHERE section or map toolbar:

```html
<button type="button" class="td-cache-area-btn" id="td-cache-area">
  ⬇️ Cache map for offline
</button>
```

When tapped:

1. Compute the bounding box of the trip's current waypoints (or the visible map viewport if no waypoints yet).
2. Call `window.mapLeaflet.warmTilesForBbox(bbox, { tileId, minZoom, maxZoom, ... })` — a new helper that works from a raw bbox instead of a route object.
3. Show progress + storage estimate in the button label.
4. On completion, persist a `td_trip_area_cache` record:
   ```js
   {
     tripId: '...',
     bbox: [south, west, north, east],
     cachedAt: timestamp,
     zoomMin: 12,
     zoomMax: 16,
     tileId: 'osm'
   }
   ```

### 12.3 Reuse across trips

Multiple trips can share the same cached area. The SW cache is global — tiles are keyed by coordinate, not by trip. `td_trip_area_cache` is just a manifest so the UI can say "this trip's map is cached" without re-warming identical tiles.

**Eviction:** when a trip is deleted or the user taps "Free map cache," remove the manifest entry. The SW tiles remain until the SW's cache quota policy evicts them (or we add a manual `cache.delete()` call in a future cleanup job).

### 12.4 Offline indicator for active trips

In the trip designer's map toolbar or WHERE section, show a small indicator when the current trip area has cached tiles:

```html
<span class="td-area-cache-badge cached" title="Map available offline">💾</span>
```

States: `cached` (💾), `stale` (🕐, >30 days), `caching` (⏳), none (no cache).

### 12.5 Offline readiness check — proactive warning

When the user is building a trip (placing waypoints, selecting a route, adjusting distance), the trip designer should **proactively check** whether the map area they need is cached. If not, surface a warning **before** they go offline.

**Trigger conditions** (run the check when any of these change):
- A waypoint is added, moved, or removed
- A saved route is applied to the trip
- The trip distance / activity changes (affects the bbox radius)
- The user switches base layer (OSM → topo → satellite)

**Check logic:**

1. Compute the needed bbox:
   - If a saved route is applied: use the route's waypoint bbox + a buffer proportional to the route's total distance (e.g., +10% on each side).
   - If the user has placed waypoints manually: compute bbox from waypoints + buffer.
   - If only a start point and distance are set (no waypoints): expand the start point by `distance / 2` in all directions to form a rough square bbox.
   - If nothing is placed yet: skip the check (nothing to cache).

2. Estimate tile count + storage:
   - Use the same bbox → tile coordinate math as `warmTilesForBbox`.
   - Compute estimated size: `tileCount × avgTileSize` (≈15 KB per 256px tile at zoom 12–16).
   - Cap display at 200 MB. If estimate exceeds cap, show "Area too large — zoom in or reduce distance."

3. Check existing cache coverage:
   - Open the tile cache by its real name (see §0.4): `caches.open(window.OfflineCache.TILE_CACHE)` or enumerate all `td-tiles-*` caches as fallback.
   - For each tile URL in the needed set, call `cache.match()`.
   - If **all** tiles are cached → show 💾 badge, no warning.
   - If **partial** coverage → show ⚠️ warning: *"Map data incomplete offline — 45 tiles missing (~2 MB). Download map to cache this area."*
   - If **none** cached → show ⚠️ warning: *"Map not available offline — 200 tiles needed (~8 MB). Download map to cache this area."*

**UI placement:**

In the trip designer's WHERE section, below the route bar / waypoint chain, insert a **cache readiness banner**:

```html
<div class="td-cache-readiness" id="td-cache-readiness" hidden>
  <div class="td-cache-readiness-inner">
    <span class="td-cache-readiness-ico" aria-hidden="true">⚠️</span>
    <span class="td-cache-readiness-text">
      Map not available offline — <strong>200 tiles needed (~8 MB)</strong>.
      <button type="button" class="td-cache-readiness-action" id="td-cache-readiness-action">
        Download map
      </button>
    </span>
  </div>
</div>
```

States:

| State | Icon | Message | Action |
|-------|------|---------|--------|
| `ready` | 💾 | Map available offline | None (badge only) |
| `partial` | ⚠️ | Map data incomplete offline — X tiles missing (~Y MB) | Download map |
| `missing` | ⚠️ | Map not available offline — X tiles needed (~Y MB) | Download map |
| `checking` | ⏳ | Checking map cache… | None (brief, <200ms) |
| `error` | 🚫 | Could not check map cache | Retry |

The banner is **dismissible** (tap to collapse). When dismissed, it stays hidden until the next trip change (new waypoint, route apply, distance change). It should not block trip planning.

**Button behavior:**

Tapping "Download map" in the banner:
1. Hides the banner.
2. Calls `window.mapLeaflet.warmTilesForBbox(neededBbox, opts)`.
3. Shows progress in the button label: "Caching… 120/200 tiles".
4. On completion: shows 💾 badge, toast "Map cached for offline use".
5. On failure: re-shows the banner with error state + "Retry" button.

**Storage estimate display:**

Always show the estimate in human-readable form:
- < 5 MB → "~2 MB"
- 5–20 MB → "~12 MB"  
- 20–100 MB → "~45 MB"
- 100–200 MB → "~180 MB — consider zooming in"
- > 200 MB → "Area too large — zoom in or reduce distance" (disable download)

**Why this matters:**

Users often plan trips on the couch (online) and then hit the trail (offline). The readiness check catches the gap *while they're still online* and gives them a clear path to fix it. Without this, the first offline map failure is confusing and feels like a bug.

---

## 13. Offline trip creation & upload-later (sibling scope, added 2026-08 review)

Sections 0–12 make maps cacheable. This section sketches the companion flow the product ultimately wants: **create and finish a trip while offline, upload it when connectivity returns.** Deliberately scoped as a follow-up — not part of the tile-warming slice.

### 13.1 What blocks it today (verified against source)

| Blocked step | Current behavior |
|---|---|
| Boot | SW shells the app offline (network-first), but `/api/auth/check` is network-only → no identity, no trips/gear. |
| Offline gate | `src/shell/chrome/OfflineGate.mjs` + the `index-shell.html` boot gate block the app with a modal ("Trip Dialer needs a connection…") — an explicit earlier decision. |
| Trip save | Server RPC (`/api/rpc`, network-only). The designer draft lives in localStorage (`td_shell_designer_draft`) but there is **no offline write queue** — nothing to upload later. |
| Weather | Server RPC, but `js/cached-rpc.mjs` already caches `getCurrentWeather` 6h client-side (public policy) — the data can survive offline; the page just never gets to use it. |
| Map tiles | Blocked by §0.3 until the SW opaque fix lands. |

### 13.2 Scope of the offline trip flow

1. **Design offline** — the designer draft is already local; keep building on it.
2. **Save locally (pending upload)** — replace the hard server save with a local "saved on this device, pending upload" state.
3. **Outbox queue** — persist the save mutation (later: waypoint/route edits) in IndexedDB or the versioned localStorage store (`tripdialed.storage.v1.*`), keyed per trip.
4. **Replay on reconnect** — when `ConnectionMonitor` flips online, replay queued mutations through the existing allowlisted RPC registry (`/api/rpc`), then mark them uploaded.
5. **Indicators** — per-surface pending/uploaded state next to the existing footer status dot (§13.5).

### 13.3 Outbox design constraints

- **Server stays the source of truth on replay**: replay re-invokes the same RPCs, so server-side validation, ownership checks and CSRF/origin protection still apply — offline never bypasses authz.
- **Conflicts**: two devices editing the same trip can diverge. v1: last-writer-wins with a visible "conflict — which copy wins?" prompt; no CRDT/realtime sync.
- **Durability**: the queue must survive tab close — IndexedDB or the versioned storage store, never a bare `localStorage.clear()` surface.
- **Single-device v1**: the outbox is per-browser; multi-device sync is out of scope.
- **Replay idempotency**: saves must be replayable without duplicate-route side effects (client-generated trip id + server-side upsert, or an explicit dedupe check).

### 13.4 Opening the app offline — from gate to mode

Replace the binary gate with an **offline mode**:

- Shell + static still boot (the SW already shells the app);
- Identity check fails gracefully → a "read-only offline mode" banner instead of a blocking modal;
- Public cached data renders: weather (6h `cachedRpc`), astro, geocode, IP location — all public TTL caches already exist;
- User-private reads (trips/gear/favourites) stay unavailable until per-user scoped caching lands (§13.6) — by design (R1.7 privacy rule);
- The dashboard already has an offline-tier concept (PR-R1.10) to build on.

### 13.5 Offline indicators

- **Exists:** footer status dot (`#footer-status-dot`, LED + label + popover, live via `ConnectionMonitor`, online/degraded/offline) + the gate modal.
- **Add:** per-surface indicators — "pending upload" on the trip card/detail, "available offline" route badges (the map-cache proposal §3.1/§10.1), a subtle "read-only offline" banner on the dashboard.
- Never green-light a surface from metadata alone: derive from real state (cache truth for maps, outbox truth for pending writes) — same principle as §0.5.

### 13.6 Privacy & security boundary

- User-private RPCs are `ttl: 0, private: true` in `cached-rpc.mjs` — never stored in the shared cache (avoids user A → user B leakage on shared browsers). Offline reads of user data require **per-user scoped caching** (noted as future work in the module) + logout/session clearing + a product decision that user data on-device is acceptable.
- No SW security-posture change: `/api/*` stays network-only; the outbox replays through the normal authenticated RPC path.

### 13.7 Suggested implementation order (after the map-cache slice)

1. SW opaque-tile fix (§0.3) — repairs browsing-online caching too.
2. Replace the binary offline gate with read-only offline mode (public data only).
3. Draft → "save locally" → outbox queue for trip saves.
4. Replay-on-reconnect + pending-upload indicators.
5. Per-user scoped cache (privacy review) for offline reads of trips/gear.
6. Tests: queue durability, replay idempotency, offline→online transitions, privacy (no cross-user leakage).

---

## 14. Updated file list

| File | Change |
|------|--------|
| `vendor/leaflet/` | Add vendored Leaflet 1.9.4 (CSS + JS) to project static assets |
| `src/components/mapLeaflet.js` | Point Leaflet load to local vendor path instead of unpkg CDN |
| `src/sw.js` | Store opaque tile responses in the `tiles` branch of `cacheFirst` (§0.3) |
| `js/offline-cache.mjs` | Export the versioned `TILE_CACHE` name (shared with the SW + `window.OfflineCache` bridge, §0.4) |
| `src/components/mapLeaflet.js` | Add `warmRouteTiles(route, opts)` + `warmTilesForBbox(bbox, opts)` + `checkCacheCoverage(bbox, opts)` + `isRouteCached(route)` |
| `src/panels/SavedRoutesPanel.mjs` | Cache button, cache badge (cache-derived), offline-fallback state, route schema fields |
| `src/panels/SavedRoutesPanel.css` | `.sr-cache-badge`, `.sr-map--offline-missing`, button states |
| `js/views/trip-designer/map.mjs` | Cache badge on `.td-route-row` in route picker (cache-derived) |
| `js/views/trip-designer/state.mjs` | Cache readiness banner in WHERE section, "Cache map" button, area-cache badge |
| `js/i18n-dict.mjs` | EN + ES strings for new UI labels |
| `docs/` | This proposal + any ADR |
| Build pipeline | Copy vendor assets into `public/` during build |

---

## 15. Non-goals (explicit)

- No bundled offline vector tiles.
- No offline routing / turn-by-turn (that is the platform decision flagged in the trail-features audit).
- No cross-route shared cache with eviction policy (use per-route timestamps; user can delete routes to free tiles).
- No change to the SW's security posture (`/api/*` stays network-only).
- No standalone area-cache management UI in v1 beyond the trip designer button.
- No multi-device realtime sync / CRDTs for the offline outbox (v1 is single-device last-writer-wins, §13.3).
- No offline reads of user-private data until per-user scoped caching lands (§13.6).
