# Phase 1E/1F — retire `renderTemplate()`'s `vm.runInContext` scriptlet evaluator

**Owner:** TBD
**Status:** Deferred from Phase 1D (2025); deferred again at Phase 22 since the GAS-API barrens retirements were a higher leverage cleanup. Picked up post-Phase 24 (this is the LAST GAS-shaped surface in `server/gas-shim.js` — `HtmlService` stays until this plan ships).

---

## What this migration actually is

`server.js`'s `renderTemplate(filename, templateVars, _callStack)` uses `vm.runInContext(code, context)` to evaluate three families of GAS-style template scriptlets inside `*.html` files:

1. `<?!= include('Other.html'); ?>` — recursive fragment inclusion.
2. `<?!= expr ?>` — force-print scriptlet (raw, no escaping).
3. `<?= expr ?>` — auto-escape scriptlet (HTML-escaped before render).

`code` here is the bare expression between the markers; the VM context is the `vm.createContext(shimContext)` object plus the `MIGRATED_FILES` loop's exported bare-identifier mirror (THEME, CONFIG, MissionWindowService, etc.) plus any safety-net stubs (`getLastUpdatedTimestamp`, `hasUserGearData` etc.).

The scriptlets today resolve against:
- Throwaway locals set by `renderTemplate()` per call (`initialLocation`, `initialCoords`, `events`, `weatherMode`, `initialData`, `focusLogic`).
- ESM exports mirrored via `MIGRATED_FILES` (`MissionWindowService`, `THEME`, `CONFIG`, etc.).
- Safety-net stubs from `startServer()` (`getLastUpdatedTimestamp`, `hasUserGearData`, `getLastMissionState`, `globalOpenBucketListModal`, `getGearLogicHtml`, `showAstroEventsDialog`, `showLunarPhaseDialog`, `getAllGearHtml`, `getFavoritePlaces`).
- `HtmlService` (from `gas-shim.js`).

`HtmlService` is the only remaining GAS-shaped surface in the shim and the only reason the shim still exists post-Phase 24. It serves two consumers:
- (a) `JournalService.generateSocialShareHtml()` server-side, via `HtmlService.createTemplateFromFile('SocialShareCard').evaluate().getContent()`.
- (b) Any future template scriptlet of shape `<?!= HtmlService.X() ?>` — none live today, kept for forward-compat.

---

## Surface inventory (every scriptlet-bearing template)

Searched across `*.html`, excluding `.tests.js`:

| Family | Approx count | Examples |
|---|---|---|
| `<?!= include('X.html'); ?>` | ~80+ across many files | `Trip_MainView.html`, `Dialog.html`, `Wizard_TripSetup.html`, `Step_Dashboard.html`, `Component_LogicTuner.html`, `Dialog_SavedLocation.html`, `AstroEventsDialog.html`, `LunarPhaseDialog.html` |
| `<?!= JSON.stringify(VAR) ?>` | ~10 | `SettingsDialog.html`, `LunarPhaseDialog.html`, `AstroEventsDialog.html`, `Global_Core.html` |
| `<?= VAR ?>` (auto-escape) | ~15 | `AstroEventsDialog.html`, `LunarPhaseDialog.html`, `SocialShareCard.html`, `SettingsDialog.html` |
| `<?!= VAR ?>` (force-print) | ~5 | `Component_LogicTuner.html`'s `<?!= getLastUpdatedTimestamp() ?>` |
| `<? var … for (…) { ?> … <? } ?>` loop block | 1 live | `SocialShareCard.html`'s tag rendering (`var tagList = tags.split(' '); for ((loop) { if (tagList[i]) { ?> <span><?= tagList[i] ?></span> <? } }`) |

### Why this matters

All scriptlets resolve bare identifiers against the VM context. Stripping `vm.runInContext` means replacing every reference with a static-side render path. See the recommendation below.

---

## Recommended migration path

### Step A — Render `<?= VAR ?>` and `<?!= VAR ?>` directly

Replace the regex evaluator with a string-replace pass that reads from a `templateVars` map built per request. JSON.stringify'd values stay intact (the existing `<?!= JSON.stringify(MISSION_START_DATE_OPTIONS) ?>` pattern becomes `MISSION_START_DATE_OPTIONS : ${JSON.stringify(MISSION_START_DATE_OPTIONS)}`).

~80 LOC of new code in a new module `server/render-template-string.mjs` exporting `renderTemplateString(filename, templateVars)`. Caller signature is the same; legacy `server.js#renderTemplate` becomes a one-liner delegate.

### Step B — Resolve `<?!= include('X.html'); ?>` natively

Build a small `renderInclude(filename, templateVars, _visited)` helper — recursively reads via `fs.readFileSync(path.join(public, filename + '.html'))` then runs the same `renderTemplateString` pass on the included content.

Cycle detection via the existing `_callStack` Set already in server.js — copy that guard into the new helper.

### Step C — Replace `SocialShareCard.html`'s `<? var … ?>` loop block

The for-loop block is the single barrier to a marker-only parser. Two ways through:

- **Option C1 (preferred):** Restructure `SocialShareCard.html` to a single `<?!= tagsHtml ?>` token. Pre-compute the tag HTML in `JournalService.generateSocialShareHtml` from the input `tags` array. The for-loop block disappears, template becomes "marker-only".
- **Option C2:** Keep the loop block and ship a tiny scoped evaluator: small regex to extract the `<? var ... for (...) { … <? } … ?>` block, build a sandboxed function, and `Function`-eval just that block. ~30 LOC but ships a class of GAS scripting we'd prefer to not have to support long-term.

Recommend **C1**: keep the template engine contract small (no script blocks, only markers + includes).

### Step D — Drop `HtmlService` from `gas-shim.js`

