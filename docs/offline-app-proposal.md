# Offline App Mode & Sync — Design Proposal

**Status:** 🟢 Implemented (2026-08-29) — all preconditions (§0.1–§0.5) + implementation steps 1–6 landed, plus the dev offline simulator and the removal of the last leftover blocking modal. Step 5 (stale-data hints) renders "last synced X ago" on the Forecast widget; step 6 (per-user scoped cache) enables offline reads of favourites/gear/mission under an identity hash; the outbox gained a `mission.save` kind + a metered-connection guard; §9 open questions 1/3/4/6 resolved. **Remaining:** step 6's optional trip-list read (trips render from the local draft today) and open questions 2/5 (read-scope product call, Background Sync). Grounded in source review (2026-08).  \
**Scope:** Read-only offline mode + offline trip creation with upload-later (outbox) for the whole app.  \
**Depends on:** `docs/offline-map-caching-proposal.md` (tile caching §0.3 fix + §13 sibling scope — this document is the full version of that sibling).  \
**Test it:** the dev-only topbar weather mock selector gained a **📵 Offline** scenario that rejects every fetch and forces `ConnectionMonitor` offline — the whole offline UX (banner, red dot, cached-data fallback, outbox save → replay) is testable without touching the device's network.

---

## 0. Preconditions (must be fixed before implementation)

The following are blockers verified against source. Each must be resolved before the corresponding slice ships.

### 0.1 SW opaque-tile fix (shared dependency) — ✅ DONE

`src/sw.js` `cacheFirst` now stores opaque responses (`res.ok || res.type === 'opaque'`) — cross-origin tiles are cacheable, and browsing-online populates the tile cache. Landed with the offline-map implementation (commit `090204c4`). See `docs/offline-map-caching-proposal.md` §0.3.

### 0.2 cachedRpc must serve cache on network failure — ✅ DONE

`js/cached-rpc.mjs` now falls back on RPC failure: if `AppCache.peek(method, params)` finds an entry (fresh **or** expired), the promise resolves with the last-known value instead of rejecting. New `AppCache.peek()` reads a raw `{ data, ts, ttl }` entry without purging (the real `get()` only purges in-memory, so the raw entry survives for offline reads). Surfaces are marked stale via `STALE` cache telemetry + a `PluginEventBus` `('cached-rpc', 'stale-data')` event carrying `{ method, ts, ttl }` for the "last synced X ago" hint — **rendered by the Forecast widget (step 5)**. **Privacy fail-closed:** never applies to `neverCache`/private methods (R1.7) — a leaked private entry can never be served offline unless a per-user scope is active (§4.2).

### 0.3 Offline identity snapshot — ✅ DONE

`globalUpdateUserInfo` (`src/controllers/ModalsController.html`) now persists a scoped identity snapshot (`td_identity_snapshot`: `id`/`email`/`displayName`/`tier`/`savedAt` — metadata only, never tokens/keys) on every successful `/api/auth/check`, and its failure path hydrates `window.__userIdentity` from the snapshot marked `offline: true` (only when no live identity is set — never clobbers a real check). The snapshot lives under the `tripdialed.storage.v1.*` namespace, so the existing `TripDialedStorage.resetOwned()` sign-out path (session-invalidated + logout) wipes it automatically — no extra clearing code. Onboarding needs no change: the loader's `await globalUpdateUserInfo()` resolves (the catch hydrates instead of blanking), so boot proceeds into offline mode instead of a stuck/empty state.

### 0.4 Offline gate must become a mode, not a wall — ✅ DONE

`src/shell/chrome/OfflineGate.mjs` no longer opens the blocking modal — it injects a dismissible, non-blocking **offline-mode banner** pinned above the footer strip (next to the existing status dot; styles live in `src/shell/chrome/Footer.html` alongside the footer chrome). Retry (`/api/health/live` probe), auto-hide on reconnect, no-nag-while-staying-offline, and the stale-probe guard all carry over; the dismiss (×) latch resets on each new online period. The app now boots into read-only offline mode with the banner instead of a wall. `shell.offline.message`/`dismiss` keys retired in favor of `bannerMsg`/`dismissAria` (EN + ES).

### 0.5 Outbox queue store — ✅ DONE

