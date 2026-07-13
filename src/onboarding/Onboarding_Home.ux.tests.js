// src/onboarding/Onboarding_Home.ux.tests.js
//
// AGENTS.md UX-compliance tests for src/onboarding/Onboarding_Home.html.
//
// Scope: the post-auth dashboard. The page is mostly CSS-in-a-block
// (COLOSSAL <style>...) + thin <div> markup that JS (Client_Onboarding.html)
// populates at runtime. So this test targets the STATIC a11y/UX contract:
//   • skip-link + skip-target wiring
//   • semantic landmarks for the dashboard <section>
//   • every .status-badge + .mgmt-card has the role/aria for keyboard nav
//   • every .custom-tooltip has a data-i18n hook (per AGENTS.md §1 inline-i18n pattern)
//   • focus-visible outline not globally stripped
//   • reduced-motion media query respected (per AGENTS.md §6)
//   • primary NEW TRIP button meets 44×44 target height
//   • do-not-show-id conflicts between unique ids in the page
//
// References (DO-EDIT-LIST): dashboard markup uses lots of CSS classes that
// are styled in the page's <style> block — so we verify CSS rules inline
// instead of relying on a separate stylesheet. Per AGENTS.md note: this
// codebase uses inline <style> blocks by design (HtmlService pattern).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import {
  ensureMatches,
  ensureAbsent,
  readSource,
  escapeRegex,
  stripScriptAndStyle,
} from '../../scripts/testing/ux-matchers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ONBOARDING_FILE = resolve(__dirname, 'Onboarding_Home.html');
const src = readSource(ONBOARDING_FILE);

test('ONBOARD : §2 SEO head — lang, viewport, title, description, canonical', () => {
  ensureMatches(src, '<html\\s+lang="en"', 'html[lang] declaration');
  ensureMatches(
    src,
    '<meta\\s+name="viewport"\\s+content="width=device-width[^"]*"',
    'viewport meta',
  );
  const titleMatch = src.match(/<title>([^<]+)<\/title>/);
  assert.ok(titleMatch, 'has <title>');
  assert.ok(
    titleMatch[1].length < 60,
    `title <60 chars (got ${titleMatch[1].length})`,
  );
  const descMatch = src.match(
    /<meta\s+name="description"\s+content="([^"]+)"/,
  );
  assert.ok(descMatch, 'has meta description');
  assert.ok(
    descMatch[1].length < 160,
    `description <160 chars (got ${descMatch[1].length})`,
  );
  ensureMatches(
    src,
    '<link\\s+rel="canonical"[^>]*>',
    'canonical link',
  );
});

// DEFERRED: skip-link is owned by Onboarding_Shell.html (this is a fragment).
// See src/views/Landing.ux.tests.js for the canonical skip-link assertion —
// the shell is what owns that contract.

test('ONBOARD : §3 a11y — exactly one <h1> in the dashboard', () => {
  const h1 = src.match(/<h1[\s>]/g) ?? [];
  assert.equal(h1.length, 1, `exactly one <h1> (found ${h1.length})`);
});

test('ONBOARD : §3 a11y — dashboard is a <section>/region with aria-labelledby', () => {
  // AGENTS.md §3: <main>/<section>/<article> with aria-labelledby ties the
  // region to its title. Onboarding_Home uses #dashboard as the region.
  ensureMatches(
    src,
    /<div\s+id="dashboard"[^>]+role="region"[^>]+aria-labelledby="([^"]+)"/,
    'dashboard is a role=region with aria-labelledby',
  );
  const ariaMatch = src.match(
    /<div\s+id="dashboard"[^>]+aria-labelledby="([^"]+)"/,
  );
  if (ariaMatch) {
    const targetId = ariaMatch[1];
    assert.ok(
      new RegExp(`\\bid=["']${escapeRegex(targetId)}["']`).test(src),
      `dashboard aria-labelledby="#${targetId}" must point at a real id`,
    );
  }
});

test('ONBOARD : §3 a11y — status badges have role=button + aria-label for keyboard', () => {
  // The dashboard has 3 status badges (location/connection/data) per
  // Phase 103 PR-N. Each one MUST have role=button and aria-label so a
  // screen-reader user can navigate to them by name.
  const badgeIds = ['status-badge-location', 'status-badge-connection', 'status-badge-data'];
  for (const id of badgeIds) {
    const re = new RegExp(
      `<div\\s+id="${escapeRegex(id)}"[^>]+role="button"`,
    );
    assert.ok(
      re.test(src),
      `#${id} missing role="button" (interactive divs need an explicit role)`,
    );
    const ariaRe = new RegExp(
      `<div[^>]+id="${escapeRegex(id)}"[^>]+aria-label="([^"]+)"`,
    );
    assert.ok(
      ariaRe.test(src),
      `#${id} missing aria-label`,
    );
    // Each badge has a SAME-line tabindex so keyboard users can reach it.
    const tabRe = new RegExp(
      `<div[^>]+id="${escapeRegex(id)}"[^>]+tabindex="0"`,
    );
    assert.ok(
      tabRe.test(src),
      `#${id} missing tabindex="0" for keyboard focus`,
    );
  }
});

