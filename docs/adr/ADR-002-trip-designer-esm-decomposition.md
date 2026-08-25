# ADR-002: TripDesignerView → ESM module graph with a `globalThis` state store

- **Status:** Accepted
- **Date:** 2026-08-25
- **Deciders:** Trip Dialed engineering (autonomous decomposition, validated by `src/views/TripDesignerView.tests.js` at 1279/0)

## Context

`src/views/TripDesignerView.mjs` was an ~11,500-line god file — the highest-risk
change surface in the app (see `docs/stack-structure-audit-2026-08.md` §4.4 and
`docs/god-file-decomposition-plan.md`). It mixed state, calculations, renderers,
and event wiring in one file, which made edits expensive and regressions likely.

The decomposition target is **real browser ESM** (`js/views/trip-designer/`), not
the legacy include pipeline. In strict ESM modules, two facts force a specific shape:

1. A bare *read* of an undeclared name resolves to a property on the global
   object (`globalThis`), so read-only references across modules "just work".
2. A bare *write* to an undeclared name **throws** in strict mode. So any
   assignment to shared file-scope state must be rewritten to `globalThis.X = …`.

## Decision

Decompose `TripDesignerView.mjs` into focused ESM modules under
`js/views/trip-designer/`:

- **`state.mjs`** — the single source of truth for shared mutable file-scope
  state. Every top-level `var`/`let`/`const`/`class` from the monolith is
  re-emitted as `globalThis.X = <init>`.
- **Helper modules** (16, then `misc.mjs` further split into 12 thematic
  modules: `gate`, `layout`, `required`, `geo`, `store`, `i18n`, `wiring`,
  `tripname`, `popover`, `ai-modal`, `environment`, `misc-utils`). Each function
  is attached as `globalThis.fn = function fn() { … }` so bare calls from any
  other module resolve to the global.
- **`mount.mjs`** — the entry: imports every helper module, then imports
  `./state.mjs`, then defines `globalMountTripDesignerView` /
  `globalUnmountTripDesignerView` and the auto-registration. Import order puts
  helper *definitions* before `state.mjs` initializers; functions only read/write
  shared state at call time, so load order is safe.

`scripts/bundle-trip-designer-test.cjs` resolves this ESM graph for the vm-based
test harness (`stripImports` is line-bounded; side-effect imports emit `__require`).
`src/views/index-shell.html` imports `/js/views/trip-designer/mount.mjs`; the
legacy `<?!= include('src/views/TripDesignerView'); ?>` was removed.

The monolith is recorded as `decomposed` in `docs/legacy-manifest.json`
(`removed[]`).

## Consequences

**Pros**
- Navigable, single-responsibility modules; the largest remaining file is ~2,200
  lines (down from 11,548).
- Tests pass at 1279/0; `build` / `lint` / `sync-esm-mirrors` / god-file audit
  all clean.
- The pattern is now a reusable template for the next decompositions
  (`server/server.js`, `ActiveTripView`).

**Cons / constraints**
- This is a **deliberate temporary compatibility boundary** (per AGENTS.md §4.6,
  the legacy/GAS-style architecture is sunset-bound). Attaching to `globalThis`
  is not idiomatic ESM `import`/`export`; it exists so the split loads correctly
  in real ES modules today without a full store migration.
- Shared-state *assignment targets* must keep using `globalThis.X` (bare writes
  throw). New decomposed modules must follow the same convention, or the
  extraction regresses in the browser.
- As the legacy pipeline retires (PR-A9-class work, currently deferred), prefer
  migrating these to real module `import`/`export` + a proper reactive store
  rather than expanding the `globalThis` bridge.

## References

- `docs/god-file-decomposition-plan.md` (extraction sequence)
- `docs/stack-structure-audit-2026-08.md` §4.4 (god-file inventory)
- `docs/legacy-manifest.json` (`decomposed` disposition)
- `js/views/trip-designer/` (resulting module graph)