`js/offline-outbox.mjs` (exposed as `window.OfflineOutbox`, recorded in the window-namespace baseline) is the durable write queue. Storage: IndexedDB (`tripdialed.outbox`) with automatic fallback to the versioned localStorage store when IDB is unavailable; both are wiped by `OfflineOutbox.clear()` on sign-out (wired into `_runSilentLogout` next to `resetOwned()`/`AppCache.clear()`).

---

## 1. Current state (verified)

| Layer | Today |
|---|---|
| **Shell** | SW: shell `network-first`, static `stale-while-revalidate`, tiles `cache-first` (broken for cross-origin, §0.1), `/api/*` `network-only`. A returning visitor **can** load the UI offline. |
| **Identity** | `window.__userIdentity` from `/api/auth/check`; silent sign-out on unauthenticated check; onboarding "Checking identity" stage. Offline: no identity. |
| **Offline UX** | Footer status dot (`#footer-status-dot`, LED + label + popover, live `ConnectionMonitor`: online/degraded/offline) + the blocking OfflineGate modal. |
| **Reads** | `cachedRpc` (`js/cached-rpc.mjs`) caches **public** data in localStorage (`__app_cache`, TTL, LRU 200 entries): weather 6h, astro 12h, geocode 6h, IP location 6h, lunar 12h, gear library 1h. **User-private** RPCs are `ttl: 0, private: true` — never cached (R1.7). Cache-as-fallback-on-error missing (§0.2). |
| **Writes** | Server RPC only. Designer draft is local (`td_shell_designer_draft`); trip save/update/delete are `/api/rpc` (trip-state handler) — no queue, no replay. |
| **Storage** | Versioned `tripdialed.storage.v1.*` (TripDialedStorage) + `resetOwned()`; onboarding per-email seen keys. |

The dashboard already has an offline-tier concept (PR-R1.10 reads ConnectionMonitor) to build on.

---

## 2. What "offline app" means here

**Not** a full offline replica (no offline routing, no complete DB mirror, no multi-device sync). We are building:

1. **Offline mode** — the app boots and renders *something useful* offline: shell, public cached data (weather/astro/geocode), and clearly-marked local drafts.
2. **Offline trip creation with upload-later** — design and finish a trip offline, queue the save, upload when connectivity returns.
3. **Honest indicators** — footer dot exists; add per-surface offline/pending states, all derived from real state (never metadata-only).

---

## 3. Proposed UX

### 3.1 Offline mode (replaces the gate) — ✅ DONE

When `ConnectionMonitor` reports offline at boot:

- App boots normally (shell + static are cached).
- A dismissible **"Read-only offline mode"** banner sits above the footer strip next to the status dot — ✅ (`OfflineGate.mjs` injects it; styles in `Footer.html`).
- Public surfaces render from cache (weather, astro, geocode) — ✅ (§0.2 fallback). The **"last synced X ago" stale hint** renders on the Forecast widget's meta line when the TTL has passed (step 5 — ⚠️ + "last synced 2h ago", EN/ES) — ✅.
- User-private surfaces: favourites/gear/mission read from the **per-user scoped cache** offline (§4.2, step 6); trips render from the local draft (`td_shell_designer_draft`).
- Reconnect (footer dot flips online) → banner dismisses, outbox replays (§4.3), identity re-verifies — ✅ (all three).

### 3.2 Offline trip creation — ✅ DONE (v1)

- The trip designer already works from a local draft (`td_shell_designer_draft`). Offline: the **Save** action queues the trip — ✅ (create handler enqueues `trip.save` + distinct "saved on this device — will upload when you reconnect" toast).
- The trip card/row shows a **⏳ Pending upload** pill; after replay it flips to ✓ (pill hides on `flushed`) — ✅. The **⚠ Failed — retry** state: the item stays pending and retries on the next online transition (no visible failed pill yet — the queue truth is the retry signal).
- The route/map surfaces use the map-cache badges (`docs/offline-map-caching-proposal.md` §3.1/§10.1) so the user knows which areas are viewable offline — ✅ (from the map implementation).

### 3.3 Indicator inventory

| Indicator | State | Status |
|---|---|---|
| Footer dot (exists) | online / degraded / offline | ✅ (pre-existing; dev sim drives it too) |
| Offline-mode banner (new) | shown / hidden | ✅ `OfflineGate.mjs` |
| Trip pending upload (new) | ⏳ pending · ✓ uploaded · ⚠ failed | ✅ pending + uploaded-hide via outbox + `flushed` event; ⚠ failed = pending retry (no visible failed pill) |
| Route offline availability (map proposal) | 💾 / ⚠️ / 🕐 / ⏳ | ✅ map implementation |
| Stale public data (new) | "last synced X ago" | ✅ Forecast widget renders ⚠️ "last synced X ago" on the meta line (step 5) |

