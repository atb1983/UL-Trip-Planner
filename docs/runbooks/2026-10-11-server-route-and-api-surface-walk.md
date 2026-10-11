# Server route and API surface walk

**Date:** 2026-10-11
**Purpose:** enumerate the live server route roster once, in one place, so the route/A-surface piece of the TODO backlog is described here instead of only as a TODO line.
**Scope:** app server surface only. Excludes the E2E harness stub routes in `e2e/harness.mjs`.

---

## 1. Entry points

| File | Role |
|---|---|
| `server/server.js` | Main Express app: SPA fallback, HTML page handlers, `/api/rpc` transport, static dev middleware |
| `server/auth/auth.routes.mjs` | Auth surface: register/login/logout/session-check/preferences/api-keys/OAuth/email-verify/password flows/account deletion |
| `server/routes/static.mjs` | Static HTML/JS page handlers (mirrors the HTML route set from `server.js`) |
| `server/api/*.routes.mjs` | REST-ish API surface: trips, health, providers, export, feedback, location shares |
| `server/api-key-crypto.js` | AES-256-GCM encryption for user-supplied provider keys (key `API_KEY_ENCRYPTION_KEY`) |
| `server/redirect-target.mjs` | `safeRedirectTarget(value, fallback)` — same-origin absolute path or fallback; used for any future `?next=` style feature |

## 2. Static HTML + JS page routes

These are the page-render handlers the browser shell depends on. The set is declared in both `server/server.js` and `server/routes/static.mjs`:

| Route | Notes |
|---|---|
| `GET /` | SPA fallback (serves `public/index.html` in the served tree) |
| `GET /\.csv$/` | Authenticated CSV download path |
| `GET /login.html` | Login page |
| `GET /forgot-password.html` | Forgot-password page |
| `GET /reset-password.html` | Reset-password page |
| `GET /terms.html` | Terms page |
| `GET /ApiKeyManager.js` | Authenticated JS helper for the API-key manager surface |
| `GET /src/presenters/PluginsPresenter.js` | Authenticated JS helper for plugin presenter |

Regression guard: `scripts/audit-server-routes.mjs` (and its tests) checks that every `path.join(__dirname, '..', ...)` HTML page path in `server/server.js` resolves to a real file and that no stale `'Auth'` literal crept back into a handler path. This is the regression test for the earlier `Auth/` → `src/auth/` rename that broke the login/forgot/reset pages.

## 3. Auth surface (`/api/auth/*` and companions)

Auth routes are mounted under the auth router and include the app's session lifecycle, CSRF token endpoint, session-check endpoint, preferences, API-key status, and account-security flows. Rate-limited paths include login, register, forgot-password, reset-password, verify-email, resend-verification, change-password, delete-account, factory-reset, preferences, api-keys, and OAuth entry/callback.

| Method + path | Purpose |
|---|---|
| `POST /register` | Account creation |
| `POST /login` | Session login |
| `POST /logout` | Session logout (cookie-clearing path) |
| `GET /logout` | Legacy redirect logout to `/login.html` (legacy exception — do not add callers) |
| `GET /csrf` | CSRF token for cookie-authenticated browser mutations |
| `GET /check` | Session / identity check for the browser UI |
| `GET /preferences` | Read user preferences |
| `POST /preferences` | Update user preferences |
| `GET /api-key-status` | API-key status DTO (masked) |
| `GET /api-keys` | API-key status list (masked) |
| `POST /api-keys` | API-key create/rotate surface |
| `GET /google` | OAuth entry |
| `GET /google/callback` | OAuth callback (uses `req.query.state` only as an OAuth login-CSRF nonce; compared with `crypto.timingSafeEqual`, never navigated to) |
| `GET /verify-email/:token` | Email verification |
| `POST /forgot-password` | Forgot-password request |
| `POST /reset-password` | Password reset with token |
| `POST /change-password` | In-session password change |
| `POST /profile` | Profile update |
| `POST /delete-account` | Account deletion |
| `POST /resend-verification` | Resend verification email |
| `POST /reset` | Factory reset (authenticated) |

## 4. API surface under `/api/*`

