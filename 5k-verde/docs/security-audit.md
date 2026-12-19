# 5K Verde — Security audit (admin and user data)

Date: 2026-12-19

## Admin access

- All `/api/5k-verde/admin/*` routes use `requireAdminFieldAuth` or `requireRaceDirectorFieldAuth`.
- Auth accepts a signed field token (HMAC, timing-safe compare) or a logged-in site user with the matching role.
- Field tokens now require a valid `exp`; tokens without expiry are rejected.
- Sensitive admin actions (backup, audit log prune, event delete, simulated user delete) require admin scope.
- Admin endpoints have rate limits (`adminLimit`).

## User data

- Passwords are stored as bcrypt hashes (`passwordHash`, `select: false`).
- Reset tokens are stored hashed with expiry and single use.
- `publicUser()` does not expose password hash, reset token hash, expiry, or session version.
- Public runner profile returns stats only, not email.
- Backup export deletes `passwordHash`, `resetPasswordTokenHash`, and `resetPasswordExpiresAt`.
- CSRF/origin protection is applied globally to `/api`.
- Logs redact sensitive keys (password, token, secret, pin, email, etc.).

## Findings

- No password hash or reset token leak found in routes.
- Admin access is role-scoped and rate-limited.
- Field token signing is not currently used by an implemented PIN endpoint; admin access relies on site sessions with roles. This is a functional gap, not an authorization bypass.

## Remaining checks

- Run integration tests with a real MongoDB instance.
- Review backup export PII handling before sharing backups externally.
