c
**Status:** Active legacy boundary. **Directive:** the app is *not* supposed to carry any more legacy GAS-style code. This document records what the legacy GAS runtime currently is, how far it still reaches, and a concrete path to remove it.

> Authority: AGENTS.md §1.3 (include pipeline), §4.6 (legacy migration boundary — "sunset-bound, no new GAS-style code"), §8 (sanctioned window bridges). This file is a findings record, not a change to any boundary.

---

## 1. TL;DR

- The app still runs on a **GAS-style include + classic-script runtime**: build-time `<?!= include('...') ?>` string substitution produces `public/*.html`, and browser code is wired through `window.*` globals rather than ES modules.
- ESM already coexists (Vite mirrors `src/**` → `public/`, `.mjs` modules, sanctioned bridges like `window.GearKit`). The legacy runtime is **not** gone — it is load-bearing.
- Evidence from this session: to share the route context menu/actions with MapView, the only available mechanism was a **`window` global bridge** (`window.RouteActions`). There is currently **no module system to `import` from**, so even "new" code is forced into the legacy pattern. That is the core finding.
- The `audit:gas-style` gate only blocks *growth* of GAS includes / classic `<script>` blocks. It does **not** cover the window-bridge pattern, so "no more legacy GAS" is not actually enforced for the most common new-code path.

---

## 2. What the legacy GAS runtime is here

| Mechanism | Where | Notes |
|---|---|---|
| `<?!= include('src/...') ?>` directives | `src/views/*.html`, `src/components/*.html`, `src/controllers/*.html` | Build-time string substitution, not browser imports. |
| Classic executable `<script>` blocks (no `type="module"`) | Many `.html` includes | Run in global scope, in include order. |
| `window.*` namespace as the module system | Panels, widgets, bridges | Shared behavior is reached via globals, not imports. |
| Generated `public/` output | `public/*.html`, `public/js/*` | Forbidden to edit directly; produced by the pipeline. |
| Guarded template executor | `server/legacy/render-template.mjs`, `server/build-legacy-pipeline.js` | The runtime that performs the substitution. |

Operational constraints imposed by the pipeline (AGENTS §1.3): no nested `</script>` in inlined blocks, no HTML comments inside JS blocks, and fragile depth-aware script parsing (`scripts/check-parse5-fragile.mjs`).

---

## 3. Current footprint (measured)

From `scripts/gas-style-baseline.json` (61 files) and `node scripts/audit-gas-style.mjs`:

- **126** GAS `include` directives across source.
- **79** classic `<script>` blocks.
- **90** ESM module includes (the coexist path).
- Largest single surface: **`src/views/index-shell.html`** — 126 GAS includes, 16 classic script blocks. This is the bootstrap that wires everything via globals; any migration must center or start here.
- Audit verdict today: *"OK — no new GAS-style code."* — but this only means **no growth vs. baseline**, not **no legacy code**.

---

## 4. Findings (evidence-backed)

### F1 — `index-shell.html` is a GAS bootstrap monolith
It contains 126 includes / 16 classic blocks. It is the single point that loads ordering-dependent globals. Migrating off GAS cannot succeed without converting this file's bootstrap to a real module entry point.

### F2 — Panels are self-contained IIFEs that *redefine* shared utilities
Because there is no module to import from, each classic script re-implements its own helpers. `src/panels/SavedRoutesPanel.mjs` (a ~2040-line IIFE) privately defines its own copies of: `_t`, `_esc`, `_toast`, `_fmtDate`, `_fmtRouteDist`, `_fmtDuration`, `_fmtRouteElev`, `ACTIVITY_EMOJI`, `ACTIVITY_LABELS`. This is duplication/drift risk — the same helper exists in N files with no single source of truth.

### F3 — Hidden cross-file globals with no static enforcement
The same panel reaches into globals that only exist because *other* includes ran first:
- `window.mapLeaflet` (map init) — used at `SavedRoutesPanel.mjs:301,302,303,304,306,547,548,558,583,592,1544,1552,1567,…`
- `window.__userIdentity` (auth identity)
- `globalShowConfirmDialogV2` (confirm dialog) — `:488,489`
- `_enterDrawMode` (draw flow) — `:1453,1461`
- `globalRefreshModifiedCount`, `globalToast`

None are declared or imported in-file. Correctness depends on **include order**, which is enforced only by convention, not by tooling.

