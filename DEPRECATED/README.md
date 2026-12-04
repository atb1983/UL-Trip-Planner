# DEPRECATED

Retired or superseded sources that are kept for history and recovery. **Not
everything here is dead** — the three legacy sources below are still shipped by
the application and must not be deleted.

## Still load-bearing (do not delete)

These are compatibility sources, not dead code:

| File | Still used by |
|---|---|
| `DEPRECATED/src/legacy/ApiKeyManager.mjs` | served at the authenticated `/ApiKeyManager.js` route (`server/routes/static.mjs`, `server/server.js`) and copied by `vite.config.mjs` |
| `DEPRECATED/src/legacy/Component_Inspiration.mjs` | loaded by the legacy pipeline (`server/build-legacy-pipeline.js`, `server/server.js`) and read by `js/Component_Inspiration.tests.js` |
| `DEPRECATED/src/legacy/AllGearManagerComponent.mjs` | loaded as the legacy classic-script source by `server/server.js` |

They live here because they are outside the active `src/` tree, not because
nothing references them. Moving or deleting one breaks a served route or the
legacy pipeline.

## Rules for anything else placed here

- Move a file here only after checking for references, imports and includes —
  and after recording the check (`npm run audit:dead-source`,
  `npm run audit:legacy-manifest`).
- Kept for history/recovery; do not add new dependencies on these files.
- If a file is restored, move it back to its proper source location and update
  references and tests.