The app also exposes REST-ish API endpoints under `/api/*`. These are the non-RPC domain endpoints.

### Trips
- `POST /api/trips` — trip creation

### Health
- `GET /api/health`
- `GET /api/health/live`
- `GET /api/health/ready`

### Providers
Provider routes are server-owned adapters that mask keys; the browser should not receive raw provider keys.

- `POST /api/providers/openweather/verify`
- `POST /api/providers/nasa/verify`
- `POST /api/providers/opentripmap/verify`
- `POST /api/providers/openrouteservice/verify`
- `GET /api/providers/image-search`
- `GET /api/providers/wikipedia/summary`
- `POST /api/providers/openrouteservice/route`
- `POST /api/providers/elevation`

### Export
- `GET /api/export`

### Feedback
- `POST /api/feedback`

### Location shares
- `POST /api/location-shares`
- `GET /api/location-shares/:token`
- `POST /api/location-shares/:token/location`
- `DELETE /api/location-shares/:token`

## 5. General RPC transport

- `POST /api/rpc` — authenticated, rate-limited RPC transport
- Domain handlers live in `server/rpc/` (logic-rules, gear-items, crew, favourites, trip-state, gear-logic, astro, location, weather, render, journal, user, misc)
- RPC registry is an allowlist. Every method needs explicit registration, a precise Zod schema (no `z.any()`), ownership enforcement in the handler/service, and stable safe error codes.
- The legacy VM-context dispatch bridge has been retired; the transport owns allowlist/schema validation/authz/invocation/error mapping.

## 6. Observable write surface (public/, build artifacts, config exposure)

This is the part of the route/A-surface review that is about what the server can regenerate and what it serves, not only which URLs exist.

- `public/` is gitignored build output. It is generated by the build pipeline and must not be edited manually.
- `scripts/public-freshness-manifest.json` is the tracked build record. `check:public-freshness` compares the served tree against this record.
- `proposal/styles/theme.css` and `src/styles/Styles.html` are tracked-but-generated.
- The dev loop writes `public/` on every change (`vite build --watch`). A plain `npm run start` serves whatever `public/` currently holds, so freshness is meaningful even in dev.
- Static serving must not broaden into project root, `.git`, `.env`, `scripts/`, or `fixtures/` through dev serving.
- New dynamic code execution (`eval`/`new Function`/VM evaluation) is not added in app paths. Legacy template/config evaluators are temporary compatibility boundaries only.

## 7. Secrets, keys, and sensitive data posture

- Provider API keys supplied by the user are encrypted at rest with `server/api-key-crypto.js` and exposed only as masked DTOs.
- The `apiKeys` schema uses `select: false` by default; raw keys are explicitly selected only inside the owning service.
- Server-owned `/api/providers/*` adapters mask keys for the browser.
- No dev keys to the browser; prefer server-side provider calls.
- Return only masked status to the UI; never raw keys.

## 8. Cross-cutting gates already wired

- Rate-limit coverage: `scripts/audit-rate-limit-coverage.mjs` + tests; blocking gate in `check:gates`/`check:all`.
- Redirect target audit: `server/redirect-target.mjs` + `scripts/audit-redirect-targets.mjs`; blocking gate.
- Server HTML route path regression: `scripts/audit-server-routes.mjs` + tests.
- The app's client-facing security posture is enforced through server-side bounding/validation, authn + authz, CSRF/origin checks, rate limits, escaped outputs, and projected/redacted DTOs.

## 9. Known follow-ups / still open from the TODO backlog

Still open from the TODO backlog (not resolved by this walk):

- Public/media read concerns: what any observer with no authentication can read of the PRD schema's public fields (KEYS, origins, routes, model-level implication). This walk enumerates the route roster; it does not close the public-field exposure review.
- Global data on publicly exposed `window`: inventory what is actually there, the patterns that leak environment shape, and hardening options. Compliance is "no new leakage," not "purge everything"; document before deleting.
- `public/` generation loop hardening: pin the observable write surface before hardening.
- Legacy include pipeline review: confirm it remains a compatibility bridge, not a production path.

Done by this walk:

- The server route roster and API surface are now enumerated here once, in an operational runbook, instead of only as a TODO line.