### F4 — Sharing currently requires a `window` bridge (proven this session)
The route context menu + actions were needed by MapView and other surfaces. The only viable mechanism was `window.RouteActions = { openMenu, buildMenuHtml, runAction, edit, duplicate, exportGpx, exportPdf, useInTrip, remove, find, buildPdfHtml, buildPdfMapSvg, buildPdfElevSvg }`, registered in `SavedRoutesPanel.mjs:2033+` and recorded in `scripts/window-namespace-repo-baseline.json`. This works, but it is itself legacy GAS-style code — exactly what the directive says we should stop adding. **The legacy boundary is still load-bearing.**

### F5 — Gate loophole: window bridges escape `audit:gas-style`
`audit:gas-style` counts GAS includes + classic scripts only. A new `window.X = {…}` bridge is *not* a GAS include and *not* a classic script block, so it passes the gate. The window-namespace audit tracks bridges but does not currently block *new* ones. Result: "no more legacy GAS" is not enforced where new code actually lands.

### F6 — Build coupling forces a source→build round-trip
`public/` is generated by GAS substitution; editing it is forbidden (AGENTS §1.2). Every behavior change must be made in source and rebuild (`npm run build`) before it is observable. This slows iteration and makes the legacy path the path of least resistance for quick fixes.

### F7 — Review/security friction
Bare globals mean: no ownership/registry, no tree-shaking, no static import safety, and a broad `innerHTML`/template surface that must be hand-escaped everywhere (AGENTS §3.6). Shared helpers duplicated per file multiply the XSS/escaping audit surface.

---

## 5. Migration path — toward zero legacy GAS

Target architecture (already partially present): **ESM modules + Vite mirror + a small shell registry/DI**, with `window.*` used only as a thin, time-boxed compat shim during transition.

### 5.0 Migration status (updated 2026-08-29)

| Item | Status | Notes |
|---|---|---|
| **P0** — tighten gates (F5) | ✅ Done | `audit:window-namespace:gate-repo` wired into `check:gates`; blocks new `window.X = {…}` writes per-file outside the baseline. `src/vendor/` excluded (third-party bundles like vendored Leaflet). Two deliberate globals (`window.fetch` dev-offline override, pre-existing `_railT`) re-baselined with reasons recorded. Both gate modes green. |
| **P0** — gas-style baseline-reduction schedule | 🟡 Schedule below | Gate already blocks growth; reduction target documented in §5.1. |
| **P1** — kill the redefinition pattern (F2) | ✅ Done | Extracted `_esc/_t/_toast/_haversineKm/_fmt*` + ACTIVITY/TRANSPORT maps into `js/route-ui-helpers.mjs` (single source of truth). `js/route-actions.mjs` imports it directly; `SavedRoutesPanel` consumes the sanctioned `window.RouteUiHelpers` bridge with local fallbacks. New module tested (`js/route-ui-helpers.tests.js`). |
| **P2** — convert the bootstrap (F1) | 🔶 Slice 2 done, monolith remains | `route-actions.mjs`, `route-ui-helpers.mjs`, `SavedRoutesPanel.mjs` load as real module scripts, and the 13 `js/*` data-layer modules (app-cache, trip-dialed-storage, plugin-event-bus, cached-rpc, offline-outbox, elevation-profile, pace-engine, units, coords, camp-checklist, print-export, kml, sight-lines) moved out of the shared module block into `<script type="module" src>` entries (ESM includes 90→77). Each was verified IIFE-isolated: window-bridge-only attachment, no bare cross-references, no load-time side effects, ordering preserved. The full single-entry `bootstrap()` replacement of the ~126 include monolith is **not** done — see §5.2. |
| **P3** — convert panels to ESM (F3) | ✅ Done (vertical slice) | `SavedRoutesPanel` converted from inline IIFE to a real module: `export { mount, unmount, refresh, getContent, getRoutes, saveRoute }`, loaded as `/js/panels/SavedRoutesPanel.mjs` before the registration block. Thin `window.SavedRoutesPanel` shim retained for the transitional classic registration + designer `window.SavedRoutesPanel.getRoutes()` consumer (delete in P4). 2 bare `globalShowToast` refs qualified. Behavior-identical (128 tests green). |
| **P4** — retire sanctioned bridges (F4) | ⏳ Remaining | `window.createRouteActions` + `window.RouteUiHelpers` shims still present; delete once all consumers are modules. |
| **P5** — delete the GAS pipeline (F6) | ⏳ Remaining | Blocked on P2/P4. |

### 5.1 Gas-style baseline-reduction schedule (P0)