After Steps A + B + C are live and verified:
- Delete the `HtmlService` definition + `installHtmlServiceBackend()` from `gas-shim.js`.
- Delete the `HtmlService` entry from the `context` and `globalThis` attachments.
- Update `JournalService.generateSocialShareHtml` to call the new `renderTemplateString` directly (or a thin wrapper that doesn't need the Proxy+templateVars dance).
- Delete `server/gas-shim.js` entirely. The `loadScripts()` VM loop in `server.js` either becomes empty (deletion) or collapses to "only test fixtures" with no `HtmlService` wired.

---

## LOC estimate

| Substep | New code | Removed code |
|---|---|---|
| A — marker replacement | ~80 LOC | ~30 LOC (current regex evaluator) |
| B — recursive include helper | ~30 LOC | ~10 LOC (cycle detection) |
| C — restructure SocialShareCard.html + journal pre-compute | ~10 LOC | ~5 LOC loop block |
| D — drop HtmlService | 0 | ~110 LOC (`gas-shim.js` minus shrunken surface) |
| Migration test fixtures | ~80 LOC | — |
| **Total** | **~200 LOC** | **~155 LOC** |

Net codebase growth: ~45 LOC. Net shim shrinkage: ~110 LOC. So a small net add with a big architectural win.

---

## Risk surface

1. **Cycle loops in includes.** Existing `_callStack` Set handles these in `server.js` already; the new helper must preserve that check.
2. **HTML escaping drift.** Today the `<?= expr ?>` evaluator auto-escapes via the `String(x).replace(/&/g, '…')` chain. If the new helper drops that chain, every output becomes raw — high chance of broken visual output OR XSS, depending on which side of the chain we land.
3. **SocialShareCard.html loop semantics.** Easy to break the visual rendering if the C1 restructure drops tag whitespace or attribute order. Diff the rendered HTML before/after.
4. **Vite dev-mode HTML pipeline.** `server.js` references `global.__viteDevServer?.transformIndexHtml` in some routes — the new helper should preserve that integration point so dev-source-HMR still resolves `<?!= include('...') ?>` markers.
5. **Test fixtures.** `MissionWindowServiceTests.js` and a couple of other `.tests.js` files may rely on the VM context shape. Verify `npm test` is green post-trim.

---

## Sequencing

Recommended PR ordering (each independently merge-able):

1. **PR 1 (today — DONE):** Items 1+3 in scope-confirmation. Trim `gas-shim.js` to keep only `HtmlService` + `__currentUser` bridge + base VM globals. Migrate 3 .mjs holdouts off `PropertiesService`/`UrlFetchApp`/`CacheService`. **(This PR.)**
2. **PR 2 (next):** Steps A + B. Implement `server/render-template-string.mjs` with marker replacement + recursive include. Switch `server.js`'s `renderTemplate` to delegate. Verify every page in dev-mode boot + production build.
3. **PR 3:** Step C. Restructure `SocialShareCard.html`. Update `JournalService.generateSocialShareHtml` to pre-compute `tagsHtml`. Verify social share renders identically.
4. **PR 4:** Step D. Delete `HtmlService` from shim, then delete `server/gas-shim.js` entirely. Verify `npm test` is green + boot smoke + a couple of `/api/rpc` curls.

Each PR is independently mergeable — the shim still works at every step, so rollback is trivial.

---

## Open questions

- Should `renderTemplateString` be in `server/` or `Utils/`? It's a server-only concern (reads from `public/`-rooted files via `fs`), so `server/` is the right home.
- Does the `<?!= JSON.stringify(X) ?>` pattern stay idiomatic with the new helper, or do we re-render using a different syntax? Stay idiomatic — any future GAS-style template auto-conversion tooling will key off the same markers.
- Do we keep the `<?= ?>` (auto-escape) variant or drop it in favor of always-raw `<?!= ?>`? Recommend keeping — small surface, used a few places to wrap user-supplied strings.

---

## References

- `server/gas-shim.js` (current shape post-Phase 24 — the only GAS-shaped surface left is `HtmlService`).
- `server/server.js`'s `renderTemplate` function declaration (top of file, ~80 LOC).
- `JournalService.mjs#generateSocialShareHtml` (the lone runtime consumer of `HtmlService`).
- `SocialShareCard.html` (the lone template that has a `<? var … for … ?>` loop block).

---

## Phase 8b update (2026-07-10) — `.js` mirror retired

The Phase 22 retroactive-cleanup left `server/render-template-string.js` as a mirror of `server/render-template-string.mjs`. Phase 8b retires the `.js` mirror:

- **Deleted**: `server/render-template-string.js` (197 LOC mirror)
- **Migrated**: `JournalService.mjs:34` `from './server/render-template-string.js'` → `from './server/render-template-string.mjs'`
- **Verified**: zero orphan refs after deletion; `node --check JournalService.mjs` passes

The Step A + B implementation in `server/render-template-string.mjs` referenced by this plan is now the canonical surface, and the future Step D work (drop `HtmlService`) continues against the `.mjs` alone. The mirror-pair detector `scripts/check-mirror-pairs.mjs --strict` now exits 0 with only `PluginsPresenter.{js,mjs}` remaining (the `.js` is Vite-canonical per `vite.config.mjs` `staticFilesPlugin`). Follow-up: `PluginsPresenter.mjs` retirement is out of scope for Phase 8b (it's a separate decision because the `.js` is the canonical browser form, not a mirror).

See ARCHITECTURE.md §10 row 8b (now ✅ SHIPPED) for the parallel/co-located roster of `GearLogicManagerComponent.js`, `AdviceEngine.js`, `Component_Inspiration.js`, and `WeatherProcessingService.js` retirements in the same Phase 8b pass (~4,747 lines total duplication removed across the 5 files).