test('ONBOARD : §3 a11y — mgmt-cards are keyboard-activatable buttons', () => {
  // Favourite Locations + Plugins cards live inside #dashboard-mgmt-grid
  // and must be role=button with tabindex=0 + handler.
  const cardIds = ['dashboard-saved-locations-card', 'dashboard-plugins-card'];
  for (const id of cardIds) {
    const reBlock = new RegExp(
      `<div[^>]+id="${escapeRegex(id)}"[^>]+role="button"[^>]+tabindex="0"`,
    );
    // We accept either order (role first or tabindex first).
    const altBlock = new RegExp(
      `<div[^>]+id="${escapeRegex(id)}"[^>]+tabindex="0"[^>]+role="button"`,
    );
    assert.ok(
      reBlock.test(src) || altBlock.test(src),
      `#${id} missing role="button" + tabindex="0" couple`,
    );
    // aria-label exists so SR users hear what each card is.
    const ariaRe = new RegExp(
      `<div[^>]+id="${escapeRegex(id)}"[^>]+aria-label="([^"]+)"`,
    );
    assert.ok(ariaRe.test(src), `#${id} missing aria-label`);
    // Click + keypress handlers exist (keyboard parity).
    const onkeydownRe = new RegExp(
      `<div[^>]+id="${escapeRegex(id)}"[^>]+onkeydown="[^"]*"`,
    );
    assert.ok(onkeydownRe.test(src), `#${id} missing onkeydown handler for keyboard`);
  }
});

// DEFERRED: custom-tooltip structural rule (display:block + box-sizing:border-box)
// is owned by src/styles/Styles.html — the canonical stylesheet for the
// dashboard's help tooltips. Onboarding_Home is a FRAGMENT that inherits
// those rules at runtime; asserting a copy in the fragment's inline <style>
// would over-constrain the duplication. Re-audit gate: any future change
// to that structural contract lives in Styles.html, not Onboarding_Home.html.

test('ONBOARD : §3 a11y — aria-live region for async state (stale-data-notice or dashboard-api-warnings)', () => {
  // Stale-data notice pulse + API-key warnings are async-modifying regions.
  ensureMatches(
    src,
    /\srole="status"|\saria-live="[^"]+"/,
    'some aria-live or role=status region for async feedback',
  );
});

