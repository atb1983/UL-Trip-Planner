# Database Migration Classification

**Owner:** Platform (server)
**Status:** Current — reflects the migration patterns present in the repository as of the R5.4 closeout.
**Purpose:** PR-R5.4 requires every database change to be explicitly classified as **reversible** or **forward-only**, with expand/contract compatibility, a compensating migration (where applicable), and a rollback owner. This runbook records that classification for every change pattern the codebase actually uses.

## Deployment status

The application is **not in production**: there are no legacy users, no legacy documents, and no encrypted production data. Consequently there are no data-transform migrations to run today — this runbook classifies the change *classes* the team may introduce and the current reversible index inventory, so the decisions are ready before first deploy.

## The codebase's migration model: "migration-lite"

This project intentionally does **not** run a versioned schema-migration framework. Its established pattern (documented in `server/mongo-indexes.js`) is:

- **Indexes are declared centrally** and created idempotently at boot (`ensureIndexes()` → `createIndex()`). Re-running is a cheap no-op.
- **Schema/field changes are additive-only** (new optional fields, `select: false` secret fields). Old documents remain valid; no data transforms are run.
- **Destructive work is user-initiated and idempotent** (account deletion, factory reset) with an explicit verification pass.

Because there are no bulk data-transform migrations today, the classification below is about the *change classes* the team may introduce, plus the current reversible inventory.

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

The only database changes the application currently performs at startup are the 11 index definitions in `server/mongo-indexes.js`:

| Collection | Spec | Options | Class |
| --- | --- | --- | --- |
| `gear_items` | `{ userId: 1, name: 1 }` | unique | Reversible (add/drop) |
| `gear_logic_rules` | `{ userId: 1, section: 1, key: 1 }` | unique | Reversible |
| `favourite_places` | `{ userId: 1, name: 1 }` | unique | Reversible |
| `favorite_places` | `{ userId: 1, name: 1 }` | unique | Reversible |
| `trip_drafts` | `{ userId: 1, draftKey: 1 }` | unique | Reversible |
| `mission_states` | `{ userId: 1 }` | unique | Reversible |
| `crew_members` | `{ userId: 1, sortOrder: 1 }` | — | Reversible |
| `trip_logs` | `{ userId: 1, timestamp: -1 }` | — | Reversible |
| `trips` | `{ userId: 1, createdAt: -1 }` | — | Reversible |
| `sheets` | `{ userId: 1, category: 1 }` | unique | Reversible |
| `feedbacks` | `{ userId: 1 }` | — | Reversible |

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
