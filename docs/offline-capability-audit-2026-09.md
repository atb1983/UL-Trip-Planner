# Offline capability audit — 2026-09

**Question this answers:** "does the app work offline?" — one question that the
repo could only answer per-surface. This is the measured answer, the ONE rule
that makes the data half true, and the gaps that remain open on purpose.

> The inline comments that cite `offline-app proposal §N` refer to
> `docs/offline-app-proposal.md`, which was removed in `be065f71` ("Remove
> implemented offline proposals") along with `offline-map-caching-proposal.md`.
> This document is the current reference for that contract; prefer citing it.

**Re-measure with:** `node .freebuff/offline-app-audit.cjs` (headless Chromium
against the built `public/` via `e2e/harness.mjs`; a normal online visit, then
the network is cut and the page reloaded).

---

## 1. What already worked (before this change)

| Layer | Mechanism | State |
|---|---|---|
| App shell + modules + styles | `src/sw.js` service worker, `precachesShellDocument`, measured dev-vs-production module list (`js/offline-cache.mjs`) | works — the shell boots offline with every module it needs |
| Leaflet tiles | tile cache + `OfflineMapAction` warm | works (per-area, user-initiated) |
| RPC reads on the ~10 `cachedRpc` surfaces | `js/cached-rpc.mjs` TTL store | works |
| Offline writes | `js/offline-outbox.mjs` (queued + replayed on reconnect), wired by the trip designer for `trip.save` | works where wired |
| Identity, units, theme | identity snapshot + versioned local storage | works |

**The gap the audit found:** every surface that calls `window.API.rpc` directly
— which is most of them (trips, crew, gear, logic rules, POIs, favourites,
profile stats) — `throw`s while offline. After an online visit the shell booted
and the dashboard mounted, and then the cards rendered with **no data at all**.

| measured on the built app | before | after |
|---|---|---|
| successful online reads stored by `API.rpc` | **0** (7 read, 7 discarded) | **7** |
| `API.rpc('getCrewMembers')` offline | `OFFLINE` error | resolves (`array`) + `stale-data` |
| `API.rpc('getTripDraft')` offline | `OFFLINE` error | resolves (`object`) + `stale-data` |
| store user-scoped on an offline boot | **false** | **true** |
| `API.rpc('saveTripDraft')` offline | rejected `OFFLINE` | rejected `OFFLINE` (unchanged) |

---

## 2. The ONE policy table

`js/rpc-cache-policy.mjs` is the single declaration of which RPC methods may be
cached and under whose identity. Both cache paths read it:

- `js/cached-rpc.mjs` — the TTL/dedup wrapper (permissive by default, keeps its
  `DEFAULT_TTL` for undeclared methods);
- `js/api.service.mjs` (`API.rpc`) — the raw path ~180 call sites use. Its
  cache-through is **strictly fail-closed**: only a declared method is stored on
  success and served after a connection failure.

A method may be declared only if it is read-only, carries no secret, and — when
it is the user's own data — is `private: true` + `scope: 'user'`.

**Ordering rule that matters:** the network always wins. The store is written
only after a successful response, and read only after a failure the wrapper
classifies as a CONNECTION failure (`OFFLINE`/`NETWORK`/monitor-offline). An
HTTP answer, a validation error or a server error never reaches the store, so a
failed mutation can never resolve from cache and look successful. `TIMEOUT` is
deliberately excluded — the server is reachable, just slow.

**`NOT_CACHEABLE` is the review gate, not a parking lot.**
`js/rpc-cache-policy.tests.js` cross-checks the table against the server
allowlist (`server/rpc-schemas.js`): a new read-shaped method fails the suite
until it is declared or explicitly excluded with a sentence saying why.

---

## 3. Per-user scoping — the half that made the store unreachable

Private entries live under a per-user scope hash (`AppCache.scopeToUser(email)`)
so a user switch or sign-out can never serve one account's rows to another.

**The bug:** `scopeToUser` is memory-only, and it was called from exactly one
place — the `/api/auth/check` **success** path. Offline there is no such pass,
so the store stayed unscoped (`isUserScoped() === false`) and every private read
was refused by the policy gate: the shell booted fine onto empty cards.

The offline identity-snapshot branch in `src/controllers/ModalsController.html`
now scopes the store from the snapshot's own email. Two details are load-bearing:

- it reads the snapshot **outside** the `if (!window.__userIdentity)` guard, so
  the scope does not depend on who already set the identity mirror;
- it runs only when `!AppCache.isUserScoped()`, and `scopeToUser('')` refuses an
  empty identity — so a snapshot without an email leaves the store fail-closed.

Sign-out wipes the snapshot and resets the scope, so a shared device still cannot
hand one account's data to the next.

---

## 4. Still open (deliberate)

1. **Non-RPC `/api/*` boot endpoints fail loudly offline.** `/api/auth/check`,
   `/api/auth/csrf`, `/api/auth/preferences`, `/api/auth/api-key-status`,
   `/api/health`, `/api/user/profile-stats` are read by ~15 call sites with
   `fetch()` and no offline path. They degrade gracefully (identity comes from
   the snapshot, preferences from local storage) but they log console errors
   and make the boot look broken. Closing this needs an ENDPOINT policy table
   and a shared offline-aware GET helper — a separate change; the RPC table is
   not the right home for endpoint-shaped reads.
2. **Writes are fail-closed, not queued, outside the outbox.** Only the
   surfaces that explicitly `enqueue` to `OfflineOutbox` (today: `trip.save`)
   survive an offline edit. Everything else rejects, which is honest, but the
   user loses the edit.
3. **The stale banner is per-surface.** `PluginEventBus('cached-rpc',
   'stale-data')` fires with the entry's real age; not every consumer renders
   it yet.
4. **TTL is not a purge.** The store is TTL-driven on read; a mutation does not
   invalidate an entry. The `invalidation` field on each policy names the
   mutation that *should* purge it — the follow-up is a mutation-aware purge.

---

## 5. Enforcement

- `js/rpc-cache-policy.tests.js` — the table's shape, fail-closed helpers, the
  server-allowlist cross-check, the structural pin that both cache paths import
  the ONE table, and the offline-boot scoping rule (verified to fail with
  `ModalsController.html` reverted).
- `js/api.service.tests.js` — `API.rpc` cache-through end to end (stored on
  success, served on a connection failure, a write never served, private reads
  refused while unscoped).
- `js/cached-rpc.tests.js` — the wrapper's own contract on the shared table.
- `.freebuff/offline-app-audit.cjs` — the real thing: boot straight, module
  cache straight, `/api/rpc` reads served with the network cut.
- `AGENTS.md` §8 records the contract for future changes.
