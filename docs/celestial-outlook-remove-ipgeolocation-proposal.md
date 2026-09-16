# Remove IPGeolocation.io Dependency — Proposal

## Purpose

Document the current uses of `ipgeolocation.io` in the app, analyze whether OpenWeather can replace it, describe the exact desktop/mobile geolocation flows, and break down the work required to remove the ipgeolocation API key requirement entirely.

## Current ipgeolocation.io usage

| Where | Why it uses ipgeolocation | Can OpenWeather replace it? |
|---|---|---|
| `src/utils/GlobalCore.html:runIpGeolocationFallbackGate` | GPS-failure fallback modal gating | N/A — this is just a gate/check |
| `src/components/SetLocationPicker.mjs:_reverseLookupStatus` | Badge that says “enable IP Geolocation + Weather extensions” | N/A — status check only |
| `server/rpc/location.js:getIpLocation` | Stub — returns `{ success: true, note: 'stub - no impl' }` | Already a stub, never calls ipgeolocation |
| `src/services/AstroEventsService.mjs:631` | `api.ipgeolocation.io/astronomy` — fetches sun/moon altitude, azimuth, twilight, golden hour, moon phase/illumination | **No** — OpenWeather has no astronomy endpoint |
| `server/api/providers.routes.mjs:138` | `/ipgeolocation/verify` — key verification endpoint | N/A — server-side plumbing |
| `server/auth/auth.routes.mjs:207` | Accepts `ipgeolocation` key in signup/login | N/A — server-side plumbing |
| `server/api-keys-dto.js` | `ipgeolocation` in `API_KEY_NAMES` | N/A — server-side DTO |
| `src/presenters/PluginsPresenter.js` | Plugin entry for IP Geolocation extension | UI only |
| `src/components/PluginsManager.html` | Plugin card for IP Geolocation | UI only |
| `src/panels/PreferencesPanel.html` | API key entry for IP Geolocation | UI only |

**Bottom line:** The only real ipgeolocation.io API call in the app is `AstroEventsService.fetchEvents()` → `/astronomy`. Everything else is either a stub, a status check, or UI plumbing.

---

## Desktop vs mobile “My location” flows

### Desktop — “My location” button (`doGps()` in SetLocationPicker.mjs)

| Step | What happens | API / native call |
|---|---|---|
| 1. User clicks **My location** | `navigator.geolocation.getCurrentPosition()` | **Browser native** — WiFi triangulation / IP-based geolocation from the browser itself. No app API key. |
| 2. GPS succeeds | Browser returns `lat`, `lon` coordinates | None — browser native |
| 3. Get place name | `_reverseGeocode(lat, lon)` → `window.API.rpc('reverseGeocode', ...)` → server → `OpenWeatherMapProvider.reverseGeocode()` | **OpenWeather `/geo/1.0/reverse`** — uses the **existing OpenWeather API key** |
| 4. Result displayed | Place name shown in input | None |

**On GPS failure (desktop):**
- Shows “Detecting via IP…” toast
- After 1.2s timeout, falls back to **hardcoded New York coordinates** (`40.7128, -74.0060`)
- Reverse geocodes those → “New York, US”
- **This is a placeholder bug — it does not call any IP geolocation API**

### Mobile — “My location” button

| Step | What happens | API / native call |
|---|---|---|
| 1. User taps **My location** | Same `navigator.geolocation.getCurrentPosition()` call | **Browser native** — GPS + WiFi + cell towers. No app API key. |
| 2. GPS succeeds | Browser returns `lat`, `lon` | None — browser native |
| 3. Get place name | Same `_reverseGeocode` → OpenWeather `/geo/1.0/reverse` | **OpenWeather key only** |
| 4. Result displayed | Place name shown in input | None |

On mobile, if GPS is denied or times out, the same hardcoded NYC fallback triggers.

**Key finding:** The “My location” button **never calls ipgeolocation.io**. Coordinates come from the browser’s native geolocation API. Place names come from OpenWeather reverse geocoding. The ipgeolocation key is not involved.

---

## Can OpenWeather replace ipgeolocation.io for astronomy?

**No.** OpenWeather’s geocoding API (`/geo/1.0/direct` and `/geo/1.0/reverse`) only does place-name ↔ coordinates. It does **not** provide:

- Sun altitude / azimuth
- Moon altitude / azimuth / distance / parallactic angle
- Twilight times (astronomical, nautical, civil)
- Golden hour / blue hour begin/end
- Moon phase / illumination
- Day length / solar noon
- Night begin/end

The app currently gets all of these from `api.ipgeolocation.io/astronomy`.

**However**, the app already imports `astronomy-engine` (`src/services/AstroEventsService.mjs:49`), which can compute all of these values locally. The service already uses it for eclipses and moon quarters, but not for the daily sun/moon/twilight data that currently comes from ipgeolocation.io.

---

## What would need to change to remove ipgeolocation.io

### 1. AstroEventsService — replace API call with local computation

**File:** `src/services/AstroEventsService.mjs`

- Remove the `api.ipgeolocation.io/astronomy` fetch at line 631
- Replace `_parseAstronomyPayload()` with a local computation using `astronomy-engine`:
  - Sun altitude/azimuth → `astronomy-engine` `Body` class
  - Moon altitude/azimuth/distance/phase/illumination → `astronomy-engine`
  - Twilight times → `astronomy-engine` twilight computation
  - Day length, solar noon → computable from sun altitude angles
  - Moon distance/parallactic angle → `astronomy-engine`
