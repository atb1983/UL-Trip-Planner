# Database Migration Classification

**Owner:** Platform (server)
**Status:** Current — reflects the migration patterns present in the repository as of the R5.4 closeout.
**Purpose:** PR-R5.4 requires every database change to be explicitly classified as **reversible** or **forward-only**, with expand/contract compatibility, a compensating migration (where applicable), and a rollback owner. This runbook records that classification for every change pattern the codebase actually uses.

## Deployment status

The application is **not in production**, but deployed/dev environments already hold real rows. That is why this runbook also records **scripted data migrations**: dry-run by default, idempotent, read-only on any source side, with their own verification pass. The first is the favourite-places consolidation (below). The classification table and the reversible index inventory cover the change *classes* the team may introduce.

## The codebase's migration model: "migration-lite"

This project intentionally does **not** run a versioned schema-migration framework. Its established pattern (documented in `server/mongo-indexes.js`) is:

- **Indexes are declared centrally** and created idempotently at boot (`ensureIndexes()` → `createIndex()`). Re-running is a cheap no-op.
- **Schema/field changes are additive-only** (new optional fields, `select: false` secret fields). Old documents remain valid; no data transforms are run.
- **Destructive work is user-initiated and idempotent** (account deletion, factory reset) with an explicit verification pass.

The first scripted data transform is the **favourite-places consolidation** (`scripts/migrate-favourite-places.mjs`) — a copy-merge between two collections that already existed, not a schema change. It is the worked example for the pattern below: dry-run by default, idempotent, read-only on the source side, with its own verification pass (`--verify`) before the source is dropped. See “Scripted data migrations” below for its deploy order and rollback.

## Classification table

| Change pattern | Class | Expand/contract | Compensating migration | Rollback owner |
| --- | --- | --- | --- | --- |
| New index (add via `INDEX_DEFINITIONS` in `server/mongo-indexes.js`) | **Reversible** | Expand (safe to run before app deploy) | Drop the index (`dropIndex` with the same spec) — no data impact | Platform (server) |
| Dropping an index | **Reversible** | Contract | Re-add via `INDEX_DEFINITIONS` at next boot | Platform (server) |
| New optional field on an existing collection (schema addition) | **Reversible** | Expand | None required — old + new app versions coexist (missing field reads as `undefined`/default) | Owning domain |
| Field rename / value transform | **Forward-only** (if any deploy cannot run both versions) | Expand/contract required | Keep the old field until every client has been migrated, then delete in a follow-up; or a tested scripted copy | Owning domain + Platform |
| `select: false` secret field (e.g. `apiKeys`) | **Reversible** | Expand | Field is excluded by default; consumers must opt in with `.select('+field')`. Reverting = stop selecting. | Owning domain |
| Unique index that could collide on existing data | **Reversible with data check** | Expand, but pre-flight the data first | Drop the unique index; de-duplicate rows | Owning domain + Platform |
| Account deletion (`server/account-deletion.js`) | **Forward-only** (user-initiated destructive) | n/a | Restore from backup (see `incident-response.md`); deletion is idempotent so re-runs are safe | Support owner |
| Session sweep (`deleteUserSessions`) | **Reversible** (best-effort cleanup) | n/a | Sessions re-create on login; authoritative invalidation is the deleted user document | Platform (server) |

## Current reversible inventory (as of closeout)

The only database changes the application currently performs at startup are the 15 index definitions in `server/mongo-indexes.js`:

| Collection | Spec | Options | Class |
| --- | --- | --- | --- |
| `gear_items` | `{ userId: 1, name: 1 }` | unique | Reversible (add/drop) |
| `gear_logic_rules` | `{ userId: 1, section: 1, key: 1 }` | unique | Reversible |
| `favourite_places` | `{ userId: 1, name: 1 }` | unique | Reversible |
| `favourite_places` | `{ userId: 1, id: 1 }` | — | Reversible (id-keyed RPC lookup) |
| `trip_drafts` | `{ userId: 1, draftKey: 1 }` | unique | Reversible |
| `poi_places` | `{ userId: 1, id: 1 }` | unique | Reversible |
| `poi_places` | `{ userId: 1, createdAt: 1 }` | — | Reversible |
| `mission_states` | `{ userId: 1 }` | unique | Reversible |
| `crew_members` | `{ userId: 1, sortOrder: 1 }` | — | Reversible |
| `trip_logs` | `{ userId: 1, timestamp: -1 }` | — | Reversible |
| `trips` | `{ userId: 1, createdAt: -1 }` | — | Reversible |
| `sheets` | `{ userId: 1, category: 1 }` | unique | Reversible |
| `feedbacks` | `{ userId: 1 }` | — | Reversible |
| `locationshares` | `{ tokenHash: 1 }` | unique | Reversible |
| `locationshares` | `{ expiresAt: 1 }` | TTL (`expireAfterSeconds: 0`) | Reversible |

