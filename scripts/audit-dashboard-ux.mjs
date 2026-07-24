#!/usr/bin/env node
/**
 * scripts/audit-dashboard-ux.mjs
 * -------------------------------
 * Phase 101 PR-N: CI guard for the dashboard UX Re-audit gates from
 * Phase 99 PR-N + Phase 100 PR-N. Both phases shipped fixes for findings
 * from a full UX audit of `src/new_onboarding/Onboarding_Home.html` (the
 * dashboard). Without machine enforcement, a future PR that re-introduces
 * the same defect class (hardcoded English tooltip / <44×44px control
 * without hit-area expander / muted token under 4.5:1) would slip past
 * code review and ship to prod. This script makes the contracts enforceable
 * the same way Phase 90's `audit-shared-modal-anchor.mjs` made the
 * shared-modal chassis contract enforceable.
 *
 * THREE CHECKS (all MUST pass):
 *
 *   CHECK 1 — `data-i18n` on every `.custom-tooltip` body
 *     Phase 99 PR-N HIGH #2 closed 6 hardcoded English tooltip strings
 *     by adding `data-i18n="dashboard.tooltip.*"` to each `.custom-tooltip`
 *     div + 6×2 en/es i18n keys. Future tooltips that ship hardcoded
 *     English regress the i18n walker (Spanish users fall back to the
 *     raw English textContent). This check grep-matches every
 *     `<div class="custom-tooltip" ...>` opening tag and verifies
 *     `data-i18n=` appears on the tag itself (NOT on a child span — the
 *     walker resolves the textContent of the [data-i18n] element, and
 *     the inner text IS the tooltip body).
 *
 *   CHECK 2 — small interactive controls have `::before` / `::after`
 *             hit-area expanders
 *     Phase 99 PR-N HIGH #1 closed the `.db-user-pill` 38px-tap-target
 *     finding (WCAG 2.5.5 44×44px minimum) by adding
 *     `position: relative` + a new `.db-user-pill::after` rule with
 *     `top/left/right/bottom: -3px; border-radius: 22px; z-index: 0;`.
 *     The .status-badge ::before pattern (Phase 53 a11y fix) uses
 *     `top/left/right/bottom: -10px` for the same reason. The audit
 *     maintains a whitelist of small interactive selectors + their
 *     required minimum negative inset; for each, it verifies the
 *     `::before` or `::after` rule still exists with a negative
 *     inset ≥ the required value. New small interactive controls
 *     added without an expander fail the audit; add the control to
 *     the SMALL_INTERACTIVE_SELECTORS whitelist in the same PR
 *     that ships the hit-area expander.
 *
 *   CHECK 3 — muted text tokens hit WCAG 4.5:1 against the canonical
 *             dashboard background
 *     Phase 100 PR-N MEDIUM #1 closed the `--db-text-muted` 3.2:1
 *     finding (below WCAG 2.1 SC 1.4.3 4.5:1 minimum for normal text)
 *     by bumping from `hsl(210, 8%, 50%)` to `hsl(210, 10%, 60%)`
 *     (~4.7:1 against the average bluish-mix, ~4.9:1 against the
 *     canonical dashboard bg we use here). The audit walks the
 *     MUTED_TOKENS list (`--db-text-muted` + `--db-text-secondary`),
 *     parses each HSL value, runs pure-JS HSL→RGB→sRGB-linear→luminance
 *     math (no npm deps), and computes the contrast ratio against
 *     `DASHBOARD_BG_LIGHTEST_RGB` — the LIGHTEST endpoint of the
 *     Phase 96.2 / Phase 97 PR-N2 gradient (the worst-case contrast
 *     point). The pre-Phase-100 value (`hsl(210, 8%, 50%)`) returns
 *     ~3.5:1 and fails, so the regression is caught.
 *
 * Cross-reference:
 *   - ARCHITECTURE.md §11.1 Phase 99 PR-N row (origin of CHECK 1 + CHECK 2)
 *   - ARCHITECTURE.md §11.1 Phase 100 PR-N row (origin of CHECK 3)
 *   - ARCHITECTURE.md §11.1 Phase 101 PR-N row (this script)
 *
 * Run standalone:  `node scripts/audit-dashboard-ux.mjs`
 * Run tests:       `npm test` (audit-dashboard-ux.tests.js — 25 pure-function tests)
 * CI:              REMOVED from `npm run check:all` as of 2026-07-24.
 *                  The target file is decommissioned legacy code
 *                  (`_legacy/new_onboarding/Onboarding_Home.html`) —
 *                  the audit adds zero signal. Kept as reference.
 *
 * Exits 0 on all-pass, 1 on any defect, 2 on missing input file.
 *
 * The detector functions are exported for unit tests
 * (scripts/audit-dashboard-ux.tests.js) — they remain pure:
 *   - findOrphanTooltips(html)         → { snippet }[]
 *   - findMissingHitAreaExpanders(css) → { selector, phase, reason }[]
 *   - findMutedContrastViolations(css) → { token, phase, ratio, value, reason }[]
 *   - parseHsl / hslToRgb / srgbToLinear / relativeLuminance / contrastRatio
 *     are all pure functions of their input.
 *
 * Mirroring the Phase 90 / Phase 51 / Phase 96.1 audit-script pattern,
 * the CLI scan is gated by the canonical ESM "only run when this file
 * is the entry script" guard (import.meta.url === pathToFileURL(argv[1]).href).
 * This lets the unit tests `import` the detector functions without
 * firing the CLI side-effect.
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');

// ---------------------------------------------------------------------------
// File scope
// ---------------------------------------------------------------------------
// The dashboard lives in src/new_onboarding/Onboarding_Home.html (Phase 45d moved
// it from Step_Dashboard.html). The other dashboard-adjacent files
// (Onboarding_Shell.html, Onboarding_Handler.html, Onboarding_Welcome.html)
// don't carry the .custom-tooltip / .db-user-pill / --db-text-muted
// patterns, so scoping the audit to Onboarding_Home.html keeps the check
// focused. Future PR that adds these patterns to another dashboard file
// should extend this list (intentionally NOT a recursive walk — recursive
// walks pick up false positives in the .html chunks in public/fragments
// that ship via the fragmentsEmitPlugin and the ~30 setup-wizard files
// that don't carry dashboard chrome).
// Phase 105 PR-N shell decommission moved the old dashboard to _legacy/.
// The patterns this audit guards (db-user-pill, status-badge hit-area
// expanders, --db-text-muted token definition, and the 3 status-badge
// tooltips with data-i18n) are all in the legacy file. The new workspace
// shell (src/shell/) replaced the old dashboard entirely — if/when the
// new shell ships equivalent patterns, extend this list.
const TARGET_FILES = [
  '_legacy/new_onboarding/Onboarding_Home.html',
];

// ---------------------------------------------------------------------------
// CHECK 1: custom-tooltip i18n
// ---------------------------------------------------------------------------
/**
 * Find every `<div class="custom-tooltip" ...>TEXT</div>` whose OPENING
 * TAG is missing `data-i18n=`. The walker resolves the textContent of
 * the [data-i18n] element, so the attribute MUST be on the div itself
 * (not on a child span) — placing it on a child would translate only
 * the child's text, leaving the parent textContent un-translated for
 * Spanish users.
 *
 * Regex notes:
 *   - `<div\s+class="custom-tooltip"` matches the literal opening (single
 *     or double quotes; HTML5 spec allows both).
 *   - `[^>]*` is greedy on any character except `>`, so multi-line
 *     opening tags (e.g. when the i18n attribute lives on a separate
 *     visual line) still match correctly.
 *   - The body is captured with `[\s\S]*?` (non-greedy, multiline-safe)
 *     until the matching `</div>`. We only use the body to extract the
 *     opening tag for the data-i18n check, so the body capture is
 *     essentially the "throwaway" that satisfies the regex engine.
 *
 * False-positive guards:
 *   - The "class" attribute can carry other classes (e.g. `class="custom-tooltip foo"`).
 *     We only check that `class="custom-tooltip"` is a substring; a future
 *     change to require `class="custom-tooltip ..."` (with other classes
 *     after) is intentionally NOT asserted — the contract is the bare
 *     `.custom-tooltip` class on a div.
 *   - Comments mentioning `<div class="custom-tooltip">` are NOT
 *     detected because the audit does not run on comment-stripped
 *     content. This is a known conservative choice: a comment in a
 *     future PR that documents "this is what a missing-data-i18n div
 *     looks like" would be flagged. If that becomes a real false
 *     positive, switch to the comment-stripping pattern from
 *     audit-html-orphans.mjs::stripHtmlCommentsPreservingLines.
 */
