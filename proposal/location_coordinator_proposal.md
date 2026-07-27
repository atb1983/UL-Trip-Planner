# LocationCoordinator — Proposed Architecture

**Date:** 2026-07-25  
**Updated:** 2026-07-27 (display normalization added)  
**Status:** Proposal  

---

## 1. Problem Statement

Location logic is currently scattered across 5+ files with no single owner. Location **display** is even worse: 15+ call sites show raw `lat, lon` strings to users instead of human-readable names.

| Concern | Where it lives now | Problems |
|---|---|---|
| `reverseGeocode()` | `src/services/WeatherCoordinator.mjs:48` | Wrong file — does zero weather work |
| IP-based location | `WeatherCoordinator.mjs:35` | Same wrong file |
| Coord validation (`-90..90`, `-180..180`, finite checks) | `MapView.html`, `DashboardController.html`, `ModalsController.html` | Duplicated bounds checks, no single source of truth |
| Name resolution (RPC → provider → fallback) | `ModalsController.html:750`, `DashboardController.html:1811`, `DialogSavedLocation.html:1449,1807` | 3 independent implementations of the same race guards |
| Home location save/restore | `GlobalLocationStore.mjs` (state) + many controllers (writes) | Writers bypass the store and write `localStorage` directly |
| Destination location save/restore | `DashboardController.html` (`dest_location_*` keys) | No coordinator, no pub/sub, no validation |
| GPS capture + name enrichment | `DashboardController.html:1760-1828` | 70-line inline flow that should be reusable |
| Caching (6h TTL for reverse geocode) | `cachedRpc('reverseGeocode', ..., { ttl: 21600 })` at 3 call sites | Every caller must remember the TTL; easy to get wrong |
| **Display normalization** | `ChromeMounts.mjs:723`, `FavouritesPanel.mjs:164`, `MapPanel.mjs:65`, `SetLocationPanel.mjs:60`, `BriefingPanel.mjs:58`, `PlanPanel.mjs:58`, `GlobalCore.html:174`, etc. | **15+ inline `toFixed()` coord strings — no single method to show name/country instead of raw `lat, lon`** |

**Consequence:** Adding a new location-aware feature requires copy-pasting coord validation, reverse geocode race guards, and localStorage writes from 3 different places. Showing a location name consistently across the app requires the same `toFixed` pattern to be copy-pasted to every file that renders a location — each with different decimal precision and formatting.

---

## 2. What `WeatherCoordinator` Should Own (After Extraction)

```js
// src/services/WeatherCoordinator.mjs  (post-extraction)
export const WeatherCoordinator = {
  verifyOpenWeatherKey() { ... },
  renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) { ... }
};
```

Everything else moves to `LocationCoordinator`.

---

## 2. What `WeatherCoordinator` Should Own (After Extraction)

```js
// src/services/WeatherCoordinator.mjs  (post-extraction)
export const WeatherCoordinator = {
  verifyOpenWeatherKey() { ... },
  renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) { ... }
};
```

Everything else moves to `LocationCoordinator`.

---

## 3. Proposed `LocationCoordinator` API