- Keep the same `enrichedSky` shape so all existing consumers (`CelestialOutlookPanel`, `SkyDataService`, `NearEventsWidget`) continue to work without changes

### 2. Remove ipgeolocation key from server-side plumbing

**Files:**
- `server/api-keys-dto.js` — remove `ipgeolocation` from `API_KEY_NAMES`
- `server/auth/auth.routes.mjs` — remove `ipgeolocation` from key acceptance
- `server/auth/auth.schemas.mjs` — remove `ipgeolocation` field
- `server/api/providers.routes.mjs` — remove `/ipgeolocation/verify` route
- `server/api-key-crypto.js` — update comments if they list canonical key names

### 3. Simplify SetLocationPicker reverse-lookup badge

**File:** `src/components/SetLocationPicker.mjs`

- `_reverseLookupStatus()` currently checks both `ipgeolocation` and `openweather` keys. Simplify to check only `openweather`.
- Update badge copy from “enable the IP Geolocation & Weather extensions” → “enable the Weather extension”
- Update deep-link target from `plugins` / `apikeys` (dual) → `apikeys` only

### 4. Simplify GlobalCore.html GPS-failure gate

**File:** `src/utils/GlobalCore.html`

- `runIpGeolocationFallbackGate()` currently checks for `ipgeolocation` key and shows a modal if missing.
- Remove the modal logic — just show the “GPS Signal Lost” toast and let the user enter location manually.
- Remove `sessionStorage` flag `apiKeyDismissed_ipgeolocation`.
- Remove the “Add Key Now” / “Continue Without It” modal.

### 5. Remove ipgeolocation from preferences UI

**Files:**
- `src/presenters/PluginsPresenter.js` — remove `id: 'ipgeolocation'` entry
- `src/components/PluginsManager.html` — remove IP Geolocation plugin card
- `src/panels/PreferencesPanel.html` — remove IP Geolocation API key entry

### 6. Update i18n strings

**File:** `js/i18n-dict.mjs`

- Remove or repurpose `setlocation.reverseLookup.plugin`, `setlocation.reverseLookup.key`, `setlocation.reverseLookup.enable`, `setlocation.reverseLookup.addKey`
- Update `designer.where.*` strings if they reference ipgeolocation

### 7. Update tests

**Files:**
- `src/panels/panel-content.tests.js` — update reverse-lookup badge tests
- `src/components/SetLocationPicker.tests.js` — update GPS fallback tests
- `src/services/AstroEventsService.tests.js` — update astronomy source tests
- `src/views/TripDesignerView.tests.js` — update route bar / location tests
- `server/api/providers.routes.tests.js` — remove ipgeolocation verify test
- `server/auth/auth.routes.tests.js` — update key acceptance tests
- `server/utils/api-keys.tests.js` — remove ipgeolocation from key lists

---

## PR breakdown

| PR | Title | Scope | Risk |
|---|---|---|---|
| PR-IPG-1 | Remove ipgeolocation API key from server-side plumbing | `server/api-keys-dto.js`, `server/auth/auth.routes.mjs`, `server/auth/auth.schemas.mjs`, `server/api/providers.routes.mjs`, `server/api-key-crypto.js`, `server/utils/api-keys.tests.js` | Medium — touches auth + key management |
| PR-IPG-2 | Replace ipgeolocation astronomy with local astronomy-engine computation | `src/services/AstroEventsService.mjs` — remove `/astronomy` fetch, rewrite `_parseAstronomyPayload` as local computation | Medium — changes the astronomy data source |
| PR-IPG-3 | Simplify reverse-lookup badge + GPS fallback gate | `src/components/SetLocationPicker.mjs`, `src/utils/GlobalCore.html` — remove dual-key checks, simplify copy, remove modal | Low — UX simplification |
| PR-IPG-4 | Remove ipgeolocation from preferences UI | `src/presenters/PluginsPresenter.js`, `src/components/PluginsManager.html`, `src/panels/PreferencesPanel.html` | Low — UI cleanup |
| PR-IPG-5 | Update i18n + tests | `js/i18n-dict.mjs`, all affected test files | Low — follow-up cleanup |

---

## Recommendation

1. **Do not add a new API key.** The `astronomy-engine` dependency already in the app can compute all sun/moon/twilight data locally.
2. **Remove `ipgeolocation` entirely** — it is the only remaining second-key ask, and it is not needed for the core “My location” flow.
3. **Keep the OpenWeather key only** — it already covers weather + reverse geocoding.
4. **The only non-trivial code change** is PR-IPG-2 (port `_parseAstronomyPayload` from API-parsing to `astronomy-engine` computation). Everything else is plumbing removal.
5. **The “My location” button works identically without ipgeolocation** — it uses browser-native geolocation + OpenWeather reverse geocoding, neither of which requires the ipgeolocation key.

---

## Open questions

- Should the astronomy computation run in the browser (`astronomy-engine`) or on the server (new RPC)? Browser keeps the architecture simpler; server would centralize caching. local
- Should we keep the `getIpLocation` RPC stub for future use, or remove it? remov eit
- Should the `td_astro_events_v3` localStorage schema change when we switch from IPGeolocation payload to local computation? do not worry about old users.
