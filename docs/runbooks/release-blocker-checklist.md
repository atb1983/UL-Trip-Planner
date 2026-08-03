# Release-Blocker Checklist

**Purpose:** A practical, checkable version of roadmap §9 ("Definition of production readiness"). This is the operational gate list for the next release. **Do not call the application production-ready until every unchecked item is closed, waived, or has a named owner + tracked follow-up.**

Each item records: who owns it (S = source work, D = deployment/ops, P = product/privacy decision, B = browser/E2E evidence), current status as of the roadmap snapshot, and where the evidence lives.

Legend: `[x]` complete · `[~]` partial · `[ ]` open

## Security and configuration

- [ ] **Secrets rotated, untracked, scanned** — historical `.env` exposure requires credential rotation + history review (owner action). Evidence: PR-R0.1 tasks, `scripts/audit-secrets.mjs`, `.github/workflows/security.yml`.
- [x] **Production configuration fails closed** — `server/env-contract.js` validates required secrets; boot fails loudly. Evidence: `server/env-contract.tests.js`.
- [~] **Session cookies and security headers verified in deployment** — source + unit tests complete; deployed proxy/HTTPS topology verification remains (D). Evidence: `server/security-baseline.js`, `security-baseline.tests.js`.
- [~] **CSRF/origin protection tested** — unit + integration tests ship (PR-R0.4); final acceptance remains with deployment verification (D).
- [x] **Auth and sensitive routes rate-limited** — limiter inventory in `server/bootstrap/middleware.mjs` + tests.
- [~] **API keys encrypted/masked at source boundary** — at-rest encryption + masked DTO landed (PR-R1.1); client-side provider proxying and raw-key removal remain (S). Evidence: `server/api-key-crypto.js`, `api-keys-dto.js`.
- [ ] **User-controlled HTML escaped at every output boundary** — email/config/template escaping tested (PR-R1.4/R1.5); full audit remains (S).
- [ ] **P0 audit gates block deployment** — `check:gates` fast gate exists (PR-R5.3); parse5-fragile is blocking in `check:all` but not yet in the fast gate (S).

## Data boundaries and privacy

- [~] **User-private responses excluded from shared cache + logout invalidation** — method-policy privacy + logout clearing landed (PR-R1.7); browser-level user-switch verification remains (B).
- [~] **Server-side external calls bounded** — unified transport with timeout/size-cap/retry landed (PR-R1.6); client-side provider migration and circuit-breaking remain (S).
- [~] **RPC schemas bounded and tested** — done (PR-R1.3); independent method-level authorization coverage remains (S).
- [~] **Mongo reads bounded/projected + request user context explicit** — limits + AsyncLocalStorage landed (PR-R1.8); legacy compatibility mirror removal remains (S).
- [x] **Account deletion removes owned records or returns auditable pending state** — source manifest/tests complete (PR-R1.8); deployed verification remains (D).
- [x] **Readiness fails when required dependencies unavailable** — source route/tests complete (PR-R1.9); deployed probe verification remains (D).
- [ ] **Telemetry/network statistics covered by product/privacy decisions and deletion policy** — proposal recorded in `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md`; **pending owner ratification** (P). Evidence: PR-R5.7.
- [ ] **Threat model and data-flow diagram reviewed** — `docs/threat-model.md` published; review + ADR ratification remain (P/D).

## Reliability and resilience

- [ ] **Backups and restore procedures tested** — runbooks published (PR-R5.4); staging drill remains (D).
- [ ] **Deployment rollback and database migration procedures tested** — runbooks published; drill remains (D).
- [~] **Concurrent user-isolation tests pass** — ALS unit tests landed (PR-R1.8) and `server/rpc-concurrency.tests.js` ships two-user overlapping-RPC integration coverage (saves/reads/deletes with an interleaving fake DB, ALS-resolved identity); browser-level logout/login isolation coverage remains (B). Evidence: PR-R5.5.
- [ ] **Logout/login browser cache-isolation tests pass** — requires browser/E2E environment (B).
- [ ] **Weather, map, discovery offline/retry/recovery states tested** — contract specified in PR-R1.10; implementation not started (S).
- [ ] **Critical flows have loading, empty, error, and offline states** — panel contract standardized (PR-R3.3); offline states await PR-R1.10 (S).
- [ ] **No retry loop can run indefinitely or duplicate a non-idempotent write** — policy defined in PR-R1.10; implementation pending (S).

## UX, accessibility, and performance

- [ ] **Mobile navigation and inspector behavior usable** — 768px breakpoint applied (PR-R4.1); full mobile shell + focus restoration + 44px targets remain (S).
- [ ] **Supported browsers, breakpoints, accessibility checks, performance budgets documented and enforced or waived** — matrices published (PR-R5.6); ratification + baselines + CI enforcement remain (P/D).
- [ ] **Error tracking and structured logs redacted** — logger seams + targeted redaction landed (PR-R5.8); `audit:console` still reports 210 legacy findings and is non-blocking (S).
- [ ] **Logging standardization lands** — `audit:console` passes, ESLint gate enforces allowlist, no sensitive fields in logs (S). Evidence: PR-R5.8 acceptance criteria.
- [ ] **Remaining legacy exceptions have owners and sunset plans** — manifest + inventory landed (PR-R3.5/R3.6); broader undocumented-global gate remains (S).
- [ ] **Backup artifacts removed or justified; generated mirrors have verified generators** — 4 backups removed (PR-R3.6); hygiene audit active (S).
- [ ] **Legacy compatibility paths have one owner, caller inventory, and removal condition** — `docs/legacy-manifest.json` + `server/rpc/legacy.js` inventory landed; migration continues (S).

## Test baseline

- [x] **`npm test` green in latest local validation** — exit 0 (PR-R5.1). CI and clean-checkout verification remain separate evidence.
- [ ] **CI records test artifacts / command separation** — CI workflow runs `npm test` (PR-R0.1); artifact upload + unit/integration/audit/E2E command separation deferred (S).

---

**How to use:** before tagging a release, run `npm test`, `npm run check:gates`, `npm run check:all`, and work this list top to bottom. Any `[ ]` item must be either completed, formally waived (owner + reason + expiry), or moved to a named tracked follow-up with a deadline — and that disposition must be recorded here so the next release can audit it.

**Sources of truth:** roadmap §9, PR statuses R0–R5, `docs/threat-model.md`, `docs/runbooks/*`, `docs/adr/ADR-001-*`.
