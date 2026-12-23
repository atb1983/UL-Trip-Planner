# Secret Rotation Runbook

## Secrets That May Need Rotation
| Secret | Location | Rotation Impact |
|---|---|---|
| `SESSION_SECRET` | `.env` / deployment env | Invalidates all existing sessions |
| `API_KEY_ENCRYPTION_KEY` | `.env` / deployment env | Makes encrypted API keys undecryptable (fail-loud, safe) |
| `MONGO_URI` (credentials) | `.env` / deployment env | Requires database credential update |
| `GOOGLE_AUTH_CLIENT_ID` / `GOOGLE_AUTH_CLIENT_SECRET` | `.env` / deployment env | Google OAuth stops working until updated in Google Console |
| `BACKUP_ENCRYPTION_KEY` | GitHub Actions secret | Older encrypted backup artifacts need the old key to decrypt (keep it until they expire) |
| `RESEND_API_KEY` | `.env` / deployment env | Transactional email stops working |
| `OPENWEATHER_KEY` | User-stored (encrypted in DB) | Users must re-enter key in Preferences |
| `NASA_API_KEY` | User-stored (encrypted in DB) | Users must re-enter key in Preferences |
| `OPENTRIPMAP_KEY` | User-stored (encrypted in DB) | Users must re-enter key in Preferences |

## SESSION_SECRET Rotation
```bash
# 1. Generate new secret
openssl rand -hex 32

# 2. Update deployment environment
# 3. Restart the application
# 4. All users will be logged out (acceptable for security rotation)
```

## API_KEY_ENCRYPTION_KEY Rotation
**Warning: rotating this key makes existing encrypted API keys permanently undecryptable.** No production encrypted data exists as of the initial deployment, so rotation is safe. If encrypted keys exist in the future:
1. Run a migration script to decrypt with old key, re-encrypt with new key
2. Or: notify users their API keys were cleared and need re-entry

## Compromised Credential Response
1. **Rotate the compromised credential immediately** (follow provider-specific steps)
2. **Check Git history:** If the credential was ever committed, treat it as exposed
3. **Review access logs** for unauthorized use
4. **Rotate SESSION_SECRET** to invalidate all sessions
5. **Notify affected users** if their data may have been accessed
6. **Run `npm run audit:secrets`** to verify no secrets in the current tree
7. **Enable GitHub Secret Scanning** / Push Protection for the repository

## Provider Key Rotation (User-Stored)
Users store their own API keys (OpenWeather, NASA, IPGeolocation, Unsplash, OpenRoute) via Preferences → API Keys. These are encrypted at rest with `API_KEY_ENCRYPTION_KEY`. Rotation procedure:
1. User visits Preferences → API Keys
2. Clears existing key (confirmation modal)
3. Enters new key and saves
4. Server encrypts with `API_KEY_ENCRYPTION_KEY` before storing

## Regular Rotation Schedule
- `SESSION_SECRET`: Rotate every 90 days or after any security incident
- `API_KEY_ENCRYPTION_KEY`: Rotate only when encryption is compromised
- Database credentials: Follow MongoDB Atlas rotation policy
- OAuth credentials: Rotate when Google Console requires it
