# God-File Decomposition Plan

**Purpose:** The extraction sequence for large source files. Use this when decomposing a file identified by `scripts/audit-god-files.mjs` or the roadmap §3.1 transitional-god-file table (e.g. `PreferencesPanel.html`, `ActiveTripView`, `ModalsController.html`, `AllGearManager.html`, `WidgetsPanel.html`, `FavouritesPanel.mjs`, `DiscoveryPanel.mjs`, `GearOptimizerPanel.mjs`, `DialogSavedLocation.html`, `logicTuner`). `TripDesignerView.mjs` was the first decomposed (Aug 2026 → `js/views/trip-designer/`).

## Extraction sequence (one responsibility at a time)

1. **State/data access** — extract stores, repositories, and persistence contracts.
2. **Pure renderers** — extract markup builders that take data and return HTML/DOM.
3. **Event wiring / UI behavior** — extract event handling, validation, and interaction logic.
4. **Thin index/mount module** — the remaining file keeps only composition and mount wiring.

## Rules

- **Preserve behavior first.** Each extraction PR must keep the public contract stable; do not combine extraction with unrelated refactors.
- **One extraction per PR.** Do not split a file and change behavior in the same change.
- **Add seam tests before moving complex logic.** The extracted module needs contract tests at its new boundary before callers migrate.
- **Find all references before moving/renaming.** Changing an exported symbol requires updating every caller (`global*` callers included).
- **No new globals.** Extracted modules use ESM imports/exports where the build path allows; otherwise use the smallest documented bridge.
- **File size is a signal, not a rule.** A 600-line compatibility adapter may be more dangerous than a 2,000-line pure renderer. Use call graphs, runtime ownership, security boundaries, and testability to decide sequencing.
- **Remove obsolete backup copies only when explicitly in scope** (see `scripts/audit-backup-artifacts.mjs`; `.bak`/`.backup*`/`~` files fail the audit).

## Which files are candidates

See the roadmap §3.1 table (transitional god files) for the current inventory with approximate line counts and per-file dispositions. New files introduced during decomposition must not exceed the project's agreed threshold without a documented exception.

## Relationship to other documentation

- Roadmap: `docs/architecture-security-legacy-audit-2026-08.md` §3.1 and PR-R3.4.
- Legacy inventory: `docs/legacy-manifest.json` (machine-readable file/pattern dispositions).
- Architecture rules: `AGENTS.md` §4.2 (God files and decomposition) and §4.1 (layer ownership).