```js
// src/services/LocationCoordinator.mjs
export const LocationCoordinator = {
  // ── Core resolution ──────────────────────────────────────────
  
  /**
   * Resolve any input shape to { lat, lon, name }.
   * Input shapes:
   *   { lat: 40.41, lon: -3.70 }           → same shape + name from reverse geocode
   *   { lat: 40.41, lon: -3.70, name: 'X' } → passthrough if name present
   *   "Madrid, ES"                          → geocode via provider
   *   { name: "Madrid, ES" }               → geocode via provider
   *   null / undefined                      → IP fallback or null
   */
  resolve(input) { ... },

  /**
   * Validate + sanitize coordinates.
   * Returns { valid: boolean, lat?, lon?, error? }
   */
  validateCoords(lat, lon) { ... },

  // ── Reverse geocode (built-in caching) ───────────────────────
  
  /**
   * Reverse geocode with 6h TTL caching.
   * Replaces 3 call sites that currently call cachedRpc('reverseGeocode', ...).
   * Returns { name: string, lat, lon } or null.
   */
  reverseGeocode(lat, lon) { ... },

  // ── Home location ────────────────────────────────────────────
  
  /** Get { coords: {lat,lon}, name } or null. Wraps GlobalLocationStore. */
  getHomeLocation() { ... },
  
  /**
   * Set home location. Emits location:changed.
   * If name is omitted, reverse-geocodes lat/lon first.
   */
  setHomeLocation(coords, name) { ... },
  
  /** Clear home location. Emits location:changed. */
  clearHome() { ... },
  
  /** Subscribe to home location changes. Returns unsubscribe fn. */
  onHomeLocationChange(callback) { ... },

  // ── Destination location ─────────────────────────────────────
  
  /** Get { coords: {lat,lon}, name } or null. */
  getDestination() { ... },
  
  /** Set destination. Emits destination:changed. */
  setDestination(coords, name) { ... },
  
  /** Clear destination. */
  clearDestination() { ... },
  
  /** Subscribe to destination changes. */
  onDestinationChange(callback) { ... },

  // ── IP fallback ──────────────────────────────────────────────
  
  /** Get approximate location from IP. Returns { lat, lon, name } or null. */
  getIpLocation() { ... },

  // ── GPS capture ──────────────────────────────────────────────
  
  /**
   * Capture GPS coords via browser Geolocation API.
   * Options: { enableHighAccuracy, timeout, maximumAge }
   * Returns { lat, lon, accuracy } or throws.
   */
   captureGps(options) { ... },
 
   // ── Display normalization ──────────────────────────────

   /**
    * Return a human-readable location label for display.
    * Priority: name > enriched title > city + country > compact "lat, lon" fallback.
    * @param {{ lat, lon, name?, city?, country?, title? }} coords
    * @returns {string} e.g. "Madrid, Spain" or "40.41, -3.70"
    */
   formatLocation(coords) { ... },

   // ── Location enrichment ──────────────────────────────

   /**
    * Fetch rich metadata for a coordinate pair from Wikidata / GeoNames.
    * Returns { name, title?, summary?, photos?: string[], country?, type? } or null.
    * Results are cached (6h TTL, same as reverseGeocode).
    */
   enrichLocation(lat, lon) { ... },
 };
 ```
 
 ---
 
 ## 4. Internal Structure

```
src/services/LocationCoordinator.mjs
├── State
│   ├── _homeCoords / _homeName    (mirrors GlobalLocationStore)
│   ├── _destCoords / _destName    (new, localStorage-backed)
│   └── _reverseGeocodeCache       (createTtlCache, 6h TTL)
│
├── Providers
│   ├── _weatherProvider           (injected or window.__tdWeatherService)
│   └── _rpc                      (window.API.rpc)
│
├── Validation
│   ├── validateCoords(lat, lon)   (-90..90, -180..180, finite)
│   └── sanitizeName(name)         (trim, fallback to "Unknown Location")
│
├── Resolution
│   ├── resolve(input)             (unified entry point)
│   ├── _resolveFromObject(input)  ({lat,lon} | {name})
│   ├── _resolveFromString(input)  ("Madrid, ES")
│   └── _resolveFromIp()           (IP geolocation fallback)
│
├── Reverse geocode
│   └── reverseGeocode(lat, lon)   (cachedRpc with 6h TTL)
│       ├── cache hit → return cached name
│       └── cache miss → RPC → cache → return
│
├── Home location
│   ├── getHomeLocation()          (reads _homeCoords or localStorage)
│   ├── setHomeLocation(coords, [name])
│   │   ├── validate coords
│   │   ├── persist to localStorage
│   │   ├── update _homeCoords/_homeName
│   │   └── emit location:changed
│   └── onHomeLocationChange(cb)   (globalAppEventBus)
│
├── Destination location
│   ├── getDestination()           (reads dest_location_coords/name)
│   ├── setDestination(coords, [name])
│   └── onDestinationChange(cb)
│
├── Display normalization
│   ├── formatLocation(coords)   (human-readable label: name, city, country)
│   └── enrichLocation(lat, lon)  (fetches Wikipedia summary, photos, country code, type)
│       ├── cache hit → return enriched data
│       └── cache miss → Wikidata/GeoNames RPC → cache → return
│
└── GPS
    └── captureGps(options)        (navigator.geolocation wrapper)
```

---

## 5. Migration: Call-Site Changes

### 5.1 `src/controllers/ModalsController.html:750`

**Before:**
```js
window.cachedRpc('reverseGeocode', { lat: res.lat, lon: res.lon }, { ttl: 21600 })
  .then(function (rpcOut) {
    // ... race guards + name extraction + setHomeLocation ...
  });
```

**After:**
```js
LocationCoordinator.reverseGeocode(res.lat, res.lon)
  .then(function (result) {
    if (!result) return;
    LocationCoordinator.setHomeLocation(
      { lat: res.lat, lon: res.lon },
      result.name
    );
  });
```

