# Offline Write Queue — Phased Migration Plan

**Status:** Proposed (not yet merged into a release branch).
**Goal:** Allow users to mutate (add / edit / delete) their own data while offline; auto-flush pending writes to MongoDB when connectivity returns.

---

## TL;DR

Replace the current "optimistic UI + console.error on network failure" pattern with an offline-tolerant variant: failed writes go into a localStorage-backed queue, and a tiny drainer replays them in order when the browser fires `online`. Three PRs, roughly 600 lines net.

**Naming.** This is an **Optimistic-UI Retry Queue**, not a sync system. The queue holds deferred RPC calls (not entity state), and the server remains the single source of truth. There is no entity-level replication, no bidirectional state merge, no parallel "client-side DB." When the user is online, writes go to the server as today; when offline, they're deferred; when online again, they replay. Existing optimistic-UI patterns in the codebase become "self-healing" instead of "best-effort."

What this plan is **not**: CRDTs, version vectors, multi-master merge, server-push reconciliation, manual conflict UI. We have one user, one source of truth — the user's last edit wins.

---

## Motivation

The app already does optimistic UI in several places (`Dialog_SavedLocation.html:2240`, `Component_AllGearManager.html:2169`): write to DOM, send to server, fail loudly on error. The marketing copy on `Landing.html:1340-1341` claims offline-capability:

> *"Your saved gear lists and trip data are cached locally, so they work offline. Weather forecasts…"*

…but currently **offline editing is broken in practice**:

1. Optimistic write lands in the DOM.
2. `api.service.mjs#rpc` throws on network failure.
3. `.catch` handler logs to console.
4. User sees their edit; on reload, the cached read no longer contains it.

For a hiking app — exactly the use case where users might not have signal — this is a real gap that contradicts the promise in the landing page.

---

## Scope — what gets the offline-writes treatment

| Data type | Sync offline? | Reason |
|-----------|:---:|--------|
| Trip logs (add/edit/delete) | ✅ | Core field data, written in tent |
| Journal entries (add/edit/delete) | ✅ | Same |
| Saved places / favorite places (add) | ✅ | Mid-hike waypoints |
| Favorite places (edit/delete) | ✅ | Same |
| Gear state toggles (worn / packed / consumed) | ✅ | Mid-trip state |
| Custom gear items (add) | ✅ | Mid-trip discovery |
| Weather forecast lookups | ❌ | Needs external OWM server; degrade to "Unavailable offline" toast |
| Reverse geocode | ❌ | Same; degrade gracefully |
| Canonical gear-library CSV import (SPA shared-modal `smc-import-progress` via `globalStartImportFlow`; the historical `SyncDialog.html` was retired in Phase 58) | ❌ | Admin task, must be online |
| Trip-planning RPCs (`MissionPlanner.mjs`) | ❌ | Server-driven; fail visibly |
| Trip-log **photo attachments** | ❌ | **Image upload is not permitted in the app** — N/A by policy |

The "not allowed" rule for image uploads is the load-bearing simplification of this plan: the localStorage 5 MB quota caps the queue at thousands of text-only writes; we never approach the limit. If image uploads are ever re-introduced, the queue must move to IndexedDB (PR-2 of an IndexedDB migration, deferred to v2+).

---

## Architecture

### The queue

A JSON array stored via the existing **`Storage.mjs`** regional API:

```json
[
  {
    "id": "uuid-v4",
    "method": "addFavoritePlace",
    "args": [{ "id": "...", "name": "...", "lat": 46.5, "lon": 11.3 }],
    "ts": 1721000000000,
    "attempts": 0,
    "lastError": null
  }
]
```

Stored under the new `syncQueue` registry entry in `public/js/storage-keys.mjs` (type `json`, default `[]`, no migration needed — brand-new key, no callers exist yet).

### The wrapper

`api.service.mjs` gains a thin `rpcOfflineSafe(method, ...args)` wrapper alongside the existing `rpc()`:

