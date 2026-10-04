# Threat Model

**Date:** 2026-08-03
**Scope:** Trip Dialed web application (Express/MongoDB backend, browser SPA frontend)

## Assets
| Asset | Sensitivity | Storage |
|---|---|---|
| User accounts (email, username, display name) | PII | MongoDB (users collection) |
| Password hashes (bcrypt) | Authentication | MongoDB (users collection, `select: false`) |
| Session tokens | Authentication | MongoDB (sessions collection) |
| Provider API keys (user-supplied) | Confidential | MongoDB (encrypted with AES-256-GCM) |
| Trip data, gear lists, locations | User-private | MongoDB (userId-scoped collections) |
| Session secret (`SESSION_SECRET`) | Critical | Environment variable |
| API key encryption key | Critical | Environment variable |

## Threat Actors
| Actor | Capability | Target |
|---|---|---|
| External attacker (unauthenticated) | Web requests only | Auth bypass, CSRF, injection |
| Malicious authenticated user | Own account + cross-user access | Cross-user data access, privilege escalation |
| Compromised dependency | Code execution in build/runtime | Secret exfiltration, data access |
| Insider (repository access) | Source code + deployment access | Credential exposure, backdoor injection |

## Trust Boundaries
```
Browser ───(HTTPS)─── Reverse Proxy ─── Express Server ─── MongoDB
  │                      │                    │
  │                 TLS termination         Session store
  │                 Rate limiting           API key encryption
  │                                        DTO projection
  │
  Client-side state (localStorage)
  No secrets stored — user preferences only
```

## Threats & Mitigations

### T1: Credential Exposure in Git History
- **Risk:** `.env` was previously tracked; credentials may be in history
- **Mitigation:** `.env` removed from tracking; `.gitignore` enforced; `audit:secrets` blocks new exposures; GitHub Secret Scanning recommended

### T2: Session Hijacking
- **Risk:** Session cookie theft via XSS or MITM
- **Mitigation:** `HttpOnly` (blocks JS access), `Secure` (HTTPS only in prod), `SameSite=Lax` (blocks cross-site), session bound to MongoDB store

### T3: CSRF Attacks
- **Risk:** Cross-site requests to authenticated mutation routes
- **Mitigation:** Synchronizer token (session-bound), `Origin`/`Referer` validation, `SameSite=Lax` cookie

### T4: Cross-User Data Access
- **Risk:** User A accessing User B's data via manipulated requests
- **Mitigation:** All MongoDB queries are filtered by `userId`; extracted RPC handlers enforce ownership; `AsyncLocalStorage` is authoritative for request identity. A legacy `globalThis.currentUser` mirror remains only for compatibility paths and is tracked for removal.

### T5: API Key Theft
- **Risk:** User-supplied provider keys exposed in browser or at rest
- **Mitigation:** Encrypted at rest (AES-256-GCM); masked in DTO responses; raw keys only returned through documented migration exception (`/api/auth/api-keys`)

### T6: Injection Attacks
- **Risk:** XSS via user input, NoSQL injection, email header injection
- **Mitigation:** HTML escaping at all output boundaries; Zod schema validation on RPC inputs; email recipient/subject validated; `innerHTML` use is guarded with escaping helpers

### T7: Rate Limiting Bypass / DoS
- **Risk:** Brute-force auth, resource exhaustion
- **Mitigation:** In-memory fixed-window rate limiters on all auth/RPC/feedback endpoints; bounded JSON body limits (1MB global, 5MB RPC); request timeouts on external calls

### T8: Supply Chain / Dependency Compromise
- **Risk:** Malicious npm package
- **Mitigation:** `npm audit` in CI; Dependabot weekly updates; dependency-review workflow blocks new high-severity issues

## Residual Risks (Tracked)
1. **Legacy user-context mirror:** `AsyncLocalStorage` is authoritative for extracted request paths, but some compatibility handlers still read the legacy `globalThis.currentUser` mirror. Complete removal requires finishing the legacy RPC migration and its concurrency tests.
2. **Cache policy coverage:** user-private RPC methods are fail-closed (`ttl: 0`) in `js/cached-rpc.mjs`; public/location-based responses still use a shared browser cache and must not be expanded to user data without a per-user namespace.
3. **CSP not yet deployed:** Inline scripts/styles from the GAS include pipeline prevent strict CSP; nonce/hash migration remains open.
4. **In-memory rate limiting:** Per-process buckets do not share across instances; a multi-instance deployment needs a shared limiter store.
