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

## 4. The endpoint half — same policy shape, different transport

§2/§3 closed `/api/rpc`. The app's OTHER reads do not travel over it, and they
had no offline path at all: `/api/auth/check`, `/api/auth/csrf`,
`/api/auth/preferences`, `/api/auth/api-key-status`, `/api/health` and
`/api/user/profile-stats` were read with a bare `fetch()` from ~15 call sites.
They degraded gracefully — identity from the snapshot, preferences from local
storage — but every attempt still surfaced as a browser-level network error, and
that noise (plus one `console.error` per failed identity read) is what made an
offline boot look broken while it was in fact working.

`js/api-endpoint-policy.mjs` is the RPC table's companion: an endpoint is
declared with one of three offline behaviours, and the shared GET helper
(`apiGet` in `js/api.service.mjs`) enforces it, so a call site declares nothing
and decides nothing.

| behaviour | what the helper does offline | declared in the table |
|---|---|---|
| `cache` | stores the response on success; serves the last-known copy after a connection failure and announces it on `PluginEventBus('cached-rpc','stale-data')` with the entry's real age | `/api/auth/preferences`, `/api/auth/api-key-status` |
| `silent` | makes NO request at all and rejects with an `OFFLINE` error tagged `.offline = true`, so the caller's own local fallback answers | `/api/auth/check`, `/api/auth/csrf`, `/api/health`, `/api/user/profile-stats` |
| `live` | never short-circuited — its failure IS the answer | `/api/health/live` (the OfflineGate reachability probe) |

Why each endpoint got the behaviour it did, because these are judgement calls
and not a default:

- **Identity is `silent`, never cached.** The offline identity snapshot
  (`td_identity_snapshot`) is the app's ONE offline identity store; an HTTP copy
  of `/api/auth/check` would be a second identity cache, refreshed by a
different code path, which is the drift the snapshot exists to prevent.
- **Health is `silent`, never cached.** The body is `{db:true|false}`, so serving
  a stored `{db:true}` offline would paint the connection badge GREEN while the
  app is offline — the badge's job is to say what is true NOW, and the monitor
  already owns that. This one matters twice: the footer polls it every 15s.
- **The CSRF token is `silent`** — offline there is no server to accept the
  mutation the token would protect, and the server's same-origin Origin/Referer
  check (AGENTS §3.3) still guards browser requests.
- **Preferences and the API-key status map are `cache`** and `private: true`:
  they are the user's own settings and a masked status map (never a credential —
  `server/api-keys-dto.js`), and being able to read them offline is what stops
  every saved provider key from reporting "Missing" on a dead connection. Both
  are also mirrored to localStorage, so a cached copy is a reconciliation
  source, never the only copy.
- **`/api/user/profile-stats` is `silent`** because it has no server route: the
  component falls back to `API.rpc('getUserProfileStats')`, which IS a declared
  cacheable RPC read, so the data still renders offline through the path that
  actually holds it.

Fail-closed in every other direction, exactly like the RPC path: an HTTP answer
always rejects (the network works, the request failed), a timeout is not a
connection failure, only a connection failure reaches the store, a private
endpoint is stored/served only under an active per-user scope, and an UNDECLARED
path is not gated at all — it is attempted and its failure propagates unchanged.
`apiGet` is GET-only by construction (there is no method argument), so it can
never be used to make a write look successful offline; the write half of these
endpoints keeps a bare `fetch` and stays fail-closed.

Measured on the built app (`.freebuff/offline-app-audit.cjs`, network cut, page
reloaded):

| | before | after |
|---|---|---|
| failed requests on an offline boot | `{api: 5}` | `{}` |
| declared boot reads attempted | 5 (`check` ×3, `health` ×2) | **0** |
| console errors on that boot | 5, incl. `Failed to fetch user info: TypeError` | **0** |
| endpoint copies stored by a normal visit | none | `/api/auth/preferences`, `/api/auth/api-key-status` |
| `/api/auth/preferences` read offline | fails, untagged | served from cache (correct body) + `stale-data` |
| `/api/auth/check` · `/api/health` read offline | fail, untagged | rejected with the tagged `OFFLINE` error, no request |

One ordering detail worth knowing, because it looks like a bug and is not: the
FIRST signed-in boot reads `/api/auth/api-key-status` before identity has scoped
the store, so that read is (correctly) refused a place. A later boot — the state
an ordinary session reaches — stores it, and the probe therefore measures the
prep read explicitly rather than assuming boot order.

---

## 5. Still open (deliberate)

1. **Writes are fail-closed, not queued, outside the outbox.** Only two
   mutations are queued for replay — `trip.save` (the designer's save, and the
   association reconcile) and `mission.save` (deploy / finish). Every other
   mutation rejects offline, which is honest, but the user loses the edit; the
   surfaces that also mirror locally (preferences, widget layout) keep the change
   on the device and simply do not sync it.
2. **The stale banner is per-surface.** `PluginEventBus('cached-rpc',
   'stale-data')` fires with the entry's real age (and names the `endpoint` as
   well as the `method`); not every consumer renders it yet, so "this is the
   last-known copy" is usually visible only in the cache log.
3. **TTL is not a purge.** The store is TTL-driven on read; a mutation does not
   invalidate an entry. The `invalidation` field on each policy names the
   mutation that *should* purge it — the follow-up is a mutation-aware purge.
4. **The offline identity is device-historic, not time-limited — and it is
   written in exactly one place.** The snapshot (`td_identity_snapshot`,
   metadata only: id/email/displayName/tier) is recorded on a SUCCESSFUL
   `/api/auth/check`, so a device that has never completed an online auth check
   has no identity offline, and with no identity there is no per-user scope, so
   every private read is refused (fail-closed, but the app reads as empty). It
   carries a `savedAt` that nothing enforces: no expiry, no refresh path, and it
   is wiped only by the sign-out `resetOwned()` sweep. Judged acceptable because
   the snapshot holds no credential and the session itself is the real gate, but
   it does mean "the app works offline" is conditioned on a prior online boot on
   THAT device.

---

## 6. Enforcement

- `js/rpc-cache-policy.tests.js` — the table's shape, fail-closed helpers, the
  server-allowlist cross-check, the structural pin that both cache paths import
  the ONE table, and the offline-boot scoping rule (verified to fail with
  `ModalsController.html` reverted).
- `js/api.service.tests.js` — `API.rpc` cache-through end to end (stored on
  success, served on a connection failure, a write never served, private reads
  refused while unscoped) AND the `apiGet` contract for the non-RPC endpoints:
  the silent short-circuit (no request at all), a cached copy served with its
  stale event, HTTP/timeout never masked, an undeclared path ungated, a `live`
  probe never gated, and the private-scope refusal (verified to fail by
  disabling the helper's short-circuit — the group's own assertions catch it).
- `js/api-endpoint-policy.tests.js` — the endpoint table's shape and every
  exclusion's reason, and the call-site cross-check that walks every
  `fetch('/api/...')` in the repo: a path must be declared in
  `ENDPOINT_POLICIES` or excluded in `NOT_OFFLINE_SAFE` with a reason, and a
  declared path must still have a live call site (so the table cannot drift into
  a description of endpoints that no longer exist).
- `js/cached-rpc.tests.js` — the wrapper's own contract on the shared table.
- `.freebuff/offline-app-audit.cjs` — the real thing: boot straight, module
  cache straight, `/api/rpc` reads served with the network cut, and (new) a
  per-endpoint tally of what an offline boot ATTEMPTS plus the three `apiGet`
  behaviours read out of the page.
- `AGENTS.md` §8 records the contract for future changes.
