# Release-Blocker Checklist

**Purpose:** A practical, checkable version of roadmap §9 ("Definition of production readiness"). This is the operational gate list for the next release. **Do not call the application production-ready until every unchecked item is closed, waived, or has a named owner + tracked follow-up.**

Each item records: who owns it (S = source work, D = deployment/ops, P = product/privacy decision, B = browser/E2E evidence), current status as of the roadmap snapshot, and where the evidence lives.

Legend: `[x]` complete · `[~]` partial · `[ ]` open

## Security and configuration

- [~] **Secrets rotated, untracked, scanned** — no secret file is tracked and secret scanning is wired into CI (PR-R0.1); rotation is not applicable pre-production (no live credentials). Historical `.env` entries exist in Git history — remote history review + hosting-log exposure check remains an open owner action (repo-level, low urgency pre-production). Evidence: `git ls-files` clean, `scripts/audit-secrets.mjs`, `.github/workflows/security.yml`, PR-R0.1 closeout.
- [x] **Production configuration fails closed** — `server/env-contract.js` validates required secrets; boot fails loudly. Evidence: `server/env-contract.tests.js`.
- [~] **Session cookies and security headers verified in deployment** — source + unit tests complete; deployed proxy/HTTPS topology verification remains (D). Evidence: `server/security-baseline.js`, `security-baseline.tests.js`.
- [~] **CSRF/origin protection tested** — unit + integration tests ship (PR-R0.4); final acceptance remains with deployment verification (D).
- [x] **Auth and sensitive routes rate-limited** — limiter inventory in `server/bootstrap/middleware.mjs` + tests.
- [x] **API keys encrypted/masked at source boundary** — at-rest encryption + masked DTO landed (PR-R1.1); PR-A3 added server-owned `/api/providers/*` verify adapters for OpenWeather/NASA/IPGeolocation, stripped raw key maps from `GET /api/auth/api-keys`, removed the last `window.currentPluginsApiKeys` writers, and added the `audit-api-key-boundary` regression gate. Evidence: `server/api-key-crypto.js`, `api-keys-dto.js`, `server/api/providers.routes.mjs`, `scripts/audit-api-key-boundary.tests.js`.
- [ ] **User-controlled HTML escaped at every output boundary** — email/config/template escaping tested (PR-R1.4/R1.5); full audit remains (S).
- [x] **P0 audit gates block deployment** — `check:gates` includes `audit:secrets`, `audit:backup-artifacts`, `audit:static-surface`, `audit:gas-style`, `audit:roadmap-status`, `audit:window-namespace:gate` + `gate-repo`, `lint`, `validate-config`, `check:html-orphans`, `check:html-scripts`, `audit:parse5-fragile`, `check:mirror-pairs`, `check:public-freshness` (PR-R5.3 + PR-R3.5 verified; parse5-fragile is now in the fast gate). `check:public-freshness` fails when a served `public/` copy no longer matches the sources it was built from — a mirror by byte comparison, everything the build rewrites or composes against `scripts/public-freshness-manifest.json` (content hashes, not mtimes, so a fresh checkout or CI run cannot false-fail).

## Data boundaries and privacy

- [~] **User-private responses excluded from shared cache + logout invalidation** — method-policy privacy + logout clearing landed (PR-R1.7); browser-level user-switch verification remains (B).
- [~] **Server-side external calls bounded** — unified transport with timeout/size-cap/retry landed (PR-R1.6); client-side provider migration and circuit-breaking remain (S).
- [~] **RPC schemas bounded and tested** — done (PR-R1.3); independent method-level authorization coverage remains (S).
- [~] **Mongo reads bounded/projected + request user context explicit** — limits + AsyncLocalStorage landed (PR-R1.8); legacy compatibility mirror removal remains (S).
- [x] **Account deletion removes owned records or returns auditable pending state** — source manifest/tests complete (PR-R1.8); deployed verification remains (D).
- [x] **Readiness fails when required dependencies unavailable** — source route/tests complete (PR-R1.9); deployed probe verification remains (D).
- [x] **Telemetry/network statistics covered by product/privacy decisions and deletion policy** — ADR-001 **ratified 2026-08-05 with a no-telemetry decision** (PR-R5.7 done): the `networkTotals` schema field + rate limiter are removed and `WindowNetworkMonitorService` flush is local-only; no consent UI, retention, or deletion path is required because nothing is collected. Evidence: `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md`.
- [~] **Threat model and data-flow diagram reviewed** — `docs/threat-model.md` published with assets/actors/trust boundaries/mitigations; verified free of stale network-totals/telemetry rows after the R5.7 removal; ADR-001 ratified. A formal named-owner re-read remains a low-urgency pre-release item (P/D). Evidence: PR-R5.7 acceptance criteria.