The race guards (`input.value !== snapshot`) stay in `ModalsController` because they protect the specific input element. The coordinator owns the geocode + store write.

### 5.2 `src/controllers/DashboardController.html:1811`

**Before:**
```js
window.cachedRpc('reverseGeocode', { lat: lat, lon: lon }, { ttl: 21600 })
  .then(function(res) {
    const name = (res && typeof res === 'object' && res.name) ? res.name : (typeof res === 'string' ? res : null);
    finishSave(name);
  });
```

**After:**
```js
LocationCoordinator.reverseGeocode(lat, lon)
  .then(function(result) {
    finishSave(result ? result.name : null);
  });
```

### 5.3 `src/views/DialogSavedLocation.html:1449,1807`

**Before (line 1449):**
```js
window.cachedRpc('reverseGeocode', { lat: c.lat, lon: c.lon }, { ttl: 21600 }).then(res => {
  if (res && res.name) { window.globalLocationStore.setHomeLocation(...); }
});
```

**Before (line 1807):**
```js
window.cachedRpc('reverseGeocode', { name: refInput }, { ttl: 21600 }).then(res => {
  if (res && res.name) { window.globalLocationStore.setHomeLocation(...); }
});
```

**After (both):**
```js
LocationCoordinator.reverseGeocode(c.lat, c.lon)
  .then(result => {
    if (result) LocationCoordinator.setHomeLocation({ lat: c.lat, lon: c.lon }, result.name);
  });
```

### 5.4 `src/controllers/DashboardController.html:1760-1828` (GPS flow)

**Before:** 70-line inline flow with manual `navigator.geolocation.getCurrentPosition`, coordinate rounding, reverse geocode, and toast.

**After:**
```js
LocationCoordinator.captureGps({ enableHighAccuracy: true, timeout: 10000 })
  .then(gps => {
    return LocationCoordinator.setHomeLocation(
      { lat: gps.lat, lon: gps.lon },
      undefined  // name will be reverse-geocoded automatically
    );
  })
  .then(result => {
    globalUpdateStatusBadges();
    globalUpdateDashboardDynamicGreeting();
    globalShowToast(result.name
      ? t('dashboard.location.toast.success', 'Home location saved.') + ' (' + result.name + ')'
      : t('dashboard.location.toast.success', 'Home location saved.'));
  })
  .catch(err => { /* error handling */ });
```

### 5.5 `src/components/MapView.html:540-598` (coord resolution)

**Before:** 60-line inline resolution with 3 fallback sources (localStorage, `lastApiResult`, undefined).

**After:**
```js
const home = LocationCoordinator.getHomeLocation();
const opts = {
  mode: 'single',
  lat: home?.coords?.lat,
  lon: home?.coords?.lon,
  name: home?.name
};
```

### 5.6 `src/panels/DiscoveryPanel.mjs:58`

**Before:**
```js
var loc = window.globalLocationStore.getHomeLocation();
```

**After:**
```js
var loc = LocationCoordinator.getHomeLocation();
```

 (API-compatible — same return shape.)

---

### 5.7 Display Normalization (replaces 15+ inline `toFixed()` patterns)

Every call site that shows raw `lat, lon` to users should use `LocationCoordinator.formatLocation()` instead.

| File | Line(s) | Old Pattern | New Pattern |
|---|---|---|---|
| `ChromeMounts.mjs` | 327, 723, 767 | `coord.lat.toFixed(4) + ', ' + coord.lon.toFixed(4)` | `LocationCoordinator.formatLocation(coord)` |
| `ChromeMounts.mjs` | 764-767 | `homedLoc.lat.toFixed(1) + ', ' + homedLoc.lon.toFixed(1)` | `LocationCoordinator.formatLocation(homedLoc)` |
| `FavouritesPanel.mjs` | 164, 619 | `placeObj.lat.toFixed(4) + ', ' + placeObj.lon.toFixed(4)` | `LocationCoordinator.formatLocation(placeObj)` |
| `MapPanel.mjs` | 65, 86 | `lat.toFixed(4) + '°, ' + lon.toFixed(4) + '°'` | `LocationCoordinator.formatLocation({ lat, lon, name })` |
| `BriefingPanel.mjs` | 82 | `lat.toFixed(2) + ', ' + lon.toFixed(2)` | `LocationCoordinator.formatLocation({ lat, lon })` |
| `PlanPanel.mjs` | 58 | `lat.toFixed(2) + ', ' + lon.toFixed(2)` | `LocationCoordinator.formatLocation({ lat, lon })` |
| `SetLocationPanel.mjs` | 60-61, 110-111 | `home.lat.toFixed(4) + ', ' + home.lon.toFixed(4)` | `LocationCoordinator.formatLocation(home)` |
| `GlobalCore.html` | 174, 222-223, 374 | `lat.toFixed(4) + ', ' + lon.toFixed(4)` | `LocationCoordinator.formatLocation(...)` |
| `UiRenderers.html` | 925 | `locDetails.lat.toFixed(4) + ', ' + locDetails.lon.toFixed(4)` | `LocationCoordinator.formatLocation(locDetails)` |
| `LunarPhasePresenter.mjs` | 97 | `coords.lat.toFixed(2)` | `LocationCoordinator.formatLocation(coords)` |