function findOrphanTooltips(html) {
  const issues = [];
  const re = /<div\s+class="custom-tooltip"[^>]*>[\s\S]*?<\/div>/g;
  for (const m of html.matchAll(re)) {
    const fullMatch = m[0];
    const openingTagEnd = fullMatch.indexOf('>') + 1;
    const openingTag = fullMatch.slice(0, openingTagEnd);
    if (!/\bdata-i18n=/.test(openingTag)) {
      issues.push({
        snippet: openingTag.length > 100
          ? openingTag.slice(0, 100) + '...'
          : openingTag,
      });
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// CHECK 2: tap-target hit-area expanders
// ---------------------------------------------------------------------------
/**
 * Whitelist of known small interactive controls that need a
 * `::before` or `::after` pseudo-element to expand the tap target to
 * the WCAG 2.5.5 44×44px minimum. Each entry pins:
 *   - selector: the CSS selector (matches the exact base rule the
 *     pseudo-element targets).
 *   - requiredInset: the MINIMUM negative inset (in px) the pseudo must
 *     provide on every side. For a 24px visible control, the required
 *     outset is 10px each side (so the hit area reaches 44×44). For a
 *     38px visible control, the required outset is 3px each side (so
 *     the hit area reaches 44×~124).
 *   - phase: cross-reference to the Phase that originally closed the
 *     finding (drives the diagnostic message).
 *
 * The requiredInset is the minimum magnitude: a 24px control needs
 * ≥ 10px outset. We check `insetValue > -requiredInset` which
 * means "is the actual value LESS negative than -requiredInset?" —
 * a 9px outset for a 24px control fails (9 > -10 is true, since
 * -9 > -10 numerically), and a 10px outset passes (-10 > -10 is false).
 */
const SMALL_INTERACTIVE_SELECTORS = [
  {
    selector: '.db-user-pill',
    requiredInset: -3,
    phase: 'Phase 99 PR-N HIGH #1 (user-pill tap-target)',
  },
  {
    // Phase 103 PR-N: status-badge visible chrome doubled from 24×24px
    // to 48×48px (well above the WCAG 2.5.5 44×44px minimum), so the
    // hit-area expander inset was reduced from -10px to -2px (48+4
    // = 52px hit area — the 2px is a safety margin for future size
    // regressions). The audit still requires the `::before` expander
    // to exist (catches accidental drops) but accepts the smaller
    // outset now that the visible chrome is large enough on its own.
    selector: '.status-badge',
    requiredInset: -2,
    phase: 'Phase 53 a11y fix + Phase 103 PR-N (status-badge 48px + -2px safety margin)',
  },
];

function findMissingHitAreaExpanders(css) {
  const issues = [];
  for (const { selector, requiredInset, phase } of SMALL_INTERACTIVE_SELECTORS) {
    // Match the base rule (used for diagnostic presence check).
    // Uses escapeRegex to safe-escape the WHOLE selector (a future selector
    // containing `:`, `>`, or multiple `.` would silently break a manual
    // first-char-only escape; the Phase 101 PR-N code-reviewer flagged
    // this exact failure mode — see findMissingHitAreaExpanders
    // consistency with findMutedContrastViolations which already uses
    // escapeRegex). Mirrors the CHECK 3 safe-escape approach.
    const baseRe = new RegExp(
      `${escapeRegex(selector)}\\s*\\{[^}]*\\}`,
      'g',
    );
    // Match the ::before or ::after pseudo-element rule.
    const pseudoRe = new RegExp(
      `${escapeRegex(selector)}::(before|after)\\s*\\{([^}]*)\\}`,
      'g',
    );
    const baseMatch = baseRe.exec(css);
    const pseudoMatch = pseudoRe.exec(css);

    if (!baseMatch) {
      issues.push({
        selector,
        phase,
        reason: 'base CSS rule not found (selector may have been renamed)',
      });
      continue;
    }
    if (!pseudoMatch) {
      issues.push({
        selector,
        phase,
        reason: 'no ::before/::after pseudo-element found (add a hit-area expander)',
      });
      continue;
    }
    // Inspect the pseudo's body for a negative top/left/right/bottom/inset
    // property. We accept any one of the 5 forms (the Phase 99 fix uses
    // 4 explicit sides; the canonical hit-area pattern allows either the
    // 4-side form OR the `inset: -Npx` shorthand).
    const pseudoBody = pseudoMatch[2];
    const insetMatch = pseudoBody.match(
      /(?:top|left|right|bottom|inset)\s*:\s*-(\d+(?:\.\d+)?)px/,
    );
    if (!insetMatch) {
      issues.push({
        selector,
        phase,
        reason: 'pseudo-element has no negative inset (add top/left/right/bottom or inset: -Npx)',
      });
      continue;
    }
    const insetValue = -parseFloat(insetMatch[1]);
    if (insetValue > requiredInset) {
      issues.push({
        selector,
        phase,
        reason: `inset ${insetValue}px insufficient (need ≤ ${requiredInset}px for 44×44px hit area)`,
      });
    }
  }
  return issues;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// CHECK 3: muted contrast
// ---------------------------------------------------------------------------
/**
 * Canonical dashboard background — the LIGHTEST endpoint of the
 * Phase 96.2 / Phase 97 PR-N2 gradient. Using the lightest endpoint
 * is the conservative choice: if a muted token hits 4.5:1 against
 * the lightest endpoint, it hits 4.5:1 against every other point on
 * the gradient. The reverse is not true.
 *
 * Derivation (for the in-source comment + future audit reproducibility):
 *   1. Phase 96.2 / Phase 97 PR-N2 gradient 0% endpoint:
 *        hsla(210, 70%, 25%, 0.55)
 *   2. HSL(210, 70%, 25%) → RGB(19, 64, 108) (dark blue)
 *   3. Alpha-composited over the page bg #0b0f19 (11, 15, 25):
 *        R = 0.55 × 19 + 0.45 × 11 = 15.4
 *        G = 0.55 × 64 + 0.45 × 15 = 41.95
 *        B = 0.55 × 108 + 0.45 × 25 = 70.65
 *        ≈ (15, 42, 71) = #0f2a47
 *
 * If a future PR changes the gradient (Phase 97 PR-N2 history shows
 * the alpha was bumped 0.25/0.45 → 0.55/0.75), this constant MUST be
 * recomputed. The Re-audit gate in the Phase 101 PR-N row in
 * ARCHITECTURE.md §11.1 pins the dependency.
 */
const DASHBOARD_BG_LIGHTEST_RGB = [0x0f, 0x2a, 0x47];

/** WCAG 2.1 SC 1.4.3 minimum contrast for normal text. */
const WCAG_MIN_CONTRAST = 4.5;

/**
 * Muted-voice tokens to check. `--db-text-secondary` is included
 * because it's the "muted secondary" voice in the dashboard's design
 * language (the chevron in #mgmt-stats-card uses it via the muted
 * voice at 50% opacity, but the token itself must pass 4.5:1 for
 * non-opacity-affected use sites like #db-brand-tagline).
 */
const MUTED_TOKENS = [
  {
    name: '--db-text-muted',
    phase: 'Phase 100 PR-N MEDIUM #1 (--db-text-muted contrast bump)',
  },
  {
    name: '--db-text-secondary',
    phase: 'Phase 47 / Onboarding shell (--db-text-secondary baseline)',
  },
];

function findMutedContrastViolations(css) {
  const issues = [];
  for (const { name, phase } of MUTED_TOKENS) {
    const tokenRe = new RegExp(
      `${escapeRegex(name)}\\s*:\\s*(hsl\\([^)]+\\))`,
      'i',
    );
    const m = tokenRe.exec(css);
    if (!m) {
      issues.push({
        token: name,
        phase,
        reason: 'token definition not found in CSS',
      });
      continue;
    }
    const hsl = parseHsl(m[1]);
    if (!hsl) {
      issues.push({
        token: name,
        phase,
        reason: `could not parse HSL value: ${m[1]}`,
      });
      continue;
    }
    const [r, g, b] = hslToRgb(hsl);
    const ratio = contrastRatio(
      [r, g, b],
      DASHBOARD_BG_LIGHTEST_RGB.map((c) => c / 255),
    );
    if (ratio < WCAG_MIN_CONTRAST) {
      issues.push({
        token: name,
        phase,
        ratio: ratio.toFixed(2),
        value: m[1],
      });
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Pure color math (no npm deps; mirrors the W3C CSS Color spec §7.1 + WCAG
// 2.x relative-luminance + contrast-ratio formulas exactly)
// ---------------------------------------------------------------------------
function parseHsl(str) {
  const m = str.match(
    /hsl\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%\s*\)/,
  );
  if (!m) return null;
  return [parseFloat(m[1]) / 360, parseFloat(m[2]) / 100, parseFloat(m[3]) / 100];
}

function hslToRgb([h, s, l]) {
  if (s === 0) return [l, l, l];
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance([r, g, b]) {
  return (
    0.2126 * srgbToLinear(r) +
    0.7152 * srgbToLinear(g) +
    0.0722 * srgbToLinear(b)
  );
}

function contrastRatio(rgb1, rgb2) {
  const l1 = relativeLuminance(rgb1);
  const l2 = relativeLuminance(rgb2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// ---------------------------------------------------------------------------
// Per-file scan helper (used by the CLI runner; also exported for tests)
// ---------------------------------------------------------------------------
/**
 * Scan a single file's HTML for the 3 dashboard-UX defects. Returns a
 * plain object with the 3 issue arrays + a `pass` boolean. The CSS
 * block extraction is intentional: CHECK 2 + CHECK 3 inspect CSS rules,
 * so we need to strip the `<style>...</style>` wrappers. Multi-style-block
 * HTML files (rare, but possible) are handled by concatenating all the
 * <style> contents into a single CSS blob before running the CSS checks.
 */
function scanHtmlFile(html) {
  const styleBlocks = [];
  const styleRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  for (const m of html.matchAll(styleRe)) {
    styleBlocks.push(m[1]);
  }
  const css = styleBlocks.join('\n');

  const tooltips = findOrphanTooltips(html);
  const tapTargets = findMissingHitAreaExpanders(css);
  const contrast = findMutedContrastViolations(css);
  const pass = tooltips.length === 0 && tapTargets.length === 0 && contrast.length === 0;
  return { tooltips, tapTargets, contrast, pass };
}

// ---------------------------------------------------------------------------
// CLI runner (gated by the canonical ESM entry-script guard)
// ---------------------------------------------------------------------------
const IS_CLI_INVOCATION = import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  await runCli();
}

async function runCli() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  Phase 101 PR-N — Dashboard UX audit (LEGACY — guards decommissioned code)');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('');
  let totalFailures = 0;
  for (const relPath of TARGET_FILES) {
    const absPath = resolve(projectRoot, relPath);
    let html;
    try {
      html = await readFile(absPath, 'utf8');
    } catch (e) {
      console.error(`  ❌ ${relPath}: ${e.message}`);
      totalFailures++;
      continue;
    }
    const { tooltips, tapTargets, contrast, pass } = scanHtmlFile(html);
    console.log(`  📂 ${relPath}`);

    // CHECK 1
    if (tooltips.length === 0) {
      console.log('    ✅ CHECK 1: every <div class="custom-tooltip"> has data-i18n on the opening tag');
    } else {
      console.error(`    ❌ CHECK 1: ${tooltips.length} .custom-tooltip div(s) missing data-i18n:`);
      for (const t of tooltips) {
        console.error(`        ${t.snippet}`);
      }
      totalFailures++;
    }

    // CHECK 2
    if (tapTargets.length === 0) {
      console.log('    ✅ CHECK 2: all small interactive controls have ::before/::after hit-area expanders');
    } else {
      console.error(`    ❌ CHECK 2: ${tapTargets.length} small interactive control(s) missing/insufficient hit-area expander:`);
      for (const t of tapTargets) {
        console.error(`        ${t.selector} (${t.phase}): ${t.reason}`);
      }
      totalFailures++;
    }

    // CHECK 3
    if (contrast.length === 0) {
      console.log('    ✅ CHECK 3: all muted tokens hit WCAG 4.5:1 against the canonical dashboard background');
    } else {
      console.error(`    ❌ CHECK 3: ${contrast.length} muted token(s) below WCAG 4.5:1:`);
      for (const c of contrast) {
        if (c.ratio) {
          console.error(`        ${c.token} (${c.phase}): ${c.ratio}:1 (value: ${c.value})`);
        } else {
          console.error(`        ${c.token} (${c.phase}): ${c.reason}`);
        }
      }
      totalFailures++;
    }
    console.log('');
  }

  if (totalFailures > 0) {
    console.error(`❌ Phase 101 PR-N dashboard-UX audit FAILED (${totalFailures} file(s) with defects).`);
    console.error('   Cross-reference:');
    console.error('     - ARCHITECTURE.md §11.1 Phase 99 PR-N (CHECK 1 + CHECK 2 origins)');
    console.error('     - ARCHITECTURE.md §11.1 Phase 100 PR-N (CHECK 3 origin)');
    console.error('     - ARCHITECTURE.md §11.1 Phase 101 PR-N (this audit)');
    process.exit(1);
  }
  console.log('✅ Phase 101 PR-N dashboard-UX audit PASSED.');
  console.log(`   Scanned ${TARGET_FILES.length} dashboard file(s); all 3 checks intact.`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Test exports (inert for CLI usage; the process.exit(0) above ends the
// runner's event loop before Node would re-enter to serve the exports)
// ---------------------------------------------------------------------------
export {
  parseHsl,
  hslToRgb,
  srgbToLinear,
  relativeLuminance,
  contrastRatio,
  findOrphanTooltips,
  findMissingHitAreaExpanders,
  findMutedContrastViolations,
  scanHtmlFile,
  DASHBOARD_BG_LIGHTEST_RGB,
  WCAG_MIN_CONTRAST,
  SMALL_INTERACTIVE_SELECTORS,
  MUTED_TOKENS,
  escapeRegex,
};