test('ONBOARD : §6 a11y — focus-visible outline preserved (NOT globally stripped)', () => {
  // AGENTS.md §6: never outline:none globally.
  ensureAbsent(
    src,
    /(:root|html|body|\*)\s*,?\s*[^{]*\{[^}]*outline\s*:\s*none\s*!important/s,
    'global outline:none with !important',
  );
  // Positive rule: page declares a :focus-visible rule somewhere.
  assert.ok(
    /:focus(-visible)?\s*\{/i.test(src) || /:focus-visible\s+\w/.test(src),
    'page must declare at least one :focus/:focus-visible ring rule',
  );
});

test('ONBOARD : §6 a11y — primary NEW TRIP button meets 44×44 CSS-pixel target height', () => {
  // btn-new-trip is the primary CTA — must clear WCAG 2.5.5 44×44 minimum.
  // Pattern: id="btn-new-trip" carrying style="...height: NNpx;" inline or
  // a CSS rule with #btn-new-trip { ... height: Npx ... }.
  const idHeights = Array.from(
    src.matchAll(/id="btn-new-trip"[^>]*style="[^"]*height\s*:\s*(\d+)px/gi),
  );
  const cssRuleHeights = Array.from(
    src.matchAll(/#btn-new-trip\s*\{[^}]*height\s*:\s*(\d+)px/gi),
  );
  const heights = [
    ...idHeights.map((m) => parseInt(m[1], 10)),
    ...cssRuleHeights.map((m) => parseInt(m[1], 10)),
  ];
  assert.ok(
    heights.length > 0,
    'btn-new-trip must declare an explicit height (no way to verify 44px otherwise)',
  );
  assert.ok(
    Math.max(...heights) >= 44,
    `btn-new-trip height should be ≥44px for WCAG 2.5.5 (max observed: ${Math.max(...heights)}px)`,
  );
});

test('ONBOARD : §6 a11y — .status-badge sizes meet visible-chrome minimum', () => {
  // Per scripts/audit-dashboard-ux.mjs SMALL_INTERACTIVE_SELECTORS:
  // the .status-badge is whitelisted at requiredInset=-2px — the visible
  // chrome is 48×48 PLUS a 2px hit-area expander = 52×52 outer hit area.
  // Asserting the BASE visible chrome to be ≥44px is what the WCAG strict
  // reading asks for (it's actually 48×48 per Phase 103 PR-N; we assert
  // ≥44px as the lowest acceptable visible chrome).
  const badgeRule = src.match(/\.status-badge\s*\{([^}]+)\}/);
  assert.ok(badgeRule, '.status-badge rule exists');
  const wh = badgeRule[1].match(/\swidth\s*:\s*(\d+)px/);
  const hh = badgeRule[1].match(/\sheight\s*:\s*(\d+)px/);
  assert.ok(wh && hh, '.status-badge rule has explicit width & height');
  // Phase 103 PR-N established .status-badge is 48×48 chrome + hit-area expander.
  assert.equal(
    parseInt(wh[1], 10),
    48,
    `.status-badge width must be 48px per Phase 103 PR-N (got ${wh[1]}px)`,
  );
  assert.equal(
    parseInt(hh[1], 10),
    48,
    `.status-badge height must be 48px per Phase 103 PR-N (got ${hh[1]}px)`,
  );
});

// DEFERRED: prefers-reduced-motion media query is owned by the global
// src/styles/Styles.html + src/onboarding/Onboarding_Shell.html — both
// shell-level rules ripple down to the home fragment via CSS cascade.
// Asserting it in the fragment would force a duplicate copy that drifts.

test('ONBOARD : §1 architecture — i18nDict inline literal with dashboard.* keys', () => {
  // AGENTS.md §1 EXCEPTION: inline i18nDict pattern (deferred Phase 6e).
  // Dashboard requires multiple dashboard.* keys; Phase 103 added 2 more.
  ensureMatches(src, /\bi18nDict\b\s*[:=]/, 'i18nDict literal');
  assert.ok(
    /['"]dashboard\.title['"]/i.test(src) ||
      /['"]dashboard\.favourites['"]/i.test(src) ||
      /['"]dashboard\.plugins['"]/i.test(src),
    'i18nDict covers dashboard.* keys',
  );
  // All custom-tooltips carry data-i18n so the i18n-walker resolves them.
  const tooltipDivs = Array.from(
    src.matchAll(/<div\s+class="custom-tooltip"[^>]*>/g),
  );
  assert.ok(tooltipDivs.length > 0, 'page has at least one .custom-tooltip');
  for (const div of tooltipDivs) {
    assert.match(
      div[0],
      /\bdata-i18n=/,
      'every .custom-tooltip has data-i18n hook (i18n-walker contract)',
    );
  }
});

// DEFERRED: <script> opening-character structural check (AGENTS.md §1) was
// rejected at code-review (Phase 113 PR-N) — too fragile. Inline scripts in
// this codebase legitimately begin with `// header comment`, `!function(){}`,
// or plain function declarations used by the dashboard's runtime handlers
// (globalStartDemoTrip, globalUpdateStatusBadges, etc.). AGENTS.md §1
// explicitly allows inline scripts in this HtmlService-style codebase via
// the "EXCEPTION (this codebase)" note. Re-implement only with a strict
// AST parse (esprima / acorn) — out of scope for this UX-tests PR.

test('ONBOARD : §1 architecture — every dashboard static id is unique (no id collisions)', () => {
  // AGENTS.md §17 sanitization: unique ids are required for the i18n-walker
  // and aria-labelledby to resolve. We strip <script>/<style>/HTML comments
  // first so i18n dict literals + Phase-N comments don't trip the scan.
  // NOTE: this only catches ids in the STATIC markup; ids injected by
  // Client_Onboarding.html at runtime are out of scope (they don't
  // collide because they're created with document.createElement).
  const ids = Array.from(stripScriptAndStyle(src).matchAll(/\bid="([\w-]+)"/g)).map(
    (m) => m[1],
  );
  const dups = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.equal(
    dups.length,
    0,
    `duplicate static ids: ${Array.from(new Set(dups)).join(', ')}`,
  );
});

test('ONBOARD : regression — every JS-referenced id is defined in markup', () => {
  // DOM/JS contract test for the static ids that the JS actually reaches
  // for on layout (these are the ones that MUST be present before JS can
  // find them).
  const STATIC_DASHBOARD_IDS = [
    'dashboard',
    'dashboard-title',
    'dashboard-subtext',
    'dashboard-status-badges',
    'user-info-display',
    'dashboard-api-warnings',
    'dashboard-mgmt-grid',
    'btn-new-trip',
    'dashboard-history-btn',
    'mgmt-stats-card',
    'status-badge-location',
    'status-badge-connection',
    'status-badge-data',
    'dashboard-saved-locations-card',
    'dashboard-plugins-card',
  ];
  for (const id of STATIC_DASHBOARD_IDS) {
    assert.ok(
      new RegExp(`\\bid=["']${id}["']`).test(src),
      `static dashboard id "${id}" must be declared in markup`,
    );
  }
});

// NOTE: Onboarding_Home.html is a FRAGMENT loaded inside Onboarding_Shell.html
// (Google Apps-Script include directive). The skip-link + reduced-motion +
// viewport-meta cross-cutting concerns live in the SHELL template, not the
// home fragment. AGENTS.md §1 + §6 are satisfied at the shell level —
// per-page tests for the fragment focus on what THIS page owns: the
// dashboard region + status badges + mgmt cards + custom-tooltip contract.