The `audit:gas-style` gate blocks *growth* (per-file counts vs `scripts/gas-style-baseline.json`). The reduction target, tracked against `index-shell.html` (the largest surface, currently 126 GAS includes / 16 classic blocks):

- **Milestone A (now):** no new GAS includes / classic blocks — enforced by the existing gate. New code ships as ESM module scripts or imports.
- **Milestone B (next 2–4 weeks):** `index-shell.html` classic `<script>` blocks < 10 and GAS includes < 100, by converting load-bearing helpers + the first panels to module scripts (pattern proven by P3).
- **Milestone C (P4 complete):** classic blocks 0; remaining includes are only component templates; `window.*` bridges down to the sanctioned set.
- **Milestone D (P5):** 0 GAS includes; pipeline deleted.

Progress toward the schedule is recorded in the baseline file (`updated` timestamp + per-file counts); regenerate with `node scripts/audit-gas-style.mjs --update` after each deliberate reduction.

### 5.2 P2 remaining work (bootstrap monolith)

The remaining P2 slice — replacing `index-shell.html`'s `include()` + classic-script wiring with a single `<script type="module">` entry importing a `bootstrap()` — is a genuinely large, high-risk conversion: the ~126 includes share module-block lexical scope, and converting any one of them to a separate module requires qualifying every bare identifier it references from siblings. Each conversion follows the P3/P2 playbook: verify the target is IIFE-isolated (window-bridge-only attachment, zero bare cross-references, no load-time side effects), move it to a `<script type="module" src>` entry in the same relative order, then run the module + shell suites.