---

## 4. Technical approach

### 4.1 Offline identity (read path)

- Persist a scoped snapshot `{ id, email, displayName, tier, savedAt }` (no tokens/keys) on every successful `/api/auth/check` (the existing `globalUpdateUserInfo` path).
- Offline boot: if `/api/auth/check` fails and a snapshot exists → hydrate `__userIdentity` with `offline: true`; the app renders offline mode instead of a blank/error state.
- Reconnect: normal check runs; on `authenticated: false` the existing silent sign-out wipes identity + local user-owned data (§4.2). Add snapshot clearing there.
- **Security rule:** the snapshot is identity *metadata* only — never session tokens, never API keys, never full documents.

### 4.2 Per-user scoped cache (user data offline reads) — ✅ DONE (favourites/gear/mission)

- `AppCache` gains a per-user scope: keys embed a **stable hash of the email** (`scopeToUser(email)`) — never the raw email, never a security boundary (on-device data), just a leak-free user switch. `clear()`/`clearScope()` reset to fail-closed on sign-out.
- `METHOD_POLICIES` marks the private reads `scope: 'user'`: `getFavoritePlaces`, `getLastMissionState`, `hasUserGearData`, `getGearData`. With the scope active they cache under the per-user key with the same TTL/LRU bounds; without it (logged out / pre-identity) they stay **never cached** (R1.7 fail-closed).
- `globalUpdateUserInfo` calls `scopeToUser(email)` when identity resolves; the existing `_runSilentLogout` `AppCache.clear()` wipes scoped entries + resets the scope.
- **Remaining (optional):** the trip list read — active trips render from the local draft today, so no trip RPC is scoped yet. Add `getTripDraft`-family reads when a trip-list surface needs offline reads (product call, open question 2).
- This slice is **done for favourites/gear/mission**; offline mode + outbox work without it (unscoped private data simply unavailable offline).

### 4.3 Outbox (write path)

- New module `js/offline-outbox.mjs` (classic include pipeline, mirrors cached-rpc style) with a tiny API:

```js
window.OfflineOutbox.enqueue(kind, payload, { idempotencyKey })
window.OfflineOutbox.pending()                    // [{ kind, id, createdAt, attempts }]
window.OfflineOutbox.markDone(id, serverResult)
window.OfflineOutbox.markFailed(id, error)
window.OfflineOutbox.flush()                      // replay all pending
window.OfflineOutbox.isMetered()                  // metered-link guard (open Q4)
```

- **Storage:** IndexedDB (`tripdialed.outbox.v1`) for durability; fall back to the versioned localStorage store in environments without IDB.
- **Mutation kinds:** `trip.save` (designer create) + `mission.save` (deploy lock/unlock — `saveMissionState`). Both replay through the allowlisted registry — no new endpoints.
- **Replay trigger:** `ConnectionMonitor.onChange` → online; also on boot if pending items exist. Sequential replay through `window.API.rpc` (allowlisted registry — no new endpoints).
- **Idempotency:** each enqueued mutation carries a client-generated `idempotencyKey`; the server handler upserts on that key so a replay after a half-completed upload cannot duplicate. `mission.save::state` collapses repeated offline toggles to the newest state (LWW — the server stores one mission state per user).
- **Metered guard (open Q4):** `isMetered()` checks `navigator.connection.saveData`/`effectiveType`; a flush that replays on a capped link emits `('offline-outbox', 'metered-flush', { replayed })` so surfaces can warn — replay never blocks (stranding user work is worse).
- **Conflicts:** v1 last-writer-wins with a visible "which copy wins?" prompt when the server copy is newer than the queued one; no CRDT/realtime.
- **Cancellation/cleanup:** route deleted while pending → outbox drops the queued item on `trip.delete` replay ordering; deleting a trip locally also removes its queued saves.

### 4.4 Read path (offline rendering)

- Public reads go through `cachedRpc` (already cached). Add §0.2's cache-fallback-on-error so offline resolves from cache instead of rejecting.
- Surfaces must declare a loading/empty/stale trio; the offline banner + stale hint cover the "is this fresh?" question.

### 4.5 Service worker

