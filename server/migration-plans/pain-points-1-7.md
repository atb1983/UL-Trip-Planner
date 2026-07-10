# Phase 25 — pain point sweep (ARCHITECTURE.md §1.2)

**Owner:** TBD
**Status:** Plan drafted; PR-A cache bullet resolved this turn (`Utils/Cache.mjs` docstring now carries a `Cache vs session-state taxonomy` block + stale `server/gas-shim.js` reference scrubbed since gas-shim.js was deleted in Phase 24 / PR 5). The 6 remaining pain points are scoped below and queued.

---

## Status table

| # | Pain point | Status | LOC est | PR id | PR order |
|---|------------|--------|---------|-------|----------|
| 1 | Cache is just an in-process Map | ✅ **ADDRESSED** Phase 25 | ~15 doc | (this turn) | ship-now |
| 2 | JSON5 fixtures drift risk | 📋 **DEFERRED-PLAN** | ~80 | PR-A | ship-now |
| 3 | localStorage central API | 📋 **DEFERRED-MULTI-TURN** | ~900 across 20+ files | PR-B + PR-C | mid-pack |
| 4 | No theme tokens as CSS variables | 📋 **DEFERRED-MULTI-TURN** | ~400 HTML + ~80 JS | PR-D | mid-pack |
| 5 | Self-host fonts (drop Google Fonts) | 📋 **DEFERRED-PLAN** | ~25 HTML + asset files | PR-E | ship-now |
| 6 | a11y is ad-hoc (focus trap + live region + skip link) | 📋 **DEFERRED-PLAN** | ~250 HTML + ~150 utility | PR-F + PR-G | ship-now |
| 7 | No service worker / offline-first | 📋 **DEFERRED-MULTI-TURN** | ~1500+ JS + config | PR-H+ | out-of-scope Phase 26+ |
| — | i18n (catalog, `t()`, locale detection) | ⏭️ **SKIPPED per user this turn** | n/a | — | — |

`DEFERRED-PLAN` items (PR-A, PR-E, PR-F, PR-G) are shippable in 1-2 turns each. `DEFERRED-MULTI-TURN` items (PR-B/C, PR-D, PR-H+) need their own dedicated sweeps.

---

## PR-A — JSON5 fixture unification

**Scope:** `server/json5-loader.js` is the canonical parser (strips comments + trailing commas via regex + uses `new Function('return (' + objLit + ');')`). The "two load paths" is misleading — `server/json5-loader.js` is the *same* module called both from Node (`require`) and from browser (via `await import('./server/json5-loader.js')` in `public/Config.mjs`). The actual divergence is `server/build-html.js` inlining JSON5 SOTs to `<script>window.X = {...};</script>` tags for browser pages that don't import `Config.mjs` directly. Drift happens when someone edits `fixtures/*.json5` but forgets to mint a fresh inline script — the canonical loader picks up the edit but the inlined script in the served HTML still has the stale value.

**Files touched:**
- `server/build-html.js` — replace the inline-script generator with a `JSON.stringify(loadJson5Config(...))` call so both sides go through the same parser.
- `fixtures/score-thresholds.json5` — strip the "Config.js mirror must be regenerated" warning comment per `server/build-html.js` winning the load path.
- `fixtures/weather-gear-config.json5` — same treatment; add a Phase-25 status stamp.
- `fixtures/nutrition-config.json5` — same treatment.
- `server/server.js` — confirm the warm-cache warmup path (already reads via `getNutritionConfig()` → shared loader).
- 1-line change in `vite.config.mjs#fragmentsEmitPlugin` if fragments currently inline JSON5 separately — verify + unify.

**Approach:**
1. Audit every JSON5 read site: server-side (`require('./json5-loader')`) and client-side (`<script>window.X = ...</script>` in HTML).
2. For each inlined script, route the value through the canonical loader's `loadJson5Config(filePath).raw` (or equivalent `toString`-equivalent helper that returns the object literal string).
3. Delete any "do not forget to regenerate" warnings from `fixtures/*.json5` headers.
4. Add a CI smoke: parse every `fixtures/*.json5` once, compare the toString'd object literal against any inlined `<script>` content in the served HTML. Drift → CI fails.

**Acceptance criteria:**
- `fixtures/*.json5` edited → served HTML reflects the change without manual regen.
- No inlined `<script>` content for JSON5 configs anywhere except in `server/build-html.js`'s reader.
- CI drift-check script `scripts/check-inline-json5-drift.mjs` running on `pre-commit` (already-installed hook path).
- `node --check` clean.