When `enrichLocation()` has been called for a coordinate, `formatLocation()` uses the enriched metadata to produce richer labels like `"Madrid, Spain 🇪🇸"` instead of just `"40.41, -3.70"`.

---

## 6. New Capabilities This Enables

| Feature | Why it's easy now |
|---|---|
| Save destination location | `LocationCoordinator.setDestination()` + `onDestinationChange()` — no new localStorage plumbing |
| Compare two locations | `LocationCoordinator.resolve()` handles any input shape |
| "Use current location" button | `LocationCoordinator.captureGps()` is a public method |
| Location picker with validation | `validateCoords()` is centralized |
| Offline mode fallback | `resolve()` tries IP → cached coords → null, no caller needs to know |
| Cross-component location sync | One `location:changed` event replaces 5 different `storage` listeners |
| Location display normalization | `LocationCoordinator.formatLocation()` shows name/country instead of raw `lat, lon` — replaces 15+ inline `toFixed()` patterns across the codebase |
| Location enrichment | `LocationCoordinator.enrichLocation()` fetches Wikipedia summary, photos, country code, and type — cached with same 6h TTL |

---

## 7. Files to Create / Modify

| Action | File | Notes |
|---|---|---|
| **Create** | `src/services/LocationCoordinator.mjs` | New coordinator, no import/export restrictions (it's an .mjs) |
| **Modify** | `src/services/WeatherCoordinator.mjs` | Remove `reverseGeocode`, `getIpLocation`; keep `verifyOpenWeatherKey`, `renderPitchAssistantContent` |
| **Modify** | `src/controllers/ModalsController.html` | Replace `cachedRpc('reverseGeocode', ...)` with `LocationCoordinator.reverseGeocode()` |
| **Modify** | `src/controllers/DashboardController.html` | Replace GPS flow + reverse geocode calls; replace `user_location_*` reads with `LocationCoordinator.getHomeLocation()` |
| **Modify** | `src/views/DialogSavedLocation.html` | Replace 2 `cachedRpc('reverseGeocode', ...)` calls |
| **Modify** | `src/components/MapView.html` | Replace coord resolution logic with `LocationCoordinator.getHomeLocation()` |
| **Modify** | `src/panels/DiscoveryPanel.mjs` | Replace `globalLocationStore` reads with `LocationCoordinator` |
| **Modify** | `src/panels/SetLocationPanel.mjs` | Replace `globalLocationStore` reads with `LocationCoordinator` |
| **Modify** | `src/panels/SkytimePanel.mjs` | Replace `globalLocationStore` reads with `LocationCoordinator` |
| **Modify** | `src/panels/MapPanel.mjs` | Replace `globalLocationStore` reads with `LocationCoordinator` |
 | **Modify** | `src/shell/chrome/ChromeMounts.mjs` | Replace `globalLocationStore.onChange` with `LocationCoordinator.onHomeLocationChange`; replace `toFixed()` coord display with `formatLocation()` |
 | **Modify** | `src/views/widgets/UserLocationWidget.mjs` | Replace `globalLocationStore.getHomeLocation()` with `LocationCoordinator.getHomeLocation()`; use `formatLocation()` for display |
 | **Modify** | `src/panels/FavouritesPanel.mjs` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/panels/MapPanel.mjs` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/panels/BriefingPanel.mjs` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/panels/PlanPanel.mjs` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/panels/SetLocationPanel.mjs` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/utils/GlobalCore.html` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/utils/UiRenderers.html` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Modify** | `src/presenters/LunarPhasePresenter.mjs` | Replace `toFixed()` coord display with `LocationCoordinator.formatLocation()` |
 | **Keep** | `src/utils/GlobalLocationStore.mjs` | Deprecate but keep for one release cycle — `LocationCoordinator` wraps it internally |
 | **Keep** | `server/server.js` | `reverseGeocode` RPC stays as-is (coordinator calls it via `cachedRpc`) |
 | **Keep** | `src/services/weather-providers/` | Provider `reverseGeocode()` methods stay — coordinator delegates to them |

---

## 8. Backwards Compatibility

`GlobalLocationStore` is not removed. It is wrapped by `LocationCoordinator` for one release cycle:

```js
// Inside LocationCoordinator.mjs
import { globalLocationStore } from '../utils/GlobalLocationStore.mjs';

function getHomeLocation() {
  return globalLocationStore.getHomeLocation();
}

function setHomeLocation(coords, name) {
  globalLocationStore.setHomeLocation(coords, name);
}

function onHomeLocationChange(cb) {
  return globalLocationStore.onChange(cb);
}
```

This means:
- All existing `window.globalLocationStore` call sites keep working
- New code uses `LocationCoordinator`
- `GlobalLocationStore` can be removed in a follow-up PR once all call sites migrate

---

## 9. Validation / Tests

| Test | What it verifies |
|---|---|
| `validateCoords(40.41, -3.70)` | Returns valid |
| `validateCoords(NaN, -3.70)` | Returns invalid |
| `validateCoords(100, -3.70)` | Returns invalid (lat > 90) |
| `resolve({ lat: 40.41, lon: -3.70 })` | Returns coords + reverse-geocoded name |
| `resolve("Madrid, ES")` | Returns geocoded coords + name |
| `resolve(null)` | Returns IP fallback or null |
| `setHomeLocation({ lat, lon }, "Madrid")` | Persists to localStorage, emits event |
| `reverseGeocode(40.41, -3.70)` twice within 6h | Second call hits cache (no RPC) |
| `reverseGeocode(40.41, -3.70)` after 6h | Cache expired, fresh RPC |
| `captureGps()` with permission denied | Throws with correct error code |
| `getDestination()` before any set | Returns null |
| `setDestination({ lat, lon }, "Peak")` then `getDestination()` | Round-trips correctly |

---

## 10. Implementation Order

1. Create `LocationCoordinator.mjs` with `resolve`, `validateCoords`, `reverseGeocode`, `getHomeLocation`, `setHomeLocation`, `formatLocation`, `enrichLocation` + TTL cache
2. Migrate `ModalsController.html` (single call site, lowest risk)
3. Migrate `DashboardController.html` GPS flow (highest value — deduplicates 70 lines)
4. Migrate `DialogSavedLocation.html` (2 call sites)
5. Migrate `MapView.html`, `DiscoveryPanel.mjs`, `SetLocationPanel.mjs`, `SkytimePanel.mjs`, `MapPanel.mjs`
6. Migrate `ChromeMounts.mjs`, `UserLocationWidget.mjs`
7. Migrate display normalization: replace 15+ inline `toFixed()` patterns across `FavouritesPanel`, `BriefingPanel`, `PlanPanel`, `SetLocationPanel`, `GlobalCore.html`, `UiRenderers.html`, `LunarPhasePresenter` with `LocationCoordinator.formatLocation()`
8. Add enrichment integration: wire `enrichLocation()` results into `formatLocation()` for richer labels (Wikipedia summary, photo URL, country flag)
9. Slim down `WeatherCoordinator.mjs` (remove `reverseGeocode`, `getIpLocation`)
10. Deprecation notice in `GlobalLocationStore.mjs` header comment
11. Follow-up PR: remove `GlobalLocationStore.mjs` once all call sites use `LocationCoordinator`

---

## 11. Summary

`WeatherCoordinator.reverseGeocode()` is a location function that happens to live in a weather file. Extracting it into `LocationCoordinator`:

- **Fixes the naming** — location logic lives in a location file
- **Deduplicates 3 reverse-geocode call sites** into one cached method
- **Centralizes coord validation** so every caller gets the same bounds checking
- **Adds destination location** as a first-class concept (currently missing)
- **Makes GPS capture reusable** — currently 70 lines of inline code in `DashboardController`
- **Normalizes location display** — `formatLocation()` replaces 15+ inline `toFixed()` patterns, showing name/country instead of raw `lat, lon`
- **Adds location enrichment** — `enrichLocation()` fetches Wikipedia summary, photos, country code, and type from Wikidata/GeoNames, cached alongside reverse geocode
- **Preserves backwards compat** — `GlobalLocationStore` stays for one release cycle

The migration is mechanical for the core path (3 `cachedRpc('reverseGeocode', ...)` calls become `LocationCoordinator.reverseGeocode(...)` calls). Display normalization is a parallel sweep across all rendering call sites. No RPC schema changes, no server changes, no breaking changes to existing callers.
