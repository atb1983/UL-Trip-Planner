# Incident Response Runbook

## Severity Levels
| Level | Description | Response Time |
|---|---|---|
| P0 | Data breach, service down, credential exposure | Immediate |
| P1 | Auth bypass, CSRF failure, rate-limit bypass | < 1 hour |
| P2 | XSS, injection, information disclosure | < 24 hours |
| P3 | Configuration issue, warning-level finding | Next sprint |

## Incident Response Steps

### 1. Detect
- Monitor `X-Request-Id` in server logs for error patterns
- Review structured security events from `server/request-context.js`
- Check rate-limit rejection counts (429 responses with `Retry-After`)
- Monitor CSRF rejection counts (403 with `CSRF_ORIGIN_MISMATCH` / `CSRF_TOKEN_INVALID`)

### 2. Contain
- **Data breach:** Rotate `SESSION_SECRET`, invalidate all sessions, review access logs
- **Credential exposure:** Rotate the exposed credential, check Git history, enable push protection
- **Service down:** Check MongoDB connectivity (`/api/health`), check proxy configuration
- **Auth bypass:** Disable the affected auth path, deploy fix

### 3. Investigate
- Trace the `X-Request-Id` through logs
- Check `server/request-context.js` structured security log lines
- Review rate-limit and CSRF rejection patterns for attack signatures
- Check MongoDB access logs for unauthorized queries

### 4. Remediate
- Deploy fix (with tests)
- Rotate any compromised credentials
- Run `npm test` and `npm run check:gates`
- Verify `/api/health` returns `{ ok: true, db: true }`

### 5. Recover
- Monitor error rates for 15 minutes post-deploy
- Verify all security headers are present
- Run `npm run audit:secrets` to confirm no secrets in tree

## Known Security Boundaries

- **CSRF protection:** All state-changing `/api` routes require same-origin `Origin`/`Referer` + session token
- **Rate limiting:** Auth endpoints, RPC, feedback, and network telemetry are rate-limited
- **API key encryption:** User provider keys encrypted at rest with AES-256-GCM
- **DTO redaction:** Passwords, reset tokens, and raw API keys never appear in responses
- **Session cookies:** `HttpOnly`, `Secure` (production), `SameSite=Lax`
- **HTML output:** User-controlled values are escaped before HTML interpolation

## Logging Standards and Console Hygiene

### What is logged where

| Surface | Tool/Mechanism | Current owner | Status |
|---|---|---|---|
| Server security events | `server/request-context.js` → `logSecurityEvent()` | PR-R0.3 | ✅ Structured JSON to `console.warn` |
| Server boot/DB lifecycle | `src/utils/BootLog.mjs` (also mirrored in `src/views/index-shell.html`) | Phase 129 | ✅ Icon-prefixed `console.log/warn/error` |
| Client runtime errors | Scattered `console.warn/error` in panels, repositories, presenters | — | ⚠️ Unstructured, no redaction standard |
| Server operational logs | Scattered `console.log/warn/error` in `server.js`, repositories, presenters | — | ⚠️ Verbose, includes sensitive fields |

### Console level policy

| Level | When to use | Where |
|---|---|---|
| `console.error` | Real failures: RPC rejection, DB write failure, auth failure, security event, uncaught exception | Server + client |
| `console.warn` | Recoverable issues: retry fallback, deprecated API, missing optional dependency, rate-limit hit, CSRF rejection | Server + client |
| `console.info` | Significant state changes: connection online/offline, mode switch, panel mount/unmount | Server + client |
| `console.debug` | Development-only verbose tracing: request/response payloads, cache hit/miss, internal state dumps | Client only, stripped in production |
| `console.log` | Boot milestones and explicit user-facing system messages (via `BootLog.mjs` or equivalent) | Server + client |

**Rule:** never use `console.log` for error paths in production code; use `console.error` so DevTools filter rules and CI log scrapers can separate signal from noise.

### Sensitive data redaction rules

The following must **never** appear in any log line, structured or unstructured:

- Passwords, reset tokens, verification tokens, session IDs, API keys, encryption keys
- Full request or response bodies
- Raw `X-Request-Id` is safe; raw `Cookie`/`Authorization` headers are not
- User emails, names, and locations when logged alongside request metadata
- Full URLs that contain query-string credentials (log only `protocol + host + path`)
- MongoDB `_id` values are safe to log for correlation; do not log full user documents