- No new SW strategy. `/api/*` stays network-only. The outbox replay is normal authenticated traffic. The only SW change is §0.1 (opaque tiles) from the map proposal.

---

## 5. Files to change

| File | Change | Status |
|------|--------|--------|
| `js/cached-rpc.mjs` | Cache-fallback on network failure (§0.2) + `stale-data` event + `scope: 'user'` policies (§4.2) | ✅ |
| `js/app-cache.mjs` | `peek()` (raw entry incl. expired) + per-user scope (`scopeToUser`/`clearScope`/`isUserScoped`) | ✅ |
| `js/offline-outbox.mjs` (new) | Outbox queue + replay (§4.3), IDB + localStorage fallback, `mission.save` kind, metered guard | ✅ |
| `src/services/ConnectionMonitor.mjs` | `setForcedStatus()` dev override (offline sim); online transitions drive outbox flush + banner | ✅ |
| `src/shell/chrome/OfflineGate.mjs` | Gate modal → dismissible offline-mode banner (§0.4, §3.1) | ✅ |
| `src/shell/chrome/Footer.html` | Banner styles next to the footer chrome | ✅ |
| `src/views/index-shell.html` | Include outbox + offline-cache; removed the leftover blocking boot modal | ✅ |
| `src/onboarding/Onboarding_Handler.html` | No change needed — auth-check failure now hydrates offline identity (see §0.3) | ✅ (n/a) |
| `src/controllers/ModalsController.html` | Identity snapshot (§4.1) + `OfflineOutbox.clear()` on sign-out | ✅ |
| `src/views/TripDesignerView.html` / `js/views/trip-designer/wiring.mjs` | Save → enqueue offline + distinct toast (§3.2) | ✅ |
| `src/views/ActiveTripView.mjs` | ⏳ Pending upload pill beside the trip name (§3.2) + `mission.save` enqueue in the deploy lock/unlock (`_atPersistMissionState`) | ✅ |
| `src/views/widgets/ForecastWidget.mjs` | Stale-data hint — ⚠️ "last synced X ago" on the meta line (step 5) | ✅ |
| `src/panels/SavedRoutesPanel.mjs` | Route offline badges (map proposal) | ✅ (map implementation) |
| `src/styles/**` | Banner + pill styles (design tokens) | ✅ (`Footer.html` + `ActiveTripView.html`) |
| `js/i18n-dict.mjs` | EN + ES for all new copy (offline banner, outbox, pills) | ✅ |
| `src/sw.js` | Opaque tile responses (§0.1) | ✅ (map implementation) |
| `scripts/window-namespace-repo-baseline.json` | `OfflineOutbox` bridge recorded | ✅ |
| `docs/` | This proposal (status kept current) + ADR when contracts stabilize | ✅ (doc) |

---

## 6. Edge cases & constraints

| Edge case | Handling | Status |
|---|---|---|
| Boot offline, no identity snapshot (first ever visit) | Offline mode boots (shell + public cache); no drafts | ✅ |
| Session expired while offline | **Decision made: wipe.** Reconnect-time silent sign-out runs `_runSilentLogout` which calls `OfflineOutbox.clear()` — queued data never survives session invalidation (safety over friendliness, §9.1) | ✅ |
| Tab closed mid-replay | Outbox is durable; replay resumes from the last un-marked item; upsert idempotency prevents duplicates | ✅ |
| Quota full (IDB/localStorage) | ⏳ `enqueue` degrades silently today (best-effort catch) — a clear "not enough storage" toast is a follow-up (§9.6) | ⏳ (deferred) |
| Two devices edit the same trip | LWW + visible conflict prompt on upload | ⏳ (documented v1 limitation) |
| Route deleted offline, then replayed | Queue ordering by createdAt; supersede rules need outbox kinds beyond `trip.save` | ⏳ (v1 = trip.save + mission.save) |
| Weather TTL expired + offline | Surface shows last-known value (cachedRpc fallback) — the "last synced X ago" hint is step 5 | ⏳ |
| Shared browser, two accounts | Snapshot + sign-out wipe; per-user scoped cache (§4.2) remains optional/off | ⏳ (optional) |
| Offline + no cached tiles | Map shows the degraded fallback — never blank | ✅ (map implementation) |

---

## 7. Non-goals (explicit)

