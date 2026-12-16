# 5K Verde — Deployment and operations runbook

5K Verde is served directly from `5k-verde/` by `server/server.js`:

- Pages: `/5k-verde`
- API: `/api/5k-verde`
- Collections: `fivek_verde_users`, `fivek_verde_events`, `fivek_verde_audit_logs`
- Course content: `5k-verde/data/course-config.json`
- Spec: `docs/5k-verde-spec.md`

## 1. Required environment

Set these in the Render service environment (never commit real values):

```env
FIVEK_VERDE_JWT_SECRET=<long random secret>
FIVEK_VERDE_FIELD_TOKEN_SECRET=<separate long random secret>
FIVEK_VERDE_VOLUNTEER_PIN=<strong PIN>
FIVEK_VERDE_ADMIN_PIN=<separate strong PIN>
FIVEK_VERDE_VOLUNTEER_EMAIL=<volunteer form recipient>
TURNSTILE_SECRET_KEY=<Cloudflare Turnstile secret>
TURNSTILE_SITE_KEY=<Cloudflare Turnstile site key>
EMAIL_PROVIDER=resend
EMAIL_API_KEY=<email provider key>
EMAIL_FROM="5K Verde <no-reply@example.com>"
NODE_ENV=production
APP_BASE_URL=https://trip-dialed-app.onrender.com
```

Notes:
- `FIVEK_VERDE_ADMIN_EMAIL` is not read; use `FIVEK_VERDE_VOLUNTEER_EMAIL` (fallback: `ADMIN_EMAIL`).
- If `TURNSTILE_SECRET_KEY` is missing in production, register/forgot-password/volunteer fail closed.
- `NODE_ENV=production` enables `secure` cookies.
- Rotate PINs and secrets with the process in `docs/runbooks/secret-rotation.md`; existing user sessions become invalid only when a user changes/resets their password (`sessionVersion`).

## 2. Deploy and smoke check

1. Deploy the app normally (Render build + release).
2. Check API health:
   - `GET /api/5k-verde/config` returns `ok: true` and only `turnstileSiteKey` + `eventName`.
   - `GET /api/5k-verde/course` returns the Ciudad Real - Playa Park config and GeoJSON track.
   - `GET /api/5k-verde/summary` returns `ok: true`.
3. Open `/5k-verde` and check:
   - Header/footer render, legal links resolve, sponsor area is reserved.
   - `/5k-verde/course` shows the OSM/Leaflet map and start/finish markers.
   - `/5k-verde/results/` loads history or the empty state.
4. Auth check: register or log in, open `/5k-verde/me`, confirm the QR image and PNG download work.
5. Field check: open `/5k-verde/admin`, verify PIN, confirm the runner cache status appears, add a manual arrival, sync a test draft on a non-production edition, then delete/mark the test event per your data policy.

## 3. Common operations

### Correct a published event

Use `PUT /api/5k-verde/admin/events/:editionNumber` with an admin field token and CSRF (`GET /api/auth/csrf`). The route:
- replaces finishers using the shared normalizer,
- sets `status: 'corrected'`,
- runs `recalcAllStats()` for all events/users in chronological order,
- writes `event.correct` to `fivek_verde_audit_logs`.

Check the response `recalc` counts and verify the event page. If audit write fails, the event still saves; check server logs and add a manual audit record if your policy requires it.

### Sync a field draft

`POST /api/5k-verde/field/events/sync` with a volunteer/admin field token, CSRF token, and the draft payload:
- `draftId` is the idempotency key.
- Re-sending the same `draftId` and same payload returns the canonical event (`idempotent: true`, 200).
- Same `draftId` with different content returns `409 DRAFT_CONFLICT`.
- A different draft for an existing edition returns `409 EDITION_CONFLICT`.
- Sync runs the same deterministic recalc as admin corrections.

### Update the course or GPX

1. Convert or simplify the GPX track to GeoJSON (`[lng, lat]` coordinate pairs).
2. Update `5k-verde/data/course-config.json` (`map.osm.track.data`, center, start/finish, description, safety).
3. Keep `format: 'geojson'`; the client also supports `gpx` and `encoded_polyline` track data, but GeoJSON is the canonical stored format.
4. Run `node --test 5k-verde/server/schemas/course-config.schemas.tests.mjs`.
5. Redeploy; no Vite build is needed for `5k-verde/`, but run the repo build if you also changed Trip Dialed sources.

### Run tests

```bash
node --test 5k-verde/server/index.tests.mjs 5k-verde/server/routes/public.routes.tests.mjs 5k-verde/server/services/*.tests.mjs 5k-verde/server/schemas/*.tests.mjs 5k-verde/server/middleware/*.tests.mjs 5k-verde/web/js/*.tests.mjs
npx eslint 5k-verde/server 5k-verde/web/js/main.js 5k-verde/web/js/event-table.js 5k-verde/web/js/qr.js 5k-verde/web/js/course-track.js
```

## 4. Incident response

- **Suspected PIN leak:** rotate `FIVEK_VERDE_VOLUNTEER_PIN` / `FIVEK_VERDE_ADMIN_PIN` and restart. Field tokens expire after 12 h; for immediate revocation rotate `FIVEK_VERDE_FIELD_TOKEN_SECRET` (all field tokens become invalid).
- **Suspected user session leak:** ask the user to change their password (or use reset); `sessionVersion` invalidates old cookies. Rotating `FIVEK_VERDE_JWT_SECRET` invalidates all user sessions.
- **Abuse / rate limiting:** buckets are in memory per instance. Restarting clears them. For multi-instance deployments, move rate limiting to a shared store (Redis/Mongo) before relying on it operationally (PR-5KV-14).
- **Turnstile outage:** registration/forgot-password/volunteer return generic errors/fail closed; users can still log in and view results.
- **Bad event data:** use the admin correction route; avoid direct collection edits unless you also run the recalc logic.

## 5. Known limitations (tracked in PR-5KV-14)

- Age-grade table in `5k-verde/data/ageGradeStandards.json` is approximate; replace with licensed standards before launch.
- Rate limiter is per-instance and in memory.
- `5k-verde/server/repositories/*.mjs` are still empty stubs; routes/services read Mongoose models directly.
- Course content fields (facilities, coffee, transport, sponsors, contact email) still need real values.
- No end-to-end or Render smoke automation yet.
