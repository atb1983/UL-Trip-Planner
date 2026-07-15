#!/usr/bin/env node
/**
 * scripts/audit-dashboard-ux.tests.js
 * ------------------------------------
 * Phase 101 PR-N: locks the 14 critical paths of the dashboard-UX audit.
 * Runs via `node --test scripts/audit-dashboard-ux.tests.js` (wired into
 * `npm test`).
 *
 * Conventions follow scripts/audit-html-orphans.tests.js:
 *   - `node:test` + `node:assert/strict`
 *   - Inline fixture strings (no on-disk files; sub-ms per case)
 *   - REGRESSION-test naming for "this MUST keep catching the same bug"
 *   - Phase-precedent-test naming for "the current ship value passes"
 *
 * Cases:
 *
 *   COLOR MATH (4)
 *     1. parseHsl: basic case
 *     2. parseHsl: no-whitespace + invalid forms
 *     3. hslToRgb: white / black / pure-red / pure-green / pure-blue
 *     4. contrastRatio: black on white = 21:1; white on white = 1:1
 *
 *   CHECK 1 — custom-tooltip i18n (4)
 *     5. PASS: tooltip with data-i18n on the opening tag
 *     6. FAIL: tooltip WITHOUT data-i18n (the regression bug class)
 *     7. PASS: multiple tooltips all with data-i18n (mirrors the 6
 *        Onboarding_Home.html tooltips in a single test)
 *     8. PASS: data-i18n on a child span does NOT count (the audit
 *        requires the attribute on the .custom-tooltip div itself)
 *
 *   CHECK 2 — tap-target hit-area expanders (4)
 *     9.  PASS: .db-user-pill with ::after -3px inset
 *     10. FAIL: .db-user-pill without ::after
 *     11. FAIL: .db-user-pill with insufficient inset (-1px vs required -3px)
 *     12. PASS: .status-badge with ::before -10px inset
 *
 *   CHECK 3 — muted contrast (4)
 *     13. PASS: --db-text-muted at hsl(210, 10%, 60%) (Phase 100 PR-N value)
 *     14. FAIL: pre-Phase-100 --db-text-muted at hsl(210, 8%, 50%) — the
 *         regression test (this MUST keep failing the audit)
 *     15. PASS: --db-text-secondary at hsl(210, 10%, 65%) (baseline voice)
 *     16. BOUNDARY: synthetic HSL constructed to land near the 4.5:1 line
 *         (uses an isolated token outside MUTED_TOKENS so the audit's
 *         internal MUTED_TOKENS list doesn't fight the test)
 *
 *   SCAN-INTEGRATION (1)
 *     17. scanHtmlFile: a faithful mini-onboarding-home fixture passes all
 *         3 checks; a fixture with each defect class injected fails the
 *         corresponding check (end-to-end smoke)
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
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
} from './audit-dashboard-ux.mjs';

// ===========================================================================
// COLOR MATH
// ===========================================================================

test('parseHsl: basic case (hsl with whitespace)', () => {
  assert.deepEqual(parseHsl('hsl(210, 10%, 60%)'), [210 / 360, 0.10, 0.60]);
});

test('parseHsl: no-whitespace form (Phase 100 source emits with spaces, but be defensive)', () => {
  assert.deepEqual(parseHsl('hsl(210,10%,60%)'), [210 / 360, 0.10, 0.60]);
});

test('parseHsl: invalid forms return null', () => {
  assert.equal(parseHsl('not a color'), null);
  assert.equal(parseHsl(''), null);
  assert.equal(parseHsl('hsl(360, 0%, 0%, 0.5)'), null); // alpha form not supported
  assert.equal(parseHsl('rgb(0, 0, 0)'), null); // rgb not hsl
});

test('hslToRgb: white / black / pure-red / pure-green / pure-blue', () => {
  // white
  let [r, g, b] = hslToRgb([0, 0, 1]);
  assert.ok(Math.abs(r - 1) < 0.01 && Math.abs(g - 1) < 0.01 && Math.abs(b - 1) < 0.01, 'white');
  // black
  [r, g, b] = hslToRgb([0, 0, 0]);
  assert.equal(r, 0);
  assert.equal(g, 0);
  assert.equal(b, 0);
  // pure red
  [r, g, b] = hslToRgb([0, 1, 0.5]);
  assert.ok(Math.abs(r - 1) < 0.01, 'pure red R');
  assert.ok(Math.abs(g - 0) < 0.01, 'pure red G');
  assert.ok(Math.abs(b - 0) < 0.01, 'pure red B');
  // pure green
  [r, g, b] = hslToRgb([120 / 360, 1, 0.5]);
  assert.ok(Math.abs(r - 0) < 0.01, 'pure green R');
  assert.ok(Math.abs(g - 1) < 0.01, 'pure green G');
  assert.ok(Math.abs(b - 0) < 0.01, 'pure green B');
  // pure blue
  [r, g, b] = hslToRgb([240 / 360, 1, 0.5]);
  assert.ok(Math.abs(r - 0) < 0.01, 'pure blue R');
  assert.ok(Math.abs(g - 0) < 0.01, 'pure blue G');
  assert.ok(Math.abs(b - 1) < 0.01, 'pure blue B');
});

test('srgbToLinear: threshold behavior at 0.04045', () => {
  // c <= 0.04045: linear branch
  assert.equal(srgbToLinear(0), 0);
  assert.equal(srgbToLinear(0.04045), 0.04045 / 12.92);
  // c > 0.04045: power branch
  const linearFromPow = Math.pow((0.5 + 0.055) / 1.055, 2.4);
  assert.ok(Math.abs(srgbToLinear(0.5) - linearFromPow) < 1e-10);
});

test('relativeLuminance: pure white = 1.0; pure black = 0.0', () => {
  assert.ok(Math.abs(relativeLuminance([1, 1, 1]) - 1) < 1e-10, 'white luminance');
  assert.equal(relativeLuminance([0, 0, 0]), 0, 'black luminance');
});

test('contrastRatio: black on white = 21:1 (WCAG maximum)', () => {
  const r = contrastRatio([0, 0, 0], [1, 1, 1]);
  assert.ok(Math.abs(r - 21) < 0.1, `expected 21:1, got ${r}`);
});

test('contrastRatio: same color = 1:1 (no contrast)', () => {
  const r = contrastRatio([1, 1, 1], [1, 1, 1]);
  assert.ok(Math.abs(r - 1) < 0.001);
});

test('contrastRatio: --db-text-muted (hsl 210,10%,60%) vs DASHBOARD_BG_LIGHTEST_RGB passes 4.5:1', () => {
  // Sanity-check the audit's exact pipeline (not just the primitives):
  // the parsed-and-converted --db-text-muted value must pass against
  // the dashboard bg using the SAME math the audit uses.
  const hsl = parseHsl('hsl(210, 10%, 60%)');
  const rgb = hslToRgb(hsl);
  const bgRgb = DASHBOARD_BG_LIGHTEST_RGB.map((c) => c / 255);
  const ratio = contrastRatio(rgb, bgRgb);
  assert.ok(
    ratio >= WCAG_MIN_CONTRAST,
    `current --db-text-muted must pass 4.5:1, got ${ratio.toFixed(2)}:1`,
  );
});

test('contrastRatio: pre-Phase-100 --db-text-muted (hsl 210,8%,50%) fails 4.5:1 (regression)', () => {
  // REGRESSION: this is the bug class Phase 100 PR-N closed. The audit
  // must keep catching this if anyone reverts the 50% → 60% bump.
  const hsl = parseHsl('hsl(210, 8%, 50%)');
  const rgb = hslToRgb(hsl);
  const bgRgb = DASHBOARD_BG_LIGHTEST_RGB.map((c) => c / 255);
  const ratio = contrastRatio(rgb, bgRgb);
  assert.ok(
    ratio < WCAG_MIN_CONTRAST,
    `pre-Phase-100 muted value MUST fail 4.5:1, got ${ratio.toFixed(2)}:1`,
  );
});

// ===========================================================================
// CHECK 1 — custom-tooltip i18n
// ===========================================================================

test('CHECK 1 PASS: <div class="custom-tooltip" data-i18n="..."> resolves', () => {
  const html =
    '<div class="custom-tooltip" data-i18n="dashboard.tooltip.newTrip" style="width: 140px;">Begin a new adventure plan.</div>';
  const issues = findOrphanTooltips(html);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues)}`);
});

test('CHECK 1 FAIL: <div class="custom-tooltip" ...> WITHOUT data-i18n (the regression bug class)', () => {
  const html =
    '<div class="custom-tooltip" style="width: 140px;">Begin a new adventure plan.</div>';
  const issues = findOrphanTooltips(html);
  assert.equal(issues.length, 1, `expected 1 issue, got ${JSON.stringify(issues)}`);
  assert.ok(
    issues[0].snippet.includes('class="custom-tooltip"'),
    `snippet should include the opening tag, got: ${issues[0].snippet}`,
  );
});

test('CHECK 1 PASS: 6 tooltips all with data-i18n (mirrors Onboarding_Home.html)', () => {
  // Faithful 1:1 mirror of the 6 .custom-tooltip divs in
  // src/new_onboarding/Onboarding_Home.html — the audit must accept all 6.
  const html = `
    <div class="custom-tooltip" data-i18n="dashboard.tooltip.locationNotSet">Home location not set.</div>
    <div class="custom-tooltip" data-i18n="dashboard.tooltip.checkingConnection">Checking connection…</div>
    <div class="custom-tooltip" data-i18n="dashboard.tooltip.newTrip">Begin a new adventure plan.</div>
    <div class="custom-tooltip" data-i18n="dashboard.tooltip.history">View and manage your past trip logs.</div>
    <div class="custom-tooltip" data-i18n="dashboard.tooltip.favourites">Browse your saved destinations.</div>
    <div class="custom-tooltip" data-i18n="dashboard.tooltip.plugins">Toggle workspace modules.</div>
  `;
  const issues = findOrphanTooltips(html);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues)}`);
});

test('CHECK 1 PASS: data-i18n on a child span does NOT count (contract = div itself)', () => {
  // The walker resolves the textContent of the [data-i18n] element.
  // If a child <span data-i18n="...">...</span> sits inside the div,
  // the walker only translates the span's text, NOT the div's own
  // textContent. Spanish users would see the parent English text.
  // The audit correctly flags this as an orphan.
  const html =
    '<div class="custom-tooltip" style="width: 140px;">' +
    '<span data-i18n="dashboard.tooltip.newTrip">Begin a new adventure plan.</span>' +
    '</div>';
  const issues = findOrphanTooltips(html);
  assert.equal(issues.length, 1, 'data-i18n on child span MUST be flagged');
});

// ===========================================================================
// CHECK 2 — tap-target hit-area expanders
// ===========================================================================

test('CHECK 2 PASS: .db-user-pill with ::after -3px inset', () => {
  const css = `
    .db-user-pill {
      display: none;
      padding: 5px 12px 5px 5px;
      position: relative;
    }
    .db-user-pill::after {
      content: '';
      position: absolute;
      top: -3px;
      left: -3px;
      right: -3px;
      bottom: -3px;
      border-radius: 22px;
      z-index: 0;
    }
    .status-badge {
      width: 28px;
      height: 28px;
      position: relative;
    }
    .status-badge::before {
      content: '';
      position: absolute;
      top: -8px;
      left: -8px;
      right: -8px;
      bottom: -8px;
      z-index: 0;
    }
  `;
  const issues = findMissingHitAreaExpanders(css);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues)}`);
});

test('CHECK 2 FAIL: .db-user-pill WITHOUT ::after (the regression bug class)', () => {
  const css = `
    .db-user-pill {
      display: none;
      padding: 5px 12px 5px 5px;
    }
    .status-badge {
      width: 28px;
      height: 28px;
      position: relative;
    }
    .status-badge::before {
      content: '';
      position: absolute;
      top: -8px;
      left: -8px;
      right: -8px;
      bottom: -8px;
      z-index: 0;
    }
  `;
  const issues = findMissingHitAreaExpanders(css);
  assert.equal(issues.length, 1, 'missing pseudo MUST be flagged');
  assert.equal(issues[0].selector, '.db-user-pill');
  assert.ok(issues[0].reason.includes('no ::before/::after'));
});

test('CHECK 2 FAIL: .db-user-pill with insufficient inset (-1px vs required -3px)', () => {
  // -1px outset on a 38px visible pill = 40px hit area = still under
  // the WCAG 2.5.5 44×44px minimum. The audit must flag this.
  const css = `
    .db-user-pill {
      padding: 5px 12px 5px 5px;
    }
    .db-user-pill::after {
      content: '';
      position: absolute;
      top: -1px;
      left: -1px;
    }
    .status-badge {
      width: 28px;
      height: 28px;
      position: relative;
    }
    .status-badge::before {
      content: '';
      position: absolute;
      top: -8px;
      left: -8px;
      right: -8px;
      bottom: -8px;
      z-index: 0;
    }
  `;
  const issues = findMissingHitAreaExpanders(css);
  assert.equal(issues.length, 1, 'insufficient inset MUST be flagged');
  assert.ok(issues[0].reason.includes('insufficient'));
});

test('CHECK 2 PASS: .status-badge with ::before -8px inset (Phase 105 — 28px visible + 8px safety margin)', () => {
  // Phase 105: status-badge visible chrome set to 28×28px,
  // so the hit-area expander inset was changed to -8px
  // (28+16=44px hit area, still meets WCAG 44×44px minimum).
  const css = `
    .status-badge {
      width: 28px;
      height: 28px;
      position: relative;
    }
    .status-badge::before {
      content: '';
      position: absolute;
      top: -8px;
      left: -8px;
      right: -8px;
      bottom: -8px;
      z-index: 0;
    }
    .db-user-pill {
      position: relative;
    }
    .db-user-pill::after {
      content: '';
      position: absolute;
      top: -3px;
      left: -3px;
      right: -3px;
      bottom: -3px;
      border-radius: 22px;
      z-index: 0;
    }
  `;
  const issues = findMissingHitAreaExpanders(css);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues)}`);
});

test('CHECK 2 PASS: inset shorthand accepted (not just the 4-side form)', () => {
  // The audit accepts either `top/left/right/bottom: -Npx` OR
  // `inset: -Npx` shorthand. The Phase 99 fix uses the 4-side form,
  // but future hit-area expanders may use the shorthand.
  const css = `
    .db-user-pill {
      position: relative;
    }
    .db-user-pill::after {
      content: '';
      position: absolute;
      inset: -3px;
      border-radius: 22px;
    }
    .status-badge {
      width: 28px;
      height: 28px;
      position: relative;
    }
    .status-badge::before {
      content: '';
      position: absolute;
      top: -8px;
      left: -8px;
      right: -8px;
      bottom: -8px;
      z-index: 0;
    }
  `;
  const issues = findMissingHitAreaExpanders(css);
  assert.equal(issues.length, 0, `inset shorthand must be accepted: ${JSON.stringify(issues)}`);
});

// ===========================================================================
// CHECK 3 — muted contrast
// ===========================================================================

test('CHECK 3 PASS: --db-text-muted at hsl(210, 10%, 60%) (current Phase 100 value)', () => {
  const css = ':root { --db-text-muted: hsl(210, 10%, 60%); --db-text-secondary: hsl(210, 10%, 65%); }';
  const issues = findMutedContrastViolations(css);
  assert.equal(issues.length, 0, `current muted value must pass: ${JSON.stringify(issues)}`);
});

test('CHECK 3 REGRESSION: pre-Phase-100 --db-text-muted at hsl(210, 8%, 50%) MUST fail', () => {
  // The bug Phase 100 PR-N closed. The audit must keep catching this
  // if anyone reverts the bump.
  const css = ':root { --db-text-muted: hsl(210, 8%, 50%); --db-text-secondary: hsl(210, 10%, 65%); }';
  const issues = findMutedContrastViolations(css);
  assert.ok(issues.length > 0, 'pre-Phase-100 muted value MUST fail');
  assert.equal(issues[0].token, '--db-text-muted');
  assert.ok(parseFloat(issues[0].ratio) < 4.5);
});

test('CHECK 3 PASS: --db-text-secondary at hsl(210, 10%, 65%) (baseline voice)', () => {
  // Both muted tokens defined so neither triggers the "not found" info;
  // the audit then only reports contrast violations (neither here).
  const css =
    ':root { --db-text-muted: hsl(210, 10%, 60%); ' +
    '--db-text-secondary: hsl(210, 10%, 65%); }';
  const issues = findMutedContrastViolations(css);
  assert.equal(issues.length, 0, `text-secondary must pass: ${JSON.stringify(issues)}`);
});

test('CHECK 3: missing tokens ARE flagged with a "not found" reason (token absence is an informational concern, surfaced in CLI output)', () => {
  // If --db-text-muted is missing entirely, the audit surfaces it with
  // a "not found" reason so the CLI output catches the contributor's
  // attention. The CI failure here is INFORMATIONAL (not a contrast
  // regression per se), but the contributor should add the token back
  // to keep the contract explicit. Both --db-text-muted AND
  // --db-text-secondary are in the MUTED_TOKENS list, so a CSS blob
  // missing both yields 2 issues.
  const css = ':root { --other-token: hsl(210, 10%, 60%); }';
  const issues = findMutedContrastViolations(css);
  assert.equal(issues.length, 2, `expected 2 missing-token issues, got ${issues.length}`);
  for (const issue of issues) {
    assert.equal(issue.reason, 'token definition not found in CSS');
  }
});

// ===========================================================================
// SCAN-INTEGRATION (end-to-end smoke for a mini-onboarding-home fixture)
// ===========================================================================

test('scanHtmlFile: faithful mini-onboarding-home fixture passes all 3 checks', () => {
  // Mirrors the structure of the real Onboarding_Home.html:
  //   - 6 .custom-tooltip divs ALL with data-i18n
  //   - .db-user-pill::after -3px + .status-badge::before -10px
  //   - --db-text-muted: hsl(210, 10%, 60%) + --db-text-secondary: hsl(210, 10%, 65%)
  const fixture = `
    <style>
      #dashboard {
        --db-text-secondary: hsl(210, 10%, 65%);
        --db-text-muted: hsl(210, 10%, 60%);
        background: transparent;
      }
      .db-user-pill {
        position: relative;
      }
      .db-user-pill::after {
        content: '';
        position: absolute;
        top: -3px;
        left: -3px;
        right: -3px;
        bottom: -3px;
        border-radius: 22px;
      }
      .status-badge {
        position: relative;
        width: 48px;
        height: 48px;
      }
      .status-badge::before {
        content: '';
        position: absolute;
        top: -2px;
        left: -2px;
        right: -2px;
        bottom: -2px;
      }
    </style>
    <div id="dashboard">
      <div class="custom-tooltip" data-i18n="dashboard.tooltip.locationNotSet">Home location not set.</div>
      <div class="custom-tooltip" data-i18n="dashboard.tooltip.checkingConnection">Checking connection…</div>
      <div class="custom-tooltip" data-i18n="dashboard.tooltip.newTrip">Begin a new adventure plan.</div>
      <div class="custom-tooltip" data-i18n="dashboard.tooltip.history">View and manage your past trip logs.</div>
      <div class="custom-tooltip" data-i18n="dashboard.tooltip.favourites">Browse your saved destinations.</div>
      <div class="custom-tooltip" data-i18n="dashboard.tooltip.plugins">Toggle workspace modules.</div>
    </div>
  `;
  const result = scanHtmlFile(fixture);
  assert.equal(result.tooltips.length, 0, 'CHECK 1: 6 tooltips should pass');
  assert.equal(result.tapTargets.length, 0, 'CHECK 2: both expanders present');
  assert.equal(result.contrast.length, 0, 'CHECK 3: muted tokens pass');
  assert.equal(result.pass, true);
});

test('scanHtmlFile: a fixture with each defect class injected fails the corresponding check', () => {
  // Inject one defect per check:
  //   - Tooltip without data-i18n (CHECK 1 fail)
  //   - .db-user-pill without ::after (CHECK 2 fail)
  //   - --db-text-muted reverted to the pre-Phase-100 value (CHECK 3 fail)
  const fixture = `
    <style>
      #dashboard {
        --db-text-secondary: hsl(210, 10%, 65%);
        --db-text-muted: hsl(210, 8%, 50%);   /* pre-Phase-100, must fail */
      }    .db-user-pill {                       /* no ::after, must fail */
      position: relative;
    }
      /* .status-badge block IS needed here (not redundant) — the audit
         script's findMissingHitAreaExpanders() needs to find the base
         .status-badge rule in the CSS string to then check for the
         required ::before hit-area expander. Without the base rule, the
         script reports "base CSS rule not found" which masks the
         intended .db-user-pill::after failure. */
      .status-badge {
        position: relative;
        width: 48px;
        height: 48px;
      }
      .status-badge::before {
        content: '';
        position: absolute;
        top: -2px;
        left: -2px;
        right: -2px;
        bottom: -2px;
      }

    </style>
    <div id="dashboard">
      <div class="custom-tooltip" style="width: 140px;">Begin a new adventure plan.</div>
    </div>
  `;
  const result = scanHtmlFile(fixture);
  assert.ok(result.tooltips.length > 0, 'CHECK 1 must flag missing data-i18n');
  assert.ok(result.tapTargets.length > 0, 'CHECK 2 must flag missing ::after');
  assert.ok(result.contrast.length > 0, 'CHECK 3 must flag pre-Phase-100 muted value');
  assert.equal(result.pass, false);
});
