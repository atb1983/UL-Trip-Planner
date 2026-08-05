# ADR-001 — Telemetry, privacy, and release-policy decisions

- **Status:** Ratified — decisions confirmed by the product owner on 2026-08-05. This document is the binding policy for the next release milestone.
- **Owner:** Product owner (ratification decision made 2026-08-05; the owner retains the authority to amend this ADR later).
- **Decision deadline:** ratified 2026-08-05; effective immediately.
- **Decisions covered:** telemetry/privacy policy (network totals), browser-support matrix, performance budgets, and mobile offline UX contract.
- **Date:** 2026-08-03 (original proposal) / 2026-08-05 (ratified)
- **Reference:** `docs/architecture-security-ux-remediation-roadmap.md` (PR-R5.7, §8, §9), `docs/threat-model.md`, `docs/browser-support-matrix.md`, `docs/performance-budgets.md`.

## Context

The application ships a user-facing network-statistics surface (`WindowNetworkMonitorService` → `POST /api/user/network-totals`) that accumulates **per-user** byte/request totals in MongoDB (`networkTotals.downBytes/upBytes/requestCount/lastUpdatedAt` on the User document). These totals are **user-linked telemetry**, not anonymous: they are keyed to an authenticated account and can be deleted with the account. The roadmap PR-R5.7 explicitly requires a decision on whether this is opt-in or essential, what is collected, how long it is retained, and how users can disable/delete it.

The same PR requires that the browser-support matrix, performance budgets, and mobile offline UX contract be ratified before they become release gates.

## Decision (ratified)

### 1. Telemetry/privacy policy for network totals

**The product ships with NO telemetry.** The owner decision (2026-08-05) is that the application collects **no network-telemetry data at all** — no server-side accumulation, no opt-in/opt-out toggle surface, no retention policy to maintain. The `POST /api/user/network-totals` accumulation surface is **discontinued as a shipped feature**; the per-user `networkTotals` accumulation must not be enabled in the release configuration, and the feature is dropped from the privacy surface entirely.

Consequences:

1. **No collection:** nothing is accumulated, stored, or transmitted to the server for analytics/statistics. The browser's local connection-status monitor (a user-facing, non-persisted indicator) is not telemetry and is unaffected.
2. **No consent UI:** the privacy notice states that the app collects no telemetry/analytics; no settings toggle is needed.
3. **No retention/deletion work:** the earlier retention proposal (account-lifetime + delete-on-request) is moot — there is nothing to retain or delete. The account-deletion manifest needs no `networkTotals` handling for release.
4. **Rate limiting:** no network-totals limiter is required for release (the `networkTotals` limiter was removed with the surface).
5. **Cleanup status (2026-08-05):** the server accumulation surface is removed — the `networkTotals` schema field and rate limiter are gone, and the client flush (`WindowNetworkMonitorService._doFlush`/`fetchAlltimeFromServer`) is local-only with no server transmission. The local-only network-status UI (snapshot/broadcast/WiFi gate) is unchanged.

### 2. Browser-support matrix

- Adopt the matrix in `docs/browser-support-matrix.md` (Chrome/Edge/Firefox 90+, Safari/iOS 15+, Android Chrome 90+; tested viewports 320/375/768/1024/1440px; IE unsupported with webview fallback message).
- Ratification makes this the release gate for the next milestone; deviations require the documented exception process (owner + reason + expiry).

### 3. Performance budgets

- Adopt the starting budgets in `docs/performance-budgets.md` (HTML ≤250KB, JS ≤500KB, CSS ≤200KB, fonts ≤100KB; LCP ≤2.5s, FCP ≤1.8s, TTI ≤3.5s, CLS ≤0.1; RPC p95 ≤500ms) as **measured baselines before enforcement**, per the document's measure → warn → enforce sequence. Budgets do not become blocking until a baseline exists.

### 4. Mobile offline UX contract

- Adopt the offline/resilience contract specified in PR-R1.10 (loading / offline / error / timeout / retry states on every network-backed surface; idempotent write queue with explicit user-visible sync state; no silent queuing of sensitive writes; service-worker shell caching) as the required behavior for network-backed panels. Implementation remains tracked under PR-R1.10; this ADR ratifies the contract, not the implementation.

## Consequences

- The application ships with **no telemetry**: the privacy notice states this, and no settings toggle, retention, or deletion path is required.
- The server-side network-totals accumulation surface is removed from the release path (follow-up cleanup task).
- Browser matrix and performance budgets become release gates only after measured baselines exist (per the measure → warn → enforce sequence).
- New feature checklists (§6 of the roadmap) reference this ADR: any future feature that would collect user data requires a new ADR before it ships.
- The offline UX contract (section 4) is ratified as the required behavior for network-backed panels; implementation remains tracked under PR-R1.10.

## Non-goals

- This ADR does not approve third-party analytics, error tracking vendors, or any expansion of collected fields — and the ratified posture (no telemetry) forbids them without a new ADR.