```js
// pseudo
async function rpcOfflineSafe(method, ...args) {
  if (!OFFLINE_SAFE_METHODS.has(method)) {
    // methods not in the whitelist go through plain rpc — throws as today
    return rpc(method, ...args);
  }
  // ⚠️ capture user-action moment BEFORE the rpc call. If the call
  // fails after, say, a 4-second in-flight window, we still want the
  // queued `ts` to reflect "when the user clicked Save," not "when
  // the TCP RST landed." This is the value the server's LWW uses.
  const opTimestamp = Date.now();
  try {
    return await rpc(method, ...args);
  } catch (err) {
    // Network failures (navigator.onLine === false OR TypeError from fetch)
    // queue the call and resolve — optimistic UI stays alive
    if (err instanceof TypeError || !navigator.onLine) {
      const id = crypto.randomUUID();
      Storage.syncQueue.push({ id, method, args, ts: opTimestamp, attempts: 0 });
      // (No indicator-counter mutation here — the indicator derives its
      // pending count from Storage.syncQueue.length on every render, so the
      // push above is the single source of truth. The namespace method fires
      // a `storage:queue-mutated` CustomEvent that the indicator listens for.)
      return null; // resolves; UI keeps the optimistic state
    }
    // Validation / server-side errors (4xx/5xx with data.error) still throw
    // so existing .catch paths still work.
    throw err;
  }
}
```

### The drainer

A small internal function in `api.service.mjs`:

- Runs once on `DOMContentLoaded` to attempt a flush at boot.
- Bound to `window.addEventListener('online', flush)`.
- On `offline` event, just updates the indicator (no other action).
- Loops queue items in age order; sequential awaits so the server receives writes in the user's intended order (last-write-wins).
- Retries failed items with exponential backoff, capped at 8 attempts.
- Removes an item only on server success (`200 OK` + `data.result`).
- On server rejection (validity conflict, validation error): pops the item, surfaces a warning toast, leaves the user to fix manually — this is the explicit "lost write" signal.
- **(Single source of truth for the indicator)** — the indicator's "X writes pending" count is derived from `Storage.syncQueue.length` on every render. There is no separate counter to drift. `Storage.syncQueue.push()` and `Storage.syncQueue.remove()` are the only state-mutating operations; each fires a `storage:queue-mutated` `CustomEvent` and the indicator re-derives. Eliminates the partial-failure class of bugs (queue has the item but the indicator counter never incremented; a hard page-reload after a crash leaves the indicator reading zero, etc.).

### Sync indicator (recommended UX)

Add a small badge near `#active-mission-title` in `Client_Navigation.html`. Driven by a `sync:state` `CustomEvent` so other parts of the app can subscribe without tight coupling.

| State | Visual | Behavior |
|-------|--------|----------|
| `online`, queue empty | hidden | Default — quiet UI |
| `offline`, queue empty | grey `☁️ Offline` | Static badge |
| `offline`, queue > 0 | amber `☁️ 3 saved locally` | Click → toast: "Will sync when signal returns" |
| `online`, flushing | blue `🔄 Syncing…` (rotating) | During `flushQueue()` |
| Last flush succeeded | green `✅ Synced` | Fade out after 3 s |

**Not recommended:** per-row spinners on each pending row — they clutter the table, break the fast-app illusion, and make individual rows look broken. Trust the bar.

### Replay-targeting model on flush

Each operation type needs a deterministic replay address. The optimistic UI keys entries by a local UUID, but the server URLs continue to address by `name` for back-compat. We surface both into the queued `args`:

