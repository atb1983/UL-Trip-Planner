# Offline App Mode & Sync — Design Proposal

**Status:** In implementation — §0.1–§0.5 + step 4 (outbox v1) landed (2026-08-29). Remaining: §5 indicators polish + the optional §4.2 per-user scoped cache. Grounded in source review (2026-08).  \
**Scope:** Read-only offline mode + offline trip creation with upload-later (outbox) for the whole app.  \
**Depends on:** `docs/offline-map-caching-proposal.md` (tile caching §0.3 fix + §13 sibling scope — this document is the full version of that sibling).

---

## 0. Preconditions (must be fixed before implementation)

The following are blockers verified against source. Each must be resolved before the corresponding slice ships.

### 0.1 SW opaque-tile fix (shared dependency) — ✅ DONE

`src/sw.js` `cacheFirst` now stores opaque responses (`res.ok || res.type === 'opaque'`) — cross-origin tiles are cacheable, and browsing-online populates the tile cache. Landed with the offline-map implementation (commit `090204c4`). See `docs/offline-map-caching-proposal.md` §0.3.

### 0.2 cachedRpc must serve cache on network failure — ✅ DONE

`js/cached-rpc.mjs` now falls back on RPC failure: if `AppCache.peek(method, params)` finds an entry (fresh **or** expired), the promise resolves with the last-known value instead of rejecting. New `AppCache.peek()` reads a raw `{ data, ts, ttl }` entry without purging (the real `get()` only purges in-memory, so the raw entry survives for offline reads). Surfaces are marked stale via `STALE` cache telemetry + a `PluginEventBus` `('cached-rpc', 'stale-data')` event carrying `{ method, ts, ttl }` for the "last synced X ago" hint. **Privacy fail-closed:** never applies to `neverCache`/private methods (R1.7) — a leaked private entry can never be served offline.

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

### 3.1 Offline mode (replaces the gate)

When `ConnectionMonitor` reports offline at boot:

- App boots normally (shell + static are cached).
- A dismissible **"Read-only offline mode"** banner sits under the topbar/footer dot: *"You're offline — showing cached data and local drafts. Changes are saved on this device and upload when you reconnect."*
- Public surfaces render from cache (weather, astro, geocode) with a subtle "stale" hint when the TTL has passed.
- User-private surfaces (trips, gear, favourites, journal) show the offline empty state with an explanatory line — **unless** a local draft/outbox item exists for them.
- Reconnect (footer dot flips online) → banner dismisses, outbox replays (§4.3), identity re-verifies.

### 3.2 Offline trip creation

- The trip designer already works from a local draft (`td_shell_designer_draft`). Offline: the **Save** action becomes **"Save locally"**.
- The trip card/row shows a **⏳ Pending upload** pill; after replay it flips to **✓ Uploaded** (or **⚠ Failed — retry**).
- The route/map surfaces use the map-cache badges (`docs/offline-map-caching-proposal.md` §3.1/§10.1) so the user knows which areas are viewable offline.

### 3.3 Indicator inventory

| Indicator | State | Source of truth |
|---|---|---|
| Footer dot (exists) | online / degraded / offline | `ConnectionMonitor` |
| Offline-mode banner (new) | shown / hidden | `ConnectionMonitor` |
| Trip pending upload (new) | ⏳ pending · ✓ uploaded · ⚠ failed | **outbox** (not metadata) |
| Route offline availability (map proposal) | 💾 / ⚠️ / 🕐 / ⏳ | **SW cache** (`cache.match`) |
| Stale public data (new) | "last synced X ago" | cachedRpc entry `ts` vs TTL |

---

## 4. Technical approach

### 4.1 Offline identity (read path)

- Persist a scoped snapshot `{ id, email, displayName, tier, savedAt }` (no tokens/keys) on every successful `/api/auth/check` (the existing `globalUpdateUserInfo` path).
- Offline boot: if `/api/auth/check` fails and a snapshot exists → hydrate `__userIdentity` with `offline: true`; the app renders offline mode instead of a blank/error state.
- Reconnect: normal check runs; on `authenticated: false` the existing silent sign-out wipes identity + local user-owned data (§4.2). Add snapshot clearing there.
- **Security rule:** the snapshot is identity *metadata* only — never session tokens, never API keys, never full documents.