---

## PR-B + PR-C — localStorage central API

**Scope:** 993 `localStorage.` occurrences across 20+ files. Names like `trip_dialed_gear_draft_v3` sprinkled; legacy `trip_dialed_*` namespace pattern with no central registry. Refactor goal: one `public/js/Storage.mjs` namespace with a typed key registry, every consumer routes writes/reads through it.

**Files touched (split across 2 PRs to keep each mergeable):**

### PR-B (foundation)
- `public/js/Storage.mjs` (NEW, ~120 LOC) — define `Storage.gear.getDraft()`, `Storage.gear.putDraft()`, etc. + a key registry that imports names from constants + version-tagged migrations.
- `public/js/storage-keys.mjs` (NEW, ~40 LOC) — single source of truth for key names + version suffixes.
- 1 reference call site per category rewritten as proof of concept (e.g. `Component_LogicTuner.html` and `Component_AllGearManager.html`).
- `public/js/api.service.mjs` — minor: any internal localStorage read/write routes through Storage.

### PR-C (rollout)
- Sweep every `localStorage.setItem` / `localStorage.getItem` / `localStorage.removeItem` call site (993 references / 20+ files) into the Storage namespace.
- Add a per-key version migration helper so renaming a key from `v3` → `v4` automatically copies the old value forward.
- Drop the ad-hoc key-prefix strings in favor of the registry.

**Files touched (representative — actual list is ~20 files):**
1. `Wizard_TripSetup.html`
2. `Step_Dashboard.html`
3. `Component_LogicTuner.html` (proof of concept in PR-B)
4. `Component_AllGearManager.html` (proof of concept in PR-B)
5. `Component_CrewQuickEditor.html`
6. `Component_GearPreviewOverlay.html`
7. `Client_MissionSetup.html`
8. `Client_UI_Interaction.html`
9. `Client_QuickEditors.html`
10. `Client_Journal.html`
11. `Dialog_SavedLocation.html`
12. `global.js` / `app.init.mjs` (boot-time preference rehydration)
13. `loader-tips-content.mjs` (LOADER state)
14. ~7 more

**Approach:**
1. Enumerate every key name in current call sites → build the registry.
2. Implement `Storage.{namespace}.{action}` shape via ESM (or `window.Storage` global for inline-script callers).
3. Migrate one category end-to-end (gear drafts).
4. Run a smoke test: load a page that writes draft gear, reload, verify the draft survives via the new path.
5. Sweep remaining call sites category-by-category.

**Acceptance criteria:**
- Zero raw `localStorage.{setItem,getItem,removeItem}` calls anywhere outside `Storage.mjs` / `storage-keys.mjs`.
- All keys registered in `storage-keys.mjs` with explicit version suffix.
- Smoke tests for each migrated category.
- `npm test` continues to pass; browser smoke (`chromium-headless` load of `localhost:3000` + a write/reload cycle) verifies draft state survives.

---

## PR-D — Theme tokens → CSS variables

**Scope:** `THEME.PALETTE` is a JS object, but HTML inline styles use `rgba(...)` literals directly. Result: switching palettes means rewriting hundreds of inline color strings + a re-render of every component.

**Files touched:**
- `Theme.mjs` — new `THEME.toCssVars()` exports a single `:root { --theme-X: <rgba or hex>; ... }` block.
- `Styles.html` (or a new `Styles.theme-tokens.html` partial) — inject the `:root` block at boot from `THEME.toCssVars()`.
- Every HTML file that uses `style="color: <rgba literal>"` or `background:<hex>` — swap the literals for `var(--theme-X)`.
  - Estimated: ~400 inline style edits across `Dialog.html`, `Dialog_SavedLocation.html`, `AstroEventsDialog.html`, `LunarPhaseDialog.html`, `SettingsDialog.html`, `Component_*.html`, ~10 other files.

**Approach:**
1. Survey every `rgba(...)` / `#XXYYZZ` literal in inline styles.
2. Build the `--theme-X` registry in `Theme.mjs` (named tokens: `--theme-bg-primary`, `--theme-fg-primary`, `--theme-accent-blue`, etc.).
3. Generate the `:root` injection at boot.
4. Grep-replace inline literals with `var(--theme-X)`. Script this — no manual edits.
5. Verify theme-switching UX end-to-end (manually flip a palette and confirm colors flip without re-rendering).

