# PR-IPG-1: Remove ipgeolocation API key from server-side plumbing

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
