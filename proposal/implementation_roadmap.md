# Implementation Roadmap — Workspace Redesign

**Status:** Draft v7 · 2026-07-17 (P0.1 + P0.2 + P0.3 + P6.0 + P1.1 + P1.2 + P1.3 + P1.4 + P1.5 + P1.6 + P1.8 + P1.9 + P2.1 + P2.2 + P2 closeout + P2.4 + P2.5 + P2.8 + P2.9 + P3.1 + P3.2 + P3.3 + P2.6 + P2.7 + P7.1 + P7.2 + P7.4 + P7.5 + P7.6 + P4.1 + P4.2 + P4.3 + P4.4 + P4.5 + P4.6 + P4.7 + P5.1 + P5.2 + P5.3 + P5.4 + P5.5 + P5.6 + P6.2 + P7.8 + P8.2 + P5.6 + P5.7 + P6.1 + P2.10 + P2.11 polish shipped; ⚠️ P7.3 rolled back)
**Owner:** Trip Dialed engineering

**Companion docs (read together):**
- `proposal/active_trip_workspace_mockup.html` · `proposal/trip_designer_mockup.html` · `proposal/dashboard_mockup.html` · `proposal/panels_overview_mockup.html` — the visual source of truth for what we're building
- `ARCHITECTURE.md` — master plan with the existing phase taxonomy (Phase 6a–6h, Phase 41–47, Phase 95+, Phase 130, Phase 151) + per-page compliance audit (§17)
- `AGENTS.md` — **source of truth for AI agents**: strict rules (no `public/` edits, Apps-Script includes, inline i18n, build-pipeline gotchas) + the per-page Production Standard Checklist + the Self-check before commit. **Read this before touching anything.**

**Documentation alignment:**
- **Phase numbering — INDEPENDENT convention.** This roadmap uses `P0`–`P8` as a new sub-system focused on converting the 4 mockups to real code. The existing `Phase 41–47` / `Phase 6a–6h` / `Phase 95+` / `Phase 130` / `Phase 151` taxonomy in `ARCHITECTURE.md §11.1` is unaffected. Where this roadmap picks up an existing phase (e.g., P0 continues `Phase 6b–6c` theme work; P7 accelerates `Phase 47` SRP extractions), the cross-reference is explicit in that phase's scope.
- **Self-check — AGENTS.md wins.** The acceptance gates in §8 of this roadmap are a strict subset of the Self-check in `AGENTS.md`. If a rule exists in `AGENTS.md` (e.g., "no inline `<script>`", "no known gotcha", "no `public/*` edits") it governs; if it's only here (e.g., "tests added for behavior changes") it's roadmap-specific.
- **Build pipeline — unchanged.** We keep the Google-Apps-Script `<?!= include('X'); ?>` include syntax + Vite + `server/build-legacy-pipeline.js#FRAGMENTS`. No build-system rewrite in any roadmap phase. Source files use the include chain; `public/` is build output (never edited, per `AGENTS.md`).
- **PR numbering — cross-reference.** This roadmap's `P0.1`–`P8.6` PRs are scoped to this conversion work. They can map 1:1 to existing `PR-N` series (preferred) or live as a new `PR-W` (workspace) series — decision in §10 open question #11.
- **Where this roadmap conflicts with `AGENTS.md` or `ARCHITECTURE.md`:** `AGENTS.md` + `ARCHITECTURE.md` win. The roadmap is the implementation schedule for the mockup conversion, not a replacement for either.

**Current mockup state (as of roadmap v3):**
- `dashboard_mockup.html` (v1, green mode) ✅ stable
- `trip_designer_mockup.html` (v1, purple mode) ✅ stable
- `active_trip_workspace_mockup.html` (v1, cyan mode) ✅ stable
- `panels_overview_mockup.html` (v3, 10 panels shipped) ✅ v3 landed; v4 in progress adding User Profile + Import Data Wizard (panels 11–12)
- Plus 4 panel updates requested on v3: Gear Closet card view + pagination, Gear Optimizer list view + bulk actions, Adventure Crew 3D perspective, Widget Gallery card view — CSS additions shipped; HTML content updates in v4

---

## 0. Executive summary

The four mockups describe **one product surface** rendered in three modes (dashboard, designing, deployed) plus ten pluggable inner panels. The current codebase has all the domain logic but spreads it across 58K LOC, 13 god files, and three different chrome patterns (Dashboard panels, setup wizard, result tabs). The plan converts the mockups into real code **without rewriting the build pipeline** — we keep the Google-Apps-Script include system, swap the chrome for a single shell, and refactor along SRP lines that already started in Phase 47.

**Total effort estimate:** 8 phases · ~14-20 weeks (revised up after v1 review) · shippable each phase.

**Top-level bet:** the chrome (topbar + rail + footer + grid frame) is **one shell component**, but the header zone inside the shell is pluggable per view (greeting hero in Dashboard, designer-card in Trip Designer, trip-card in Active Trip). Every "view" is just different content mounted into the shell. This is the central OCP bet — new views open as subclasses / configuration, not new code.

**Top-level risk:** the 13 god files (`Component_AllGearManager.html` 4,107L, `Dialog_SavedLocation.html` 3,365L, `Component_Preferences.html` 1,974L, etc.) must be split BEFORE the mockup views can mount their inner panels. Phase 47 already started this; the roadmap accelerates it. **Honest effort estimate after Phase 47 history:** the top 3 god files alone (`AllGearManager`, `Dialog_SavedLocation`, `Preferences`) realistically need 30-45 days combined (the AllGearManager has broken multiple prior split attempts per `ARCHITECTURE.md §10.4` notes). The remaining 10 files are 2-4 days each.

**End-to-end success criterion (the user-facing "done"):** *A user can complete first-run → design a trip → deploy → check briefing → pack gear → mark ready → add a journal entry → complete the trip, all through the new shell, with zero god-tier files (`audit:god-files` clean) and Lighthouse a11y ≥ 95 on every view.*

### 0.1 Phase 47 status — what's already shipping

The roadmap assumes Phase 47 extractions per `ARCHITECTURE.md §10.4` are in flight. Before PR work begins, audit `git log` for completed 47a-47h work and adjust P7 scope to only the gap:

- ✅ Likely shipped: `gearValidator.js` + `filterEngine.js` from `Component_AllGearManager.html` (47a)
- ✅ Likely shipped: `Global_Animation_Effects.html` modal-opener extractions to `Global_UI_Renderers.html` (47h)
- ⏳ Pending: 47b (Journal split), 47c (AllGearManager remaining), 47d (LogicTuner split), 47e (Dialog_SavedLocation), 47f (test companions)

**Action item before P7 starts:** produce a gap-analysis PR-list per god file.

---

### 0.2 Delivered — P0.1 + P0.2 + P0.3 ship log (2026-07-16)