### 4.2 Per-user scoped cache (user data offline reads — optional slice)

- Today user-private RPCs are never cached (R1.7). Enabling offline reads of trips/gear/favourites requires a **per-user scoped cache**:
  - Key `__app_cache` entries by a stable identity hash (`sha256(email)`) — never the raw email in the key.
  - Extend `METHOD_POLICIES` with a `scope: 'user'` flag; private entries go into the scoped store with the same TTL/LRU bounds.
  - **Clear the scoped store on sign-out** (existing silent sign-out + `resetOwned()` surface) and on user switch (per-user keys make a switch leak-free).
  - Product decision required: user data on-device is acceptable. Default: off (fail-closed) until the privacy review passes.
- This slice is **optional** for v1: offline mode + outbox work without it (user data simply unavailable offline).

### 4.3 Outbox (write path)

- New module `js/offline-outbox.mjs` (classic include pipeline, mirrors cached-rpc style) with a tiny API:

```js
window.OfflineOutbox.enqueue(kind, payload, { idempotencyKey })
window.OfflineOutbox.pending()                    // [{ kind, id, createdAt, attempts }]
window.OfflineOutbox.markDone(id, serverResult)
window.OfflineOutbox.markFailed(id, error)
window.OfflineOutbox.flush()                      // replay all pending
```

- **Storage:** IndexedDB (`tripdialed.outbox.v1`) for durability; fall back to the versioned localStorage store in environments without IDB.
- **Mutation kinds (v1):** `trip.save` only. Later: `trip.update`, `trip.delete`, route/waypoint edits.
- **Replay trigger:** `ConnectionMonitor.onChange` → online; also on boot if pending items exist. Sequential replay through `window.API.rpc` (allowlisted registry — no new endpoints).
- **Idempotency:** each enqueued mutation carries a client-generated `idempotencyKey`; the server handler upserts on that key so a replay after a half-completed upload cannot duplicate.
- **Conflicts:** v1 last-writer-wins with a visible "which copy wins?" prompt when the server copy is newer than the queued one; no CRDT/realtime.
- **Cancellation/cleanup:** route deleted while pending → outbox drops the queued item on `trip.delete` replay ordering; deleting a trip locally also removes its queued saves.

### 4.4 Read path (offline rendering)

- Public reads go through `cachedRpc` (already cached). Add §0.2's cache-fallback-on-error so offline resolves from cache instead of rejecting.
- Surfaces must declare a loading/empty/stale trio; the offline banner + stale hint cover the "is this fresh?" question.

### 4.5 Service worker

- No new SW strategy. `/api/*` stays network-only. The outbox replay is normal authenticated traffic. The only SW change is §0.1 (opaque tiles) from the map proposal.

---

## 5. Files to change

| File | Change |
|------|--------|
| `js/cached-rpc.mjs` | Cache-fallback on network failure (§0.2); optional `scope:'user'` policy flag (§4.2) |
| `js/app-cache.mjs` | Optional per-user scoped store keyed by identity hash (§4.2) |
| `js/offline-outbox.mjs` (new) | Outbox queue + replay (§4.3) |
| `src/services/ConnectionMonitor.mjs` | Expose `online` transitions the outbox + banner subscribe to (already emits snapshots) |
| `src/shell/chrome/OfflineGate.mjs` | Gate modal → dismissible offline-mode banner (§0.4, §3.1) |
| `src/views/index-shell.html` | Boot: offline identity hydration (§4.1), banner mount, outbox flush on reconnect |
| `src/onboarding/Onboarding_Handler.html` | Treat offline auth-check failure as "offline mode", not a stuck "Checking identity" loader |
| `src/controllers/ModalsController.html` | Silent sign-out also clears the identity snapshot + scoped user cache (§4.1/§4.2) |
| `src/views/TripDesignerView.html` | Save → Save locally (pending upload) offline; pending/uploaded pill (§3.2) |
| `src/panels/SavedRoutesPanel.mjs` | Route offline badges (map proposal) + pending indicators |
| `src/styles/**` | Banner + pill styles (design tokens) |
| `js/i18n-dict.mjs` | EN + ES for all new copy |
| `src/sw.js` | Only §0.1 (from the map proposal) |
| `docs/` | This proposal + ADR |

