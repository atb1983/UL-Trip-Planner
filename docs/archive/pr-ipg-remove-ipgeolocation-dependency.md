# Remove the ipgeolocation dependency — the five PR-IPG specs, consolidated

> **Archived.** Superseded as five separate paths (`docs/pr-ipg-1.md` … `pr-ipg-5.md`) and folded into
> this one file on 2026-10-01. Nothing referenced any of them, and one work item spread across five
> files is one work item that goes stale five times instead of once. **The bodies below are the
> original specs, copied verbatim** — this is a merge, not a summary, and nothing is lost.
>
> The one thing the five files could not carry is whether any of it shipped. It did; here is the
> measurement, taken against the tree rather than asserted:

| Slice | Spec | Shipped? | Evidence in the tree today |
|---|---|---|---|
| 1 | server key removal | **yes** | `server/api-keys-dto.js` has 0 `ipgeolocation` references; no non-test hit anywhere under `server/` |
| 2 | local astronomy | **yes** | `AstroEventsService.mjs` no longer fetches `ipgeolocation.io/astronomy`; the shipped comment reads "Local sun/moon/twilight computation (replaces ipgeolocation / astronomy)" |
| 3 | fallback gate + badge | **yes** | `src/utils/GlobalCore.html` has 0 `runIpGeolocationFallbackGate` references, and `js/api.service.tests.js` asserts both the gate and the `apiKeyDismissed_ipgeolocation` flag are gone |
| 4 | preferences UI | **yes** | `src/presenters/PluginsPresenter.js` has 0 `ipgeolocation` entries; no hit in `fixtures/plugin-surfaces.json5` |
| 5 | i18n + tests | **yes, by repurpose** | The four `setlocation.reverseLookup.*` keys were **kept and reworded** rather than deleted — the spec allowed "remove **or repurpose**" — and now read "enable the Weather extension" / "add the Weather API key" instead of the dual ipgeolocation+openweather wording |

**Known residue, not a regression:** `Utils/EnvKey.mjs` still maps `'IPGEOLOCATION_KEY': 'ipgeolocation'`
and `mobile/ios/…/Config.mjs` still carries the endpoint. Both are outside the scope these five
specs drew (the web server and web app), and neither is a live web call site.

---

## PR-IPG-1 — Remove the ipgeolocation API key from server-side plumbing

*Formerly `docs/pr-ipg-1.md`.*

## Scope

Remove the `ipgeolocation` key from all server-side auth, key management, and provider verification paths.

## Files changed

| File | Change |
|---|---|
| `server/api-keys-dto.js` | Remove `ipgeolocation` from `API_KEY_NAMES` |
| `server/auth/auth.routes.mjs` | Remove `ipgeolocation` from key acceptance destructuring |
| `server/auth/auth.schemas.mjs` | Remove `ipgeolocation` field from Zod schema |
| `server/api/providers.routes.mjs` | Remove `/ipgeolocation/verify` route |
| `server/api-key-crypto.js` | Update comments if they list canonical key names |
| `server/utils/api-keys.tests.js` | Remove `ipgeolocation` from test fixtures |
| `server/api/providers.routes.tests.js` | Remove ipgeolocation verify test |
| `server/auth/auth.routes.tests.js` | Update key acceptance tests |

## Risk

Medium — touches auth + key management. Must ensure no request still expects `ipgeolocation` in the key payload after removal.

## Validation

- `npm test` — all server tests pass
- `npm run lint` — no lint errors
- Verify `/api/auth/signup` and `/api/auth/login` no longer accept `ipgeolocation` in the key payload
- Verify `/api/providers/ipgeolocation/verify` returns 404

## PR-IPG-2 — Replace ipgeolocation astronomy with local astronomy-engine computation

*Formerly `docs/pr-ipg-2.md`.*

## Scope

Remove the `api.ipgeolocation.io/astronomy` API call from `AstroEventsService` and replace it with local computation using the existing `astronomy-engine` dependency.

## Files changed

| File | Change |
|---|---|
| `src/services/AstroEventsService.mjs` | Remove `/astronomy` fetch (line ~631). Rewrite `_parseAstronomyPayload` as a local computation function that uses `astronomy-engine` to compute sun/moon altitude, azimuth, twilight, golden hour, moon phase, etc. Preserve the same `enrichedSky` shape so all consumers are unaffected. |

## What stays the same

- The `enrichedSky` object shape — all existing consumers (`CelestialOutlookPanel`, `SkyDataService`, `NearEventsWidget`) read the same keys
- `localStorage td_astro_events_v3` schema — same fields, just computed locally instead of parsed from API response
- `getSunTimes()`, `computeHourDurations()`, and all other consumers — no changes needed

## What changes

- `fetchEvents()` no longer calls `api.ipgeolocation.io/astronomy`
- `_parseAstronomyPayload()` becomes a synchronous local computation (or a small async wrapper if astronomy-engine needs async)
- The 1.2s IP fallback timeout in `SetLocationPicker.doGps()` can be removed or repurposed (the fallback was a hardcoded NYC placeholder, not an actual IP lookup)

## astronomy-engine capabilities needed

| Field | astronomy-engine source |
|---|---|
| Sun altitude/azimuth | `Body.Sun` observer position |
| Moon altitude/azimuth/distance | `Body.Moon` observer position |
| Moon phase/illumination | `SearchMoonQuarter` or moon phase computation |
| Twilight times (civil/nautical/astronomical) | astronomy-engine twilight functions |
| Golden hour / blue hour | Derived from twilight + sun altitude thresholds |
| Day length / solar noon | Derived from sunrise/sunset twilight times |
| Moon parallactic angle | Computable from moon altitude + observer latitude |

## Risk

Medium — changes the primary data source for celestial events. Must ensure computed values match or exceed ipgeolocation accuracy.

