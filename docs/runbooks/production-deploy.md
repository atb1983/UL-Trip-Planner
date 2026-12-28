# Production Deployment Runbook

## Architecture
- **Runtime:** Node.js 18+ with Express
- **Database:** MongoDB (Atlas recommended)
- **Session store:** MongoDB (connect-mongo)
- **Static assets:** Served by Express (behind CDN/proxy in production)
- **Build:** Vite + legacy GAS include pipeline → `public/`

## Deploy builds (Render / Railway / Fly / any container)

`public/` is generated (Vite + the legacy include pipeline) and is **not** in
the repository, so the deploy itself must build it:

| Setting | Value |
|---|---|
| Build command | `npm ci && npm run build` |
| Start command | `npm start` |
| Health check | `/api/health` |

Use `--include=dev`: Render runs the build with `NODE_ENV=production`,
and a production install drops the dev dependencies Vite needs, so a plain
`npm ci` can leave the build without `vite` and fail (or, if the build step is
absent entirely, leave the service with no bundle at all).

The repository ships `render.yaml` with exactly this configuration — a
Blueprint deploy uses it as-is. An EXISTING Render service does not read it:
set **Build Command** and **Start Command** in the dashboard (Settings), then
"Manual Deploy → Clear build cache & deploy". `public/` is in `.gitignore`, so
no code change can substitute for the build step.

Skipping the build leaves the server with no `public/index.html`. Signed-in
requests then get a 503 "The app is updating" page, and the deploy log carries a
`static_bundle_missing` event (`BUNDLE_NOT_BUILT_AT_BOOT` at start,
`BUNDLE_NOT_BUILT` on the request). Re-run the build and restart — no
database or environment change is involved, and this is not a per-user cache
problem: the bundle is served by the server, so every signed-in user sees it.

Seeing the OLD wording (`Build bundle not found at /opt/render/... Run
`npm run build` first`) means the running build predates the change
that replaced it — deploy the current `main`, not a cached build.

### The service runtime must be Node, not Python

`render.yaml` declares `runtime: node`, but that only applies to a service
created FROM the Blueprint. A service created in the dashboard keeps the
language picked at creation, so Render installs Python and Poetry and the
build log opens with `Using Python version …` / `Installing Poetry`.
`npm run build` still runs, but the brand-asset step needs Cairo, which a
Python runtime does not have.

Set **Settings → Language** to `Node` (22), then: Build Command
`npm ci --include=dev && npm run build`, Start Command `npm start`, Health
Check Path `/api/health`. A Node service never installs Python at all.

### Brand assets when Cairo is unavailable

`assets/*.png` are committed, so the build does not depend on rendering them.
`scripts/generate-brand-assets.py` first tries to provision a project-local
`.venv` with `cairosvg` and re-render; when that import fails (no Cairo on the
host) it keeps the committed PNGs and still writes
`.build-cache/favicon-data-uri.txt`, which `update-favicons.py` requires.
`TD_SKIP_ASSET_GENERATION=1` forces the committed path. The script fails only
when cairosvg is unusable AND the committed PNGs are missing — a state that
means there is nothing to ship.

## Prerequisites
- Node.js 18+ runtime environment
- MongoDB Atlas cluster (or self-hosted MongoDB 6+)
- TLS-terminating reverse proxy (nginx, Caddy, Cloudflare, etc.)
- Domain with HTTPS

## Environment Variables (Recommended options)

- `RATE_LIMIT_STORE=mongo` enables the shared MongoDB rate-limit store (`rate_limits` collection, TTL cleanup). Leave unset or `memory` for per-process buckets. If the store fails, limiters fall back to memory.
- `GOOGLE_AUTH_CLIENT_ID` + `GOOGLE_AUTH_CLIENT_SECRET` enable Google sign-in (see Google sign-in configuration below).

## Environment Variables (Required)
```bash
NODE_ENV=production
PORT=3000
MONGO_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/trip-planner
MONGO_DB=trip-planner
SESSION_SECRET=<openssl rand -hex 32>
API_KEY_ENCRYPTION_KEY=<openssl rand -hex 32>
APP_BASE_URL=https://your-domain.com
# Cloudflare Turnstile (login/register). Site key is public; secret must
# not be the demo key. Missing or demo values fail closed at boot.
TURNSTILE_SITE_KEY=<your-site-key-from-cloudflare-dashboard>
TURNSTILE_SECRET_KEY=<your-secret-key-from-cloudflare-dashboard>
TURNSTILE_HOSTNAMES=<your-production-hostname>   # e.g. trip-dialed-app.onrender.com; never localhost in production
```