- No full offline data replica / no offline routing or turn-by-turn (platform decision, per the trail-features audit).
- No multi-device realtime sync or CRDTs (v1 = single-device outbox, last-writer-wins).
- No offline reads of user-private data **until** the per-user scoped cache + privacy review land (§4.2, default off).
- No SW security-posture change: `/api/*` stays network-only; replay goes through the normal authenticated RPC allowlist.
- No native dialogs, no new ad hoc `window.*` globals beyond the documented outbox bridge (recorded in the window-namespace baseline).
- No background-sync API dependency for v1 (replay is connection-driven); `Background Sync` can be layered later.

---

## 8. Implementation order

1. **Shared dependency:** SW opaque-tile fix (map proposal §0.3) — ✅ (`090204c4`).
2. **cachedRpc fallback-on-error** (§0.2) + `peek()` + `stale-data` event + tests — ✅ (`781b5c32`).
3. **Offline mode:** identity snapshot (§0.3/§4.1) + gate → banner (§0.4/§3.1) — ✅ (`43683c63`). Onboarding needed no change (see §0.3).
4. **Outbox v1:** `offline-outbox.mjs`, `trip.save` enqueue + replay + idempotency; TripDesigner "Save locally" + pending pill — ✅ (`63813cb6`). Designer create handler: online → fire-and-forget `saveTripDraft`; offline → `OfflineOutbox.enqueue('trip.save', ['active', draft], { idempotencyKey: 'trip.save::active' })` + a distinct "saved on this device — will upload when you reconnect" toast. Replay flushes on every online transition + once after boot; the server's upsert by `{ userId, draftKey }` makes replay naturally idempotent. ActiveTripView shows a ⏳ **Pending upload** pill (truth = the queue), hiding on `('offline-outbox', 'flushed')`. Removed the leftover blocking boot modal — the wall is fully gone.
5. **Indicators:** pending pill ✅ (in 4); **stale-data hints ✅** — Forecast widget subscribes to `('cached-rpc', 'stale-data')` and shows ⚠️ "last synced X ago" (EN/ES `widget.forecast.stale`).
6. **Optional:** per-user scoped cache (§4.2) — **✅ favourites/gear/mission** (`getFavoritePlaces`, `getLastMissionState`, `hasUserGearData`, `getGearData` scoped under an email hash; `scopeToUser` on identity, `clear()` on sign-out). Trip-list reads remain on the local draft (optional follow-up).
7. **Outbox extensions:** `mission.save` kind (`saveMissionState` replay, LWW by key, wired into the deploy lock/unlock) + metered guard (`isMetered()` + `metered-flush` event).
8. **Tests:** ✅ outbox 38 (dedupe, sequential replay, failure retry, clear, mission.save LWW, metered) · cachedRpc 62 (fallback, privacy fail-closed, scoped policies) · app-cache 80 (peek, scopeToUser/clearScope) · ForecastWidget 133 (stale hint) · shell 901 · OfflineGate 10 · ConnectionMonitor 23 · ActiveTripView + designer suites — all green; panel-content at its 11-test pre-existing baseline.

---

## 9. Open questions

1. **Session expired while offline** — **RESOLVED (2026-08-29): wipe.** `_runSilentLogout` calls `OfflineOutbox.clear()`, so a reconnect-time sign-out drops queued items with the rest of the user data. Safety over friendliness; revisit with an explicit "keep my drafts" UI if it ever feels lossy.
2. **Offline read scope** — still open (product call). Favourites/gear/mission read offline via the scoped cache (§4.2). Trips render from the local draft; a trip-LIST offline read needs a scoped trip RPC + the privacy call. Default stays fail-closed.
3. **Which writes go in the outbox** — **RESOLVED (2026-08-29): `trip.save` + `mission.save`.** Trip edits/deletes and route saves remain one queue kind + one replay handler each when needed; the supersede rules in §6 depend on them.
4. **Metered/battery** — **RESOLVED (2026-08-29): warning, not a block.** `OfflineOutbox.isMetered()` reads `navigator.connection.saveData`/`effectiveType`; a flush that replays on a capped link emits `('offline-outbox', 'metered-flush')` so surfaces can warn. Replay never blocks (stranding user work is worse). Battery-aware scheduling stays deferred.
5. **Background Sync** — open. Replay is connection-driven (flush on `online` + boot); SW `Background Sync` could layer on top for tab-closed scenarios.
6. **Quota-full enqueue UX** — **partially resolved.** `isMetered` + the flush events give surfaces a signal; a dedicated "not enough storage" toast on enqueue failure is a small follow-up (enqueue still degrades silently today).