Remaining candidates, in increasing risk: the `src/utils/*.mjs` singleton modules (GlobalLocationStore, LunarUtils — same window-bridge pattern, need `src/utils` mirror entries), then the `src/components/*.mjs` and legacy utils that share bare identifiers with siblings (each needs per-file qualification like SavedRoutesPanel's `globalShowToast`), and finally the 16 classic `<script>` blocks. P4 (bridge retirement) and P5 (pipeline deletion) stay blocked on the monolith.

**P0 — Tighten the gates (no code change to app behavior)**
- Keep `audit:gas-style` in `check:gates` (AGENTS §4.6) but add a **baseline-reduction schedule** (e.g., index-shell classic blocks must drop below N within X milestones).
- Extend `audit:window-namespace` to **flag new `window.X = {…}` bridge assignments** (close the F5 loophole). `window.RouteActions` would be caught here.

**P1 — Kill the redefinition pattern (F2)**
- Extract the per-file private helpers (`_t`, `_esc`, `_toast`, `_fmtDate`, `_fmtRouteDist`, `_fmtDuration`, `_fmtRouteElev`, `ACTIVITY_EMOJI`, `ACTIVITY_LABELS`, confirm/toast/dialog primitives) into real `.mjs` modules under `src/utils` / `src/services`, and `import` them. One source of truth.

**P2 — Convert the bootstrap (F1)**
- Replace `index-shell.html`'s `include()` + classic-script wiring with a single `<script type="module">` entry that imports a `bootstrap()` and wires the shell/registry. Replace `include()` with real module imports.

**P3 — Convert panels to ESM (F3)**
- Convert panel IIFEs (e.g., `SavedRoutesPanel`) to ESM modules exporting `mount/unmount/refresh/getContent`. Register them via the **existing shell registry** (AGENTS §8) rather than `window.X`. Remove reliance on cross-file globals by importing the modules from P1.

**P4 — Retire sanctioned window bridges (F4)**
- Convert `window.RouteActions` (and `window.GearKit`, `window.GearTaxonomy`, `window.ConnectionMonitor`, etc.) into imported ESM modules. `RouteActions` should move to, e.g., `src/services/route-actions.mjs` (or `src/panels/route-actions.mjs`) and be `import`ed by both SavedRoutesPanel and MapView. Keep a thin `window.RouteActions` shim only during transition, then delete.

**P5 — Delete the GAS pipeline (F6)**
- Once no source uses `<?!= include` or classic scripts, remove `server/legacy/render-template.mjs`, the include walker, and the classic-script audit special-cases. Regenerate `public/` purely from Vite/ESM.

---

## 6. Additional legacy GAS inventory (measured this session)

Beyond the route-actions bridge, the session-wide legacy-GAS surface is large and
drifting. These are the concrete numbers that justify treating "no more legacy
GAS" as a hard migration programme, not a style preference.

### F8 — The `window.*` namespace is the dominant legacy surface
`node scripts/audit-window-namespace.mjs` reports:
- **1,418 distinct `window.*` symbols**, **12,490 total references** across the project.
- **1,296 symbols declared in more than one file** (drift candidates) — the same
  global is (re)defined in many places, with no single owner.
- Worst offenders (files declaring the symbol): `window.globalShowToast` (97),
  `window.globalShowPanel` (89), `window.globalOpenPreferencesModal` (65),
  `window.globalT` (63), `window.globalIsPluginEnabled` (53),
  `window.globalShowConfirmDialogV2` (47), `window.globalShowDeleteConfirmModal` (34).
- These are the "sanctioned window bridges" from AGENTS §8, but the audit shows
  they have sprawled far beyond the recorded baseline — the bridge list is not the
  whole story. **Every shared behavior in the app currently hangs off `window`**,
  which is the root legacy-GAS coupling.

### F9 — God files persist in source
`node scripts/audit-god-files.mjs` (top candidates):
- `js/i18n-dict.mjs` — **6,241 lines** (source god file; the i18n dictionary).
- `server/server.js` — **3,220 lines**.
- Generated `public/` widgets are also huge (`GearPackWidget.mjs` 4,680;
  `TripDialerWidget.mjs` 3,677; `public/fragments/all-gear-manager.html` 4,861;
  `logic-tuner.html` 3,179; `GearPackCore.mjs` 2,075). These are build output, but
  their sources are the same god files.

### F10 — `index-shell.html` is a GAS + ESM hybrid bootstrap
The app entry is a single `<script type="module">` at `src/views/index-shell.html`
that mixes ~30 `<?!= include('src/...') ?>` inlines (classic-GAS mechanics, run in
shared module scope) with real root-absolute `import` statements
(`/js/services/WikiService.mjs`, etc.). This hybrid is why the panel can be inlined
yet still see imported names — and why a brand-new module (`js/route-actions.mjs`)
had to be wired via a `<script type="module" src>` + a `window.createRouteActions`
factory rather than a direct `import` inside the panel. The hybrid works, but it
means "convert to ESM" is per-file opt-in, not enforced.

### F11 — The `window.createRouteActions` factory is itself a transitional legacy global
As part of removing `window.RouteActions`, the implementation moved to
`js/route-actions.mjs` (real ESM, `export function createRouteActions(host)`). To
keep the still-classic inlined panel working, the module also sets
`window.createRouteActions` (a factory) so the panel can build its API without
`import`. This is **still a `window` global** and must be deleted in P4 once the
panel (and MapView) are served as modules that `import` directly.

---

## 7. Immediate follow-ups / decisions needed

1. **DONE (this session):** `window.RouteActions` converted to a real ESM module
   `js/route-actions.mjs` (`createRouteActions(host)`). The panel no longer defines
   it; it forwards via the transitional `window.createRouteActions` factory. MapView
   (or any ESM consumer) should `import { createRouteActions } from '/js/route-actions.mjs'`
   directly — no `window` needed.
2. **Delete `window.createRouteActions` (F11)** once the panel/MapView can `import`.
   This requires serving those surfaces as modules (not inlined), i.e. progress on P2/P3.
3. **Treat the `window.*` namespace as the primary migration target (F8).** Add a
   `audit:window-namespace` gate that fails on *net growth* of drift candidates and
   on any newly-declared `window.X = {…}` bridge, closing the F5 loophole.
4. **Decompose the god files (F9):** `js/i18n-dict.mjs` and `server/server.js` are
   the priority extraction targets (see `docs/god-file-decomposition-plan.md`).
5. **Set a baseline-reduction target** for `audit:gas-style` (start with the
   `index-shell.html` hybrid, F10).

---

## 8. References

- `AGENTS.md` §1.3 (include pipeline), §4.6 (legacy migration boundary), §8 (sanctioned window bridges).
- `docs/god-file-decomposition-plan.md` — extraction sequence for god files.
- `docs/architecture-security-legacy-audit-2026-08.md` — sequencing of legacy work.
- `scripts/gas-style-baseline.json` — current GAS include / classic-script counts.
- `scripts/audit-gas-style.mjs` — gate that currently allows the status quo.
- `scripts/audit-window-namespace.mjs` — 1,418 `window.*` symbols / 12,490 refs (F8).
- `scripts/audit-god-files.mjs` — god-file inventory (F9).
- `server/legacy/render-template.mjs`, `server/build-legacy-pipeline.js` — the runtime to be removed in P5.
- `js/route-actions.mjs` — worked example: route actions extracted to a real ESM module (P4 / F11).
- `vite.config.mjs` — the coexist ESM mirror already in place.