**Resolved in the current logging slice:**
- `server/overpass-discovery.mjs` no longer logs coordinates, query strings, endpoint URLs, or response payloads; provider failures emit a redacted operational event.
- `src/repositories/TripLogsRepository.mjs` no longer logs user identifiers, activity, history flags, or database error text.
- `server/server.js` reverse-geocode and location-validation paths no longer log raw names, coordinates, provider responses, or input keys.
- `src/panels/FavouritesPanel.mjs` validation no longer logs names, coordinates, RPC payloads, or DOM state.
- `src/presenters/SituationReportPresenter.mjs` no longer logs mission labels, timestamps, or weather-table data.

**Remaining migration work:**
- Other legacy `console.*` calls remain and are tracked by `npm run audit:console` (currently 210 blocking findings after this slice).

### Client-side logging helper

`src/utils/Logger.mjs` is the client logging seam. It exposes `logger.debug/info/warn/error`, `redact`, and `redactObject`; the browser compatibility surface is `window._Logger`. Use the helper instead of adding new bare `console.*` calls.

Rules:
- Always include a stable module/context prefix in the message.
- Never pass raw Error objects to a console sink without redacting the message if it may contain user input.
- Production suppresses debug/info output; warnings and errors remain available for operational visibility.
- The legacy include pipeline is still being migrated, so `npm run audit:console` currently reports existing violations rather than blocking them.

### Server-side structured logging

`server/request-context.js`'s `logSecurityEvent()` is the canonical pattern. All security-adjacent events (rate-limit, CSRF, auth failure, account deletion, API-key change) must route through it. Operational errors (DB write failure, provider timeout) should use a similar structured shape:

`server/operational-log.js` is the operational logging seam. Callers provide an event/code and safe context; the module bounds depth/size and redacts sensitive keys, credentials, email addresses, and location strings before emitting one `[OPERATIONAL]` JSON line. Its sink is injectable for tests and alternate transports.

### Reducing noise

Excessive debug logging is a maintenance and performance burden. Targets for reduction:
- `server/overpass-discovery.mjs`: high-volume request logging removed; only a redacted provider-failure event remains
- `src/panels/FavouritesPanel.mjs` validate branch: high-volume diagnostic logging removed
- `src/presenters/SituationReportPresenter.mjs`: context and weather-table logging removed
- `src/components/logicTuner/logicTuner.html`: ~10 `console.log` lines per load → reduce to cache hit and final state only

All removed logs should be gated behind a `DEBUG` environment flag or a `BootLog` level check so they can be re-enabled during incident investigation without a code change.

### ESLint enforcement

Add a `no-restricted-syntax` rule to `eslint.config.mjs` that flags bare `console.*` calls in `src/`, `js/`, and `server/` outside the approved allowlist:

- Approved: `server/request-context.js` (`logSecurityEvent`), `server/operational-log.js` (`logOperationalEvent`), `src/utils/BootLog.mjs` (`bootLog`), `src/utils/Logger.mjs`, test files, and `scripts/` utilities
- Forbidden: bare `console.log`, `console.warn`, `console.error`, `console.info`, `console.debug` in all other production source files

Exception mechanism: `// eslint-disable-next-line no-restricted-syntax` with a one-line justification comment.

### Incident investigation with logs

1. Start with `X-Request-Id` from the error report or response header
2. Grep server logs for `"requestId":"<id>"` to find the full request chain
3. Check `[SECURITY]` JSON lines for auth/CSRF/rate-limit events
4. Check `[OPERATIONAL]` JSON lines for DB/provider failures
5. On the client, filter DevTools by `[MODULE]` prefix to isolate the affected surface
6. If logs are insufficient, re-run with `DEBUG=1` (or equivalent) to re-enable the reduced debug logs

### Tools

- **Server:** structured JSON lines to `stderr` (current `console.warn`/`console.error`); redirect `stderr` to your log transport (systemd, Docker, Papertrail, etc.)
- **Client:** DevTools filter by prefix (`[FavouritesPanel]`, `[API]`, `[SECURITY]`); no remote client logging in current codebase
- **CI:** `npm test` runs the focused logger tests; `npm run audit:console` reports bare `console.` calls outside the allowlist and is wired into `check:all` as a non-blocking migration report until the remaining legacy calls are removed.

## Emergency Contacts
Fill in with your team's actual contacts:
- **On-call engineer:** [TBD]
- **Database admin:** [TBD]
- **Security contact:** [TBD]

## Post-Incident Review
After every P0/P1 incident:
1. Document root cause and timeline
2. Add regression test for the vulnerability
3. Update this runbook if the response procedure changed
4. Review whether the blocking gates (`check:gates`) would have caught it
