# PR-IPG-3: Simplify reverse-lookup badge + GPS fallback gate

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