| Operation | Queue `args` carry | Server targets by |
|-----------|---------------------|-------------------|
| `addFavoritePlace` | `{ id: uuid, name, lat, lon, ... }` (used as idempotencyKey) | server `findOne({ idempotencyKey })` → `{ row, replayed: true }` if found |
| `editFavoritePlace` | `{ name, updates, clientOpId: uuid }` (no server `_id`) | `name` (URL-keyed today); `clientOpId` tags the local optimistic entry for post-flush UI confirmation |
| `deleteFavoritePlace` | `{ name, clientOpId: uuid }` | `name` (URL-keyed today); same `clientOpId` post-flush hook |
| `saveTripLog` | `{ id: uuid, ...tripData }` (idempotencyKey) | `findOne({ idempotencyKey })` → `{ row, replayed: true }` |
| `customGearAdd` | `{ id: uuid, ...gear }` (idempotencyKey) | `findOne({ idempotencyKey })` |
| `customGearEdit` | `{ name, updates, clientOpId: uuid }` | `name` (canonical gear library writes are server-restricted — CSV import only; user-custom items address by `name`); `clientOpId` post-flush hook |
| `customGearDelete` | `{ name, clientOpId: uuid }` | `name` |
| `bulkGearModify` | `{ itemNames: [], action, clientOpBatchId: uuid }` | per-item `name`; drainer emits one `sync:write-reconciled` event PER item so each optimistic row stamps independently. Original atom-shape preserved on the client (each queue entry); the server applies them in drainer order. |
| `bulkLogicRuleDelete` | `{ ruleKeys: [], clientOpBatchId: uuid }` | per-rule key; same per-item event semantics as `bulkGearModify` |

The optimistic entry's UUID lives in `clientOpId` for delete/edit, and inline as `id` for add — letting the drainer publish a `sync:write-reconciled` `CustomEvent` that the local entry's renderer listens for to stamp "synced ✓" or "lost ⚠" on the optimistic row. For bulk operations, the `clientOpBatchId` groups the events for the indicator's "X writes reconciled this session" counter; per-item outcomes are still individual.

**Event survival across close/reopen.** If the user closes an editor dialog between save-quench and the eventual flush (e.g. closes `AllGearManager` while offline then opens it again tomorrow), the original DOM element carrying the `clientOpId` attribute is gone. To support reuse-with-stamp the drainer writes the reconciliation outcome to a small log in `Storage.mjs`:

```json
{
  "sync-reconciliation-log": {
    "<clientOpId>": { "outcome": "synced|lost|lww-replayed|lww-replaced", "serverId": "...", "ts": 1721000000000 }
  }
}
```

Ring-buffer capped at **~500 entries** with a **24-hour TTL** (older entries evicted on each successful flush — keeps localStorage usage modest). Editor components, on (re)mount, query this log for any pending `clientOpId` they own and stamp `synced ✓` / `lost ⚠` accordingly. The log also drives the indicator's count of "X writes reconciled this session."

---

## ⚠️ Critical backend change

**Without this, the whole feature breaks.**

When a user adds a favorite place offline, the optimistic UI has no Mongo `_id` to render or address. The server can't assign an ID until the write eventually lands. The user can never edit or delete their own pending entry.

**Fix (PR 2):**

ID semantics — keep **`name` as the natural primary key**, treat the client UUID as an **idempotency key**:

- `server/server.js`: POST routes for create methods check for an `id` field in the body and store it as an `idempotencyKey` on the record (alongside the auto-assigned Mongo `_id`). The client UUID is **not** substituted for `{ _id: clientId }` — keeping `_id` server-assigned avoids breaking any current `_id`-based lookups.
- The `idempotencyKey` is searchable: on POST, the server first does `findOne({ idempotencyKey: clientId })` to detect replays; if found, it echoes the existing record back instead of creating a duplicate.
- Future PUT/DELETE-by-`name` calls continue to address by `name` exactly as today. No URL routing changes, no breaking changes.
- `FavoritePlacesRepository.mjs`, `TripLogsRepository.mjs`: their `insertOne` accept an optional `idempotencyKey`; on collision (same `idempotencyKey` already in DB), return the existing record with `{ replayed: true }` instead of a `DUPLICATE_KEY` error.
- **`GearRepository.mjs` canonical-library protection**: every Mongo gear row carries a `source` field (`'csv-import'` for canonical library rows, `'user'` for user-custom items). The `customGearEdit`, `customGearDelete`, and `bulkGearModify` server routes reject any mutation whose matched item has `source === 'csv-import'` — returning `403` with `error.code = 'CANONICAL_PROTECTED'`. Without this, an offline-queued edit could mutate a canonical item's `name` or `weight`, breaking downstream sync-tooling users (CSV imports, gear-library seeds, third-party Pack-Wizard integrations). The replay-targeting table for those rows assumes this validation fires server-side.