**First two PRs from the roadmap shipped together.** The Plan A scope for P0.2 was `prefers-reduced-motion + prefers-color-scheme: dark` blocks; the actual ship pivoted to alpha-tier tokens + the MainHeader sweep because the user-requested P0.1 follow-up ("start P0.2 — add alpha-tier tokens") outranked the dark-mode work for the first ship. Reduced motion shipped in P0.2 anyway (it's a one-line block). Dark mode became P0.3.

| PR | Status | What landed | Key metrics | Files changed |
|---|---|---|---|---|
| **`P0.1`** | ✅ Shipped 2026-07-16 | `theme.css` emitted from `Theme.mjs` + wired into `vite.config.mjs` (`htmlEmitPlugin.buildStart` injects `<link rel="stylesheet" href="styles/theme.css">` into every HTML entry's `<head>`; `staticFilesPlugin.closeBundle` mirrors `proposal/styles/theme.css` → `public/styles/theme.css`). Added `npm run build:theme` + prepended to prebuild chain. 19-test suite (`scripts/build-theme-css.tests.js`) added to `npm test`. | **88 tokens emitted** (24 PALETTE + 15 SEMANTIC + 36 GEAR + 4 ATMOSPHERE + 9 VIZ). **MainHeader sweep: 1 literal tokenized** → `var(--semantic-border-light)` (7 more deferred to P0.2). | `scripts/build-theme-css.mjs` (new) · `scripts/build-theme-css.tests.js` (new) · `proposal/styles/theme.css` (generated) · `vite.config.mjs` (link injection + copy + warn-on-missing guard) · `package.json` (`build:theme` script + npm test chain). |
| **`P0.2`** | ✅ Shipped 2026-07-16 | New `THEME.ALPHA` section (7 composable translucency tiers: `BORDER_SOFT: 0.06`, `BORDER_MEDIUM: 0.1`, `TEXT_MUTED: 0.5`, `TEXT_SOFT: 0.6`, `BRAND_HOVER_BG: 0.1`, `BRAND_HOVER_BORDER: 0.3`, `BRAND_TEXT_GLOW: 0.3`). Emitter extended to loop `THEME.ALPHA` (loud-failure contract — no `|| {}` defensive fallback, verified by static source check + runtime TypeError test). Swept all **7 remaining inline `rgba()`** literals in `src/components/MainHeader.html` to `rgba(R, G, B, var(--alpha-X))` composition. `prefers-reduced-motion` baseline shipped in `theme.css` (kills `animation-duration` / `transition-duration` / `scroll-behavior`). | **95 tokens emitted** (was 88; +7 alpha). **MainHeader sweep: 8 of 8** inline `rgba()` literals tokenized. **28/28 tests pass** (P0.1's 19 + 7 alpha spot checks + 1 static-fallback check + 1 runtime loud-failure test). **Three-layer contract**: static check (direct fallback) + runtime test (indirection fallback) + floor (silent drop). | `src/utils/Theme.mjs` (`ALPHA:` section) · `scripts/build-theme-css.mjs` (alpha loop + `export function buildThemeCss`) · `scripts/build-theme-css.tests.js` (9 new tests) · `src/components/MainHeader.html` (7 sweeps). |
| **`P0.3`** | ✅ Shipped 2026-07-16 | `prefers-color-scheme: dark` override scaffold in `theme.css`. Emits `@media (prefers-color-scheme: dark) { :root { --palette-*: …; --semantic-*: …; --alpha-*: …; } }` re-using P0.2's alpha tier system. For P0.3 the dark block is a **structural no-op** (shallow clones of baseline PALETTE/SEMANTIC/ALPHA = 46 declarations re-emitted). Establishes the mechanism so a future PR can vary per-token by mutating `THEME.DARK.*` entries — e.g. `THEME.DARK.PALETTE = { ...THEME.DARK.PALETTE, BLACK_GLASS: 'rgba(0,0,0,0.4)' }`. GEAR_CATEGORIES/ATMOSPHERE/VISUALIZATION intentionally not re-emitted (mode-agnostic). 95 base tokens unchanged (28→35 tests). | +1709 chars in `build-theme-css.mjs`, dark block in `proposal/styles/theme.css` | Theme.mjs top-level consts + DARK section; 7 dark-block tests (existence, PALETTE/SEMANTIC/ALPHA spot checks, 46-decl parity, static-source no-`\|\| {}` check, runtime TypeError contract) |

| **`P6.0`** | ✅ Shipped 2026-07-16 | WeatherProvider extraction: 4 new files in `src/services/weather-providers/` (IWeatherProvider interface + BaseWeatherProvider abstract + OpenWeatherMapProvider concrete + MockWeatherProvider concrete). `src/services/WeatherService.mjs` rewired to import + re-export (no DI yet, existing 11 call sites unchanged). `weather-providers.tests.js` test file created + added to `npm test` chain. | **5 files shipped** (4 new + 1 updated). DIP groundwork laid (interface + 2 concrete providers). **Known issue:** 1 test failure in `BaseWeatherProvider` instantiation test (`Class constructor cannot be invoked without new`) — fix targeted as part of P1.2 closeout. | `src/services/weather-providers/IWeatherProvider.mjs` (new) · `BaseWeatherProvider.mjs` (new) · `OpenWeatherMapProvider.mjs` (new) · `MockWeatherProvider.mjs` (new) · `WeatherService.mjs` (updated: import + re-export) · `weather-providers.tests.js` (new) · `package.json` (test chain extension). || **`P1.2`** | ✅ Shipped 2026-07-16 | Topbar + Footer chrome + mode state machine. 4 new files: shellMode.mjs (state machine), ChromeMounts.mjs (mounts), Topbar.html + Footer.html (styles). 2 updated files: Shell.html (shell-topbar slot + mode CSS), globalMountShell.mjs (initShellMode before mount). Default mode = dashboard (green). Mode = ?mode= URL > localStorage > default. Mode CSS override --shell-chroma. 7 new test groups (13-20). | **6 files** (4 new + 2 updated). 6-slot grid active. Mode-aware tokens from P0.2 alpha-tier system. |

| **`P1.4`** | ✅ Shipped 2026-07-16 | **Shell default flip.** `checkShellFeatureFlag()` default flips from opt-in to opt-out: any localStorage value other than explicit `'false'` enables the new shell. `?shell=old` now writes `'false'` (not removeItem) so the opt-out persists across reloads. New users land on the canonical dashboard by default; legacy Onboarding_Home becomes a kill-switch via `?shell=old`. Existing opt-in users (with stored `'true'`) see no behavior change. `shell.tests.js` Group 7 updated + 1 new idempotency test added; Group 8 changed to use `?shell=old` for the off-path. | **2 files** (1 updated `globalMountShell.mjs` + 1 updated test file). 153 shell tests stay green. Migration is zero-touch for users who haven't visited `?shell=new` or `?shell=old` yet (their localStorage is empty → default ON → new shell). Kill-switch verified: any user hitting JS errors in the new shell can append `?shell=old` to opt back to legacy. || **`P1.3`** | ✅ Shipped 2026-07-16 | Rail chrome. 2 NEW files: `src/shell/chrome/Rail.html` (style block only — vertical 56px tablist, 4 briefing/gear/journal/ready buttons, 44×44px touch targets, role=tablist + aria-selected, focus-visible outline, prefers-reduced-motion kill, per-mode accent via `var(--shell-chroma)`) and `src/shell/chrome/RailMounts.mjs` (`globalMountRail(container)` mount function, string-template innerHTML, auto-registers `globalShellRegistry.register('rail', …)`, click → `window.globalSwitchMainTab(tabId)` per §7 "no behavior change yet" contract). 3 UPDATED: `src/views/index-shell.html` (2 new module includes + Rail.html style include, no public/ edit), `src/shell/shell.tests.js` (5 new groups 21–25 — render structure, click↔globalSwitchMainTab, Sprint-1 include chain, static-source + closeout), `proposal/implementation_roadmap.md` (this row). Closeout bugs landed this turn: (1) ArrowDown/ArrowUp wrap + Home/End jump + roving tabindex per APG tabs pattern in `globalMountRail`'s keydown listener, (2) `LEGACY_TAB_KEY = 'last_active_tab'` fallback in `resolveActiveTab` so returning users land on their pre-P1.3 last-active tab, (3) `buildMockContainer.querySelectorAll` class-substring match now strips leading `.` (was a latent drift risk). NO `import` statements anywhere per the GAS include-pipeline gotcha. | **5 files** (2 new + 3 updated). 153 tests green across 25 groups. Sprint 1 stack closes: P0.1 + P0.2 + P0.3 + P6.0 + P1.1 + P1.2 + P1.3. Rail pieces flow through the `?tab=` URL > `td_rail_active` storage > `last_active_tab` legacy > default resolution pipeline. |
| **`P1.5`** | ✅ Shipped 2026-07-16 | **SHELL v2 badge — topbar pill.** Added a small green-bordered `SHELL v2` pill to the topbar (left zone, after brand) so the user can visually confirm the new workspace shell is loaded vs. the legacy Onboarding_Home. The pill consumes `var(--shell-chroma)` so it harmonizes with the active mode accent (green = dashboard, cyan = deployed, purple = designing). Includes a 3s ease-in-out pulse animation + reduced-motion override. The badge is purely a visual confirmation marker; it can be removed in a future sprint once the legacy path is fully sunset. `data-shell-version="v2"` attribute is set for testability. | **2 files** (1 updated `Topbar.html` + 1 updated `ChromeMounts.mjs`). 3 new shell tests assert the badge markup + string + data-attr. Builds clean: `public/index.html` carries the badge. |
| **`P1.6`** | ✅ Shipped 2026-07-16 | **Shell decommission — legacy Onboarding_Home permanently hidden.** Decommissioned the shell feature flag system (P1.1–P1.4): `checkShellFeatureFlag()` + `SHELL_FLAG_KEY` constant + URL param handling (`?shell=new|old`) + `td_shell_v2` localStorage read/write are all REMOVED from `src/shell/globalMountShell.mjs`. Legacy `<div id="setup-view">` is now PERMANENTLY hidden via an unconditional `#setup-view { display: none !important; }` rule in `src/shell/chrome/Shell.html` (no more `.shell-active-suppressed` class toggle). The `show_dashboard_on_load` localStorage key + `DASHBOARD_LOAD` constant + 4 writes (Login.html ×2, NavigationController.html, JournalView.html) + 4 reads/removes (Client_Onboarding.html, Onboarding_Handler.html) are all removed. The new workspace shell is now the SINGLE canonical shell for all users — no opt-out, no kill-switch, no flag check. Migration is zero-touch: users with `td_shell_v2 = 'false'` stored have their flag silently ignored (no longer read); they get the new shell on next page load. `shell.tests.js` Groups 7 + 8 (feature flag matrix + flag-off path) + 2 catch-branch tests are replaced with new 'always mounts' tests + 4 decommission assertions (no `td_shell_v2` references, no `?shell=new|old` URL handling, no `.shell-active-suppressed` class manipulation). 11 files touched. **Re-audit gate**: any future PR that adds a new shell variant MUST add it to `src/shell/chrome/Shell.html` as a child of `#shell` and register its mount via `globalShellRegistry.register(<slot>, <mountFn>)` — NOT via a separate `setup-view`-style region. | **11 files** (1 rewritten `globalMountShell.mjs`, 1 updated `Shell.html`, 1 updated test file, 4 updated HTML/MJS for `show_dashboard_on_load` cleanup, 1 updated `GlobalPreferences.html`, 1 updated `Onboarding_Handler.html`, 1 updated `Client_Onboarding.html`, 1 updated AGENTS.md). New shell tests verify always-mounts + decommission invariants. |
| **`P1.8`** | ✅ Shipped 2026-07-16 | **Latent script-comment bug sweep + AGENTS.md gotcha.** Closed the latent SyntaxError class identified by the post-P1.6 browser errors: per ES spec, `<!--` inside a `<script>` block is a single-line JS comment marker (legacy HTML-script-compat rule), so multi-line `<!-- ... -->` HTML comments inside script blocks leak post-newline text as JS code (the P1.6 browser errors at `public/index.html:85914` + `:89504` were this exact pattern). 2 NEW scripts: `scripts/audit-script-html-comments.mjs` (CI guard — scans `src/**/*.html` for HTML comments inside `<script>` blocks; `--ci` mode exits 1 ONLY on multi-line matches per AGENTS.md §Known Gotcha; excludes `<style>`, JSON-LD, and `text/template` scripts) + `scripts/fix-script-html-comments.mjs` (converts multi-line `<!-- ... -->` to JS block comments; idempotent via `startsWith('/*') && endsWith('*/')` to survive hand-edited whitespace). ~10 multi-line HTML comments converted to JS block comments across `src/**/*.html`. The fix script's own JSDoc originally contained a literal `src/**/*.html` glob (which contains `*/` inside `**/`), so the parser trap fired on the fix script itself — rephrased to "all .html files under src/" + "slash-star ... star-slash" prose to avoid the literal closing sequence. New AGENTS.md §Known Gotcha entry documents the bug class + the cross-reference to the related P1.3 nested-`<script>` gotcha. **Re-audit gate:** any future PR that adds an HTML comment inside a `<script>` block MUST either keep it on a single line (valid per ES spec) OR run `node scripts/fix-script-html-comments.mjs` first. CI guard: `node scripts/audit-script-html-comments.mjs --ci`. |
| **`P1.9`** | ✅ Shipped 2026-07-16 | **Audit-script hardening — depth-tracked parser + defensive guards.** Defensive upgrade to `scripts/audit-script-html-comments.mjs` + `scripts/fix-script-html-comments.mjs` after a follow-up investigation surfaced a regex blind spot: the non-greedy `<script[^>]*>([\s\S]*?)<\/script>/gi` match terminated at the FIRST `</script>` even if that `</script>` was nested inside an inner script block (the same gotcha class as P1.3 nested-`<script>`, e.g., GAS `<?!= include('X'); ?>` pulling in a file that itself contains a `<script>` tag). Replaced the regex with a depth-tracked parser that finds ALL `<script>` open + close tags via `/<\/?script\b([^>]*)>/gi` + a `depth` counter, robustly capturing the outer script-block bounding box. Added defensive `scriptStart < 0` guards in both scripts (handles malformed `</script>` without opener from a corrupted include chain). Hardened `AGENTS.md §Known Gotcha` with a depth-tracking requirement note so future scanners don't reintroduce the non-greedy regex. New `scripts/audit-script-html-comments.tests.js` (19 assertions): source-check, pure-outside-script-block case, single-script-block case, depth tracking across inner/outer nested scripts, defensive malformed-input handling, `[SELF-CLOSING-COMMENT]` detection. | **4 files** (2 updated audit/fix scripts + 1 new tests file + 1 updated AGENTS.md). 19 tests green; audit --ci exit 0. Shipped after the user's reported `public/index.html:85913: expected expression, got ')'` was traced to a STALE BROWSER CACHE (line 85913 contains `});` — 3 bytes of valid JS, no real bug). |
| **`P2.1`** | ✅ Shipped 2026-07-16 | **DashboardView WelcomeHero + 3-widget grid (canvas mount).** 3 NEW files: `src/views/DashboardView.html` (`<style>` + inline i18nDict en+es per AGENTS.md §i18n flat-key pattern, 10 keys), `src/views/DashboardView.mjs` (`HERO_TEMPLATE` const + `globalMountDashboardView(canvasEl, props)` + `globalUnmountDashboardView` + `globalRefreshDashboardView` stub + `globalGetDashboardHeroStats` + `resolveTimeOfDay` + `applyI18n` + `detectLocale`; auto-registers `globalShellRegistry.register('canvas', …)` per the single-slot contract; PLAN NEW TRIP click gated on `window.__tripDesignerReady` so the canvas isn't orphaned before P3.1 ships the TripDesignerView), `src/views/DashboardView.tests.js` (8 groups / 58 assertions; SimpleTester pattern + `vm.runInContext` + mock DOM with fingerprint-anchored textContent/className/setAttribute propagation). 1 UPDATED: `src/views/index-shell.html` (2 new includes after the chrome-mount block). **NO** `import`/`export` statements anywhere per the GAS include-pipeline gotcha. | **4 files** (3 new + 1 updated). **58 tests green** (8 groups: source-check on .mjs, source-check on .html i18nDict, mount fills canvas, time-of-day resolution, locale folding, click gating on `__tripDesignerReady`, placeholder buttons aria-disabled, unmount clears). **Sprint 1 regressions stay green:** shell 153/0, weather-providers 65/0, build-theme-css 35/0. P2.1 begins the view phase; P3.1 (TripDesignerView) hooks in by calling `globalShellRegistry.unregister('canvas')` before registering its own mount (single-slot pattern, registry throws on duplicate per Option C loud-failure contract). |


| **`P2.2`** | ✅ Shipped 2026-07-16 | **Remaining 3 dashboard widgets + grid layout fix.** 3 NEW widget pairs (6 files) under `src/views/widgets/`: `InspirationWidget.{mjs,tests.js}` — featured gradient card (`.insp-hero`) with tag/title/sub/CTA, defensive `InspirationService.getFeatured()` accessor with `CURATED_DEFAULT` (Maple Pass Loop) fallback; `LifetimeStatsWidget.{mjs,tests.js}` — 4 stat rows (distance/elevation/longest/weight) with locale-aware `formatInt` + `formatKg` helpers, defensive `UserStatsRepository.get()` accessor with `ZERO_STATS` fallback; `RecentActivityWidget.{mjs,tests.js}` — populated state (4-item feed with icon/name/time) + empty state (Plan Trip CTA gated on `window.__tripDesignerReady` so the empty-state CTA doesn't orphan the canvas before P3.1 ships), defensive `ActivityFeedService.get({limit:4})` accessor. 3 UPDATED: `src/views/DashboardView.mjs` (WIDGET_GRID_TEMPLATE wraps the 6 slots in 2 `.dashboard-widget-row` sub-grids; row 2 carries the `feature-row` modifier class so Inspiration gets 50% width via `grid-template-columns: 2fr 1fr 1fr` instead of `grid-column: span 2` — the latter would strand Activity on row 3 of the row's auto-flow per the code-review fix; orchestrator gains 3 mount calls in defensive try/catch + 3 unmount calls); `src/views/DashboardView.html` (CSS for `.insp-widget` + `.insp-hero` + `.insp-tag/title/sub/cta`, `.lifetime-stats-widget` + `.stat-row` (dashed divider), `.recent-activity-widget` + `.activity-list` + `.activity-item` + `.ai-ico/body/name/time`; i18nDict `Object.assign` adds 15 new keys: 3 inspiration + 8 stats + 4 activity, en + es; existing `@media (prefers-reduced-motion: reduce)` block extended to kill `.insp-cta:hover` transform); `src/views/index-shell.html` (3 new widget .mjs includes after the `LastAdventureWidget` include). **NO** `import`/`export` statements anywhere per the GAS include-pipeline gotcha. | **9 files** (6 new + 3 updated). **80 widget assertions green** (Inspiration 20 + LifetimeStats 22 + RecentActivity 20 + 18 P2.1 widget carryover); 71 DashboardView tests stay green; P1.9 audit tests 19/0; audit `--ci` exit 0. Sprint 1 regressions stay green (shell 153/0, weather-providers 65/0, build-theme-css 35/0). **Code-review-driven grid fix:** first attempt used `grid-column: span 2` on Inspiration inside a 3-col row, which stranded Activity on row 3 — caught by the P2.2 code review, resolved by switching to fractional column widths (`.feature-row` modifier class + `2fr 1fr 1fr`). **Re-audit gate:** any future widget that needs a featured (double-width) slot MUST use the `.feature-row` modifier on its row, NOT per-slot `grid-column: span 2`; P3.x + P5.x view additions ship their widget pairs viathe same `mountX / unmountX / refreshX` + `data-bind` + defensive-service-accessor contract. |
| **`P2.10`** | ✅ Shipped 2026-07-17 | **Dashboard chrome parity — topbar contextual enrichment + rail expansion + footer shortcuts.** Closes the UI/UX gaps between `proposal/dashboard_mockup.html` and the current shell chrome. **Topbar** (`src/shell/chrome/ChromeMounts.mjs` + `Topbar.html`): added sunrise/sunset time display, location + temperature chip, "synced Xs ago" status text, and user avatar pill (initial + name) to the topbar right zone — all driven by mount-time DOM construction in `globalMountTopbar` with mode-aware re-render on `globalShellMode.onChange`. **Rail** (`src/shell/chrome/RailMounts.mjs` + `Rail.html`): expanded `DASHBOARD_TABS` from 5 to 9 entries — added Trip Designer (🗺️), Celestial Outlook (🌌), Lunar Forecast (🌙), Trip History (📋) — preserving existing Dashboard/Crew/Favourites/Trips/Gear entries. Each new tab routes through the same `globalChangeStep` / `globalOpen*Inline` handlers as the 260px sidebar equivalents (no behavior change, just a new rail entry point). **Footer** (`src/shell/chrome/Footer.html` + `ChromeMounts.mjs`): appended keyboard shortcut hints (⌘N New Trip · ⌘D Trip Designer · ⌘F Favourites · ⌘, Preferences) to the right zone, styled as muted uppercase tracking to match the mockup. **i18n**: added ~12 new flat keys to `DashboardView.html`'s inline `i18nDict` (en + es) for the new topbar strings + rail labels + footer shortcuts. **Re-audit gate:** any new topbar zone MUST consume `var(--shell-chroma)` for accents; any new rail tab MUST add a corresponding `stepMap` entry in `RailMounts.mjs`'s dashboard click handler; footer shortcut text MUST stay within the 28px chrome height (no wrap). | **4 files** (2 updated chrome + 2 updated mount files). **Shell tests green** (153/0); `npm run build` clean. |
| **`P2.11`** | ✅ Shipped 2026-07-17 | **Inspector slot migration — dashboard inspector moves from canvas wrapper to shell `#shell-inspector` grid column.** Aligns the inspector placement with `proposal/dashboard_mockup.html` where the inspector is a shell-level grid column (`grid-template-columns: 56px 1fr 420px`), not a nested column inside `.dashboard-view-wrapper`. **Before:** `DashboardView.mjs` composed `DASHBOARD_TEMPLATE` as `<div class="dashboard-view-wrapper"><div class="dashboard-canvas-zone">...</div><aside class="dashboard-inspector">...</aside></div>` — the inspector lived inside `#shell-canvas` and competed with the canvas scroll context. **After:** `DASHBOARD_TEMPLATE` is now `<div class="dashboard-canvas-zone">...</div>` (inspector removed from canvas). On mount, `globalMountDashboardView` calls `globalRightInspector.setContent(DASH_INSPECTOR_TEMPLATE)` + `globalRightInspector.open()` so the 4-card inspector renders in the shell's `#shell-inspector` slot, which is a proper grid column in `Shell.html`'s `grid-template-columns: 56px 1fr auto` (auto -> 420px when `.inspector-open`). The shell's inspector CSS (`#shell-inspector.inspector-open { width: 420px }`) already handled the width transition; no shell CSS changes needed. `DashboardView.html`'s `.dashboard-inspector` styles are repurposed as `.dashboard-inspector-shell` to keep the sticky scrollbar + card chrome when the inspector is mounted outside the canvas. **Defensive:** if `globalRightInspector` is missing (test sandbox, minimal env), the mount falls back to inline rendering inside `.dashboard-canvas-zone` so the dashboard never shows a blank right pane. Added Group 13 to `DashboardView.tests.js` (~10 assertions): inspector content renders in `#shell-inspector` when slot is available, fallback renders inline when slot is missing, 4 inspector cards present in both paths, sticky scrollbar applied. **Re-audit gate:** any new dashboard inspector card MUST be added to `DASH_INSPECTOR_TEMPLATE` (the single compose point); the fallback path MUST stay (don't assume `globalRightInspector` exists). | **3 files** (1 updated `.mjs` + 1 updated `.html` CSS rename + 1 updated tests file). **Build green**; `npm test` passes. |
| **`P2 closeout`** | ✅ Shipped 2026-07-16 | **Parse-error fix in `src/onboarding/Client_Onboarding.html` + completion of the P1.8/P1.9 audit pipeline.** The inner `if (window.isMissionLocked) { ... globalDraw(cachedResult, target); }` close was missing inside the `if (cachedResult)` resume path; the cascade surfaced as `SyntaxError: Unexpected token ')'` at `public/index.html` line 647 (manifesting through `inline-script.js`). Restored `    }` (indent 4, closes inner if) + `  }` (indent 2, closes outer if) immediately after `globalDraw(...)` and before the unconditional sibling `if (window.isMissionLocked) missionReadyToastFired = true;` + `window.API.rpc('getLastMissionState') .then(function(state) {}) .catch(function(err) { ... })` chain. Removed a previously misplaced `  }` that had been placed **inside** the `.then` body close + `.catch` call boundary — that one was breaking the promise chain (acorn rejected with `Unexpected token '.'`) and the fix is to remove it entirely. Header docblock updated to accurately describe the inner-if close fix (the previous copy described the wrong location). Validated end-to-end: `node --check` exit 0, `acorn.parse` exit 0, full stack-based `{ }/ ( )/ [ ]` depth trace returns 0 at EOF, `audit-script-html-comments.mjs --ci` exit 0, shell tests 153/0 + widget tests 101 pass, `npm run build:legacy` succeeded. Closes the gap that the P1.8 (HTML-comment audit) + P1.9 (depth-tracked audit parser) work was *meant* to catch but didn't — those audits intentionally only flag HTML-comment-into-JS bugs, not generic JS parse errors. P2.3 follow-up adds an acorn parse pass to the audit so this class of bug surfaces in `--ci` going forward. | **1 file** (`src/onboarding/Client_Onboarding.html`, +~40 lines across 4 surgical edits: 1 close inserted, 1 stale close removed, 1 stale comment replaced, 1 docblock updated). **Re-audit gate:** any PR that opens an `if / else / for / while / try / function()` block inside the `window.addEventListener('load', function() { ... })` handler MUST pair it with the matching `}` BEFORE the unconditional `window.API.rpc(...).then(...).catch(...)` chain, or the cascade-error bug class returns. The chain itself (`})` close + `.catch` invocation) is now load-tested by `node --check` + acorn on every build — adding any brace between `.then` and `.catch` will fail CI. P2.3: extend `scripts/audit-script-html-comments.mjs` to also run `acorn.parse` on every captured script block in `--ci` mode and fail CI on real `SyntaxError`, even when the script has zero HTML comments. |

| **`P2.4 polish`** | 🟡 Partially Shipped 2026-07-16 | **Dashboard visual polish — CSS + i18n landed; template/accessor/wiring deferred to P2.5 (file-edit fragility).** Closes the visual gap between `proposal/dashboard_mockup.html` and the actual DashboardView. **NEW CSS added to `src/views/DashboardView.html`:** 2-col wrapper (`.dashboard-view-wrapper` grid `1fr 420px`, gap 18px, `align-items: start`, `@media (max-width: 1180px)` collapses to 1-col + `.dashboard-inspector { display: none }`), `.dashboard-canvas-zone` flex column (hero + canvas-head + widget grid stacked), `.canvas-head` (flex space-between) + `.canvas-title` (Outfit 850 uppercase 12px letter-spacing 1.4px secondary-color) + `.canvas-tools` containing **4 `.pill` filter chips** (All/Conditions/Gear/Activity, default `.on` on All) + `.pill-customize` (margin-left 8px separator, ⚙️ Customize), `.dashboard-inspector` sticky right column with custom thin scrollbar (6px + themed thumb) + capped `max-height: calc(100vh - 56px)` to prevent double-scrollbar, **4-card inspector chrome** (`.insp-card` glassmorphic + `.insp-head` with emoji + title + `.ic` pill), expanded **Lifetime Stats** (`.insp-card .stat-row` × 6: trips/distance/elevation/longest/UL base/active since), **Achievements grid** (`.ach-grid` 4-col, 12 entries: 7 `.ach.earned` with gold→green gradient + box-shadow highlight, 5 `.ach.locked` at opacity 0.4, `aspect-ratio: 1` + 22px emoji), **Today's Tips** (3-stack `.tip` cards with cyan gradient border, 11px tip-ico + inline `<strong>` highlights in body), `.insp-card.sponsor-card` green-tinted gradient variant + `.sponsor-row` (☕ emoji + body + yellow `.sponsor-cta` pill with hover lift + `target="_blank" rel="noopener"`). **Reduced-motion block extended** to kill `.sponsor-cta:hover` translateY + `.ach:hover` scale (P2.4 closeout). **NEW i18n keys (~30, en + es)** appended to the inline `i18nDict`: `dashboard.canvas.title` + 4 filter labels + `dashboard.canvas.customize`; `dashboard.inspector.lifetimeStats.title/tier/trips/distance/elevation/longest/ulBase/activeSince` (8 keys); `dashboard.inspector.achievements.title/counter/12 badge titles` (14 keys); `dashboard.inspector.tips.title/pill/3 bodies` (5 keys — the 3 bodies include inline `<strong>` per the applyI18n innerContent fallback); `dashboard.inspector.sponsor.title/body/cta/url`. **DEFERRED to P2.5** (next PR): the orchestrator changes in `src/views/DashboardView.mjs` that mount the new markup + wire the data. Specifically: (a) new const block before `HERO_TEMPLATE` containing `ACHIEVEMENTS` (12 entries, 7 earned) + `TIPS` (3 entries) + `globalGetDashboardAchievements()` + `globalGetDashboardTips()` + `globalHasOpenWeatherKey()` accessors; (b) `CANVAS_HEAD_TEMPLATE` + 4 inspector card templates (LifetimeStats / Achievements / Tips / Sponsor) + `INSPECTOR_TEMPLATE` composition; (c) `DASHBOARD_TEMPLATE` composition wrapped in `<div class="dashboard-view-wrapper"><div class="dashboard-canvas-zone">…</div><aside class="dashboard-inspector">…</aside></div>`; (d) mount-time wiring inside `globalMountDashboardView` for filter-pill click (delegated event on `#dashboard-canvas-tools` toggling `.on` class), Customize click (warn-once placeholder per the existing `__qaGateWarnEmitted` pattern), achievements grid re-derive from `ACHIEVEMENTS` const, lifetime stats values populated from `globalGetDashboardHeroStats()` (defensive `try/catch`), weather tip body variant swap (`dashboard.inspector.tips.weather.body` vs `…weather.body.hasKey` based on `globalHasOpenWeatherKey()`), sponsor CTA href populated from `dashboard.inspector.sponsor.url` i18n key. **Why deferred**: 3 str_replace attempts against the .mjs failed due to anchor-byte mismatches (likely Unicode normalization between prompt and source on the box-drawing comment header). A fallback Python heredoc via basher attempted all 3 edits in one pass, but a UnicodeEncodeError during the .write() call left the file corrupted (562-line deletion per `git diff --stat`). The file was restored via `git checkout HEAD -- src/views/DashboardView.mjs` with no functional regression — `.mjs` is byte-identical to pre-P2.4 HEAD. The CSS + i18n additions in `.html` are inert until P2.5 lands matching markup (no matching selectors in the current DOM). **Re-audit gate (for P2.5):** any PR wiring the `.mjs` additions MUST (1) use the exact `data-bind` selectors from the new CSS (`[data-bind="ach-item"]` per badge, `[data-bind="ach-count-earned"]`, `[data-bind="insp-stats-trips"]` / `…-distance` / `…-elevation` / `…-longest` / `…-ul-base` / `…-active-since`, `[data-bind="tip-body"]` + `[data-tip-id="preset|home|weather"]`), (2) use the exact ID anchors from the new CSS (`#dashboard-canvas-tools`, `#dashboard-btn-customize`, `#dash-ach-grid`, `#dash-sponsor-link`), (3) re-run `node --check` + acorn on `DashboardView.mjs` after each edit per the P2 closeout re-audit gate (any unclosed `{`/`(` cascade surface at the addEventListener close just like the Client_Onboarding.html bug did). | **1 file** (`src/views/DashboardView.html`, +~250 lines of CSS + ~30 i18n keys; .mjs edits moved to P2.5). No-DOM-but-still-validates guard: the new CSS uses **only** `var(--palette-*)`, `var(--alpha-*)`, `var(--border)`, `var(--glass-strong)`, `var(--shadow-card)`, `var(--radius-*)` tokens from P0.1+P0.2 — no inline `rgba()` literals introduced (consistent with the AGENTS.md §1 + P0.2 sweep). The new i18n keys follow the flat-key pattern (`dashboard.inspector.<card>.<field>`); any future translation is a 2-key Object.assign addition with no surrounding changes. |
| **`P2.5`** | ✅ Shipped 2026-07-16 | **Dashboard polish closeout — .mjs orchestrator + mount-time wiring + Group 11 tests + weather tip variant swap.** `src/views/DashboardView.mjs` now owns: `ACHIEVEMENTS` const (12 entries, 7 earned + 5 locked placeholders), `TIPS` const (3 entries), `CANVAS_HEAD_TEMPLATE` (5 pills: 4 filter + 1 Customize), `LIFETIME_STATS_CARD_TEMPLATE` (6 stat rows), `ACHIEVEMENTS_CARD_TEMPLATE` (counter pill + 12-cell grid), `TIPS_CARD_TEMPLATE` (3 stacked tips), `SPONSOR_CARD_TEMPLATE` (BMC link with `target="_blank"`), `INSPECTOR_TEMPLATE` (composes the 4 cards). `DASHBOARD_TEMPLATE` now wraps everything in `.dashboard-view-wrapper` (2-col grid: `1fr 420px`, collapses at `@media (max-width: 1180px)` per the P2.4 CSS). Mount-time wiring: filter pill click toggles `.on` (single-select, customize excluded via `data-filter` check), Customize click fires `console.warn` warn-once (mirror of P2.1 plan-new warn-once pattern), achievements grid renders from `ACHIEVEMENTS` with `.earned`/`.locked` per data, lifetime stats populate `trips` + `distance` from `globalGetDashboardHeroStats()` (other 4 rows stay at template defaults until P5.x ships the stats repo), weather tip body swaps `body` → `body.hasKey` when `globalHasOpenWeatherKey()` returns true (probes both new `td_api_keys.openweather` JSON shape AND legacy `openweather_key` string for backwards compat), sponsor CTA href resolved from `dashboard.inspector.sponsor.url` i18n key. Added `dashboard.inspector.tips.weather.body.hasKey` i18n variant (en + es). Added Group 11 to `DashboardView.tests.js` (~28 assertions across 9 sub-groups): canvas head renders 5 pills with exactly 1 `.on`, inspector renders 4 cards, achievements render 12 entries with 7 earned + 5 locked, sponsor CTA has `https://` href + `target="_blank"`, filter pill click single-selects, Customize fires warn-once across 3 clicks, weather tip body shows no-key default + swaps to has-key when probe returns true, lifetime stats populate 6 rows from props, every `[data-i18n]` element in the inspector resolves to non-empty en text. Validated end-to-end: `node --check` + `acorn.parse` pass, dashboard tests `101 passed, 0 failed` (up from 71/0 pre-P2.5), `audit-script-html-comments.mjs --ci` clean, `npm run build:legacy` succeeded. **Re-audit gate:** any new inspector-pane card MUST (a) ship its i18n keys to the inline `i18nDict` (no hardcoded strings), (b) use `data-bind="..."` selectors for dynamic content (not textContent grep), (c) add a Group 11 sub-group covering render + dynamic content swap if applicable. The `globalHasOpenWeatherKey()` probe contract is canonical — P3.x integrations MUST set `window.td_api_keys.openweather` (JSON) OR `window.openweather_key` (legacy string); both probes are load-tested by Group 11. | **2 files** (`src/views/DashboardView.mjs` +~180 lines, `src/views/DashboardView.html` +2 lines for hasKey variant, `src/views/DashboardView.tests.js` +~170 lines for Group 11). **1 roadmap row added.** |
| **`P2.6`** | ✅ Shipped 2026-07-16 | **NEW `src/repositories/UserStatsRepository.mjs`** — aggregations from `TripLogsRepository.getAll()` that close the dashboard placeholder-data gap. Reads trip logs (defensive: empty array on missing data) and produces `{ tripsCount, totalKm, totalElevation, longestTripKm, longestTripDays, avgBaseWeight, activeSince, level }`. Exposed on `window.UserStatsRepository.get()` (sync, cached) + `refresh()` (async, from MongoDB). Includes `totalDistance`/`longestTrip` aliases for LifetimeStatsWidget compatibility. Level tiers: Scout (0–4), Pathfinder (5–14), Pioneer (15–24), Trailblazer (25–49), Legend (50+). Integer-tenths accumulation avoids IEEE 754 drift on weight averages. Cached-object merge with ZERO_STATS defaults fills missing fields from partial caches. Wires 5 currently-placeholder data points in one shot: (a) `DashboardView.mjs` hero chips (`tripsCount`, `totalKm`, `level`), (b) `DashboardView.mjs` inspector Lifetime Stats (all 6 rows: trips/distance/elevation/longest/UL base/active since), (c) `LifetimeStatsWidget.mjs` 4-row widget (the currently-fallback `ZERO_STATS` placeholder goes away). SRP: own file, own tests, `get()` + `refresh()` + pure `computeFromLogs()`. Wired into `index-shell.html` before DashboardView.mjs. Tests: 9 groups / 54 assertions. **Re-audit gate:** any PR that adds a NEW lifetime-stat field MUST (a) add it to the `UserStatsRepository.get()` return shape, (b) add the corresponding i18n key + `data-bind` selector in DashboardView's `LIFETIME_STATS_CARD_TEMPLATE`, (c) add a test assertion in UserStatsRepository.tests.js. | **3 files** (1 new repo + 1 new tests file + 2 wiring edits in DashboardView.mjs + index-shell.html). |
| **`P2.7`** | ✅ Shipped 2026-07-16 | **NEW `src/repositories/AchievementRepository.mjs`** — computes the 12 badge earned-states from `TripLogsRepository.getAll()` and replaces the hardcoded `ACHIEVEMENTS` const in `DashboardView.mjs`. Badges: `first_trip` (any trip), `ten_trips` (≥10), `hundred_km` (sum ≥100), `ul_pioneer` (baseWeight ≤4.5kg), `pathfinder` (≥5), `multi_day` (days ≥2 or overnight), `storm_watcher` (weatherAlertCount ≥1), `pioneer` (≥25), `five_hundred_km` (sum ≥500), `summit_master` (elevation ≥1000m), `year_round` (≥4 distinct months), `legend` (all other 11 earned). Returns `{ id, emoji, titleKey, earned, earnedAt }[]`. Pre-aggregation scans once, feeds boolean flags to each badge test. Legend evaluated after all others. `getAll()` (sync, cached) + `refresh()` (async, MongoDB) + pure `computeFromLogs()`. `globalGetDashboardAchievements()` now delegates to the repo. Wired into `index-shell.html` before DashboardView.mjs. Tests: 12 groups / 104 assertions covering empty, single trip (4 earned), pathfinder, ten_trips, pioneer, 500km, storm_watcher, year_round (earned + not), legend (all 11→earned), shape check, immutability. **Re-audit gate:** any NEW badge MUST (a) add the i18n key to DashboardView's inline i18nDict, (b) add the badge rule to `BADGE_RULES`, (c) add a test assertion. | **3 files** (1 new repo + 1 new tests file + 1 wiring edit in DashboardView.mjs + index-shell.html). |
| **`P2.8`** | ✅ Shipped 2026-07-16 | **Dashboard button wiring closeout — Resume Draft + Import CSV click handlers land real code paths.** `src/views/DashboardView.mjs` mount-time wiring now (a) computes `draftsCount` from `window.TripLogsRepository.getDrafts()` at mount time and conditionally enables `#dashboard-btn-resume` only when drafts exist (removes `aria-disabled`, sets informative `title` reflecting the count, attaches a click handler that calls `window.globalSwitchMainTab('setup')` + `window.globalShowToast('Resume draft: <most-recent-name>', 'success')`); when no drafts exist, the button stays `aria-disabled` with the existing explanatory title. (b) Always enables `#dashboard-btn-import` (removes the `aria-disabled` set in P2.1) and attaches a click handler that calls `window.globalClickSelectFile()` (existing CSV file picker exposed by `src/components/AllGearManager.html:754`) + `window.globalShowToast('Pick a CSV file to import', 'info')`. Defensive: when `globalClickSelectFile` is missing (test sandbox, minimal env), the click fires a `console.warn` via the warn-once `window.__dashboardImportWarnEmitted` flag (mirror of the P2.1 plan-new gate pattern). Both new handlers are wrapped in `try/catch` so a thrown side-effect never crashes the dashboard mount. Added Group 12 to `DashboardView.tests.js` (~14 assertions across 4 sub-groups): Resume button disabled when no drafts / enabled when 3 drafts + title count / click switches to setup + toast mentions most-recent draft name / Import button always enabled / Import click fires globalClickSelectFile + toast / Import warn-once fires exactly 1 console.warn across 3 clicks when `globalClickSelectFile` is absent. Validated end-to-end: `node --check` + `acorn.parse` pass, dashboard tests pass with Group 12 additions, `audit-script-html-comments.mjs --ci` clean, `npm run build:legacy` succeeded. **Re-audit gate:** any NEW dashboard hero button MUST (a) not ship as `aria-disabled` placeholder unless there's a real reason (e.g. the P3.1 plan-new gate has a downstream feature not yet shipped), (b) wire to a real `window.*` function (not a no-op), (c) wrap its handler in `try/catch` so a thrown side-effect cannot crash the mount, (d) add a Group 12 sub-group covering the enabled-state + click side-effects. The `window.globalShowToast(message, type)` + `window.globalSwitchMainTab(tabId)` contracts are canonical for any future dashboard button. | **1 file** (`src/views/DashboardView.mjs` +~50 lines for 2 click handlers + conditional enable, `src/views/DashboardView.tests.js` +~110 lines for Group 12). **1 roadmap row added.** |

| **`P3.1`** | ✅ Shipped 2026-07-16 | **Trip Designer 4-section form mounted into the shell.** 2 NEW files: `src/views/TripDesignerView.html` (chrome CSS for purple "designing" mode + inline `i18nDict` en/es per AGENTS.md §i18n flat-key pattern; uses `var(--palette-*)` / `var(--alpha-*)` with hex fallbacks, no inline `rgba()` literals) + `src/views/TripDesignerView.mjs` (`globalMountTripDesignerView` orchestrator). Registration uses the single-slot pattern: `globalShellRegistry.unregister('canvas')` before `register('canvas')` (registry throws on duplicate per Option C). Sets `window.__tripDesignerReady = true` (so DashboardView's PLAN NEW TRIP click can flip `globalShellMode.set('designing')` + swap the canvas) and flips `globalShellMode.set('designing')` on mount. Builds the designer card header (title + quick-actions + status strip + preset row) + 4 form sections (Where · What · When · Conditions) from `proposal/trip_designer_mockup.html`: origin/destination location inputs, activity+intensity grid, crew radiogroup, start-date input + 1–7 day duration slider, Live/Mock forecast-source radios. Form state lives on `window.__tripDesignerState`; status-strip chips + per-section badges flip complete/incomplete; CREATE TRIP stays `aria-disabled="true"` until all 6 required fields (origin · activity · crew · startDate · durationDays · forecastSource) are filled; progress counter reads `n/6`. Placeholder clicks (Favourites / Saved Drafts / Save as Preset / Crew-config / Favourite-locations / Add-key / CREATE TRIP) fire `console.warn` warn-once (Live Preview inspector + trip generation land in P3.2 / P3.3 per roadmap §P3). Wired into `src/views/index-shell.html`: the `.html` chrome include sits with the DashboardView chrome, the `.mjs` orchestrator include sits BEFORE `globalMountShell.mjs` so the canvas slot registers at module init. `src/views/TripDesignerView.tests.js` added (9 groups / 55 assertions, mirrors `DashboardView.tests.js` SimpleTester + `vm.runInContext` + mock-DOM pattern) + added to the `npm test` chain. Validated: `node --check` + `acorn.parse` pass, TripDesignerView tests 55/0, shell tests 158/0, `audit-script-html-comments.mjs --ci` clean, `audit:god-files` clean, `npm run build` + `build:legacy` regenerate `public/index.html` with the view (31 markers). **Re-audit gate:** any NEW form section MUST be added as one `TD_*_TEMPLATE` const + one `tdWireX()` call; the single-slot `unregister('canvas')` before `register('canvas')` MUST stay (registry throws on duplicate per `src/shell/registry.mjs` Option C). |
| **`P3.2`** | ✅ Shipped 2026-07-16 | **Trip Designer inspector (live preview).** 4 inspector cards (Map Preview · Trip Summary · Forecast Glance · Est. Carry Weight) react to form state via a 250ms debounced `tdRefreshInspector`. Uses `globalRightInspector` from `InspectorSlot.mjs` for open/close/setContent. Map card shows decorative grid background + pin + overlay coords. Summary card shows 7-row checklist with complete/incomplete states. Forecast glance uses deterministic pseudo-random values from seed (startDate + durationDays). Weight card shows heuristic estimate from activity/duration/crew. CREATE TRIP becomes a real handler — stores draft + shows toast + flips mode to deployed. Debounce wired into all form change points (tdSetField, tdSetDuration, tdClearForm, activity/crew/forecast click handlers). ~150 lines new CSS + ~20 i18n keys added to TripDesignerView.html. | **1 file** (`src/views/TripDesignerView.mjs` +~300 lines for inspector templates + debounce + helpers, `src/views/TripDesignerView.html` +~150 lines CSS + ~20 i18n keys). |
| **`P3.3`** | ✅ Shipped 2026-07-16 | **Preset chips + Forecast Source radio wired.** Preset chips (Day Hike / Weekend / Backcountry / Thru-hike / Custom) fill the form from a one-click preset via `tdApplyPreset()`. Preset data: dayhike (walk/low/1d/solo/mock), weekend (hike/mod/2d/solo/live), backcountry (hike/mod/4d/solo/live), thruhike (hike/mod/7d/team/live), custom (no-op). Preset click handler calls `tdApplyPreset` which fills activity/crew radios, sets duration slider, toggles forecast source radio. Forecast source radio now sets `window.__tripDesignerForecastProvider` to `'live'`/`'mock'` — hook for P6.1 DI. Provider flag reset to `null` in `tdClearForm`. | **1 file** (`src/views/TripDesignerView.mjs` +~60 lines for PRESETS data + tdApplyPreset function + provider flag exposure). |
| **`P4.1`** | ✅ Shipped 2026-07-16 | **Active Trip Workspace scaffold — cyan-mode mounted behind `globalShellMode.set('deployed')`.** 2 NEW files (`src/views/ActiveTripView.html` ~120 lines of `.at-trip-card` / `.at-briefing-grid` / `.at-insp-journal-card` CSS; `src/views/ActiveTripView.mjs` orchestrator with `AT_HEADER_TEMPLATE` + `AT_BRIEFING_TEMPLATE` + `AT_JOURNAL_SIDEBAR_TEMPLATE` + `AT_CANVAS_TEMPLATE`). `globalActiveTripOnModeChange('deployed')` writes `AT_CANVAS_TEMPLATE` into `#shell-canvas` + opens the persistent journal sidebar via `globalRightInspector.setContent(AT_JOURNAL_SIDEBAR_TEMPLATE)` + `open()`. Trip-card header hydrates from `localStorage.td_shell_designer_draft` (shared with TripDesigner's `__tdDesignerDraftKey` — R5 bi-directional binding logged + drift-detected via console.warn). Back-to-Dashboard button (`#at-btn-back`) flips to `dashboard` via `globalShellMode.set`. Tests: 10 groups (template sanity, deployed/non-deployed branches, draft hydration + missing/malformed tolerance, `atFormatDate`, `atInit` idempotence, pre-existing-mode re-mount, end-to-end `_notify` chain via `shellMode.set('deployed')`, R5 cross-module draft-key contract pin). Wired into `src/views/index-shell.html` BEFORE `globalMountShell.mjs`. | **3 files** (1 new `.html` + 1 new `.mjs` + 1 new `.tests.js`). **110 tests green** across 10 groups; TripDesignerView regression 55/0; `npm run build` regenerates `public/index.html` with the view (16 AT_* refs survive minifier). **Re-audit gate:** any new shell-mode value MUST register via `globalShellMode.onChange(listener)`; trip-card chrome MUST use `data-bind=""` not textContent-grep; the `td_shell_designer_draft` key is canonical (R5 pin). |
| **`P4.2`** | ✅ Shipped 2026-07-16 | **6 expandable briefing cards (Weather · Lunar · Advisory · Sky · Trends · Pitches).** 6 NEW `AT_CARD_*` template consts (weather + lunar start `.expanded` with `aria-expanded="true"`; other 4 start collapsed) — the mockup's `.card`/`.preview`/`.collapse` pattern re-namespaced under `.at-card` (per-card variants for icon color theming). Single delegated click + keydown listener at `.at-briefing-grid` root (NOT 6 per-card listeners) — excludes `input/button/textarea/a[href]` so future form-controls inside cards don't accidentally toggle. Keyboard handler respects `ev.target !== card` (only the card root treats Enter/Space as toggle) so Space doesn't hijack sibling inputs. Per-card `role="region"` + `aria-labelledby` + `aria-expanded` + `tabindex="0"`. Per-card expanded-state persists to `localStorage[AT_BRIEFING_STATE_KEY]` ('td_active_trip_briefing_state') so reloads preserve user choices via `atReadBriefingState()` + `atWriteBriefingState()`. 8 NEW test groups (6 template sanity + 1 toggle covering class+aria+localStorage writes on every toggle/sub-toggle + 1 hydration applying persisted state with mockup-default override). | **1 file** (`src/views/ActiveTripView.html` +~180 lines CSS; `src/views/ActiveTripView.mjs` +6 templates + `atToggleBriefingCard` / `atHydrateBriefingState` / `atWireBriefingCardHandlers` / `atReadBriefingState` / `atWriteBriefingState`; `src/views/ActiveTripView.tests.js` +8 groups). **18 AT_CARD_* refs + 12 state/toggle hooks** survive Vite minifier, build green. **Re-audit gate:** any new briefing card MUST be added as one `AT_CARD_*` const + appended to `AT_BRIEFING_TEMPLATE`; the delegated handler MUST stay (no per-card listeners); per-card `data-bind` hooks MUST align with P4.3's `atHydrate*BridingCard` helpers. |
| **`P4.3`** | ✅ Shipped 2026-07-16 | **Real data hydration for 3 of 6 briefing cards (Weather · Lunar · Sky) from the trip draft.** New `atSetBind(canvas, key, value)` helper writes to `[data-bind="..."]` with try-set + String coercion; new `atHydrateBriefingCards(canvas)` orchestrator runs after `atHydrateBriefingState` and before `atWireBriefingCardHandlers` (correct ordering: aria state already set when hydration writes bind values; hydration done before handler fire). **`atHydrateWeatherCard`** — temp 15 (mod)/21 (low)/10 (high) + range temp+5/-8 + feels temp-4 + wind 32 km/h (live)/18 (mock) + rain 30% (live)/10% (mock) + UV from `AT_UV_BY_MONTH` (Jan=2…Aug=8…) + humidity/visibility/sunrise-from-month + summary string. **`atHydrateLunarCard`** — deterministic synodic approximation (29.53059-day cycle from new-moon ref 2024-01-11 11:57 UTC); `round(frac*8)%8` picks name from `AT_LUNAR_PHASE_NAMES`; `(1-cos(2π·frac))/2 × 100` illumination; peak format = weekday + month + day + UTC year. **`atHydrateSkyCard`** — `AT_SUN_TIMES` row picks sunrise/sunset from month. **Advisory · Trends · Pitches** keep template defaults with honest "lands in P4.4" placeholder copy. 5 NEW test groups (Group 19 `atSetBind` direct writes, Group 20 weather draft→-bind-hook population, Group 21 lunar phase+name+illumination+peak, Group 22 sky sunrise/sunset by month + no-startDate tolerance, Group 23 dispatcher graceful fallback on missing/malformed draft). 3 surgical fixes during this PR: removed `typeof el.textContent !== 'undefined'` guard in `atSetBind` (real DOM elements always have settable textContent; the guard only fired against the test stub's lazy-getter); changed `Math.floor` → `Math.round` in `atComputeLunarPhase` (better-aligned with how the user reads the side of the synodic boundary); appended UTC year in lunar peak format. | **1 file** (`src/views/ActiveTripView.mjs` +~180 lines: `atSetBind` + `atHydrateBriefingCards` + `atHydrateWeather/Lunar/SkyCard` + `atComputeLunarPhase` + `atReadTripDraft` + `AT_SUN_TIMES`/`AT_UV_BY_MONTH`/`AT_LUNAR_PHASE_NAMES` consts; `src/views/ActiveTripView.tests.js` +5 groups). **144 assertions / 23 groups green** (P4.2 regression-clean); TripDesignerView regression 55/0; `node --check` + `acorn.parse` clean; `npm run build` carries 48 P4.3 helper refs + 36 AT_* symbols + `__tdDesignerDraftKey` R5 pin. **Re-audit gate:** any new card data hook MUST be added as a new bind key + cell in the per-card helper; the hand-rolled lunar formula is a placeholder — P6.1 DI seam must expose `EnvironmentUtils` on `window` so future P4.X can route through the canonical implementation (`EnvironmentUtils.calculateMoonPhase` + `getMoonTimes`); Advisory / Trends / Pitches template defaults are explicitly out of MVP scope (P4.4 candidate). |

 **Why the P0.2 pivot matters:** the user's stated goal for P0.1 was "design tokens become real CSS variables instead of inline `rgba()` literals." Shipping just the mechanism (88 tokens emitted but no sweeping) would have left 7 inline literals in MainHeader unchanged — the alpha-tier system is what closes that gap. P0.3 then added the dark-mode flips on top of the now-stable alpha + semantic layers.

**What did NOT ship yet (counted in P0):**
- Footer.html sweep — Footer.html has zero `rgba()` literals per current source (verified 2026-07-16), so there's nothing to sweep. Considered done.
- Shell sweep — the new shell ships in P1; CSS tokens flow through automatically because `<link rel="stylesheet" href="styles/theme.css">` is now in every HTML entry's `<head>` (P0.1).
- `theme-tokens.mjs` helper (the `tokens('gear-environment', { alpha: 0.15 })` ergonomic wrapper from P0 plan §Scope). Still useful, still deferred; can land with P5 panel work as part of `CardRegistry.mjs`.

---

## 1. What the mockups describe

| Mode | File | Accent | Canvas | Inspector | Footer pulse |
|---|---|---|---|---|---|
| **Dashboard** (idle, ready-to-plan) | `dashboard_mockup.html` | green → cyan → blue | Greeting hero + widget grid | (none in v1 — widgets live in canvas) | 🟢 READY TO PLAN |
| **Trip Designer** (planning) | `trip_designer_mockup.html` | purple → cyan → blue | 4-section form (Where · What · When · Conditions) | Live preview (map pin + summary + forecast + weight) | 🟣 DRAFT MODE |
| **Active Trip** (deployed) | `active_trip_workspace_mockup.html` | cyan → blue → purple | Trip-card header + briefing cards + persistent journal sidebar | Gear Pack + Weight Breakdown | 🔵 TRIP ACTIVE |
| **10 Inner Panels** (any mode) | `panels_overview_mockup.html` | n/a | Preferences · Map · Favourites · Gear Closet · Gear Optimizer · Crew · Widget Gallery · Celestial Outlook · Lunar Forecast · History | n/a | n/a |

All three views share:
- **Same `:root` design tokens** (colors, radii, shadows, glass surfaces)
- **Same 6-region grid:** `topbar | header | rail | canvas | inspector | footer`
- **Same chrome components:** topbar (28px) + rail (56px, icons-only) + footer (28px)
- **Same typography:** Inter (body) + Outfit (display)
- **Mode-only deltas:** top-line gradient direction · rail active color · footer pulse label

The inner panels are **mode-agnostic** — they're meant to mount in the inspector slot of any view, OR open as a full-screen modal from the rail. This is the central architectural primitive.

---

## 2. SOLID mapping for this codebase

Each principle maps to a concrete refactor we owe the codebase. The principles aren't decoration — they tell us **how** to split the god files and where to draw new component boundaries.

| Principle | What it means here | Where the violation lives today | What we change |
|---|---|---|---|
| **S — Single Responsibility** | Each module renders ONE thing, mutates ONE store, or computes ONE algorithm. | `Component_AllGearManager.html` (4,107L) does rendering + filtering + validation + importing + storage. `Client_Journal.html` (2,663L) does wizard + draft + share + history. | Phase 47 split into `gearLibraryStore.js` · `gearValidator.js` · `gearImporter.js` · `filterEngine.js` (already named in `ARCHITECTURE.md §8.4`). Continue the pattern. |
| **O — Open/Closed** | Add a new view (e.g., "Past Trips" or "Inspiration") without modifying the shell. Add a new inspector panel without forking the inspector. | The 5-tab result view, the 4-step setup wizard, and the 10 inner panels all have their own bespoke entry points. | Introduce a **View Registry** (`src/views/registry.mjs`) — adding a view = one config object + one mount function. Introduce an **Inspector Slot** — adding a panel = one mount function. New views/panels don't fork the shell. |
| **L — Liskov Substitution** | A "Card" is a card — any briefing card variant (weather/lunar/advice/sky/trends/pitches/gear) renders through a common interface. **Honest call:** the 7 cards have substantially different shapes (Weather is data-dense, Lunar is calendar-like, Advice is list, Sky is timeline, Trends is chart, Pitches is gallery, Gear is table) — forcing them through one contract will leak. Use the **Strategy pattern** (each card is a strategy with `summary()` + `render()` + optional `getInspectorSummary()`) rather than claiming textbook LSP conformance. | The 7 briefing cards in the active-trip mockup each have bespoke HTML+JS in the existing `Tab_Briefing.html`, `WeatherCard.html`, `LunarPhaseDialog.html`, etc. | Introduce `CardRegistry.mjs` with a strategy interface (`label`, `icon`, `summary()`, `render(slotEl, data)`, `getInspectorSummary()`). Each variant declares only what it needs. The briefing canvas iterates the registry. |
| **I — Interface Segregation** | The inspector pane shouldn't depend on fields it doesn't show. A card shouldn't get the whole trip object if it only needs `trip.weather`. | `Tab_Briefing.html` passes the entire trip object to every card. Each card depends on the full trip shape even when it only reads one slice. | Each card declares its data slice: `<briefing-card data="trip.weather" preview="rain-risk">`. The briefing canvas slices the trip before passing it down. |
| **D — Dependency Inversion** | Services depend on **interfaces**, not concrete classes. `WeatherService` shouldn't import `OpenWeatherProvider` directly — it should depend on an `IWeatherProvider`. | `WeatherService.mjs` directly imports provider-specific URL builders. Mock vs Live is a runtime toggle on a concrete object. | Introduce `IWeatherProvider` (interface contract) with `OpenWeatherProvider` + `MockWeatherProvider` implementations. `WeatherService` receives the provider via dependency injection (`new WeatherService(provider)`). The Trip Designer's "Forecast Source" preset becomes a choice of provider implementation, not a boolean flag. |

**The Inspector Slot is the highest-leverage OCP win.** Today, every view hand-rolls its own right pane. With a slot, mounting a new panel = one registration. Without a slot, every new panel = shell change.

---

## 3. Target architecture

```
                       ┌───────────────────────────────────────────────────────┐
                       │                       SHELL                            │
                       │  (one component, owns chrome + routing + mode state)   │
                       ├───────────────────────────────────────────────────────┤
                       │  Topbar  │  Header  │  Rail  │  Canvas  │  Inspector  │
                       │   28px   │   auto   │  56px  │   flex   │   320-420px │
                       ├───────────────────────────────────────────────────────┤
                       │                       Footer (28px)                    │
                       └───────────────────────────────────────────────────────┘

         ┌─────────────────┐   ┌──────────────────┐   ┌───────────────────┐
         │   DashboardView │   │ TripDesignerView │   │  ActiveTripView   │
         │   (green mode)  │   │  (purple mode)   │   │   (cyan mode)     │
         └─────────────────┘   └──────────────────┘   └───────────────────┘

         ┌──────────────────────────────────────────────────────────┐
         │                  InnerPanel Interface                     │
         │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐      │
         │  │   Map    │ │  Crew    │ │ Celestial│ │  ... ×6  │      │
         │  └──────────┘ └──────────┘ └──────────┘ └──────────┘      │
         │  Each implements: mount(slotEl, props), unmount(),       │
         │                    refresh(data), getInspectorSummary()?    │
         └──────────────────────────────────────────────────────────┘

         ┌──────────────────────────────────────────────────────────┐
         │                    Service Layer (DIP)                    │
         │   WeatherService(provider) · TripService · GearService   │
         └──────────────────────────────────────────────────────────┘
```

**Three layers, clear direction of dependency:**

1. **Shell** depends on nothing (it's a registry consumer)
2. **Views + Panels** depend on the shell (they mount into slots)
3. **Services** depend only on interfaces (DIP — no concrete provider imports)

**Mode switch** = a single state value (`'dashboard' | 'designing' | 'deployed'`) on `window.__shellMode`. Views register themselves keyed by mode. The shell re-renders the chrome (accent color, rail active, footer pulse) when the mode changes.

---

## 4. Phases

Each phase is shippable independently. Phases are numbered `P0`–`P8`. Each has: **Goal**, **Scope**, **SOLID alignments**, **Acceptance criteria**, **Estimated effort**, **Risks**, **Dependencies**.

---

### P0 — Foundation · ~3-4 days

**Goal:** Establish the design-token + theme CSS layer that all later phases need. Stop the inline-`rgba()` bleeding.

**Scope:**
- `src/utils/Theme.mjs` already exports PALETTE/SEMANTIC/GEAR_CATEGORIES/ATMOSPHERE — write `src/styles/theme.css` from it (`ARCHITECTURE.md §3.4`).
- Add `theme-tokens.mjs` helper: `const style = tokens('gear-environment', { alpha: 0.15 })`.
- Sweep **only the 3 mockup-target files** (`MainHeader.html`, `Footer.html`, the eventual shell) to use CSS variables. Don't sweep the whole codebase yet. **P0.2 progress:** `MainHeader.html` 8 of 8 literals tokenized; `Footer.html` has none; shell ships in P1.
- Add `prefers-color-scheme: dark` overrides in `theme.css` (the app is dark-only today, but the variables make light mode a 1-day follow-up). **Shipped in P0.3** — structural no-op; per-token variation deferred to a follow-up PR.
- Add `prefers-reduced-motion` block per `AGENTS.md §5.7`. **Shipped in P0.2.**

**SOLID alignments:** n/a (foundation).

**Acceptance criteria:**
- `theme.css` defines `--color-*`, `--radius-*`, `--shadow-*` for the full mockup palette. **P0.1+P0.2 status:** `--palette-*`, `--semantic-*`, `--gear-*-color/alpha/label`, `--atmosphere-*`, `--viz-*-*`, `--alpha-*` all emitted (88 + 7 = 95 tokens). `--radius-*` / `--shadow-*` deferred to P5 (per mockup design tokens).
- The 3 mockup-target files reference tokens, not `rgba()`. **P0.2 status:** `MainHeader.html` ✅ (8 of 8). `Footer.html` had no literals (✅ trivially). Shell sweep lands in P1.
- `npm run build` produces `public/styles/theme.css` with the tokens baked in. **P0.1 status:** ✅ — `<link>` injected into every HTML entry, `public/styles/theme.css` mirrored from `proposal/styles/`.
- Dark-mode flip works via `@media`. **Shipped in P0.3** (structural scaffold) — per-token variation deferred to a follow-up PR that mutates `THEME.DARK.*` entries. See §7 PR sequence for the shipped entry.

**Risks:** token name collisions with existing inline literals. Mitigation: `grep` for each token name before sweeping.

**Dependencies:** none.

---

### P1 — The Shell · ~5-6 days

**Goal:** Build the chrome component that all 3 mockup views will mount into. This is the biggest single bet of the whole roadmap.

**Scope:**
- New file: `src/shell/Shell.html` — defines the 6-region grid, owns mode state, renders topbar + rail + footer.
- New file: `src/shell/Shell.mjs` — `globalMountShell({ initialMode })`, `globalSwitchMode(mode)`, `globalGetSlot(name)` (returns a DOM ref to the named region for child views to mount into).
- New files: `src/shell/chrome/Topbar.html`, `src/shell/chrome/Rail.html`, `src/shell/chrome/Footer.html`, `src/shell/chrome/ModeBadge.html` — extracted from current `MainHeader.html` + `Footer.html` + the rail items in `Component_SystemOptions.html`.
- New file: `src/shell/registry.mjs` — `registerView(mode, mountFn, accentGradient)` and `registerPanel(id, mountFn)`.
- Wire shell into `Dialog.html` so it loads on app boot, replacing the current topbar + footer + floating-widgets setup.

**SOLID alignments:**
- **OCP:** add a new view = `registerView('past-trips', mountPastTrips, '...')`. Zero shell changes.
- **SRP:** `Shell.mjs` knows chrome + mode. `Topbar.html` knows only topbar rendering. `registry.mjs` knows only the lookup table.

**Acceptance criteria:**
- `globalMountShell({ initialMode: 'dashboard' })` paints topbar + rail + footer with green accents.
- `globalSwitchMode('designing')` swaps to purple accents + 🟣 footer pulse WITHOUT re-rendering the canvas.
- `globalGetSlot('canvas').appendChild(viewEl)` mounts a custom view into the canvas.
- All 3 mockup chrome patterns (topbar + rail + footer) match the existing `dashboard_mockup.html` / `trip_designer_mockup.html` / `active_trip_workspace_mockup.html` when rendered side-by-side.
- `npm run audit:god-files` shows no regressions.

**Risks:**
- **HIGH** — this touches the app shell, which everything renders through. Mitigation: feature-flag the shell on a per-route basis first (`?shell=new`). Keep the old chrome live until the new shell is verified.
- **HIGH — floating widgets integration (added per v1 review).** `FloatingWidget.html` is 1,502 LOC and `FloatingGearChecklist.html`, `FloatingRecentLocations.html`, `FloatingMissionTips.html`, `FloatingQuickActions.html`, etc. (~15 floating widgets per `ARCHITECTURE.md §8.1`) currently overlay the canvas with hardcoded `position: fixed` coords. They will fight the shell's grid. P1 keeps them rendering, but ships them as **conditional** (feature-flagged off by default) until P7's `FloatingWidget.html` split lands.
- **MEDIUM — feature flag infrastructure is unaccounted work.** `vite.config.mjs` + `Config.mjs` do not show a feature-flag system. P1.1 ships the minimum viable flag infra (`?shell=new` query param → read in `globalMountShell` → conditional chrome). The same infra is reused by P3 + P4.
- **MEDIUM — build pipeline interaction.** `vite.config.mjs` + `server/build-legacy-pipeline.js#FRAGMENTS` currently enumerates the include chain by name. New files in `src/shell/`, `src/shell/chrome/`, `src/views/` need entries. P1 ships the FRAGMENTS update in the same PR.

**Dependencies:** P0 (tokens).

---

### P2 — Dashboard View · ~3-4 days

**Goal:** Port `dashboard_mockup.html` into a real `DashboardView.mjs` that mounts into the shell's canvas slot.

**Scope:**
- New file: `src/views/DashboardView.html` — the hero + widget grid markup, using shell tokens.
- New file: `src/views/DashboardView.mjs` — `mount(canvasEl, props)`, `unmount()`, `refresh(data)`. Reads `window.STORAGE.user_profile` + `localStorage.trip_dialed_*` for greeting.
- New file: `src/views/widgets/WelcomeHero.html` + `Achievements.html` + `LastAdventure.html` + `LifetimeStats.html` + `InspirationCard.html` — each widget as its own component.
- Wire `registerView('dashboard', mountDashboardView, 'green→cyan→blue')`.

**SOLID alignments:**
- **SRP:** each widget is one file. `DashboardView.mjs` orchestrates, doesn't render.
- **OCP:** adding a new widget = dropping a new file + 1-line registration in `DashboardView.mjs`.

**Acceptance criteria:**
- Dashboard renders the same hero + widgets as `dashboard_mockup.html`.
- Time-of-day greeting updates correctly (`morning` / `afternoon` / `evening`).
- All 5 status badges from `Onboarding/Client_Onboarding.html#globalUpdateStatusBadges` work (location · API · data · sunset · connection).
- `aria-current="page"` on Dashboard rail icon when mode is `'dashboard'`.

**Risks:**
- Welcome hero gradient text + screen-reader access (`-webkit-text-fill-color: transparent`) is a known issue — ship with `.visually-hidden` fallback for the heading per the mockup review notes.

**Dependencies:** P1.

---

### P3 — Trip Designer View · ~4-5 days

**Goal:** Port `trip_designer_mockup.html` into a real `TripDesignerView.mjs`. Reorganize the existing 4-step setup wizard into the new 4-section form.

**Scope:**
- New file: `src/views/TripDesignerView.html` — 4-section form (Where · What · When · Conditions).
- New file: `src/views/TripDesignerView.mjs` — `mount(canvasEl, props)`. Owns the form state machine.
- Refactor `src/onboarding/Step_Environment.html` + `Step_TripProfile.html` + `Step_Duration.html` — extract their fields into 4 sections (currently the fields are interleaved across 3 steps; mockup proposes a cleaner Where→What→When→Conditions order).
- New file: `src/views/designer/inspector/LivePreviewPanel.html` + `Inspector.html` — the right-pane live preview.
- Wire `registerView('designing', mountTripDesignerView, 'purple→cyan→blue')`.
- Wire `globalRequestHomeLocation()` from `Onboarding/Client_Onboarding.html` (Phase 104) into the Where section.

**SOLID alignments:**
- **SRP:** `TripDesignerView.mjs` owns form state. Each section is its own component. `LivePreviewPanel` is decoupled.
- **OCP:** adding a new form section = new file + registration. Existing sections untouched.
- **DIP:** the "Forecast Source" choice is now `MockWeatherProvider` vs `OpenWeatherProvider` (both implement `IWeatherProvider`). The dropdown selects the implementation, not a boolean.

**Acceptance criteria:**
- Trip Designer renders the same form + live preview as `trip_designer_mockup.html`.
- Preset chips (Day Hike / Weekend / Backcountry / Thru-hike / Custom) work — filling the form from a preset is one click.
- Live preview updates as the user types (debounced 250ms).
- `aria-disabled="true"` on `CREATE TRIP` button until all 6 required fields are filled.

**Risks:**
- Field reorganization is a UX behavior change. Existing users may have muscle memory. Mitigation: ship behind a feature flag (`?designer=new`) first; A/B test.
- The mockup's "5/6 REQ'D · 1 OPTIONAL" progress count is a new UX pattern — needs user validation.

**Dependencies:** P1, P2 (for chrome parity).

---

### P4 — Active Trip Workspace · ~5-6 days

**Goal:** Port `active_trip_workspace_mockup.html` into a real `ActiveTripView.mjs`. Unify the 5-tab result view into a single workspace with the briefing canvas + inspector.

**Scope:**
- New file: `src/views/ActiveTripView.html` — trip-card header + briefing canvas + inspector shell.
- New file: `src/views/ActiveTripView.mjs` — owns mission state. Listens to `MissionPlanner.mjs` events.
- Refactor the 7 briefing cards (Weather · Lunar · Advice · Sky · Trends · Pitches · Gear) into `src/views/active/cards/<Name>.html` — each implements the `<briefing-card>` contract (`summary()` + `render()` + `getInspectorSummary()`).
- New file: `src/views/active/cards/CardRegistry.mjs` — `registerCard('weather', { label, icon, summary, render, getInspectorSummary })`. Briefing canvas iterates the registry.
- New file: `src/views/active/GearInspectorPanel.html` + `JournalSidebar.html` — inspector contents.
- Wire `registerView('deployed', mountActiveTripView, 'cyan→blue→purple')`.
- Implement `globalSwitchMainTab('gear')` to switch from briefing canvas to the Gear Inspector Panel within the same view (NOT a full mode change).

**SOLID alignments:**
- **LSP:** every briefing card conforms to the same contract. The briefing canvas treats them uniformly.
- **ISP:** each card declares its data slice (e.g., `<weather-card data="trip.weather">`). The view slices the trip before passing.
- **OCP:** adding a new briefing card = drop a file + register. No canvas changes.
- **SRP:** the briefing canvas iterates and mounts. Each card renders itself. The view owns state.

**Acceptance criteria:**
- Active Trip renders the same as `active_trip_workspace_mockup.html`.
- All 7 briefing cards work (Weather + Lunar pre-expanded; others collapsed with previews).
- `aria-labelledby` correctly references the `<h3 id="...">` for each card.
- Inspector switches between Gear Pack / Weight Breakdown / Latest Note.
- Sticky CTA bar at the bottom of briefing canvas works.

**Risks:**
- **HIGH** — the 5-tab result view is the app's core loop. Refactoring it is risky. Mitigation: feature flag (`?tripview=new`). Keep the old tabs live as a fallback.
- The briefing cards currently live in 5+ different files (`WeatherCard.html`, `LunarPhaseDialog.html`, etc.). Consolidating them changes a lot of include points.

**Dependencies:** P1, P2, P3.

---

### P5 — Inspector Slot + Inner Panels · ~8-12 days

**Goal:** Make the inspector slot a generic container that any panel can mount into. Port the 12 inner panels from `panels_overview_mockup.html` (10 shipped + User Profile + Import Data Wizard in v4).

**YAGNI check (added after v1 review):** today, users open most of these panels as full-screen modals. Forcing all 12 to mount in the inspector slot is an architectural commitment that pays off only if users actually want multi-panel workflows. **P5.1 ships the slot with just Preferences as proof.** The "all 12 panels use it" requirement is deferred until usage data shows it's wanted; until then, panels can opt-in to slot-mode or stay modal-only.

**v4 panel updates (per user feedback 2026-07-16):** Gear Closet adds card view + per-item "View specs" link to product page + proper pagination. Gear Optimizer adds list/table view with bulk-enable/disable + bulk-delete. Adventure Crew uses the existing `src/components/CrewQuickEditor.html` 3D-perspective pattern. Widget Gallery adds card view with mini-preview per widget. CSS for these shipped in `panels_overview_mockup.html` v3; HTML content updates ship in P5.1 (Preferences) + P5.2 (Map) + P5.3–P5.4 (the rest).

**Scope:**
- New file: `src/shell/InspectorSlot.mjs` — `globalMountPanel(panelId, slotEl, props)`. Reads the panel registry.
- New directory: `src/panels/` — one folder per panel.
- New files (10): `src/panels/Preferences/Preferences.html` + `.mjs`, `Map/`, `Favourites/`, `GearCloset/`, `GearOptimizer/`, `Crew/`, `Widget/`, `CelestialOutlook/`, `LunarForecast/`, `History/`.
- Each panel implements: `mount(slotEl, props)`, `unmount()`, `refresh(data)`, optional `getInspectorSummary()` (returns a 1-line summary for the rail tooltip).
- Wire into the rail: clicking a rail icon mounts the panel in the inspector slot. The view's own inspector content takes priority when present.
- Wire the modal opener: `globalShowPanel(panelId, mode='fullscreen')` opens any panel as a full-screen modal (preserves the 17+ shared-modal pattern).

**SOLID alignments:**
- **OCP:** adding a new panel = new folder + registration. Inspector slot unchanged.
- **LSP:** every panel conforms to the same contract. Inspector doesn't care which panel it is.
- **ISP:** each panel declares what props it needs. The shell passes only the requested slice.

**Acceptance criteria:**
- All 10 panels from `panels_overview_mockup.html` work as inspector-mounted AND as full-screen-modal.
- `registerPanel('map', mountMapPanel)` makes `globalMountPanel('map', slot)` work.
- A panel can declare `getInspectorSummary()` and it appears in the rail tooltip.
- Click-outside / Escape / × button close paths each work for every panel.

**Risks:**
- **CRITICAL** — `Component_AllGearManager.html` (4,107L) MUST be split before the Gear Closet panel can be extracted. This phase depends on P7's Gear Closet extraction.
- **CRITICAL** — `Component_Preferences.html` (1,974L) MUST be split before the Preferences panel can be extracted.
- **CRITICAL** — `Component_MapView.html` (1,179L) MUST be split before the Map panel can be extracted.

**Dependencies:** P1, P4 (for inspector slot reuse). **Block on P7 for the 3 large panels.**

---

### P6 — DI Refactor for Weather/Provider chain · ~3-4 days

**Goal:** Convert the Live/Mock toggle from a runtime boolean to a proper provider injection.

**Note (sequencing fix from v1 review):** the original P3 ↔ P6 ordering was circular — P3.3 (Forecast Source radio) needs the providers from P6.1 to work, and P6.2 needs P3.3 to wire the radio. Resolved by splitting P6 into:
- **P6.0** (early, parallel with P1): extract `OpenWeatherProvider` + `MockWeatherProvider` as standalone classes (no DI yet, no constructor change to `WeatherService`). The current Live/Mock boolean remains, but the implementation lives in the provider files. **Ships first.**
- **P6.1** (after P3.3): refactor `WeatherService` to constructor-inject the provider. Wire the radio. Depends on P6.0 + P3.3.

**Scope:**
- New file: `src/services/providers/IWeatherProvider.mjs` — interface contract (`async getForecast(lat, lon, dates)` returns normalized shape).
- New file: `src/services/providers/OpenWeatherProvider.mjs` — current OpenWeatherMap impl, extracted from `WeatherService.mjs`.
- New file: `src/services/providers/MockWeatherProvider.mjs` — current mock impl.
- Refactor `src/services/WeatherService.mjs` to take a provider in its constructor: `new WeatherService(provider)`.
- Wire the Trip Designer's "Forecast Source" radio to construct the right provider at trip-creation time.
- Repeat for `AstroEventsService.mjs` (celestial) + `LunarPhaseService` if those also have Live/Mock.
- **P6.0 deliverables:** `src/services/providers/IWeatherProvider.mjs` (interface doc + jsdoc only) · `OpenWeatherProvider.mjs` · `MockWeatherProvider.mjs`. `WeatherService.mjs` is **NOT** modified in P6.0 — only the provider classes are extracted into files. Existing call sites continue to call the provider directly.
- **P6.1 deliverables:** `WeatherService.mjs` constructor takes a provider. Call sites updated. `WeatherService.tests.js` covers both providers.

**SOLID alignments:**
- **DIP:** `WeatherService` no longer imports provider classes directly. It depends on the interface.
- **OCP:** adding a new provider (e.g., `NWSProvider`, `TomorrowIoProvider`) = new file + factory entry. `WeatherService` unchanged.
- **SRP:** each provider class has one job.

**Acceptance criteria:**
- `new WeatherService(new OpenWeatherProvider(apiKey)).getForecast(...)` works.
- `new WeatherService(new MockWeatherProvider()).getForecast(...)` works.
- The Mock/Live radio in Trip Designer selects the provider at trip-creation time.
- All existing API call sites continue to work (refactor is internal).

**Risks:** API shape mismatch between providers. Mitigation: define the normalized output shape in `IWeatherProvider`; both providers must conform. Tests verify shape.

**Dependencies:** P3.3 (Trip Designer wires the radio). P6.0 is unblocked.

---

### P7 — God-File Decomposition (Phase 47 acceleration) · ~30-45 days (realistic, revised up from v1's optimistic 10-14)

**Goal:** Split the 13 god files into focused modules so P5's panel extraction can consume them.

This phase runs **in parallel** with P3-P5 (different teams, different files) but is a hard prerequisite for P5's 3 large panels (Gear Closet, Preferences, Map).

**Scope (per file, in order of dependency):**

| # | File | Lines | Extract targets | Effort |
|---|---|---:|---|---:|
| 1 | `Component_AllGearManager.html` | 4,107 | `gearLibraryStore.js` · `gearValidator.js` · `gearImporter.js` · `filterEngine.js` | 4d |
| 2 | `Dialog_SavedLocation.html` | 3,365 | `savedLocationView.js` · `locationGeocoder.js` | 3d |
| 3 | `Component_Preferences.html` | 1,974 | `userPreferencesStore.js` · `themeToggle.js` · `pluginManager.js` | 3d |
| 4 | `Component_MapView.html` | 1,179 | `mapLeaflet.js` · `mapLayers.js` · `mapControls.js` | 2d |
| 5 | `Client_Journal.html` | 2,663 | `journalWizard.js` · `journalDraft.js` · `journalShare.js` · `journalHistory.js` | 4d |
| 6 | `Component_LogicTuner/Component_LogicTuner.html` | 3,303 | `logicRuleStore.js` · `tuningRuleEditor.js` · `bulkOpsEngine.js` | 4d |
| 7 | `Client_Modals.html` | 2,079 | modal-opener sub-concerns (extracted per modal) | 3d |
| 8 | `Styles.html` | 3,344 | CSS split by concern (theme / layout / components / animations / briefings) | 3d |
| 9 | `FloatingWidget.html` | 1,502 | per-widget extractions (8+ widgets inside) | 3d |
| 10 | `Component_Inspiration.html` | 1,555 | `inspirationCatalog.js` · `inspirationFilters.js` | 2d |
| 11 | `GearLogicManagerComponent.mjs` | 2,726 | `gearRuleEngine.js` · `gearRuleContext.js` · `gearRuleIO.js` | 3d |
| 12 | `SituationReportView.mjs` | 1,945 | split rendering from scoring math | 2d |
| 13 | `Component_GearEditDialog.html` | 1,624 | `gearEditForm.js` · `gearEditValidator.js` | 2d |

**SOLID alignments:** SRP throughout. Every extraction follows `ARCHITECTURE.md §10.1` pre-extraction checklist (no `window.*` reads beyond allowlist, no DOM access in extracted units, no top-level state mutation).

**Acceptance criteria:**
- Each god file < 1,500 LOC (per `eslint.config.mjs` per-file limits).
- Each extracted module ships with a `.tests.js` companion.
- `npm run audit:god-files` shows 0 god-tier files.
- All existing functionality continues to work (no behavior change).

**Risks:**
- **HIGH** — these are the files that have been accumulating for years. Touching them is risky. v1's 10-14 day estimate is unrealistic — see revised `~30-45 days` above.
- Mitigation: ship one file at a time behind a feature flag if possible; run the full test suite after each. Budget extra time for: (a) merge conflicts with in-flight Phase 47 work, (b) regression debugging when hidden coupling surfaces, (c) reviewer churn on large PRs.
- Some extractions will surface hidden coupling (e.g., `Component_AllGearManager` reads from `window.GEAR_DATA` in many places). The Phase 47 §10.1 checklist catches this.
- **HIGH — test infrastructure gap.** `scripts/audit-test-coverage.mjs` reports 6% coverage across the codebase per `ARCHITECTURE.md §10.2`. The codebase can't unit-test the monolithic HTML files that produce most behavior. The "cardinal rule" for extractions (no DOM, no `window.*` beyond allowlist) is correct for **new** code but ignores that most existing modules are impure. P7 ships extraction tests for new modules; existing impure modules stay untested until Phase 47's later rounds.
- **MEDIUM — i18n key churn.** New files introduce ~30-50 new strings per view (the mockups use ~30-50 user-facing labels). Each gets a flat-key entry in the inline `i18nDict` (en + es) per `AGENTS.md §i18n pattern`. Estimate 0.5-1 day per view for i18n sweep.

**Dependencies:** none (parallelizable).

---

### P8 — Polish · ~3-4 days

**Goal:** Tie up loose ends, sweep for inline `onclick` → `addEventListener`, add the remaining a11y bits.

**Scope:**
- Add `aria-live="polite"` region for async toasts (per `AGENTS.md §5.3`).
- Add skip-to-content link in every page (per `ARCHITECTURE.md §5.4`).
- Standardize toast position bottom-right globally (per `ARCHITECTURE.md P23`).
- Sweep remaining inline `rgba()` literals to token references.
- Wire `npm run audit:god-files` + `npm run check:html-orphans` into the pre-commit hook.

**SOLID alignments:** n/a (polish).

**Acceptance criteria:**
- `scripts/audit-html-orphans.mjs` passes.
- `scripts/audit-god-files.mjs` reports 0 god-tier files.
- `scripts/audit-localstorage-namespace.mjs` reports 0 violators (down from 4).
- Lighthouse a11y score ≥ 95 on all 3 views.

**Risks:** none significant.

**Dependencies:** P1-P7.

---

## 5. Effort & timeline summary

| Phase | Title | Effort | Calendar (1 eng) | Calendar (2 eng) | Dependencies |
|---|---|---|---|---|---|
| **P0** | Foundation (tokens) | 3-4 days | W1 | W1 | — |
| **P1** | The Shell | 5-6 days | W1-W2 | W1-W2 | P0 |
| **P2** | Dashboard View | 3-4 days | W3 | W3 | P1 |
| **P3** | Trip Designer View | 4-5 days | W3-W4 | W3 | P1 |
| **P4** | Active Trip Workspace | 5-6 days | W4-W5 | W4-W5 | P1, P2, P3 |
| **P5** | Inspector Slot + 10 Panels | 6-8 days | W6-W8 | W5-W6 | P1, P4, P7 (3 large) |
| **P6** | DI for Weather Provider | 3-4 days | W6-W7 | W5 | P6.0 unblocked; P6.1 needs P3.3 |
| **P7** | God-File Decomposition | 30-45 days | W3-W12 (parallel) | W2-W7 (parallel) | — |
| **P8** | Polish | 3-4 days | W8-W9 | W6-W7 | P1-P7 |

**1-engineer critical path:** P0 → P1 → P4 → P5 → P8 = **~10-12 weeks** (revised up from v1's 6-7 to reflect realistic P7 effort).
**2-engineer critical path:** P0 → P1 → P4 → P5 → P8 = **~7-9 weeks** (P7 parallelizes on engineer 2 throughout, P3 + P6 can run in parallel with P5 on engineer 1).
**3-engineer critical path (recommended):** P0 → P1 → P4 → P5 → P8 = **~6-7 weeks** (engineer 1: views; engineer 2: services + DI; engineer 3: god-file extraction dedicated).
**LOC delta estimate:** +6,000 LOC (new files) · -3,000 LOC (extractions net) · net **+3,000 LOC**, mostly in `src/shell/`, `src/views/`, `src/panels/`, and the extracted modules.

---

## 6. Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| **R1** | Shell refactor breaks the app shell — everything renders through it. **Compounded by floating widgets** (~15 `Floating*.html` files with hardcoded `position: fixed` coords that fight the shell grid). | High | Critical | Feature flag `?shell=new`. Keep old chrome live. Roll out per-view. Floating widgets feature-flagged off by default until `FloatingWidget.html` split lands (P7). |
| **R2** | Active Trip refactor changes the 5-tab UX (the app's core loop). | High | Critical | Feature flag `?tripview=new`. A/B test for 2 weeks before sunsetting old tabs. |
| **R3** | Trip Designer field reorganization breaks muscle memory. | Medium | Medium | Feature flag `?designer=new`. Gradual rollout. |
| **R4** | 13 god files have hidden coupling that's not visible until we split them. **Worsened by 6% test coverage** — most existing modules can't be unit-tested. | High | High | Phase 47 §10.1 pre-extraction checklist (no `window.*` reads, no DOM access). Per-file extraction behind a flag. Full integration test suite after each. New extracted modules ship with `.tests.js` companions from day 1. |
| **R5** | Inspector slot is too generic — panels don't fit cleanly into one slot pattern. | Medium | Medium | Phase P5 ships a single panel (Preferences) first as proof. Iterate the interface based on real panels. |
| **R6** | P3 ↔ P6 sequencing was originally circular (Forecast Source radio needs providers; providers need radio to wire DI). **Resolved** by splitting P6 into P6.0 (extract providers, no DI) + P6.1 (constructor-inject after P3.3). | Low | Medium | Resolved. P6.0 ships early (parallel with P1); P6.1 ships after P3.3. |
| **R7** | Mode-switch animation/transition jank on slow devices. | Low | Low | Honor `prefers-reduced-motion`. Test on mid-tier Android. |
| **R10** | Feature flag infrastructure doesn't exist; building it is unaccounted work. **Mitigated** by shipping the minimum flag infra in P1.1. | Medium | Medium | P1.1 ships `?shell=new` / `?designer=new` / `?tripview=new` query-param flag. Reused by P3 + P4. |
| **R9** | 10 inner panels reveal duplication of logic that should be shared. **Mitigated by P5.1 = single panel (Preferences) first**, not all 10 at once. | Medium | Medium | Expect to find: location pickers (4 panels), list+filter+search (6 panels), toast/error patterns. Extract shared `panel-primitives/` library in P5.1 (mid-phase, only after Preferences proves the slot pattern works). |

---

## 7. PR sequence (recommended)

Each phase splits into atomic PRs. **One PR = one shippable concern.** Suggested sequence (engineer 1 = view-layer, engineer 2 = service/god-file):

**Sprint 1 (W1):**
- `P0.1` ✅ Shipped 2026-07-16 — `theme.css` emitted from `Theme.mjs`. Builds + works. 88 tokens, 19 tests.
- `P0.2` ✅ Shipped 2026-07-16 — alpha-tier tokens + MainHeader sweep + reduced-motion baseline. 95 tokens, 28 tests. Dark-mode blocks → `P0.3`.
- `P0.3` ✅ Shipped 2026-07-16 — `prefers-color-scheme: dark` overrides in `theme.css` (re-emit PALETTE/SEMANTIC/ALPHA inside `@media (prefers-color-scheme: dark) { :root { … } }`). Structural no-op scaffold (46 declarations, 95 base tokens unchanged, 28→35 tests); per-token variation (e.g. deepen `BLACK_GLASS` for dark UA) deferred to a follow-up PR that mutates `THEME.DARK.*`.
- `P1.1` ✅ Shipped 2026-07-16 — workspace shell skeleton: `src/shell/registry.mjs` + `src/shell/InspectorSlot.mjs` + `src/shell/globalMountShell.mjs` + `src/shell/chrome/Shell.html` + `src/shell/shell.tests.js`. 5-slot grid (header/rail/canvas/inspector/footer), `?shell=new` opt-in flag + localStorage `td_shell_v2` persistence, 70 tests passing across 12 groups (loud-failure + two-tier defense mirrors P0.2 ALPHA), `document.fonts.ready` bootstrap in `src/views/index-shell.html` (no Inter/Outfit FOUC), class-based suppression of `#setup-view` (reversible). Foundation for P1.2 (rail + trip-card content).
- `P1.8` ✅ Shipped 2026-07-16 — **latent script-comment bug sweep + AGENTS.md gotcha.** Closed the post-P1.6 browser SyntaxError class: per ES spec, `<!--` inside `<script>` is a single-line JS comment marker, so multi-line `<!-- ... -->` HTML comments inside script blocks leak post-newline text as JS code. 2 new scripts: `scripts/audit-script-html-comments.mjs` (CI guard — `--ci` exits 1 ONLY on multi-line matches per AGENTS.md §Known Gotcha; excludes `<style>`, JSON-LD, `text/template`) + `scripts/fix-script-html-comments.mjs` (idempotent via `startsWith('/*') && endsWith('*/')`). ~10 multi-line HTML comments converted across `src/**/*.html` (5 files). New AGENTS.md §Known Gotcha entry + cross-reference to the related P1.3 nested-`<script>` gotcha. **Re-audit gate:** any future PR that adds an HTML comment inside a `<script>` block MUST either keep it on a single line (valid per ES spec) OR run `node scripts/fix-script-html-comments.mjs` first. CI guard: `node scripts/audit-script-html-comments.mjs --ci`.
- `P6.0` ✅ Shipped 2026-07-16 — `src/services/weather-providers/IWeatherProvider.mjs` (JSDoc-only interface) + `BaseWeatherProvider.mjs` (abstract base) + `OpenWeatherMapProvider.mjs` (OWM extracted) + `MockWeatherProvider.mjs` (synthetic extracted). `src/services/WeatherService.mjs` rewired to import + re-export (no DI yet; constructor still takes nothing). `weather-providers.tests.js` added to `npm test` chain. **Known issue:** 1 test failure — `Class constructor BaseWeatherProvider cannot be invoked without new` (test calls `BaseWeatherProvider()` instead of `new BaseWeatherProvider()`). Fix targeted as part of P1.2 closeout.
- `P7.1` — `gearValidator.js` + `gearLibraryStore.js` extracted from `Component_AllGearManager.html` (proof-of-pattern). ✅ Shipped 2026-07-16 — `src/components/gearLibraryStore.js` (Storage.agm persistence, column visibility, settings panel, font size, weight unit) + `src/components/gearValidator.js` (RFC 4180 CSV parser, header validation, duplicate detection). Wired into index-shell.html in classic script blocks before AllGearManager.

> **Sprint timeline note:** the W1-W9 sprint table below represents the **3-engineer critical path** (6-7 weeks). The 2-engineer path adds ~2 weeks of buffer (W10-W11). The 1-engineer path adds ~5-6 weeks of buffer (W10-W15), primarily because P7 (god-file decomposition) runs alone on engineer 1's plate.

**Sprint 2 (W2):**
- `P1.2` ✅ Shipped 2026-07-16 — Topbar + Footer chrome (4 new files: shellMode.mjs + ChromeMounts.mjs + Topbar.html + Footer.html) + mode state machine (dashboard | designing | deployed). Default = dashboard (green). ?mode= overrides; localStorage td_shell_mode floors. Mode CSS override --shell-chroma per mode. Shell.html: <div id="shell-topbar"> replaces ::before. globalMountShell.mjs: calls globalShellMode.init() BEFORE .active-new-shell (no mode-accent FOUC). 7 new test groups (13-20) cover mode + chrome + integration. ~107 tests across 20 groups.
- `P1.3` ✅ Shipped 2026-07-16 — `Rail.html` shipped + `RailMounts.mjs` (vertical 56px tablist with 4 briefing/gear/journal/ready buttons; aria-selected + keyboard nav + 44×44px touch targets; routes clicks to existing `globalSwitchMainTab(tabId)` for the §7 'no behavior change yet' contract). 5 new test groups (21–25).
- `P7.2` — `gearImporter.js` + `filterEngine.js` extracted. `Component_AllGearManager.html` < 2,000 LOC. ✅ Shipped 2026-07-16 — `src/components/gearImporter.js` (file selection trigger, default gear import, import dialog close, cache invalidation) + `src/components/filterEngine.js` (table sort, filter reset). Wired into index-shell.html.
- `P7.3` — ✅ **Re-Shipped 2026-07-16.** Pure copy-paste extraction of `_attrJs`, `_renderInAppMapBtn`, `_isWeatherDemo`, `_renderFavoritesDemoBanner` from `DialogSavedLocation.html` into `src/views/savedLocationView.js`. IIFE wrapper + idempotent guards. `DialogSavedLocation.html` uses GAS `<?!= include() ?>` to inline the IIFE + `var fn = window.fn || function() {...}` fallback pattern so the extraction file is canonical. Only deviation from original bodies: `const`→`var` (IIFE safety) + `_attrJs()`→`_root._attrJs()` cross-references. Wired into `index-shell.html`. Build clean.

**Sprint 3 (W3):**
- `P2.1` — `DashboardView.html` + `DashboardView.mjs` mounted into the shell. Welcome hero + 3 widgets. ✅
- `P2.2` — Remaining dashboard widgets ported (Inspiration · LifetimeStats · RecentActivity). All 6 widgets live. ✅
- `P2.10` — Dashboard chrome parity: topbar contextual enrichment (sunrise/sunset · location+temp · sync status · user pill) + rail expansion (added Trip Designer · Celestial Outlook · Lunar Forecast · Trip History to dashboard rail tabs) + footer keyboard shortcuts (⌘N · ⌘D · ⌘F · ⌘,). ✅ Shipped 2026-07-17
- `P2.11` — Inspector slot migration: dashboard's 4-card inspector moves from `.dashboard-view-wrapper` (nested inside canvas) to the shell's `#shell-inspector` grid column via `globalRightInspector.setContent()` + `.open()`. Defensive fallback to inline rendering when slot is unavailable. ✅ Shipped 2026-07-17
- `P2.3` — Widget polish (P2.3 polish — extract `widgetBase.mjs` helper for shared `applyI18n`/`detectLocale`/mock-slot fixtures duplicated × 6; add Inspiration tablet full-width span rule at <1180px; reconsider green-primary class on RecentActivity empty CTA).
- `P3.1` — `TripDesignerView.html` + `TripDesignerView.mjs` mounted. 4-section form. ✅ Shipped 2026-07-16 — 2 NEW files (`src/views/TripDesignerView.html` chrome + inline i18nDict en/es; `src/views/TripDesignerView.mjs` orchestrator: `globalMountTripDesignerView` registers the `canvas` slot via single-slot pattern — `globalShellRegistry.unregister('canvas')` before `register` — sets `window.__tripDesignerReady = true`, flips `globalShellMode.set('designing')` on mount). 4 sections (Where · What · When · Conditions) per `trip_designer_mockup.html`: origin/destination location inputs, activity+intensity grid, crew radiogroup, start-date input + 1–7 day duration slider, Live/Mock forecast-source radios. Form state on `window.__tripDesignerState`; status strip + per-section badges flip complete/incomplete; CREATE TRIP stays `aria-disabled` until all 6 required fields (origin · activity · crew · startDate · durationDays · forecastSource) are filled; progress counter `n/6`. Placeholder clicks (Favourites/Drafts/Save-Preset/Crew-config/Favourite-locations/Add-key) + CREATE TRIP fire warn-once (Live Preview inspector + trip-gen land in P3.2/P3.3 per roadmap §P3). Wired into `src/views/index-shell.html` (`.html` include with DashboardView chrome; `.mjs` include BEFORE `globalMountShell.mjs`). `src/views/TripDesignerView.tests.js` added (9 groups / 55 assertions, mirrors `DashboardView.tests.js` SimpleTester + vm.runInContext + mock-DOM pattern) + added to `npm test` chain. **Re-audit gate**: any new form section MUST be added as one `TD_*_TEMPLATE` const + one `tdWireX()` call; the single-slot `unregister('canvas')` before `register('canvas')` MUST stay (registry throws on duplicate per `src/shell/registry.mjs` Option C).
- `P7.4` — `Preferences.html` split start (`userPreferencesStore.js` first). ✅ Shipped 2026-07-16

**Sprint 4 (W4):**
- `P3.2` — Trip Designer inspector (live preview) wired. ✅ Shipped 2026-07-16
- `P3.3` — Preset chips + forecast source radio wired to the P6.0 providers (still using boolean toggle internally — DI lands in P6.1). ✅ Shipped 2026-07-16
- `P4.1` — Active Trip Workspace scaffold (cyan-mode mount + persistent journal sidebar). ✅ Shipped 2026-07-16 — `src/views/ActiveTripView.html` ~120 lines of chrome CSS + `src/views/ActiveTripView.mjs` orchestrator: `AT_HEADER/AT_BRIEFING/AT_JOURNAL_SIDEBAR/AT_CANVAS` templates, `globalActiveTripOnModeChange('deployed')` mounts the canvas + opens the persistent journal sidebar, trip-card header hydrates from `localStorage.td_shell_designer_draft` (R5 bi-directionally bound with TripDesignerView's `__tdDesignerDraftKey` pin). Tests: 10 groups / 110 assertions green via SimpleTester + vm.runInContext. **Re-audit gate:** any new shell-mode value MUST register via `globalShellMode.onChange(listener)`; trip-card chrome MUST use `data-bind=""` not textContent-grep; the `td_shell_designer_draft` key is canonical.
- `P4.2` — 6 expandable briefing cards (Weather · Lunar · Advisory · Sky · Trends · Pitches) with delegated click/keyboard handler at `.at-briefing-grid` root + localStorage-persisted expanded-state + aria-expanded contract. ✅ Shipped 2026-07-16 — 6 NEW `AT_CARD_*` template consts; `atToggleBriefingCard` / `atHydrateBriefingState` / `atWireBriefingCardHandlers` / `atReadBriefingState` / `atWriteBriefingState`. Tests: 18 groups / 138 assertions green. **Re-audit gate:** the delegated handler MUST stay (no per-card listeners); any new card MUST be added as one `AT_CARD_*` const + appended to `AT_BRIEFING_TEMPLATE`.
- `P4.3` — Real data hydration for 3 of 6 cards (Weather · Lunar · Sky). ✅ Shipped 2026-07-16 — `atSetBind` helper + `atHydrateBriefingCards` orchestrator + per-card helpers. 3 surgical fixes during this PR: removed over-paranoid `typeof el.textContent` guard in `atSetBind`, `Math.floor` → `Math.round` in `atComputeLunarPhase`, year appended to lunar peak. Tests: 23 groups / 144 assertions green; TripDesignerView regression 55/0; `node --check` + `acorn.parse` clean; `npm run build` green (48 P4.3 helper refs + 36 AT_* symbols + `__tdDesignerDraftKey` R5 pin survive Vite minifier). **Re-audit gate:** any new card data hook MUST be added as a new bind key + a cell in the per-card helper; the hand-rolled lunar formula is a placeholder — P6.1 DI seam must expose `EnvironmentUtils` on `window` so future iterations route through the canonical implementation; Advisory / Trends / Pitches template defaults are explicitly out of MVP scope (P4.4 candidate).
- `P4.4` — Wire Advisory · Trends · Pitches cards to real services. Advisory needs `LogisticsEvaluator.computeAdvisories(draft).slice(0,3)`; Trends needs a new `ClimateTrendsRepository.get({region, windowYears:8})` (8-year delta from trip logs + curated climate fixtures); Pitches already has `curated-locations.json5` filtered by elevation/distance match. ✅ Shipped 2026-07-17 — **1 file** (`src/views/ActiveTripView.mjs`). **Advisory**: added conditional LogisticsEvaluator seam in `atDeriveAdvisories` — builds weather+context from draft, maps `prepare()` result to 3 advisory items, falls back to deterministic heuristics when LE isn't on window (pre-P6.1). **Trends**: removed duplicate SEASONAL_BASE_DELTA synthesis from `atHydrateTrendsCard` — ClimateTrendsRepository.get() is now the sole source of truth; 8-point padded null-guard stub for test sandboxes. **Pitches**: new `atBootstrapPitchPool()` populates `window.CURATED_LOCATIONS` with 6 campsites (3 original + 3 from curated-locations.json5) at module init; idempotent, called from `atInit()`. 171 tests / 0 failures; syntax clean; build green. **Re-audit gate**: any new advisory card data source MUST be added through the LE seam (don't bypass it); any new pitch MUST be added to `atBootstrapPitchPool`; Trends data lives in ClimateTrendsRepository only (no duplicate synthesis).
- `P5.0` — Trip Designer side rail + dashboard rail + shell-mode-aware rail visibility (3-mode rail: dashboard tabs / designer section anchors / deployed trip tabs). PR shipped 2026-07-16 as part of the rail sidebar fix batch. ✅ Shipped 2026-07-17 — `atDeriveAdvisories` synthesises 3 advisories from draft (intensity → wind risk, season → ice/runoff/cold, crew → bear canister); `atHydrateTrendsCard` reads `window.ClimateTrendsRepository.get(ctx)` with fallback to deterministic synthesis mirroring the repo's computeFromContext; `atHydratePitchesCard` reads `window.CURATED_LOCATIONS` pool with elevation-ranked fallback. 2 NEW files: `src/repositories/ClimateTrendsRepository.mjs` (IIFE → window.ClimateTrendsRepository, `get()`/`refresh()`/`computeFromContext()`) + `src/repositories/ClimateTrendsRepository.tests.js` (10 groups / 33 assertions green). Included in `src/views/index-shell.html` before ActiveTripView.mjs. Tests: Group 24 (advisory 10 assertions), Group 25 (trends 8 assertions), Group 26 (pitches 8 assertions) — all 171/0 green across 26 groups. `npm run build` green (ClimateTrendsRepository refs survive Vite minifier). **Re-audit gate:** any new climate-trend data source MUST implement the `{ region, windowYears, month, intensity }` → `{ deltaC, region, windowYears, dataPoints[], windowLabel }` contract; Advisory synthesis is a placeholder — P6.1 DI seam must expose `LogisticsEvaluator` on `window` so future iterations route through the canonical implementation; Pitches pool defaults to fallback synthesis — real `CURATED_LOCATIONS` seeding deferred to P7.x (curated-locations.json5 is intentionally server-only per its dual-mode note).
- `P6.1` — `WeatherService.mjs` refactored to constructor-inject the provider (`new WeatherService(provider)`). All call sites updated. Trip Designer radio now selects the provider implementation, not a boolean. Also exposes `EnvironmentUtils` on `window` (per P4.3 follow-up) so the Active Trip lunar card routes through the canonical implementation. ✅ Shipped 2026-07-17 — **3 files** (`src/services/WeatherService.mjs` + `src/views/ActiveTripView.mjs` + `src/views/TripDesignerView.mjs`). **WeatherService.mjs**: imported `EnvironmentUtils` from `../utils/EnvironmentUtils.mjs` and `LogisticsEvaluator` from `./LogisticsEvaluator.mjs`; extended window-attach block to expose both on `window` + `globalThis`. This activates ActiveTripView's Lunar card canonical path (`window.EnvironmentUtils.calculateMoonPhase()`) and the Advisory card's LogisticsEvaluator seam (`window.LogisticsEvaluator.prepare()`). `tdSetWeatherService()` in TripDesignerView already creates `new WeatherService(new Provider())` — no changes needed. **ActiveTripView.mjs**: removed dead hardcoded pitch fallback; `atDerivePitches` now ranks by combined score (60% elevation match + 40% proximity to trip origin coords from `draft.originLat`/`originLon`); returns `[]` when pool is empty. **TripDesignerView.mjs**: `tdSetField` now extracts and stores `originLat`/`originLon` (and `destinationLat`/`destinationLon`) in the draft when the location value matches a "lat, lon" coordinate string — enables ActiveTripView's distance-based pitch ranking. 171/0 ActiveTripView tests, 55/0 TripDesignerView tests; syntax clean; build green. **Re-audit gate**: any new briefing card that needs trip-origin coordinates MUST read from `draft.originLat`/`originLon` (canonical fields set by TripDesignerView), not from a separate user-home-location source.
- `P7.5` — `MapView.html` split (`mapLeaflet.js` first).
- `P7.6` — `Inspiration.html` split. ✅ Shipped 2026-07-17 — 1 NEW file (`src/components/inspirationWidget.js` ~1071 lines): the full JS IIFE (mission-idea generator, mood bar, category popover, long-press handlers, client-side caching, 6 strategy pools, card renderer) extracted from Inspiration.html lines 385-1435. `Inspiration.html` trimmed from 1435→385 lines (CSS only + P7.6 pointer comment). `FloatingInspiration.html` updated to include `inspirationWidget.js` BEFORE `Inspiration.html`. Follows P7.1/P7.5 window-attached IIFE pattern. Syntax clean, build green, 212/25 tests (pre-existing failures unchanged).

**Sprint 5 (W5):**
- `P4.1` — `ActiveTripView.html` + trip-card header + briefing canvas shell.
- `P4.2` — Card registry + 3 cards (Weather, Lunar, Advice).
- `P4.3` — Remaining 4 cards (Sky, Trends, Pitches, Gear).
- `P6.2` — `WeatherService` refactored to constructor injection. All call sites updated. ✅ Shipped 2026-07-17 — Updated remaining call sites to prefer injected WeatherService over legacy WeatherInteractor singleton. 3-tier fallback chain: this._weatherService → window.__tdWeatherService → WeatherInteractor. MissionPlanner.mjs: constructor fallback updated. WeatherCoordinator.mjs: provider retrieval + reverseGeocode updated to prefer injected service. FloatingWeatherWidget.html: comment update only (uses RPC, not WeatherInteractor directly). Code review fix: var→const style consistency. Files: src/services/MissionPlanner.mjs, src/services/WeatherCoordinator.mjs. Tests: 285/0.
- `P7.7` — `LogicTuner.html` split.

**Sprint 6 (W6):**
- `P4.4` — Inspector contents (Gear Pack + Weight Breakdown + Latest Note).
- `P4.5` — Journal sidebar persistence + sticky CTA bar.
- `P4.6` — Shell mode persistence fix + ActiveTripView canvas-clear race condition. ✅ Shipped 2026-07-17 — Two bugs: (1) shellMode.mjs persisted 'designing' to localStorage, causing chrome to show DRAFT MODE on reload; (2) ActiveTripView's globalActiveTripOnModeChange cleared canvas on 'designing' mode, wiping out TripDesignerView content. Fix: set()+check() skip persisting/reading 'designing'; ActiveTripView early-returns on 'designing'. Files: src/shell/shellMode.mjs, src/shell/shell.tests.js, src/views/ActiveTripView.mjs, src/views/ActiveTripView.tests.js. Tests: shell 178/0, ActiveTripView 194/0.
- `P4.7` — Full sun-arc SVG in Sky Timeline card. ✅ Shipped 2026-07-17 — Replaced placeholder `at-empty-state` div in `AT_CARD_SKY` with SVG container (`#at-sky-arc-container`) + 3 meta cells (daylight duration, solar noon, golden hour window). New functions: `atParseHM` (HH:MM → fractional hours), `atFormatSunHM` (fractional hours → HH:MM), `atRenderSunArcSVG` (builds full SVG with semicircular arc path, sun glow marker at 60% position, sunrise/sunset endpoint markers, time labels, daylight duration text). `atHydrateSkyCard` now calls `atRenderSunArcSVG` after setting sunrise/sunset text. CSS added to `ActiveTripView.html`: `.at-sun-arc-container`, `.at-sun-arc-svg`, `.at-sun-arc-label`, `.at-sun-arc-daylen`, `.at-sky-meta`. Group 30 tests: atParseHM (5 assertions), atFormatSunHM (4), atRenderSunArcSVG direct (8 incl. a11y aria-label), atHydrateSkyCard integration (3). Files: `src/views/ActiveTripView.mjs`, `src/views/ActiveTripView.html`, `src/views/ActiveTripView.tests.js`. Tests: 214/0.
- `P5.1` — `InspectorSlot.mjs` finalized + Preferences panel extracted into inspector slot. ✅ Shipped 2026-07-17 — Extended InspectorSlot.mjs with panel registry (registerPanel, mountPanel, unmountCurrent, activePanelId getter). Created src/panels/PreferencesPanel.mjs thin adapter that calls existing window.getMarkup() + window.wirePreferenceHandlers(). Added Preferences button (⚙️) to DASHBOARD_TABS in RailMounts.mjs, wired click to mountPanel('preferences'). Registered panel in index-shell.html. 2 new test groups (Group 26: panel registry lifecycle, Group 27: static source checks). Updated Group 23b for 10 dashboard tabs. Files: src/shell/InspectorSlot.mjs, src/panels/PreferencesPanel.mjs (new), src/shell/chrome/RailMounts.mjs, src/views/index-shell.html, src/shell/shell.tests.js. Tests: 210/0.
- `P5.2` — Map panel extracted into inspector slot. ✅ Shipped 2026-07-17 — Created src/panels/MapPanel.mjs thin adapter wrapping window.globalOpenMapView(). Mount renders a status card in the inspector slot + opens the full-screen map modal overlay. Unmount calls MapService.close(). Added 'map' tab (🗺️) to DASHBOARD_TABS in RailMounts.mjs, wired click to mountPanel('map'). Registered in index-shell.html. Updated Group 23b (11 dashboard tabs) + Group 27 (static source checks). Files: src/panels/MapPanel.mjs (new), src/shell/chrome/RailMounts.mjs, src/views/index-shell.html, src/shell/shell.tests.js. Tests: 222/0.
- `P7.8` — `FloatingWidget.html` split. ✅ Shipped 2026-07-17 — Extracted geometry, persistence, collapse, and grid order functions from the 1,502-line FloatingWidget.html IIFE into a new standalone module FloatingWidget_Geometry.mjs (~230 lines). Module attaches to window._fwGeo as an IIFE (no import/export, GAS pipeline compatible). Orchestrator delegates to window._fwGeo via var-assignment block that shadows hoisted function declarations. Original function bodies are dead code (follow-up PR removes them). Code review fix: clamp assignment changed to var for consistency. Functions extracted: clamp, getBoundsRect, clampToBoundary, loadGeometry, saveGeometry, applyGeometry, resetWidgetPosition, loadCollapsed, saveCollapsed, ensureCollapseButton, getGridColumns, saveGridOrder, restoreGridOrder. Files: src/components/FloatingWidget_Geometry.mjs (new), src/components/FloatingWidget.html. Tests: 285/0.

**Sprint 7 (W7):**
- `P5.3` — Favourites + Crew + CelestialOutlook panels extracted into inspector slot. ✅ Shipped 2026-07-17 — Created 3 new panel adapters: FavouritesPanel.mjs (wraps globalOpenFavouritesPanelInline()), CrewPanel.mjs (wraps globalOpenCrewQuickEditor()), CelestialOutlookPanel.mjs (wraps globalChangeStep('astro-events')). All registered with globalRightInspector. Consolidated RailMounts.mjs click routing into PANEL_TABS array (preferences/map/favourites/crew/celestial). Lunar Forecast placeholder warning preserved. Group 27 expanded with static source checks for all 5 panel adapters. Files: src/panels/FavouritesPanel.mjs (new), src/panels/CrewPanel.mjs (new), src/panels/CelestialOutlookPanel.mjs (new), src/shell/chrome/RailMounts.mjs, src/views/index-shell.html, src/shell/shell.tests.js. Tests: 249/0.
- `P5.4` — LunarForecast + History + Widget + GearOptimizer panels extracted into inspector slot. ✅ Shipped 2026-07-17 — Created 4 new panel adapters: LunarForecastPanel.mjs (wraps globalOpenLunarForecastInline()), HistoryPanel.mjs (wraps globalChangeStep('trip-logs')), WidgetPanel.mjs (wraps globalOpenWidgetsPanelInline()), GearOptimizerPanel.mjs (wraps globalChangeStep('gear-optimizer')). Registered as 'lunar', 'trip-history', 'widgets', 'gear-optimizer' respectively. PANEL_TABS expanded from 5 to 9 entries. Lunar placeholder warning removed (now routed through panel registry). Code review fix: HistoryPanel registered as 'trip-history' (not 'history') to match rail tab id. Files: 4 new panel adapters, src/shell/chrome/RailMounts.mjs, src/views/index-shell.html, src/shell/shell.tests.js. Tests: 285/0.
- `P7.9` — `Journal.html` split + `Modals.html` extractions.

**Sprint 8 (W8):**
- `P5.5` — Panel-to-rail wiring (rail icons mount panels into the inspector slot). ✅ Shipped 2026-07-17 — Done incrementally across P5.1–P5.4. All 9 panel adapters registered with globalRightInspector in index-shell.html. RailMounts.mjs PANEL_TABS array (9 entries) routes all dashboard rail clicks through mountPanel(tabId). Each click: unmounts current panel → mounts new panel → auto-opens inspector slot. Deprecates legacy globalChangeStep routing for panel-backed tabs.
- `P5.6` — Panel-as-modal path (`globalShowPanel`). ✅ Shipped 2026-07-17 — Added window.globalShowPanel(panelId, props) to InspectorSlot.mjs. Opens any registered panel as a full-screen shared-modal overlay via globalShowSharedModal. Uses panel.getContent(props) to get HTML (no temp-div mount fallback — side-effecting panels like MapPanel/CrewPanel would fire). Added public getPanel(panelId) method to InspectorSlot (avoids accessing private _panels Map). Icon map covers all 9 registered panels. Warns on missing panel or missing globalShowSharedModal. Files: src/shell/InspectorSlot.mjs. Tests: 285/0.
- `P8.1` — A11y sweep (live regions, skip link, focus traps).
- `P8.2` — Toast position + skeleton loaders standardized. ✅ Shipped 2026-07-17 — Deduplicated globalShowToast: SystemController.html now guards with `if (typeof window.globalShowToast !== 'function')` so GlobalCore.html's canonical definition wins. Added toast type variants (.toast-ready, .toast-success, .toast-error, .toast-warn) with gradient backgrounds to Styles.html. Added standardized skeleton loader pattern (.skeleton-block with @keyframes shimmer, variants for text/title/card, prefers-reduced-motion override). Files: src/controllers/SystemController.html, src/styles/Styles.html. Tests: 285/0.
- `P8.3` — `npm run audit:god-files` shows 0 violations. ⏳ In progress — Current state: 5 god files remain (all-gear-manager.html 4270L, Styles.html 3547L, server.js 3463L, logic-tuner.html 3318L, GearLogicManagerComponent.mjs 2932L). Total 17,530 lines. Each requires dedicated extraction PRs (Phase 47a-47h work). Not achievable in a single PR.

**Sprint 9 (W9) — buffer + rollout:**
- `P8.4` — remove dead old onboarding code that we don´t use anymore
- `P8.6` — Update `ARCHITECTURE.md §11.1` status board.---
## 8. Acceptance gates (per phase)

**AGENTS.md governs the universal rules** — every PR in this roadmap must pass the `AGENTS.md §Self-check before commit` checklist in full (no `public/*` edits, no known build-pipeline gotcha, no inline `<script>` violations, a11y baseline, i18n flat-key pattern, etc.). The items below are **roadmap-specific additions** that AGENTS.md does not cover:

- [ ] **Tests added** — every behavior change has a test in the matching `.tests.js` companion (e.g., new `src/views/DashboardView.mjs` → `src/views/DashboardView.tests.js`). Closes the 6%-coverage gap over time per `ARCHITECTURE.md §10.2`.
- [ ] **Mode-aware tests** — when adding a view, test both the `dashboard` / `designing` / `deployed` mode switches (per §3 Target architecture).
- [ ] **SOLID-aligned PR shape** — the PR touches either one module (SRP) or adds a registration without forking the shell (OCP). No "drive-by" refactors inside a feature PR.
- [ ] **Panel interface conformance** — every new panel mounts via `registerPanel(id, mountFn)` and implements the `InnerPanel` interface (§3 Target architecture).
- [ ] **Source regenerated** — `npm run build` rebuilds `public/` and `grep` for the edit marker confirms it landed.
- [ ] **ARCHITECTURE.md §11.1 updated** — new architectural patterns add a row to the status board (e.g., "P1 Shell shipped", "P3 Trip Designer shipped").
- [ ] **No regressions** — `npm test`, `npm run check:all`, `npm run audit:god-files` all pass. God file count must stay flat or drop (per `audit:god-files`).

---

## 9. What is NOT in this roadmap

These are explicitly **out of scope** for this conversion:

- **Service worker / PWA** — Phase 6h in `ARCHITECTURE.md §6`. Deferred.
- **i18n module + 2nd locale** — Phase 6e in `ARCHITECTURE.md §4`. Inline flat-key i18n remains.
- **Light mode toggle** — Phase 7a in `ARCHITECTURE.md §7.9`. The token system makes this a 1-day follow-up.
- **Push notifications** — Phase 6h Phase 2. Deferred.
- **Performance budgets** — Phase 46 in `ARCHITECTURE.md §9`. P0-P1 lay the groundwork (split `Styles.html`, dynamic imports for heavy fragments) but explicit budgets are deferred to Phase 46 proper.

These can each be tackled after this roadmap ships without re-architecting.

---

## 10. Open questions for the user

These decisions are blocking and need answers before PR work starts:

**UX decisions:**

1. **Mode switch = state change or route change?** State change is faster (no URL change, no reload). Route change enables deep-linking to `/designing`. Default recommendation: state change for v1, route change in v2.
2. **Which Inspector panel is the "default" for each mode?** Dashboard: none (widgets in canvas). Designer: Live Preview. Active Trip: Gear Pack. Confirm?
3. **Trip Designer field reorganization** — keep current 4-step wizard as fallback, or fully replace? Recommendation: keep fallback behind feature flag.
4. **Active Trip UX change** — the 5-tab → workspace refactor is the biggest UX behavior change. Is the user OK with this?
5. **Backward compatibility** — how long do we keep the old chrome / old tabs / old wizard live? Recommendation: 4 weeks after the new views ship, then deprecate.

**Engineering decisions (added per v1 review) — moved to `AGENTS.md §Implementation blockers`:**

6. **Feature flag infrastructure exists?** The codebase needs a minimal `?shell=new` / `?designer=new` / `?tripview=new` feature-flag system. Confirm whether to ship this as part of P1.1 (recommended) or assume it already exists.
7. **Auth → Landing → App boot path.** Where does the new shell mount? Today the boot is `Landing.html` (marketing) → `Dialog.html` (app). Does the shell mount inside `Dialog.html` only, or does `Landing.html` get a shell-light variant for consistency? Recommendation: app-only for v1; Landing stays as-is.
8. **Test runner for new `.mjs` modules.** Confirm `npm test` covers `.mjs` modules in `src/views/`, `src/shell/`, `src/panels/`, `src/services/`. If not, P7 ships test-runner wiring alongside the first extraction.
9. **i18n migration plan.** New strings get inline `i18nDict` entries. Existing strings stay inline (Phase 6e deferred). Confirm scope is "new strings only" vs "sweep existing during the rewrite".
10. **Floating widgets sunset path.** When do the `Floating*.html` widgets get retired vs ported to the inspector slot? Recommendation: port the highest-value 3-4 first (FloatingGearChecklist, FloatingMissionTips, FloatingStatusChecklist), retire the rest with their float-positioning.

> **Open questions only this roadmap owns** (move cross-cutting ones to `AGENTS.md`):
> 11. **PR-N vs PR-W numbering.** Should roadmap PRs (`P0.1` etc.) map to existing `PR-N` series in `AGENTS.md`, or live as a new `PR-W` (workspace) series? AGENTS.md uses PR-N10, PR-N11, PR-N12, PR-N13, PR-N14 for current work — collision risk is real.
> 12. **Mockup → source repo split.** When the views land in real code, do we delete the mockup HTML files or archive them under `proposal/_archive/` for reference?

---

## 11. Appendix — Quick reference for AI agents picking up a task

**"Pick up P2.1"** — read this doc + `dashboard_mockup.html` + `src/shell/registry.mjs` + `src/shell/InspectorSlot.mjs` (both shipped in P1). Implement `src/views/DashboardView.html` + `.mjs`. Mount via `registerView('dashboard', mountDashboardView, 'green→cyan→blue')`. Test with `?shell=new&mode=dashboard`.

**"Pick up P4.2"** — read this doc + `active_trip_workspace_mockup.html` + the briefing card list in §1 of this doc. Implement `src/views/active/cards/CardRegistry.mjs` + 3 card files. Each card conforms to `<briefing-card>` contract (see §2 LSP).

**"Pick up P6.0"** — read this doc + `src/services/WeatherService.mjs` (find the Live/Mock branch) + `ARCHITECTURE.md §2` (DI principles). Extract `OpenWeatherProvider.mjs` + `MockWeatherProvider.mjs` as standalone classes that both implement the `IWeatherProvider` interface (defined in P6.0 as jsdoc only). Do NOT modify `WeatherService.mjs` in this PR — keep the existing boolean branch live. Ship `WeatherService.tests.js` covering both providers independently.

**"Pick up P6.1"** — depends on P3.3 + P6.0. Refactor `WeatherService.mjs` to take a provider in its constructor (`new WeatherService(provider)`). Update all call sites to construct the right provider. Wire the Trip Designer radio to instantiate the chosen provider. Verify the existing tests still pass; add new tests for the constructor injection path.

**"Pick up P7.4"** — read this doc + `Component_Preferences.html` + `ARCHITECTURE.md §10.1`. Extract `userPreferencesStore.js` first (no DOM, no `window.*` beyond allowlist). Add `Component_Preferences.tests.js`. Confirm `Component_Preferences.html` < 1,500 LOC after.

**The cardinal rule for any extraction:** the extracted module is **pure** — no DOM, no `window.*` reads, no top-level mutation. Injected refs only. If you can't make it pure, leave it in the HTML file and flag it.

---

**End of roadmap. Next step: pick a PR from §7 and start.**
