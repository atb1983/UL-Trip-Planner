# Modern Web Architecture & Production Page Standards

*A comprehensive guide on file structure, performance optimization, SEO, accessibility, and AI coding agent alignment.*

> **Note:** This section is generic boilerplate from the original AGENTS.md template (reformatted to clean markdown after a copy-paste artefact). The project-specific rules live in the `## CRITICAL — Never edit files under public/` section below.

## 1. Introduction & The Monolithic Single-File Misconption

In modern web development, putting all technical layers — HTML markup, CSS styling, Internationalization (i18n) data, Theme configuration, Area layouts, and JavaScript logic — into a single file is strongly discouraged for production systems. While some generation environments claim this maximizes speed by reducing network request overhead, it introduces severe bottlenecks in caching efficiency, scale, maintenance, and crawl budgeting.

### The Caching Trap

When a browser loads a website with isolated files, it handles them independently. If you update a single typo in the HTML, the visitor only downloads the modified lightweight HTML layout on their next visit. The heavy structural CSS sheets and dynamic JavaScript frameworks remain cached in the visitor's device. Conversely, wrapping everything inside a single monolithic document forces the user's browser to discard its entire cache and re-download every structural asset and translation block for a trivial single-character patch.

### Modern Component-Driven Development

Modern frontend engineering addresses human readability and machine efficiency via modular isolation during the development phase, followed by automated compilation for deployment. Using build tools (e.g., Vite, Webpack, Esbuild), modular components are optimized through minification, code-splitting, and tree-shaking (removing dead code paths). Writing everything in a single file breaks these toolchains, preventing automated page chunking and targeted layout delivery.

## 2. AI Generation Prompting Standards & Constraints

To avoid context loss and anti-patterns during automated generations, AI coding models must adhere to the following strict boundaries:

### Accessibility (a11y)

- [ ] **Color Contrast Compliance:** Text-to-background contrast ratios strictly meet WCAG AA standards (minimum 4.5:1 for normal text, 3:1 for large text).
- [ ] **No Visual-Only Theme Hooks:** Theme changes toggled via a high-level data attribute (e.g., `data-theme="dark"` on the `<html>` or `<body>` element), never by writing inline styles via JavaScript.
- [ ] **Focus Indicator Visibility:** Native or custom outline focus rings (`:focus-visible`) styled cleanly and never globally hidden or stripped away using `outline: none`.
- [ ] **Target Sizing:** All interactive touch elements (buttons, links, menu items) measure a minimum physical footprint of 44×44 pixels to prevent accidental clicks on mobile layouts.
- [ ] **Screen Reader State Updates:** Visually hidden container elements using `aria-live="polite"` or `aria-live="assertive"` implemented to announce asynchronous UI changes (such as form submission errors or dynamic search results).
- [ ] **Text Scale Resiliency:** Layout structures tested and fully readable when page text zoom is scaled up to 200% within browser settings.
- [ ] **Reduced Motion Respect:** Autoplay animations, video clips, and complex parallax transitions automatically disabled using the `@media (prefers-reduced-motion: reduce)` media query.

### Typography & Fonts

- [ ] **Self-Hosting Fonts:** Custom web fonts hosted locally on the project server rather than linking to third-party CDNs to optimize DNS lookup times.
- [ ] **Modern File Formats:** Font assets supplied exclusively in highly compressed WOFF2 formats.
- [ ] **Preloading Critical Variants:** The primary regular and bold weights explicitly preloaded using `<link rel="preload" as="font" type="font/woff2" crossorigin>` in the HTML head.
- [ ] **Layout Shift Prevention:** System fallback fonts explicitly specified with `font-display: swap` applied in the `@font-face` declaration to avoid invisible text blocks during asset download.

### Code Architecture

- [ ] **Enforce Separation of Concerns:** Output isolated file modules for markup, presentation, and behavior. Reject single-file packing requests unless working on bounded single-file components targeting an intermediate pipeline bundler.
- [ ] **Minification & Tree-Shaking Readiness:** Avoid formatting workarounds or side-effect-heavy global modifications. Keep utility architectures pure so optimization tools can safely strip dead branches and compress variable signatures.
- [ ] **Dynamic i18n Isolation:** Prohibit baking locale text objects into core templates. Force dynamic initialization via asynchronous network fetches matching localization keys.

---

4. Appended System Specification: AGENTS.md
Below is the configuration manifest incorporating the established modern development checks into the active
context instructions read by coding environments.

# AGENTS.md — Rules for AI Coding Agents
> **Read this before touching anything in `public/`.** This file is the
> single source of truth for agent-facing rules. It is read by Freebuff,
> Claude Code, Cursor, Codex, and similar tools at session start.
> **Per-page compliance:** See ARCHITECTURE.md §17 for the detailed
> per-page audit (sections 17.1–17.6 cover a11y, i18n, GDPR, performance).
---

## Implementation roadmap — mockup conversion (Q3 2026)

There is an active implementation roadmap that converts 4 visual mockups into real code. **AGENTS.md + ARCHITECTURE.md govern the rules; the roadmap governs the schedule.** Where they conflict, AGENTS.md wins.

