# ADR-001 — Telemetry, privacy, and release-policy decisions

- **Status:** Proposed — pending owner ratification. This document records the decision that must be confirmed before release gating. It does **not** silently make unresolved proposals release requirements (see roadmap §8 and PR-R5.7 acceptance criteria).
- **Owner:** Repository/product owner (to be confirmed by a named individual before release).
- **Decision deadline:** before the next release gating milestone. A concrete date must be set by the owner; until then this ADR is a proposal, not a ratified contract.
- **Decisions covered:** telemetry/privacy policy (network totals), browser-support matrix, performance budgets, and mobile offline UX contract.
- **Date:** 2026-08-03
- **Reference:** `docs/architecture-security-ux-remediation-roadmap.md` (PR-R5.7, §8, §9), `docs/threat-model.md`, `docs/browser-support-matrix.md`, `docs/performance-budgets.md`.

## Context

The application ships a user-facing network-statistics surface (`WindowNetworkMonitorService` → `POST /api/user/network-totals`) that accumulates **per-user** byte/request totals in MongoDB (`networkTotals.downBytes/upBytes/requestCount/lastUpdatedAt` on the User document). These totals are **user-linked telemetry**, not anonymous: they are keyed to an authenticated account and can be deleted with the account. The roadmap PR-R5.7 explicitly requires a decision on whether this is opt-in or essential, what is collected, how long it is retained, and how users can disable/delete it.

The same PR requires that the browser-support matrix, performance budgets, and mobile offline UX contract be ratified before they become release gates.

## Decision (proposed, pending ratification)

### 1. Telemetry/privacy policy for network totals

1. **Classification:** network totals are **optional, user-linked telemetry**. They are not essential to the core product (trip/gear planning works without them).
2. **Default posture:** the feature ships **opt-out** (on by default but clearly disclosed and easily disabled) rather than silent collection. Rationale: byte accounting provides genuine user value (data-usage visibility, WiFi-gating), but the stored totals are personal data and must not be collected invisibly.
3. **What is collected:** aggregate counts only — `downBytes`, `upBytes`, `requestCount`, and `lastUpdatedAt`. **No** URLs, hostnames, request bodies, location, or per-request metadata are collected. The client monitor tracks byte sizes only.
4. **Retention:** totals persist as long as the account exists and are deleted with the account via the account-deletion manifest (`server/account-deletion.js`). No separate retention window is introduced.
5. **Disable/delete path:** a settings toggle must be able to stop flushing to the server and clear locally stored totals; account deletion removes the server record. A "network-totals" reset action should be available to the user.
6. **Rate limiting:** the existing `networkTotals` limiter (120/min/user) stays.
7. **Privacy notice:** the user-facing privacy notice and the network-stats UI must state that totals are per-account, what they contain, and how to disable/delete them.

### 2. Browser-support matrix

- Adopt the matrix in `docs/browser-support-matrix.md` (Chrome/Edge/Firefox 90+, Safari/iOS 15+, Android Chrome 90+; tested viewports 320/375/768/1024/1440px; IE unsupported with webview fallback message).
- Ratification makes this the release gate for the next milestone; deviations require the documented exception process (owner + reason + expiry).

### 3. Performance budgets

- Adopt the starting budgets in `docs/performance-budgets.md` (HTML ≤250KB, JS ≤500KB, CSS ≤200KB, fonts ≤100KB; LCP ≤2.5s, FCP ≤1.8s, TTI ≤3.5s, CLS ≤0.1; RPC p95 ≤500ms) as **measured baselines before enforcement**, per the document's measure → warn → enforce sequence. Budgets do not become blocking until a baseline exists.

### 4. Mobile offline UX contract

- Adopt the offline/resilience contract specified in PR-R1.10 (loading / offline / error / timeout / retry states on every network-backed surface; idempotent write queue with explicit user-visible sync state; no silent queuing of sensitive writes; service-worker shell caching) as the required behavior for network-backed panels. Implementation remains tracked under PR-R1.10; this ADR ratifies the contract, not the implementation.

## Consequences

- The network-stats feature gets an explicit settings toggle, privacy-notice copy, and a per-user reset/delete path before release.
- Browser matrix and performance budgets become release gates only after the owner sets a deadline and baselines exist.
- New feature checklists (§6 of the roadmap) reference this ADR for telemetry classification.
- This ADR must be updated (or a follow-up ADR created) if the owner changes any proposed default (e.g., making telemetry opt-in instead of opt-out).

## Non-goals

- This ADR does not approve third-party analytics, error tracking vendors, or any expansion of collected fields.
- It does not implement the settings UI or privacy-notice copy; that is a follow-up task tracked in PR-R5.7.