## Validation

- `npm test` — all AstroEventsService tests pass
- `npm run lint` — no lint errors
- Verify `CelestialOutlookPanel` sun/moon times are unchanged (or improved) vs. current ipgeolocation values
- Verify `NearEventsWidget` observation targets still render correctly
- Compare computed twilight times against ipgeolocation for 5 test locations/dates — delta should be < 2 minutes

## PR-IPG-3 — Simplify the reverse-lookup badge and the GPS fallback gate

*Formerly `docs/pr-ipg-3.md`.*

## Scope

Remove the dual-key (ipgeolocation + openweather) reverse-lookup badge logic and simplify the GPS-failure fallback gate. The badge currently tells users to enable both extensions and add both API keys; after this change it only references the Weather extension and OpenWeather key.

## Files changed

| File | Change |
|---|---|
| `src/components/SetLocationPicker.mjs` | `_reverseLookupStatus()` — simplify to check only `openweather` key. Update badge copy from “enable the IP Geolocation & Weather extensions” → “enable the Weather extension”. Update deep-link target from `plugins`/`apikeys` (dual) → `apikeys` only. |
| `src/utils/GlobalCore.html` | `runIpGeolocationFallbackGate()` — remove the modal logic entirely. On GPS failure, show the “GPS Signal Lost” toast directly. Remove `sessionStorage` flag `apiKeyDismissed_ipgeolocation`. Remove “Add Key Now” / “Continue Without It” buttons. |
| `src/components/SetLocationPicker.tests.js` | Update reverse-lookup badge tests to reflect simplified logic |
| `src/utils/GlobalCore.tests.js` | Update GPS fallback gate tests |

## Before

```
GPS fails
  → runIpGeolocationFallbackGate()
    → check if ipgeolocation key is configured
      → yes: proceed silently (IP lookup stub)
      → no: show modal “Add IP Geolocation key or continue manual”
```

## After

```
GPS fails
  → show “GPS Signal Lost” toast
  → user enters location manually
```

## Risk

Low — UX simplification. The GPS-failure flow becomes simpler and more honest (no modal, no second-key ask).

## Validation

- `npm test` — all SetLocationPicker and GlobalCore tests pass
- `npm run lint` — no lint errors
- Manual: deny GPS permission → verify “GPS Signal Lost” toast appears, no modal
- Manual: edit location → verify reverse-lookup badge only references Weather extension

## PR-IPG-4 — Remove ipgeolocation from the preferences UI

*Formerly `docs/pr-ipg-4.md`.*

## Scope

Remove the IP Geolocation plugin card from the Plugins Manager and the IP Geolocation API key entry from the Preferences panel.

## Files changed

| File | Change |
|---|---|
| `src/presenters/PluginsPresenter.js` | Remove `id: 'ipgeolocation'` entry from the plugin catalogue |
| `src/components/PluginsManager.html` | Remove IP Geolocation plugin card |
| `src/panels/PreferencesPanel.html` | Remove IP Geolocation API key entry |
| `src/panels/PreferencesPanel.tests.js` | Update preferences panel tests |
| `src/presenters/PluginsPresenter.tests.js` | Update plugin catalogue tests |

## What users see after this change

- **Plugins Manager:** No IP Geolocation card. The Weather plugin remains (it is still needed for forecasts).
- **Preferences → API Keys:** No IP Geolocation key field. Only OpenWeather (and any other remaining keys) are shown.
- **Route bar / location picker:** No change — the reverse-lookup badge is already simplified in PR-IPG-3.

## Risk

Low — UI cleanup only. No functional changes.

## Validation

- `npm test` — all PluginsPresenter and PreferencesPanel tests pass
- `npm run lint` — no lint errors
- Manual: open Plugins Manager → verify IP Geolocation card is gone
- Manual: open Preferences → API Keys → verify IP Geolocation field is gone

## PR-IPG-5 — Update i18n strings and tests

*Formerly `docs/pr-ipg-5.md`.*

## Scope

Remove or repurpose i18n strings that reference ipgeolocation, and update all affected tests.

## Files changed

| File | Change |
|---|---|
| `js/i18n-dict.mjs` | Remove or repurpose `setlocation.reverseLookup.plugin`, `setlocation.reverseLookup.key`, `setlocation.reverseLookup.enable`, `setlocation.reverseLookup.addKey`. Update any `designer.where.*` strings that reference ipgeolocation. |
| `src/panels/panel-content.tests.js` | Update reverse-lookup badge tests (lines ~2142–2216) |
| `src/components/SetLocationPicker.tests.js` | Update GPS fallback + reverse-lookup tests |
| `src/services/AstroEventsService.tests.js` | Update astronomy source tests to expect local computation instead of ipgeolocation API |
| `src/views/TripDesignerView.tests.js` | Update route bar / location tests |
| `server/api/providers.routes.tests.js` | Remove ipgeolocation verify test |
| `server/auth/auth.routes.tests.js` | Update key acceptance tests |
| `server/utils/api-keys.tests.js` | Remove ipgeolocation from key lists |

## i18n keys to remove

```
setlocation.reverseLookup.plugin
setlocation.reverseLookup.key
setlocation.reverseLookup.enable
setlocation.reverseLookup.addKey
```

## i18n keys to update

Any string that mentions “IP Geolocation” in the context of reverse lookup should be simplified to reference only “Weather” or “OpenWeather”.

## Risk

Low — cleanup only. Must ensure no orphaned i18n keys remain.

## Validation

- `npm test` — all tests pass
- `npm run lint` — no lint errors
- Verify no remaining `ipgeolocation` references in `js/i18n-dict.mjs` (except in comments or unrelated contexts)
- Verify all test assertions that previously checked for `ipgeolocation` strings are updated