- **Roadmap:** `proposal/implementation_roadmap.md` — 9 phases (`P0`–`P8`) covering the Shell, 3 views (Dashboard · Trip Designer · Active Trip), 12 inner panels, DI refactor, and god-file decomposition.
- **Mockups (visual source of truth):** `proposal/dashboard_mockup.html` · `proposal/trip_designer_mockup.html` · `proposal/active_trip_workspace_mockup.html` · `proposal/panels_overview_mockup.html` (v3, 10 panels + 2 in v4).
- **Phase numbering convention:** the roadmap's `P0`–`P8` is independent of `ARCHITECTURE.md`'s `Phase 41–47` / `Phase 6a–6h` / `Phase 95+` / `Phase 130` / `Phase 151` taxonomy. Where a roadmap phase continues an existing one (e.g., P0 continues Phase 6b–6c; P7 accelerates Phase 47), the cross-reference is explicit in that phase's scope.
- **Acceptance gates:** AGENTS.md §Self-check is the universal checklist. The roadmap's §8 lists only roadmap-specific additions (tests, mode-aware tests, SOLID-aligned PR shape, panel interface conformance).
- **PR numbering:** roadmap PRs (`P0.1`–`P8.6`) cross-reference existing `PR-N` series — or live as a new `PR-W` (workspace) series (decision in roadmap §10 open question #11).

---

## Implementation blockers (must answer before P1 starts)

These engineering questions block the start of `P1 — The Shell` (roadmap). They are moved out of the roadmap so the rules stay here.

1. **Feature flag infrastructure exists?** The codebase needs a minimal `?shell=new` / `?designer=new` / `?tripview=new` feature-flag system. **Decision:** ship the minimum flag infra in P1.1 (`?shell=new` query-param reader in `globalMountShell`). Confirm before P1.1 starts.
2. **Auth → Landing → App boot path.** Where does the new shell mount? Today the boot is `Landing.html` (marketing) → `Dialog.html` (app). **Decision:** app-only for v1; the shell mounts inside `Dialog.html` only. `Landing.html` stays as-is.
3. **Test runner for new `.mjs` modules.** Confirm `npm test` covers `.mjs` modules in `src/views/`, `src/shell/`, `src/panels/`, `src/services/`. If not, the first P7 extraction ships test-runner wiring alongside. Current state per `ARCHITECTURE.md §10.2`: 6% coverage across 50 source files — expect to ship test scaffolding per roadmap §8.
4. **i18n migration plan.** New strings get inline `i18nDict` entries (en + es). Existing strings stay inline. **Decision:** "new strings only" — do not sweep existing strings during the rewrite. Phase 6e remains deferred per `ARCHITECTURE.md §4`.
5. **Floating widgets sunset path.** When do the `Floating*.html` widgets get retired vs ported to the inspector slot? **Decision:** port the highest-value 3 first (`FloatingGearChecklist`, `FloatingMissionTips`, `FloatingStatusChecklist`), retire the rest with their float-positioning. P1 keeps them conditional (feature-flagged off by default) until P7's `FloatingWidget.html` split lands.

When picking up any roadmap PR, re-read this section first. If a blocker is still unanswered, raise it in the PR description rather than guessing.

---
## CRITICAL — Never edit files under `public/`
`public/` is a **build output directory**. Every file in it is
regenerated by the build pipeline on every `npm run dev` or
`npm run build` invocation. **Any manual edit you make there will be
silently overwritten on the next build.**
### Source of truth = project-root files
The source HTML files use Google's Apps-Script-style include directives:
```html
<?!= include('Component_Foo'); ?>
```
`vite.config.mjs` → `server/build-legacy-pipeline.js` resolves every
nested include (`Dialog.html` → `Onboarding/Onboarding_Shell` →
`Onboarding/Onboarding_Home` etc.), strips the 3 heavy fragments, and
inlines the 5 JSON5 SOTs into one flat HTML file in `public/`.
**When the user asks for a UI / markup / style change, edit the source
file, never `public/index.html`.**
### Build artifacts vs source — the don't-edit list
| NEVER edit (build artifact) | Edit this source instead |
| --- | --- |
| `public/index.html` | `Dialog.html` |
| `public/landing.html` | `Landing.html` |
| `public/modals.html` | `Client_Modals.html` |
| `public/environment.html` | `Client_Environment_UI.html` |
| `public/import-dialog.html` | `Component_ImportDialog.html` |
| `public/fragments/logic-tuner.html` | `Component_LogicTuner/Component_LogicTuner.html` |
| `public/fragments/all-gear-manager.html` | `Component_AllGearManager.html` |
| `public/fragments/map-view.html` | `Component_MapView.html` |

5

| `public/js/*` (recursive mirror) | `js/*` (canonical source) |
| `public/Config.mjs` | `Config.mjs` (project root) |
| `public/Theme.mjs` | `Theme.mjs` (project root) |
| `public/PluginsPresenter.js` | `PluginsPresenter.js` (project root) |
| `public/Styles.html`, `public/StylesBriefing.html`, `public/StylesEnvTactics.html` |
matching source `.html` at project root |
| `public/_redirects` | `_redirects` (project root) |
### How to verify after a source edit
```bash
npm run build # regenerate public/ from sources
grep -c '<your-edit-marker>' public/index.html # confirm the change landed
```

### Known Gotcha — Build Pipeline `//` Trap
`server/template-strip-helpers.mjs#escapeIncludeDirectivesInComments` is a linear
state-machine walker that is **blind to string contexts**. When a `https://` URL is
on the same line as a `<` element (e.g., the footer bmc.badge on Landing.html line 2216),
the pre-processor treats the `//` as a JS line comment, enters `jsLine` mode, and
escapes all subsequent `<` to `<` until the next newline. The browser then renders
the literal escaped text instead of the element.**Workaround:** Break the line so the `https://` URL and the `<` element are on separate
lines. The systemic fix (making the walker track string contexts via a proper parser)
is deferred — see ARCHITECTURE.md §17.6 for the bug context.

### Known Gotcha — HTML Comments Inside `<script>` Blocks Leak Into JS
HTML comments inside `<script>` blocks are single-line JS comments per ES spec;
multi-line `<!-- ... -->` inside a script block leaks post-newline text as code.
Convert to `/* ... */` JS block comments instead.

**Scanners MUST use depth tracking, not non-greedy regex.** A non-greedy `/<script[^>]*>([\s\S]*?)<\/script>/gi` terminates at the FIRST `</script>` even when nested (via GAS `<?!= include('foo.html') ?>` directives that pull in files with their own script blocks), causing HTML comments in the rest of the actual script block to be missed. See `scripts/audit-script-html-comments.mjs#splitByScriptBlocks` for the canonical depth-tracked implementation (`<\/?script\b([^>]*)>` + depth counter).

Same class as the build pipeline `//` trap above: script-block content is JS, not HTML,
so any HTML-isms inside a script block are unsafe. **See also:** the P1.3
nested-`<script>` gotcha (DashboardView.html had to be moved out of the chrome-mount
script block because its inner `<script>` tag closed the parent script prematurely).

---

## Unified Production Page Standard Checklist
All generated pages or component layouts must satisfy the following criteria:
### 1. File Architecture & Performance Standards
* [ ] Separation of Concerns: Zero inline styles (style="...") and zero inline scripts
(<script>...</script>).
  - **EXCEPTION (this codebase):** The Dialog.html, Landing.html, and 80+ other source

**Phase 102 PR-N (2026-07-12) — onboarding-style extraction:** the `.setup-step` rule (2 properties: `animation: tabFadeIn 0.5s ease-out; position: relative;`) was moved from the global `Styles.html` to `Onboarding/Onboarding_Shell.html`'s existing inline `<style>` block. Shell is the canonical wrapper for all 4 wizard step files + the dashboard + the post-mission stepper, so the rule is in scope before any `.setup-step` markup renders. The `tabFadeIn` keyframe stays in `Styles.html` (shared with other tab-transitions). This closes the last onboarding-specific gap in the §Unified Production Page Standard Checklist §1 (Se Separation of Concerns) by keeping onboarding-specific CSS rules WITH the onboarding markup that uses them, instead of in the global stylesheet. Cross-reference: ARCHITECTURE.md §11.1 Phase 102 PR-N row.
**Phase 103 PR-N (2026-07-12) — dashboard UX polish batch:** 5 user-requested fixes landed together. (1) Status badges doubled from 24×24px to 48×48px (icon font 13→26px, border-radius 6→10px, box-shadow 0 2px 6px→0 4px 12px, hover scale 1.1→1.05); hit-area expander inset -10px→-2px (the 48px visible chrome is now well above the §17.1 Row 7 / WCAG 2.5.5 44×44px minimum, so the 2px expander is a safety margin for future size regressions; `scripts/audit-dashboard-ux.mjs::SMALL_INTERACTIVE_SELECTORS` whitelist updated to require -2px). (2) Tooltip bg covers whole tooltip — the existing `.custom-tooltip` rule in `Styles.html` line 190 already had all visual properties (bg, border, padding, backdrop-filter, box-shadow); the only missing piece was the structural fix (`display: block; box-sizing: border-box;`) so the inline `width: 180px` on each tooltip is actually respected. The minimal structural rule was added in a Phase 103 PR-N comment block; the visual styling stays in the existing line 190 rule (no blast-radius to the 30+ other tooltips across the codebase). (3) NEW WiFi/data status badge — added a 3rd `<div id="status-badge-data">📡...</div>` to the `dashboard-status-badges` toolbar. Updated `globalUpdateStatusBadges()` in `src/controllers/DashboardController.html` to use the Network Information API (`navigator.connection.effectiveType`) when available (Chrome/Edge/Opera) to show 4g/3g/2g quality, falling back to `navigator.onLine` (true/false) for Firefox/Safari. Colors: green (4g/online), yellow (3g), orange (2g/slow-2g), gray (offline). 2 new i18n keys: `dashboard.tooltip.dataStatus` + `dashboard.statusBadge.data` (en + es). Dynamic tooltip text is English-only (matches the existing location + connection badges' English-only contract). (4) Recommended widget outside dashboard — moved `<?!= include('Component_RecommendedGearAside'); ?>` from inside `<div id="dashboard">` to outside the dashboard panel (after its closing `</div>`, before `Component_ApiKeyWarning`). The widget is self-contained; the only dashboard-internal hook is the window-scoped `globalRenderRecommendedGearAside()` call from `globalRefreshDashboardExtras` (still works because the function is on `window`). The widget now sits at the page level, below the dashboard panel, so it can span the full viewport width without competing with the dashboard chrome. (5) BMC in 1 row — added `flex-wrap: nowrap` to the `#bmc-corner-btn` inline style. **Re-audit gate**: any future status-badge size change MUST update both the `.status-badge` width/height AND the `SMALL_INTERACTIVE_SELECTORS` whitelist `requiredInset` in `scripts/audit-dashboard-ux.mjs`; any new `.custom-tooltip` MUST inherit the structural fix from `Styles.html` (or define its own `display: block; box-sizing: border-box`); any new dashboard badge MUST follow the `id="status-badge-*"` + i18n key + JS update pattern. Cross-reference: ARCHITECTURE.md §11.1 Phase 102 PR-N row (predecessor), §11.1 Phase 99 PR-N row (origin of the existing 2 status badges), §11.1 Phase 100 PR-N row, `scripts/audit-dashboard-ux.mjs` (CI guard).

**Phase 104 PR-N (2026-07-12) — geolocation prompt for home location:** user-requested feature closing the "home location not established" friction point. When the dashboard status badge shows "Home location not set", clicking the badge now triggers the browser's Geolocation API to capture the user's current GPS coords and establish them as the home location. Implemented as 2 new functions in `src/controllers/DashboardController.html` (`globalHandleLocationBadgeClick` + `globalRequestHomeLocation`) that wrap `navigator.geolocation.getCurrentPosition()` with feature detection, 10s timeout + 60s cache + `enableHighAccuracy: true`, 4 distinct error messages keyed to `GeolocationPositionError.code`, and reverse geocoding via the existing `window.API.rpc('reverseGeocode')` contract (graceful fallback to a formatted "lat, lon" string if the RPC fails). 13 new i18n keys added to `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (1 updated tooltip + 4 confirmation dialog strings + 5 toast variants, all en + es). **Re-audit gate**: any PR that adds a new geolocation-trigger UI MUST reuse `globalRequestHomeLocation()`

**Phase 105 PR-N (2026-07-16) — shell decommission:** user-requested feature closing the "I still see the old dashboard" friction point. The shell feature flag system (`?shell=new`, `?shell=old`, `localStorage.td_shell_v2`) introduced in P1.1 + flipped to default-on in P1.4 is now DECOMMISSIONED entirely. The new workspace shell is the SINGLE canonical shell for all users — no opt-out, no kill-switch, no flag check. `src/shell/globalMountShell.mjs` no longer exports `checkShellFeatureFlag`; the function always mounts when `#shell` is in the DOM. Legacy `<div id="setup-view">` is permanently hidden via `#setup-view { display: none !important; }` in `src/shell/chrome/Shell.html` (no more conditional `.shell-active-suppressed` class). The `show_dashboard_on_load` localStorage key + `DASHBOARD_LOAD` constant + 4 writes (Login.html ×2, NavigationController.html, JournalView.html) + 4 reads/removes (DashboardController.html, Onboarding_Handler.html) are all removed. Migration is zero-touch: users with `td_shell_v2 = 'false'` stored have their flag silently ignored (no longer read); they get the new shell on next page load. **Re-audit gate**: any future PR that adds a new shell variant MUST add it as a child of `#shell` in `src/shell/chrome/Shell.html` + register its mount via `globalShellRegistry.register(<slot>, <mountFn>)` — NOT via a separate `setup-view`-style region (legacy path is permanently unreachable). Cross-reference: ARCHITECTURE.md §11.1 Phase 105 PR-N row (this entry), §11.1 Phase 103 PR-N row (predecessor UX polish), §11.1 Phase 102 PR-N row (onboarding-style extraction), §11.1 Phase 99 PR-N row (origin of the status badge system). (don't duplicate the navigator.geolocation wrapper — the map view's `globalLocateMeOnMap()` at `Component_MapView.html:1039` is the only other legitimate caller); any new home-location-trigger MUST add a `data-i18n` hook so the i18n walker resolves the text; the `enableHighAccuracy: true` option is mandatory (don't drop to network triangulation — the daylight/sun calculations need precise GPS). Cross-reference: ARCHITECTURE.md §11.1 Phase 103 PR-N row (predecessor), §11.1 Phase 99 PR-N row (origin of the status badge system), `Component_MapView.html:1039` (existing geolocation pattern).    files use Google's Apps-Script HtmlService format — monolithic single-file by
    design. The build pipeline (vite.config.mjs + server/build-legacy-pipeline.js)
    handles bundling. See ARCHITECTURE.md §16.
* [ ] Optimized Script Loading: All non-critical JavaScript files loaded using the defer or
async attribute in the <head>. **[DEFERRED — no externals in the HtmlService sources]**
* [ ] **Inline i18n dict (this codebase's pattern):** Each page's i18n lives as a flat-key
  `i18nDict` literal inside its own <script> block (en + es), walked at runtime by
  `i18n.apply()`. Externalized i18n is a deferred Phase 6e plan — see
  ARCHITECTURE.md §4 + §17.5.
* [ ] Asset Optimization: All images compressed, using modern formats (WebP/AVIF), and
utilizing loading="lazy" for below-the-fold content. **[DEFERRED — all images are
above-the-fold hero/marketing assets; lazy-loading would defer critical LCP]**
### 2. Technical SEO Standards
* [ ] Language Declaration: Core <html lang="..."> attribute properly declared with the
primary locale.
* [ ] Viewport Meta: <meta name="viewport" content="width=device-width, initial-scale=1.0">
included for mobile responsiveness.
* [ ] Title Tag: Unique <title> tag included, containing primary keywords, strictly under
60 characters.
* [ ] Meta Description: Unique <meta name="description"> providing a clear summary,
strictly under 160 characters.
* [ ] Canonical URL: Explicit <link rel="canonical" href="..."> pointing to the definitive
version of the page.
* [ ] International Targeting: All relevant <link rel="alternate" hreflang="..."
href="..."> tags implemented for multi-language deployments.
  **[DEFERRED — no URL-level locale differentiation; see ARCHITECTURE.md §7.11]**
### 3. Core Accessibility (a11y) & Semantic Standards
* [ ] Semantic Landmarks: Layout structured using explicit <header>, <nav>, <main>,
<section>, <article>, and <footer> tags.
* [ ] Heading Hierarchy: Exactly one <h1> per page, followed by a strict, non-skipping
order down to <h6>.
* [ ] Image Text Alternatives: All descriptive images have accurate alt="..." attributes;

6

decorative images use an empty alt="".
* [ ] Keyboard Navigation: A functional .skip-link present as the very first focusable
element inside the <body>.
* [ ] Interactive Context: All textless, icon-only, or custom interactive components carry
descriptive aria-label or aria-labelledby attributes.
* [ ] Active States: Active layout elements (like current navigation links) labeled with
aria-current="page".
### 4. Theming & Design Token Standards
* [ ] CSS Variables (Custom Properties): All colors, spacing values, and transitions
declared globally via a centralized theme stylesheet (e.g., inside :root).

* [ ] System Light/Dark Adaptation: Auto-detection implemented using the @media (prefers-
color-scheme: dark) media query.

* [ ] State Persistence: User-selected theme overrides saved to localStorage or a
lightweight cookie to prevent visual flashing on subsequent page loads.
  **[DEFERRED — single dark theme; no user-toggleable theme exists]**
* [ ] Color Contrast Compliance: Text-to-background contrast ratios strictly meet WCAG AA
standards (minimum 4.5:1 for normal text, 3:1 for large text).
* [ ] No Visual-Only Theme Hooks: Theme changes toggled via a high-level data attribute
(e.g., data-theme="dark" on the <html> or <body> element), never by writing inline styles
via JavaScript.

---

## PROJECT UI STYLE — use the design tokens + UI kit (read before styling any view/component)

> **Why this exists:** older views/components (e.g. the pre-reskin
> `src/components/Preferences.html`) shipped an ad-hoc flat-UI palette
> (`#3498db` blue, `#2ecc71` green, `#f1c40f` yellow), hardcoded `Inter`,
> and one-off button/toggle styles. That drifts from the app's look. **Any
> new or edited view/component MUST use the shared tokens + fonts + control
> patterns below so it is visually uniform with the rest of the app.** When
> you touch a legacy screen for styling, migrate it toward these tokens
> rather than extending the old palette.

### Canonical design tokens (single source of truth)
Tokens live in **`src/styles/styles/_tokens.css`** (edit there, then run
`npm run sync:styles` to regenerate `src/styles/Styles.html`; the build then
inlines them). They are exposed as CSS custom properties on `:root` and are
available to every rendered surface. **Reference them with `var(--token,
fallback)` — never hardcode the raw hex.**

| Purpose | Token | Value |
| --- | --- | --- |
| Primary accent (active states, links, focus, selected) | `--accent` | `#06b6d4` (cyan) |
| Secondary accents | `--accent-blue` / `--accent-purple` / `--accent-green` | `#3b82f6` / `#a78bfa` / `#10b981` |
| Success / enabled | `--success` | `#10b981` |
| Warning / Pro / caution | `--warning` | `#f59e0b` |
| Danger / destructive | `--critical` | `#ef4444` |
| Text primary / secondary / tertiary | `--text-primary` / `--text-secondary` / `--text-tertiary` | `#f8fafc` / `#94a3b8` / `#64748b` |
| Borders | `--border-mockup` / `--border-strong` | `rgba(255,255,255,0.08)` / `rgba(255,255,255,0.12)` |
| Surfaces | `--card` / `--glass` / `--glass-strong` | `#111a2e` / `rgba(15,23,42,0.55)` / `rgba(7,10,19,0.75)` |
| Radius scale | `--radius-sm` / `--radius` / `--radius-lg` / `--radius-xl` | `8px` / `12px` / `16px` / `20px` |
| Elevation | `--shadow-card` / `--shadow-hover` | (see `_tokens.css`) |

**Do NOT introduce these legacy literals** (they are the "old look" and are
now fully removed from Preferences): `#3498db`, `#2ecc71`, `#f1c40f`,
`#e74c3c`, `#5dade2`, `#00f2fe`, `#9b59b6`/`155,89,182` (use
`--accent-purple`), `#f39c12` (use `--warning`). For tinted backgrounds use
the matching rgb triple of the token (cyan `6,182,212`, success
`16,185,129`, warning `245,158,11`, critical `239,68,68`), e.g.
`background: rgba(6,182,212,0.16)`.

### Fonts
- **Body / UI text:** `'Inter', -apple-system, BlinkMacSystemFont, system-ui, sans-serif` (add `-webkit-font-smoothing: antialiased`).
- **Headings, section titles, tile/card names, numeric emphasis:** `'Outfit', sans-serif` at weight `800–850`.
- Both are self-hosted WOFF2 (declared in `src/styles/Styles.html`). Do not link web-font CDNs and do not hardcode `'Segoe UI'`.

### Control patterns (match these, don't reinvent)
- **Toggle switch:** a `<button role="switch" aria-checked>` styled like `.pref-switch` — pill track, OFF dot `--text-secondary`, ON = `--success` tint + `#10b981` dot with a `✓` glyph (so state is not color-only). Always `aria-checked` + `:focus-visible` cyan ring.
- **Segmented control:** container with `--radius-sm` + `--border-mockup`; the active segment is an **accent tint** (`rgba(6,182,212,0.16)` + inset `rgba(6,182,212,0.45)` ring + `#67e8f9` text), NOT a solid flat fill.
- **Buttons / pills (toolbar, bulk, restore, chips):** `--radius-sm`, `--border-mockup`/`--border-strong`, `--text-secondary` idle → `--text-primary` on hover, subtle `translateY(-1px)` + shadow lift. Primary/gradient CTAs use the accent gradient (`linear-gradient(135deg,#06b6d4,#0891b2)` or the cyan→gold Pro-upsell gradient).
- **Active nav item:** left `--accent` accent bar + `rgba(6,182,212,0.12)` background + `aria-current`.
- **Focus:** never `outline: none`; use `outline: 2px solid var(--accent); outline-offset: 2px` on `:focus-visible`.
- **Status indicators:** any color-only signal (dots, chips) needs a `title`/`aria-label` for a11y.

### Where to put the CSS
- Reusable primitives → the shared stylesheet (`src/styles/styles/_shared-ui.css` or `_tokens.css`) so multiple surfaces get them; run `npm run sync:styles`.
- Component-scoped rules → that component's own inline `<style>` block (Separation-of-Concerns exception for these GAS-include sources), still consuming `var(--token)`.
- Do not duplicate a canonical shared class (e.g. `.at-badge`, `.ul-ico`) inside a component — `npm run audit:uikit` fails on that.

### Verify styling work
```bash
npm run build          # regenerate public/ from sources
npm run audit:uikit    # UI-kit contract (no inlined icon glyphs / duplicated badge CSS)
# sanity-check no legacy palette crept in (should print 0 for each):
grep -oc '3498db\|2ecc71\|f1c40f\|00f2fe' public/index.html
```

---

## Panel Development Best Practices

Patterns learned from the FavouritesPanel migration (2026-07). Apply these to all
new and existing panels (CrewPanel, DiscoveryPanel, GearOptimizerPanel, etc.).

### 1. CSS Extraction — keep CSS in `.css` files, not JS strings

**DON'T:** Inject CSS at runtime from a JS string inside `.mjs`:

```js
// Bad — no syntax highlighting, no linting, escaped quotes
var css =
  '.fav-v2-hero{font-family:\'Inter\',...}' +
  '@media(max-width:560px){...}';
s.textContent = css;
document.head.appendChild(s);
```

**DO:** Extract to a separate `.css` file and include via `<style>` tag:

```html
<!-- index-shell.html -->
<style id="panel-css"><?!= include('src/panels/YourPanel.css'); ?></style>
<script type="module">
  <?!= include('src/panels/YourPanel.mjs'); ?>
</script>
```

Benefits: syntax highlighting, CSS linting, clean diffs, no escape-character bugs.
The CSS loads before JS, eliminating FOUC. The `_injectCss()` function in `.mjs`
can be simplified to just call `injectSharedCss()` (if needed) or removed entirely.

### 2. CSS `@scope` — avoid it; use namespaced class names instead

**DON'T:** Use `@scope (.panel-root) { ... }` — it introduces a cascade layer
that makes debugging harder and has imperfect browser support:

```css
/* Avoid — scope proximity prevents unscoped fallbacks from taking effect */
@scope (.fav-v2-root) {
  .fav-v2-toolbar{display:flex;align-items:center;height:36px}
}
/* These unscoped fallbacks may NOT override the scoped rules above */
.fav-v2-toolbar{display:flex;align-items:center;height:36px !important}
```

**Why `@scope` is problematic:**
- **Scope proximity:** In browsers supporting `@scope`, rules inside the scope
  take priority over unscoped rules of equal specificity, even if the unscoped
  rules come later in the source order. This makes `!important` fallbacks the
  only way to override scoped rules — which is a maintenance trap.
- **Cascade opacity:** When misalignment occurs, it's not obvious whether the
  scoped rules, the unscoped rules, or some global rule is winning. Developers
  reach for `!important` instead of understanding the cascade.
- **Browser coverage:** Requires Chrome 118+, Safari 17.4+, Firefox 128+
  (93% coverage by mid-2026 — still some gap).

**DO:** Prefix all panel CSS classes with the panel's namespace. This keeps
CSS in the normal cascade where specificity rules are predictable:

```css
/* All selectors naturally scoped via the prefix — no @scope needed */
.fav-v2-root{font-family:'Inter',...}
.fav-v2-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:nowrap}
.fav-v2-cat-chips{display:flex;flex-direction:row}
.fav-v2-cat-chip{display:inline-flex;width:fit-content}
.fav-v2-search-wrap .search-input-canonical{height:36px;padding-top:8px;padding-bottom:8px}
```

This is the approach used by FavouritesPanel (`fav-v2-*`), CrewPanel (`crew-v2-*`),
DiscoveryPanel (`disc-v2-*`), and GearOptimizerPanel (`go-v2-*`). All panel
CSS files use naturally namespaced class names without `@scope`.

> **Legacy note:** FavouritesPanel originally used `@scope` (July 2026) but
> was migrated away after encountering cascade debugging issues where scope
> proximity prevented unscoped fallbacks from taking effect. The migration
> was clean: simply unwrapped the `@scope (.fav-v2-root) { }` braces since
> all selectors were already `fav-v2-*` namespaced.

### 3. Form-element margin reset — diagnostic flow for flex alignment bugs

When flex children seem misaligned despite `display:flex; align-items:center`
and matching `height`, the cause is almost always **browser user-agent margins**
on form elements (`<button>`, `<input>`, `<select>`, `<textarea>`, `<label>`).

#### Diagnostic flow (in order):

**Step 1 — `!important` test (does the CSS even take effect?)**

Add `!important` to the suspected property and rebuild. If the issue persists,
the problem is NOT a cascade/specificity issue — move to Step 2.

```css
/* Diagnostic: if this doesn't fix it, CSS cascade is NOT the root cause */
.toolbar .search-input{height:36px !important;padding-top:8px !important}
```

**Step 2 — Remove `@scope` (is scope proximity interfering?)**

If the panel uses `@scope`, unwrap it. All panel classes should already be
namespace-prefixed (e.g. `fav-v2-*`), so `@scope` is redundant. If removing
`@scope` doesn't fix the issue, move to Step 3.

**Step 3 — Check computed styles in DevTools**

Run this in the browser console to see the actual rendered values:

```js
document.querySelectorAll('.toolbar > *').forEach(function(el) {
  var cs = getComputedStyle(el);
  console.log(el.className.substring(0,40),
    'height:', cs.height,
    'margin:', cs.marginTop, cs.marginBottom,
    'boxSizing:', cs.boxSizing);
});
```

This surfaces browser-default margins, wrong `box-sizing`, or conflict with
shared component styles (e.g. `.search-input-canonical` setting `padding: 14px`
that overrides the panel's `padding-top: 8px`).

#### The fix that works:

Add targeted per-panel form-element margin resets for the specific flex row:

```css
.toolbar{display:flex;gap:8px;align-items:center;flex-wrap:nowrap}
/* Reset margins on ALL direct children — catches unknown margin sources */
.toolbar > *{margin-top:0;margin-bottom:0}
/* Reset margins on form elements specifically — user-agent defaults */
.toolbar button,.toolbar input,.toolbar label{margin:0}
```

**Why per-panel beats global:** A global `button,input,label{margin:0}` reset
was added to `_preamble.css`, but it only partially fixed the issue. The
definitive fix was the per-panel toolbar-specific rules (`.fav-v2-toolbar > *`
and `.fav-v2-toolbar button,input,label`). Per-panel rules are:
- **More reliable** — they apply specifically where needed, regardless of
  loading order or CSS insertion timing
- **More maintainable** — the fix lives next to the toolbar CSS that needs it
- **Less risky** — no global side effects on other controls

> **Lesson from FavouritesPanel:** The toolbar alignment bug resisted multiple
> global fixes. The per-panel targeted margin reset was what actually resolved
> it. When debugging flex alignment issues, start with the per-panel fix before
> attempting global resets.

### 4. Specificity — compound selectors beat shorthand collisions

When a shared class like `.panel-btn` uses a shorthand (`border: 1px solid transparent`),
it resets ALL four border sides. A panel-specific `border-left` on its own won't win.

**DON'T:**
```css
.panel-add-btn{border-left:1px solid ...} /* Loses to .panel-btn's border shorthand */
```

**DO:** Use a compound selector with higher specificity:
```css
.panel-btn.panel-add-btn{border:1px solid transparent;border-left:1px solid ...}
```

### 5. Diagnostic — check computed styles in DevTools

When CSS looks correct on paper but wrong in the browser, compute the actual values:

```js
// Check computed heights of flex children
document.querySelectorAll('.toolbar > *').forEach(function(el) {
  var cs = getComputedStyle(el);
  console.log(el.className.substring(0,40),
    'height:', cs.height,
    'margin:', cs.marginTop, cs.marginBottom,
    'display:', cs.display,
    'alignItems:', cs.alignItems,
    'boxSizing:', cs.boxSizing);
});
```

This surfaces browser-default margins, wrong `box-sizing`, and specificity overlaps
that aren't visible from the source code alone.

---

### 5. Typography & Font Performance Standards
* [ ] Self-Hosting Fonts: Custom web fonts hosted locally on the project server rather than
linking to third-party CDNs to optimize DNS lookup times.
* [ ] Modern File Formats: Font assets supplied exclusively in highly compressed WOFF2
formats.
* [ ] Preloading Critical Variants: The primary regular and bold weights explicitly
preloaded using <link rel="preload" as="font" type="font/woff2" crossorigin> in the HTML
head.

* [ ] Layout Shift Prevention: System fallback fonts explicitly specified with font-
display: swap applied in the @font-face declaration to avoid invisible text blocks during

asset download.
### 6. Interactive UX & Assistive Tech Standards
* [ ] Focus Indicator Visibility: Native or custom outline focus rings (:focus-visible)
styled cleanly and never globally hidden or stripped away using outline: none.
* [ ] Target Sizing: All interactive touch elements (buttons, links, menu items) measure a
minimum physical footprint of 44x44 pixels to prevent accidental clicks on mobile layouts.

* [ ] Screen Reader State Updates: Visually hidden container elements using aria-
live="polite" or aria-live="assertive" implemented to announce asynchronous UI changes

(such as form submission errors or dynamic search results).
* [ ] Text Scale Resiliency: Layout structures tested and fully readable when page text
zoom is scaled up to 200% within browser settings.
* [ ] Reduced Motion Respect: Autoplay animations, video clips, and complex parallax
transitions automatically disabled using the @media (prefers-reduced-motion: reduce) media
query.

---

### 7. UI/UX Code Quality Standards (Mandatory for AI Agents)

**Enforcement Strategy:** This project uses AI agents for code generation. Traditional
linting tools (ESLint auto-fix, IDE extensions) are NOT useful because AI agents generate
code in bulk without human save/commit hooks. **The enforcement mechanism is:**
post-generation audit scripts + self-correction loops.

#### ABSOLUTE PROHIBITIONS

* [ ] **NO inline styles** — Ever. Use CSS classes from `_primitives.css` or component
scoped styles. Exception: `data-bind` attributes allowed.
* [ ] **NO prompt/confirm/alert** — These are banned. Use `ulForm()`, custom modals, or
toast notifications.
* [ ] **NO files over 1000 lines** — Split into modules: `state/`, `components/`,
`services/`, `utils/`. God files are unmaintainable.
* [ ] **NO hardcoded colors** — Use design tokens: `var(--accent)`, `var(--success)`,
`var(--critical)`. Never `#3498db`, `#2ecc71`, `#f1c40f`.
* [ ] **NO global window pollution** — Use module exports. Exceptions: `window.API`,
`window.i18nDict`, `window.global*` (documented globals only).

#### MANDATORY PATTERNS

* [ ] **Forms must use `ulForm()`** — All forms use the UL Form Pattern helper with
built-in validation, loading states, and feedback. See `form_patterns_and_standards.md`.
* [ ] **Async data uses `ulAsyncState()`** — All data-fetching UI shows loading, empty,
and error states. No blank screens during fetches.
* [ ] **Buttons use `.ul-btn` classes** — From `_primitives.css`. Don't reinvent buttons.
* [ ] **Cards use `.ul-card` class** — From `_primitives.css`. Don't invent card styles.
* [ ] **Accessibility required** — All clickable elements need `tabindex` + `keydown`
handlers. Icon-only buttons need `aria-label`. Focus rings use `:focus-visible`.

#### AI AGENT WORKFLOW (MANDATORY)

Before outputting ANY UI code, AI agents MUST:

1. **READ** `proposal/form_patterns_and_standards.md` (this is required reading)
2. **GENERATE** code using `.ul-*` classes, `ulForm()`, `ulAsyncState()`
3. **VALIDATE** by running: `node scripts/ai-validate.mjs [file-you-wrote]`
4. **CHECK** exit code:
   - Exit 0 → Code is clean, proceed
   - Exit 1 → Read violations, fix them, retry validation
5. **REPEAT** until validation passes

**Golden Rule:** If you're about to write `style=""` or `prompt()`, STOP.
There's always a better pattern. Use it.

#### VALIDATION SCRIPT

```bash
# Run after generating ANY UI code
node scripts/ai-validate.mjs src/panels/YourNewPanel.mjs

# Run full audit suite
npm run audit:all
```

If validation fails, the output tells you:
- Which rule was violated
- File and line count
- How to fix it

**Fix the violations and re-run. No exceptions.**

#### REFERENCE FILES (AI must read these)

* `proposal/form_patterns_and_standards.md` — Complete pattern library (PRIMARY)
* `src/styles/styles/_primitives.css` — Available CSS classes
* `proposal/ai_agent_enforcement_strategy.md` — Enforcement details

---
## AI Generation Prompting Standards & Constraints

8

### 1. Source Code Architecture (Dev Environment)
* [ ] Enforce Separation of Concerns: Output separate, isolated code blocks for HTML, CSS,
and JS. Ban inline styling declarations and inline scripts.
* [ ] Strict Modular Components: Build independent, reusable sub-components rather than
hardcoding features globally.
* [ ] Explicit Module Imports: Require the use of modern ES modules (import/export) for
script files.
### 2. Optimization Hook Compliance (For Build Tools)
* [ ] Minification Readiness: Use standard syntax without formatting hacks so that
minifiers can safely strip comments and whitespace.
* [ ] Tree-Shaking Support: Ban side-effect-heavy global mutations. All utilities must be
pure, isolated functions.
* [ ] Asset Referencing: Require all static images, fonts, and local variables to use
explicit relative paths.
### 3. Critical Performance Infrastructure
* [ ] Asynchronous Loading: Mandate that all external script declarations in the HTML
<head> strictly use the defer or async attributes.
* [ ] Dynamic i18n Boundaries: Prohibit hardcoded multilingual strings. Require the code to
fetch locale data via isolated asynchronously loaded JSON structures.
* [ ] Layout Shift Prevention: Enforce explicit width/height dimensions for media and the
use of font-display: swap in style declarations.

---
## Self-check before commit
Before declaring work done, run through this checklist. It covers what tooling
CAN'T enforce (the pre-commit hook + the build pipeline handle the rest — see
the note below).

> **Layer 3 enforcement (already wired):** `scripts/hooks/pre-commit`
> automatically rejects `public/*` edits and runs the inline-script structural
> lint on staged `.html` files. This checklist is the behavioral anchor for
> what falls outside the hook's reach.

- [ ] **No `public/*` edits.** If you staged any `public/` file, revert it and
  edit the source instead. (The pre-commit hook is the safety net that catches
  what self-check misses — see the Layer 3 note above.)
- [ ] **Source regenerated `public/`.** If you edited a source `.html` file,
  ran `npm run build`, and confirmed the corresponding `public/` file changed
  (grep for your edit marker in `public/index.html`).
- [ ] **Tests added for behavior changes.** If you changed behavior, added a
  test in the matching `*.tests.js` file (e.g., `js/foo.mjs` → `js/foo.tests.js`),
  and ran `npm test` to confirm nothing else broke. For a fast pre-commit pass,
  run the relevant audit script directly (e.g., `node scripts/audit-html-orphans.mjs`).

- [ ] **ARCHITECTURE.md §17 updated.** If you added a new architectural pattern,
  added a row to the per-page compliance table (or opened a follow-up if §17
  is full).
- [ ] **i18n pattern matched.** New translation keys go in the inline
  `i18nDict` literal (flat keys like `'auth.signin.cta'`), NOT in externalized
  JSON. Externalized i18n is a deferred Phase 6e plan — see ARCHITECTURE.md §4.
- [ ] **No Known Gotcha triggered.** Didn't put any `https://` URL on the same
  line as a `<` element (the build-pipeline `//` trap escapes the `<` to `<`
  and the browser renders literal text instead of the element). When in doubt,
  break the line so the URL and the element are on separate lines.

#### **UI/UX Standards Checklist** (for AI-generated code)

* [ ] **Zero inline styles** — Ran `grep 'style="' src/your-file.mjs` → 0 matches.
* [ ] **Zero prompt/confirm/alert** — Ran `grep -E 'prompt\(|confirm\(|alert\(' src/your-file.mjs` → 0 matches.
* [ ] **File length < 1000 lines** — Checked with `wc -l src/your-file.mjs`.
* [ ] **Forms use `ulForm()`** — If file has forms, confirmed `ulForm(` is present.
* [ ] **Validation passed** — Ran `node scripts/ai-validate.mjs src/your-file.mjs` → exit 0.
* [ ] **Uses design tokens** — Colors are `var(--token)`, not hex values.
* [ ] **Accessible** — Clickable elements have keyboard handlers + ARIA labels.

---

## Bias to action
When you ask a question or request a small change, the default behaviour is: Do the work,
write the code, ship. Match the user's prose density and stick to structural updates
without re-auditing.

---

## Quick Reference: UI/UX Standards at a Glance

### The 7 Rules

1. **No inline styles** → Use CSS classes
2. **No prompt/confirm/alert** → Use `ulForm()`/modals
3. **Files < 1000 lines** → Split into modules
4. **Forms use `ulForm()`** → With validation + feedback
5. **All states present** → Loading + empty + error
6. **Accessible** → Keyboard + ARIA
7. **Design tokens** → No hardcoded colors

### The 3-Tool AI Toolkit

```bash
# 1. Validate after generating
node scripts/ai-validate.mjs [file]

# 2. Full audit suite
npm run audit:all

# 3. Read the rules
proposal/form_patterns_and_standards.md
```

### Common Violations (from 8-panel audit)

| Issue | Frequency | Fix |
|-------|-----------|-----|
| Inline styles | 100% (8/8 files) | Extract to CSS classes |
| prompt()/confirm() | 75% (6/8 files) | Use `ulForm()` |
| No loading state | 87% (7/8 files) | Use `ulAsyncState()` |
| God files (>1000 lines) | 37% (3/8 files) | Split into modules |
| No accessibility | 100% (8/8 files) | Add keyboard + ARIA |

### Enforcement for AI Agents

**Traditional tools (ESLint auto-fix, pre-commit hooks) are NOT useful for AI agents.**
AI agents write code in bulk without IDE save events or human commits.

**Instead:**
1. AI reads `form_patterns_and_standards.md` BEFORE generating
2. AI generates code using patterns (`.ul-*`, `ulForm()`, etc.)
3. AI runs `node scripts/ai-validate.mjs` on output
4. If fails → AI reads violations → fixes → retries
5. If passes → commit

See `proposal/ai_agent_enforcement_strategy.md` for complete strategy.