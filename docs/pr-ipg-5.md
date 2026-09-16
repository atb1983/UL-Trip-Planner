# PR-IPG-5: Update i18n strings and tests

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