**Acceptance criteria:**
- Zero raw `rgba(...)` lives in HTML inline styles.
- Theme-switching changes colors without a full re-render.
- `THEME.PALETTE` coexists with the CSS-var generation as the source-of-truth.

---

## PR-E — Self-host fonts (drop Google Fonts `<link>`)

**Scope:** 5 HTML files import fonts via `https://fonts.googleapis.com/...` — `Login.html`, `ForgotPassword.html`, `ResetPassword.html`, `Landing.html`, `public/landing.html`. Two distinct URL patterns (auth pages share one; landing pages share another) all loading Inter + Outfit (SIL OFL).

**Files touched:**
- `assets/fonts/Inter-Variable.woff2` (NEW — bundled binary)
- `assets/fonts/Outfit-Variable.woff2` (NEW — bundled binary)
- `assets/fonts/README.md` (NEW) — provenance + license declaration (Inter + Outfit are SIL OFL → redistribution OK).
- `Styles.html` (NEW `@font-face` declarations for the two families).
- `StylesBriefing.html` (NEW `@font-face` declarations if it uses Inter/Outfit; else no change).
- `Login.html`, `ForgotPassword.html`, `ResetPassword.html`, `Landing.html`, `public/landing.html` — drop the `<link rel="stylesheet" href="https://fonts.googleapis.com/...">` lines; the `@font-face` block in `Styles.html` is now the only loader.

**Approach:**
1. Download Inter + Outfit Variable woff2 from rsms.me (Inter) or the Google Fonts mirror at fonts.bunny.net (privacy-focused CDN with the same hosted files). Verify SHA-256 against the official repo.
2. Save to `assets/fonts/`.
3. Add `@font-face` declarations to `Styles.html` referencing the relative paths.
4. Strip the Google Fonts `<link>` tags from the 5 HTML files.
5. Verify in browser: FOUT is now flash-of-invisible-text (FOIT) for the duration of the font download, OR no FOUT at all if the system fallback (`system-ui, sans-serif`) is acceptable for the interim.

**Acceptance criteria:**
- Zero references to `fonts.googleapis.com` or `fonts.gstatic.com` in any HTML file.
- Browser smoke: load each of the 5 pages, confirm Inter + Outfit render visibly (network tab in DevTools shows local `/assets/fonts/*.woff2`).
- `Licenses` README documents the SIL OFL attribution per the Inter + Outfit license.
- `npm test` still passes (the change is template-side only, no Node tests affected).

---

## PR-F + PR-G — a11y polish

**Scope:** 17 modal dialog files lack focus-trap; toasts/insights lack `aria-live`; `Wizard_TripSetup.html` + `Landing.html` lack skip-to-content links.

### PR-F (foundation)
- `public/js/focus-trap.mjs` (NEW, ~150 LOC) — utility that listens for Tab/Shift+Tab inside an element, wraps focus at the boundary. Honors `inert`, `disabled`, `tabindex="-1"`.
- `public/js/live-region.mjs` (NEW) — `LiveRegion.announce(msg)` creates a single `aria-live="polite"` element, used to broadcast non-modal notifications (toasts, gear-log progress, score updates).
- `public/js/skip-link.mjs` (NEW) — one-line helper that injects `<a href="#main-content" class="skip-link">Skip to content</a>` at the top of `<main>` containers, plus the matching `id="main-content"` on each `(your app's main container)`.

### PR-G (rollout to 17 modals)
Apply the focus-trap utility to:
- `Dialog.html`
- `Dialog_SavedLocation.html`
- `AstroEventsDialog.html`
- `LunarPhaseDialog.html`
- `SettingsDialog.html`
- `Component_LogicTuner.html` / `public/fragments/logic-tuner.html`
- `Component_AllGearManager.html` / `public/fragments/all-gear-manager.html`
- `SyncDialog.html`
- `SocialShareCard.html`
- `LunarPhaseDialog.html` (already counted above but listed for completeness)
- `GearEditDialog.html`
- `ApiKeyManager` (now a Preferences sub-dialog)
- 5 more partials / fragments

Apply the live-region helper to every toast/insight surface in `Component_NotificationCenter.html` + wherever `Toast.show(...)` is called from `Client_MissionSetup.html`'s score/weather/briefing flows.

Apply the skip-link to `Wizard_TripSetup.html` + `landing.html` + any other entrypoint that wraps `<main>`.