## Scripted data migrations

### Favourite-places consolidation (`favorite_places` → `favourite_places`)

**What:** the server had two favourite-place collections — `favourite_places` (RPC handler, `id`-keyed, written by FavouritesPanel) and `favorite_places` (repository, `name`-keyed, written by the dialogs). Both RPC spellings now read and write the canonical `favourite_places`; `scripts/migrate-favourite-places.mjs` copies the legacy rows in.

| | |
| --- | --- |
| **Class** | Forward-only data merge, expand/contract compatible |
| **Expand** | Legacy collection stays intact and read-only; canonical gains the rows. Both old and new code keep working while the window is open. |
| **Merge rule** | One canonical row per `(userId, name)`: fields the canonical row already has are kept, empty/missing fields are filled from the legacy row, timestamps are normalised to `Date`, and a missing `id` is backfilled so the `id`-keyed RPCs can address every row. Rows without `userId`/`name` are skipped and reported. |
| **Contract** | `npm run migrate:favourite-places -- --drop-legacy --apply` drops `favorite_places`. It runs the verify pass first and **refuses** while any legacy row lacks a canonical twin (0 unmatched, 0 malformed required), so the recovery copy cannot be destroyed while the merge is incomplete; without `--apply` it is a dry run. The collection is no longer named anywhere in the tree: no index in `server/mongo-indexes.js`, no entry in `server/account-deletion.js` (the list `server/api/export.routes.mjs` reads as its export manifest), no mention in this runbook's inventory. |
| **Deploy order** | 1) `npm run migrate:favourite-places -- --apply` **before** deploying the repository change (nothing is lost while the old code still writes to the legacy collection); 2) deploy; 3) run the same command again — it is idempotent and catches rows the old code wrote during step 1; 4) `npm run migrate:favourite-places -- --verify`, then `--drop-legacy --apply` (a second `--drop-legacy` run reports the collection already absent). |
| **Verification** | `npm run migrate:favourite-places -- --verify` → exits non-zero while any legacy row lacks a canonical twin. `node scripts/migrate-favourite-places.tests.js` covers the merge rules, id collisions, idempotency, the verify pass, and the drop step (dry run, the refusal on a gap, and the already-absent no-op). |
| **Rollback** | **Before the drop:** revert the code — the legacy collection was never written to, so the old store still holds every row. **After the drop:** the collection is gone, so a code rollback alone would leave the old (name-keyed) read path with nothing to read; restore `favorite_places` from the pre-drop backup first, or accept the canonical rows as the record (every merged field is there — nothing was dropped by the merge, only by the contract step). |
| **Rollback owner** | Platform (server) |

Never run this transform in a boot path, and never point it at the legacy collection for writes — the source stays the recovery copy until the contract step (`--drop-legacy`, gated on a clean `--verify`).

## Rules for new migrations

1. **Prefer additive, reversible changes.** New optional fields and new indexes are the default; they need no compensating migration and are safe to ship with expand/contract.
2. **Any forward-only change requires, before merge:**
   - a written expand/contract compatibility note (what runs while both versions are live),
   - a tested compensating migration or a backup/restore path with a named owner,
   - a rollback owner recorded in the PR (per PR-R5.4).
3. **Never run a data transform in a boot path.** Transforms belong in a one-shot, idempotent script (see `scripts/`), executed deliberately and verified, not in `ensureIndexes()` or route handlers.
4. **Deletion stays idempotent.** Any destructive routine must be safe to re-run (deleteMany with a user filter), and must expose a verification pass (`verifyUserDataDeleted`) so incomplete deletion is surfaced rather than silently claimed.
5. **Session state is not a source of truth.** The authoritative guarantee after account deletion is the removed user document; session sweeps are best-effort cleanup.

## Verification

- `npm run audit:server-routes` and the server test suites (`server/mongo-indexes.tests.js`, `server/db-lifecycle.tests.js`, `server/account-deletion.tests.js`) cover index health, lifecycle, and deletion idempotency.
- A new index or field change should add/update an assertion in the corresponding suite before merging.