## Reliability and resilience

- [ ] **Backups and restore procedures tested** — runbooks published (PR-R5.4); staging drill remains (D).
- [ ] **Deployment rollback tested** — production-deploy.md documents the rollback procedure; staging rollback drill remains (D).
- [x] **Database migration procedures — NOT APPLICABLE** — the project deliberately runs no versioned schema-migration framework ("migration-lite": indexes declared in `server/mongo-indexes.js` and created idempotently at boot; schema changes additive-only). Pre-production, there is no legacy data to transform, so no migration procedures exist to test. Future change classes are classified in `docs/runbooks/database-migrations.md` (reversible vs forward-only with rollback owners). Disposition: N/A — recorded, not deferred.
- [~] **Concurrent user-isolation tests pass** — ALS unit tests landed (PR-R1.8) and `server/rpc-concurrency.tests.js` ships two-user overlapping-RPC integration coverage (saves/reads/deletes with an interleaving fake DB, ALS-resolved identity); browser-level logout/login isolation coverage remains (B). Evidence: PR-R5.5.
- [ ] **Logout/login browser cache-isolation tests pass** — requires browser/E2E environment (B).
- [ ] **Weather, map, discovery offline/retry/recovery states tested** — contract specified in PR-R1.10; implementation not started (S).
- [ ] **Critical flows have loading, empty, error, and offline states** — panel contract standardized (PR-R3.3); offline states await PR-R1.10 (S).
- [ ] **No retry loop can run indefinitely or duplicate a non-idempotent write** — policy defined in PR-R1.10; implementation pending (S).

## UX, accessibility, and performance

- [ ] **Mobile navigation and inspector behavior usable** — 768px breakpoint applied (PR-R4.1); full mobile shell + focus restoration + 44px targets remain (S).
- [ ] **Supported browsers, breakpoints, accessibility checks, performance budgets documented and enforced or waived** — matrices published (PR-R5.6); ratification + baselines + CI enforcement remain (P/D).
- [~] **Error tracking and structured logs redacted** — logger seams + targeted redaction landed (PR-R5.8); `audit:console` reports 212 blocking violations + 10 warnings and is non-blocking (S).
- [ ] **Logging standardization lands** — `audit:console` passes, ESLint gate enforces allowlist, no sensitive fields in logs (S). Evidence: PR-R5.8 acceptance criteria.
- [x] **Remaining legacy exceptions have owners and sunset plans** — `docs/legacy-manifest.json` + inventories landed (PR-R3.5); repo-wide growth is now blocked in `check:gates` via `audit:gas-style`, `audit:backup-artifacts`, and `audit:window-namespace:gate`/`gate-repo` (PR-R3.2/R3.5 done).
- [x] **Backup artifacts removed or justified; generated mirrors have verified generators** — backup-artifact audit is clean (0 backup files in source tree) and wired into `check:gates` + `check:all`; `check:mirror-pairs` verifies generated mirrors (PR-R3.6 done), and `check:public-freshness` verifies that what is SERVED is what the sources produce (byte comparison for mirrors, the build record for composed artifacts — the one gap every other audit, which reads `src/`, cannot see).
- [x] **Legacy compatibility paths have one owner, caller inventory, and removal condition** — `docs/legacy-manifest.json` landed with owner/removal metadata (PR-R3.5 done); the `server/rpc/legacy.js` VM-context inventory was fully migrated to domain handlers and deleted (PR-A8 done).

## Test baseline

- [x] **`npm test` green in latest local validation** — exit 0 (PR-R5.1). CI and clean-checkout verification remain separate evidence.
- [ ] **CI records test artifacts / command separation** — CI workflow runs `npm test` (PR-R0.1); artifact upload + unit/integration/audit/E2E command separation deferred (S).

---

**How to use:** before tagging a release, run `npm test`, `npm run check:gates`, `npm run check:all`, and work this list top to bottom. Any `[ ]` item must be either completed, formally waived (owner + reason + expiry), or moved to a named tracked follow-up with a deadline — and that disposition must be recorded here so the next release can audit it.

**Sources of truth:** roadmap §9, PR statuses R0–R5, `docs/threat-model.md`, `docs/runbooks/*`, `docs/adr/ADR-001-*`.