**Acceptance criteria:**
- Manual screen-reader test (NVDA / VoiceOver / Orca): focus cycles within each modal, doesn't escape. Skip-to-content moves focus to `<main>`.
- Tab key cycles inside each modal, first focusable element receives focus on open.
- Toasts surface via `aria-live="polite"`.
- axe-core accessibility audit: zero violations per page.

---

## PR-H+ — Service worker / offline-first

**Scope:** Massive. Out of scope for the Phase-25 sweep — Phase 26+ dedicated effort.

**Sketch:**
- `public/service-worker.js` (NEW, ~300 LOC) — cache-first strategy for static assets, network-first for `/api/rpc`, background sync for trip logs.
- `client_registerServiceWorker()` call in `app.init.mjs`.
- Manifest updates (`assets/site.webmanifest`) for "Add to Home Screen".
- Conflict resolution for offline-trip-log writes.
- 5+ PRs to ship responsibly.

Track separately in `server/migration-plans/offline-first.md` when in scope.

---

## Sequencing recommendations

The Phase-25 PR sequence below assumes each PR is independently mergeable (revert-friendly) and that the dev prefers shipping concrete wins over visual flash.

1. ✅ **PR-Z (this turn): Cache docstring taxonomy** — landed.
2. 🟢 **PR-E (next turn): Self-host fonts** — smallest, isolated, almost zero risk.
3. 🟢 **PR-A: JSON5 fixture unification** — adds a CI drift guard; lands a tiny Tools upgrade.
4. 🟢 **PR-F: a11y utility foundation** — public/js/focus-trap.mjs + live-region + skip-link.
5. 🟡 **PR-G: a11y rollout across 17 modals** — applied incrementally; each modal = one commit.
6. 🟡 **PR-D: Theme tokens** — HTML-heavy, can run in parallel with PR-G via non-overlapping HTML files if scope is well-bounded.
7. 🟠 **PR-B: localStorage foundation** (Storage.mjs + storage-keys.mjs + 2 reference sites).
8. 🔴 **PR-C: localStorage full rollout (993 sites)** — the largest PR; staging recommended.
9. ⏭️ **PR-H+: Service worker** — defer to Phase 26+ dedicated sweep.

Visual markers: 🟢 trivial | 🟡 medium | 🟠 meaningful | 🔴 major.

---

6. **scripts/check-inline-json5-drift.mjs in Vite dev mode?** Vite fragmentsEmitPlugin re-emits  tags during HMR — drift-check should ideally skip Vite-served dev pages and only run against  + production-built . Worth adding a  flag or auto-detect via env.
1. **localStorage migration strategy in PR-B/C.** Two patterns possible:
   - **Compatibility-first**: read both old key + new key on read; write both. Drop read from old key after a release cycle.
   - **Cold-cutover**: read only new key; on miss, check old key + migrate. Same result, less window of duplicate write traffic.
   Default to **compatibility-first** (cost: 2 writes per page-load for one cycle; switch to cold-cutover after grace period).

2. **Theme tokens strategy in PR-D.** Generate `:root` at boot OR ship them as a build-time asset?
   Default to **build-time static asset** so the page doesn't pay the THEME-eval cost at runtime; trade-off is that theme-switching triggers a re-render at runtime via class swap (acceptable per the user's "Switching themes means a re-render of every component" acceptance criterion).

3. **Self-host font CDN strategy.** Bundled binary in `assets/fonts/` assumes the app is self-hosted; if a CDN front (CloudFront, BunnyCDN) is added later, the woff2 paths flip from relative to absolute. Should pre-stage that?

4. **a11y modals order in PR-G.** Apply to critical-path modals first (SettingsDialog, all-gear-manager, logic-tuner) → less critical (export/import dialogs) → least critical (one-off confirmations). 17 modals is too many for a single PR; split into 3 PRs by criticality.

5. **i18n skip scope.** User excluded this turn. Future Phase-26+ should consider: catalog shape (JSON+ICU MessageFormat vs custom), locale-persistence path (URL ?lang= vs Accept-Language), and the 10+ files referencing "locale" that the bullet mentioned.

---

## References

- `ARCHITECTURE.md` §1.2 (this plan references + tracks status from there).
- `Utils/Cache.mjs` (this-turn docstring update ships here).
- `server/build-html.js` (PR-A consolidation target).
- `public/Config.mjs` (PR-A consumer reference).
- `Theme.mjs` (PR-D source of palette truth).
- `Fixtures/score-thresholds.json5` (PR-A drift warning site).
- `server/json5-loader.js` (PR-A canonical parser).