## Deployment Checklist
1. [ ] All required env vars set (server fails closed on missing `SESSION_SECRET`, `MONGO_URI`, `API_KEY_ENCRYPTION_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_SITE_KEY`)
2. [ ] `TURNSTILE_SITE_KEY` is a real site key (not Cloudflare's demo `1x00000000000000000000AA` — that paints "For testing only…" on login)
3. [ ] `APP_BASE_URL` is correct (validates http/https only)
3. [ ] TLS-terminating proxy configured (exactly 1 hop — `trust proxy` is set)
4. [ ] `npm run build` completed
5. [ ] `npm test` passes locally before deploy
6. [ ] `npm run check:gates` passes
7. [ ] Database indexes created via `server/db-lifecycle.js`
8. [ ] Cloudflare zone has **AI Labyrinth** enabled (Security → Settings → Bot traffic → AI Labyrinth). The root `robots.txt` (served at `GET /robots.txt`) issues `Disallow` rules for AI training crawlers; AI Labyrinth traps bots that ignore those rules. Compliant crawlers stay out without hitting the honeypot.

## Health & Readiness
- **Liveness:** `GET /api/health` — returns `{ ok: true }` when process is alive
- **Readiness:** `GET /api/health` also checks MongoDB ping; load balancers should use this for health checks
- **Request IDs:** All responses include `X-Request-Id` header for tracing

## Security Headers (Production)
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- Cookies: `HttpOnly`, `Secure`, `SameSite=Lax`

## Rollback Procedure
1. Identify the last known-good deployment (commit hash or tag)
2. Revert database migrations if they were forward-only:
   - Check migration scripts in `server/db-lifecycle.js`
   - Reverse any schema changes manually if needed
3. Deploy the previous application version
4. Verify `GET /api/health` returns `{ ok: true, db: true }`
5. Monitor error rates for 5 minutes

## Google sign-in configuration

Google sign-in is optional and uses Passport's OAuth 2.0 web flow:

1. In Google Cloud Console → Google Auth Platform → Clients, create a **Web application** client.
2. Add the authorized redirect URI exactly: `{APP_BASE_URL}/api/auth/google/callback` (https in production).
3. Set both `GOOGLE_AUTH_CLIENT_ID` and `GOOGLE_AUTH_CLIENT_SECRET` in the deployment environment. Setting only one fails the boot contract; unset both to disable Google sign-in.
4. For the Android shell (`com.tripdialed.mobile`), create an **Android** OAuth client in the same Google Cloud project: package name `com.tripdialed.mobile` plus the SHA-1 of the release signing key (and the Play App Signing SHA-1 if published on Google Play). Use the Web client ID as the server client ID for native sign-in.
5. Google rejects OAuth in embedded WebViews (`disallowed_useragent`). The mobile shell must complete Google sign-in in the system browser (Custom Tabs / `ASWebAuthenticationSession`) or with Android Credential Manager; never force the web OAuth page inside the WebView.

## Backup & Restore

- **Scripts:** `npm run backup` writes an EJSON + gzip backup of the application collections to `backups/` (mode `0600`; `backups/` is gitignored). `npm run restore` replaces collections after validation.
  ```bash
  npm run backup -- --out backups
  npm run restore -- --file backups/trip-dialed-backup-<stamp>.json.gz --dry-run
  npm run restore -- --file backups/trip-dialed-backup-<stamp>.json.gz --yes
  ```
- **Backup scope:** application collections (`users`, trips, gear, favourites, planned trips, saved routes, POI, mission states, crew, trip logs, drafts, feedbacks, location shares). Ephemeral `sessions`, `push_tokens`, and `rate_limits` are excluded.
- **Daily encrypted backup:** `.github/workflows/mongo-backup.yml` runs daily (and on demand), encrypts the backup with `openssl enc -aes-256-cbc -pbkdf2` using the `BACKUP_ENCRYPTION_KEY` repository secret, uploads the encrypted artifact + SHA256 checksum for 90 days, and requires the `MONGO_URI` secret (optional `MONGO_DB` repository variable).
- **Restore safety:** the restore script validates the EJSON structure, allows only known application collections, refuses a backup with no users, requires `--yes` for a real restore, and supports `--dry-run`. Test restores on a non-production database first.
- **Atlas:** Atlas automated backups/PITR also work; keep network access restricted to Render/known IPs and use a least-privilege database user.
- **Recovery:** Restore from backup, verify indexes via `server/db-lifecycle.js`.
- **Sessions:** Session data is stored in MongoDB; restoring sessions is intentionally not part of the backup, so users re-authenticate after a restore.
- **No file-system state:** Application is stateless; no local file backups needed.
- Never commit backups: they contain personal data and password hashes.