This change is back-compatible. When `id` is absent in the body, the server falls back to today's auto-id behaviour.

---

## Phased plan

### PR 1 — Offline Write Engine (front-end only)

**Files touched**

- `public/js/storage-keys.mjs` — add **two** registry entries:
  - `syncQueue` (`type: 'json'`, `defaultValue: []`, no migration) — see "The queue" subsection above.
  - `sync-reconciliation-log` (`type: 'json'`, `defaultValue: {}`, no migration) — keyed by `clientOpId`; ring-buffer capped at ~500 entries; eviction method `Storage.reconciliation.evictOlderThan(Date.now() - 86_400_000)` (24 h TTL). See "Event survival across close/reopen" subsection below. (Listed under PR-1 explicitly because the wrapper's `rpcOfflineSafe` and the drainer both touch it during the queue lifecycle — deferring to PR-3 leaves a one-PR-1 window where the spec and code drift.)
- `public/js/Storage.mjs` — add `syncQueue` namespace (`push`, `peek`, `drain`, `clear`)
- `public/js/api.service.mjs` — add `rpcOfflineSafe`, `OFFLINE_SAFE_METHODS` Map (start empty), internal `_performFlush()`, `navigator.onLine` listeners
- New: `public/js/sync-indicator.client.mjs` — small DOM-driven badge component + state store

**Spec**

- Whitelist the OFFLINE_SAFE_METHODS Map. Add a method only after migrating its call site (no incidentals).
- The wrapper resolves `null` on offline-queued writes. Call sites must be tolerant of `null` — most optimistic-UI paths already are, since the optimistic value was rendered before the RPC was issued.
- Boot drainer attempts flush on `DOMContentLoaded`; also bound to `online`, `focus`, `visibilitychange` (so a tab returning from background picks up where it left off).
- Indicator state-via-event: emit `sync:state` `CustomEvent` so other parts of the app can subscribe.

**Tests**

- Unit: `navigator.onLine === false` → `rpcOfflineSafe` → queue populated, resolves `null`.
- Unit: `online` event → drainer fires → queue empties, RPC calls invoked in age order.
- Unit: drainer retry — 1st attempt network fail, 2nd attempt success.

### PR 2 — Backend accepts client-side idempotency keys

> **Pre-PR-2 discovery step** — before locking the route list, run a code-search over `await API.rpc(` (and `globalAPI.rpc`, `API.rpc`, `window.API.rpc`) in `public/index.html` + the standalone headers + `public/js/*.mjs`. Filter for verbs that mutate (`add*`, `edit*`, `delete*`, `save*`, `write*`, `update*`, `remove*`, `toggle*`, **`bulk*`**, `mark*`, `clear*`, `share*`). Also investigate method names that end in `-Adventure`, `-Process`, `-Import`, or `-Demo` (verbs can be domain-named rather than CRUD-prefixed — `completeAdventure`, `shareAdventureNarrative`, `importFullPackWizardLibrary`, `loadDemo`, etc.). PR-2 must cover **every** mutating call-site that flows user data — not just the obvious three. Suspect locations: `Client_Journal.html`, `Component_Preferences.html`, `Component_UserProfile.html`, `Component_ImportDialog.html`, `Component_AllGearManager.html`, **`GearLogicManagerComponent.mjs`** (has `bulkDeleteRules` per pre-existing code-search). If the search surfaces an unanticipated route, decide explicitly: add it to PR-2 (offline-safe) or to PR-2's exclusion list (must be online). Update the table in this section to reflect the discovery result before merge.

**Spec routes to touch (use this list — run the discovery step first to verify)**

| Method | Path | Change |
|--------|------|--------|
| `POST` | `/api/favorite-places` | Body `id` → `idempotencyKey` on insert; replay responds with existing record + `replayed: true` |
| `PUT` | `/api/favorite-places/:name` | **No change** — still keyed by name in URL |
| `DELETE` | `/api/favorite-places/:name` | **No change** — still keyed by name in URL |
| `POST` | `/api/trip-logs` | Body `id` → `idempotencyKey` on insert; replay dedup as above |
| `DELETE` | `/api/trip-logs/:id` | **No change** — server-assigned `_id` |
| Custom-gear add inside `GearRepository` (`saveCustomItem`) | n/a | Body `id` → `idempotencyKey` on insert; replay dedup; reject `idempotencyKey` writes into canonical gear rows (`seedCategory` / library seeds) |

**Files touched**

- `server/server.js` — POST handlers (favorite-places + trip-logs) pluck `body.id` if present and pass it as `idempotencyKey` to the repo
- `server/mongo/FavoritePlacesRepository.mjs` — `insertOne({ idempotencyKey?, ... })`; pre-insert `findOne({ idempotencyKey })` returns `{ row, replayed }`
- `server/mongo/TripLogsRepository.mjs` — same pattern
- `server/mongo/GearRepository.mjs` — extend `saveCustomItem`; explicitly reject client `idempotencyKey` writes into `seedCategory` (which only the canonical CSV import writes through)
- `tests/sync-id-roundtrip.tests.js` — offline-issued UUID survives POST → server → client round-trip; second POST with the same UUID echoes the existing record + `replayed: true`

**Spec / risk**

- Server-side validation that previously ran on insert must run with client UUIDs too — bad data mustn't be admitted just because the idempotency key is good.
- The `idempotencyKey` is a **belt**, not a **braces**: it stops the *same client* replaying its *own* duplicates. Two different devices going offline for the same user can still collide on `name` — that's covered by the multi-device unique-index caveat (item 8 below).

### PR 3 — Indicator wire-up + rollout of OFFLINE_SAFE_METHODS

**Files touched**

- `Client_Navigation.html` — inject `<sync-indicator>` element next to `#active-mission-title`
- `Component_AllGearManager.html`, `Component_GearEditDialog.html`, `Dialog_SavedLocation.html`, `Client_Journal.html` — switch add/edit/delete calls to `rpcOfflineSafe`; add the corresponding method to `OFFLINE_SAFE_METHODS`
- `Step_Dashboard.html` — verify / refresh "Last sync" timestamp (existing element at line 361)

After this PR, every user-authored mutation is offline-tolerant.

---

## File sketch

```
public/js/
  api.service.mjs              ← extend: rpcOfflineSafe, OFFLINE_SAFE_METHODS, _performFlush
  Storage.mjs                  ← namespace: Storage.syncQueue.{push,peek,drain,clear}
  storage-keys.mjs             ← add: syncQueue, sync-reconciliation-log
  sync-indicator.client.mjs    ← new: <sync-indicator> + state store + CustomEvent bus

server/
  server.js                    ← POST routes accept client UUID

server/mongo/
  FavoritePlacesRepository.mjs ← insertOne({ _id?, ... }) + DUPLICATE_KEY handling
  TripLogsRepository.mjs       ← same

tests/
  sync-engine.tests.js         ← unit tests for queue + drainer + retry
  sync-id-roundtrip.tests.js   ← offline UUID survives POST → server → client
```

---

## Caveats & watch-outs

1. **Stale-read trap** — optimistic UI hides *writes*, but offline *reads* depend on cache freshness. Make sure `Storage.mjs` and read sources pick up local mutations immediately — otherwise write offline → reload → entry appears gone.
2. **Per-user queue isolation** — when multi-profile / multi-account support lands, the queue key needs a per-user prefix. Easy to forget in v2.
3. **Idempotency-key collisions on flush (single device)** — if the user creates the same offline record twice (rare but possible — e.g., double-tap save), the second flush arrives with the same `idempotencyKey`. Server returns the existing record with `replayed: true`; drainer drops the queued duplicate silently.
4. **Validation errors during replay** — if the server schema tightens after the user's offline write (a field becomes required), the replay rejects. Drainer pops the item and surfaces a "this entry could not be saved" toast.
5. **`navigator.onLine` is unreliable on mobile** — it reports `true` when the NIC has an address, even if the ISP / DNS is dead (captive portals, packet drops, etc.). Treat `online` events as **best-effort startup hints only**, not a guarantee. The drainer MUST also be called explicitly on: `DOMContentLoaded`, `window.focus`, `document.visibilitychange → visible`, AND on a periodic 60s heartbeat. A one-off heartbeat RPC (e.g. `GET /api/health`) before flushing confirms TCP/DNS reachability without committing to a real write.
6. **Quota math** — localStorage is 5 MB. A typical queue entry is ~500 bytes (uuid + method + ~few args). Worst case is a long journal-entry text body — say 4 KB per item. So:
   - Average queue size ceiling: **5 MB ÷ 500 B ≈ 10 000 entries**
   - Worst-case (long-body): **5 MB ÷ 4 KB ≈ 1 200 entries**
   - **Hard cap (byte-based, primary)** — `JSON.stringify(queue).length + newEntryBytes ≥ 4 MB` (i.e. 80 % of the 5 MB quota). When this trips, refuse the next offline write with a toast ("Sync queue is full; please come back online to free space"). The byte measurement matches the actual failure mode — `localStorage.setItem` throws once full.
   - **Soft warning (count-based, secondary)** — at ~200 pending writes, the indicator turns amber and shows a hint toast. The queue still accepts new writes below the byte cap, but the user gets a heads-up so they're not blindsided by a hard refusal 1000 entries later.
   - The byte cap is the **source of truth**; the count is a UX hint, not a hard limit. Tune both empirically after PR-1 ships.
7. **Indicator only on `Client_Navigation.html`** — modals rendered into `<iframe srcdoc>` (e.g., `AllGearManager`, `LogicTuner` dialogs) won't show the badge. Either inject per-iframe (cheap) or rely on the toasts (acceptable for v1).
8. **Multi-device collision (the biggest hole)** — if the user logs in on a desktop and a phone, both go offline, and both add a favorite place with the same `name`, the queue replays from both → server gets two records with the same `name`. Mitigation:
   - **Server-side unique index** on `favorite_places` for the compound `(userId, name)`. On duplicate-key error, the server keeps the record with the **higher optimistic `ts`** — explicitly the timestamp from the **queue item** (captured at the moment the user clicked Save), **NOT** the server's `Date.now()` at insert. This preserves the "user's last edit wins" semantics from the TL;DR across multi-device replays (e.g., phone edit happens at noon offline; desktop edit happens at 3pm offline; desktop wins because its `ts` is later — even if the desktop's queue drains *first* on reconnect).
   - The losing queue entry is echoed back as a `SERVER_LWW_REPLACED` soft-failure.
   - Drainer handles `SERVER_LWW_REPLACED` by popping the older item and surfacing a toast: *"Synced: 1 conflict resolved (latest entry kept)."* This is acceptable because the user has access to both devices; one of them "wins" and the loss is identical-by-design.
   - **Trip-log dedup key**: choose `(userId, normalizedTripDate, round(lat,4), round(lon,4))` rounded to ~11m precision (above GPS noise floor, below user-meaningful distance). Enforce a unique index on the same tuple using the **same optimistic-`ts`-based LWW** rule.
   - This is a **v1 must-have** — without the unique index, two-device offline use silently produces duplicates the user has to clean up manually.

---

## Open questions

1. **Indicator visibility default** — opt-in via a "Show sync status" toggle in the SPA preferences surface (historical: `SettingsDialog.html`, retired in Phase 58; modern equivalent is `Component_Preferences.html` mounted at `smc-preferences`), or always visible? Leaning opt-in.
2. **Conflict path UX** — confirm rejection: no manual reconcile UI, just `console.warn` + warning toast.
3. **If photo uploads are ever introduced**, the queue must move to IndexedDB (v2+). Confirm we are committed to the no-image-upload rule indefinitely.
4. **Queue storage primitive** — confirm localStorage (no IndexedDB use-sites exist; 5 MB is fine for text-only writes; introduces no new persistence story).

---

## Out of scope (defer to v2+)

- CRDT / Yjs / Automerge
- Version vectors
- Manual conflict reconcile UI
- Server-pushed cross-device synchronization (current model is login-time pull only)
- Background Sync API / Service Worker (Safari coverage gaps)
- IndexedDB-migrated queue (only if photo uploads return)
- Per-row sync indicator (chip on individual rows)