---

## 6. Edge cases & constraints

| Edge case | Handling |
|---|---|
| Boot offline, no identity snapshot (first ever visit) | Offline mode still boots (shell + public cache); "sign in when online" empty state; no local drafts. |
| Session expired while offline | Offline mode renders from cache/snapshot; on reconnect the silent sign-out wipes local copies + outbox? **Decision needed:** keep or wipe pending outbox on session invalidation (data-loss trade-off). |
| Tab closed mid-replay | Outbox is durable; replay resumes from the last un-marked item; idempotency keys prevent duplicates. |
| Quota full (IDB/localStorage) | enqueue fails with a clear "not enough storage — clear old data" toast; draft stays local-only. |
| Two devices edit the same trip | LWW + visible conflict prompt on upload (v1); documented limitation. |
| Route deleted offline, then replayed | Queue ordering by createdAt; `trip.delete` supersedes queued `trip.save`s for the same idempotency key. |
| Weather TTL expired + offline | Surface shows last-known value with a "stale — last synced X ago" hint (never a hard fail). |
| Shared browser, two accounts | Per-user cache keys + snapshot; switching users wipes the previous scoped store; fail-closed default (off). |
| Offline + no cached tiles | Map shows the degraded fallback (map proposal §3.3) — never blank. |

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

1. **Shared dependency:** SW opaque-tile fix (map proposal §0.3).
2. **cachedRpc fallback-on-error** (§0.2) + tests (offline resolves from cache, stale hint).
3. **Offline mode:** identity snapshot (§0.3/§4.1) + gate → banner (§0.4/§3.1) — ✅ done. (Onboarding needed no code change — see §0.3.) Public surfaces render offline via the §0.2 cache fallback.
4. **Outbox v1:** `offline-outbox.mjs`, `trip.save` enqueue + replay + idempotency; TripDesigner "Save locally" + pending pill — ✅ done. The designer's create handler checks ConnectionMonitor: online → the existing fire-and-forget `saveTripDraft`; offline → `OfflineOutbox.enqueue('trip.save', ['active', draft], { idempotencyKey: 'trip.save::active' })` + a distinct "saved on this device — will upload when you reconnect" toast. Replay flushes on every online transition + once after boot; the server's upsert by `{ userId, draftKey }` makes replay naturally idempotent (no duplicate trips). ActiveTripView shows a ⏳ **Pending upload** pill beside the trip name while the queue holds a `trip.save`, hiding on the `('offline-outbox', 'flushed')` event — truth is the queue, never metadata. Also removed the leftover blocking offline modal in `index-shell.html` boot (the wall is fully gone).
5. **Indicators:** pending/uploaded pills, stale hints, banner; i18n EN + ES.
6. **Optional:** per-user scoped cache (§4.2) with privacy review for offline reads of trips/gear.
7. **Tests:** queue durability (tab-close), replay idempotency, offline→online transitions, session-invalidated wipes, no cross-user leakage, cache-fallback behavior.

---

## 9. Open questions

1. **Session expired while offline** — keep or wipe pending outbox items on reconnect-time sign-out? (Wiping is safer; keeping is friendlier. Needs a product call + explicit UI.)
2. **Offline read scope** — is the per-user scoped cache (§4.2) worth the privacy surface for v1, or is offline = local drafts + public data enough to start?
3. **Which writes go in the outbox** — v1 only `trip.save`, or also trip edits/deletes and route saves? (Each is one queue kind + one replay handler.)
4. **Metered/battery** — warn before replaying a large outbox on cellular (ConnectionMonitor already exposes `effectiveType`/`saveData`)?
5. **Background Sync** — layer the SW `Background Sync` API on top of the connection-driven replay later, or is connection-driven enough?
