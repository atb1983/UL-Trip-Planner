#!/usr/bin/env node
/**
 * scripts/audit-dashboard-ux.tests.js
 * ------------------------------------
 * Tests the 3 shell-chrome UX audit detectors. Ported from the legacy
 * dashboard checks (Phase 101 PR-N) to the new shell-appropriate checks
 * on 2026-07-24.
 *
 * Cases:
 *   CHECK 1 — findOrphanOutlineNone (5)
 *     1. PASS: outline:none with :focus-visible counterpart
 *     2. FAIL: outline:none without :focus-visible (regression)
 *     3. PASS: outline:none in grouped selector with :focus-visible
 *     4. PASS: CSS comments mentioning "outline: none" are ignored
 *     5. PASS: :focus-visible on the same selector (self-resolving)
 *
 *   CHECK 2 — findRailTabSizeViolations (3)
 *     6. PASS: .rail-tab with min-width:44px + min-height:44px
 *     7. FAIL: .rail-tab missing min-width:44px
 *     8. FAIL: .rail-tab rule not found at all
 *
 *   CHECK 3 — findLegacyPaletteViolations (6)
 *     9.  FAIL: hardcoded #3498db (forbidden)
 *     10. PASS: #2ecc71 in var() fallback (whitelisted)
 *     11. PASS: #f1c40f in Pro badge gradient (whitelisted)
 *     12. FAIL: #f1c40f outside Pro badge context (regression)
 *     13. PASS: #9b59b6 in Dev badge gradient (whitelisted)
 *
 *   SCAN-INTEGRATION (2)
 *     14. scanCssFile: fixture passes all 3 checks
 *     15. scanCssFile: fixture without rail-tab skips CHECK 2
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  findOrphanOutlineNone,
  findRailTabSizeViolations,
  findLegacyPaletteViolations,
  scanCssFile,
} from './audit-dashboard-ux.mjs';

// ===========================================================================
// CHECK 1 — No orphan outline:none without :focus-visible
// ===========================================================================

test('CHECK 1 PASS: outline:none with :focus-visible counterpart', () => {
  const css = `
    .topbar-weather-pill { outline: none; }
    .topbar-weather-pill:focus-visible { outline: 2px solid cyan; }
  `;
  const issues = findOrphanOutlineNone(css);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues)}`);
});

test('CHECK 1 FAIL: outline:none WITHOUT :focus-visible (regression)', () => {
  const css = `
    .topbar-weather-pill { outline: none !important; }
    /* no :focus-visible rule anywhere */
  `;
  const issues = findOrphanOutlineNone(css);
  assert.ok(issues.length > 0, 'orphan outline:none MUST be flagged');
  assert.ok(issues[0].reason.includes('without a corresponding'));
});

test('CHECK 1 PASS: outline:none in grouped selector with :focus-visible elsewhere', () => {
  // .foo:hover has outline:none, but .foo:focus-visible exists separately
  const css = `
    .foo:hover { outline: none; color: red; }
    .foo:focus-visible { outline: 2px solid cyan; }
  `;
  const issues = findOrphanOutlineNone(css);
  assert.equal(issues.length, 0, `grouped selector must resolve: ${JSON.stringify(issues)}`);
});

test('CHECK 1 PASS: CSS comments mentioning "outline: none" are ignored', () => {
  // A comment that documents an outline:none pattern should not be flagged
  const css = `
    /* The weather pill uses outline: none for aesthetic reasons */
    .topbar-weather-pill { outline: none; }
    .topbar-weather-pill:focus-visible { outline: 2px solid cyan; }
  `;
  const issues = findOrphanOutlineNone(css);
  assert.equal(issues.length, 0, `comment text must be ignored: ${JSON.stringify(issues)}`);
});

test('CHECK 1 PASS: :focus-visible on the same selector as outline:none (self-resolving)', () => {
  // .topbar-loc-badge:focus-visible itself has outline:none
  const css = `
    .topbar-loc-badge:focus-visible { outline: none; }
  `;
  const issues = findOrphanOutlineNone(css);
  assert.equal(issues.length, 0, `self-resolving :focus-visible must pass: ${JSON.stringify(issues)}`);
});

// ===========================================================================
// CHECK 2 — Rail tab 44×44px minimum
// ===========================================================================

test('CHECK 2 PASS: .rail-tab with min-width:44px + min-height:44px', () => {
  const css = `
    #shell-rail .rail-tab {
      min-width: 44px !important;
      min-height: 44px !important;
      cursor: pointer;
    }
  `;
  const issues = findRailTabSizeViolations(css);
  assert.equal(issues.length, 0, `both sizes present: ${JSON.stringify(issues)}`);
});

test('CHECK 2 FAIL: .rail-tab missing min-width:44px', () => {
  const css = `
    #shell-rail .rail-tab {
      min-height: 44px !important;
      cursor: pointer;
    }
  `;
  const issues = findRailTabSizeViolations(css);
  assert.equal(issues.length, 1, 'missing min-width MUST be flagged');
  assert.ok(issues[0].reason.includes('min-width'));
});

test('CHECK 2 FAIL: .rail-tab rule not found at all', () => {
  const css = `
    .something-else { color: red; }
  `;
  const issues = findRailTabSizeViolations(css);
  assert.equal(issues.length, 1, 'missing rule MUST be flagged');
  assert.ok(issues[0].reason.includes('not found'));
});

// ===========================================================================
// CHECK 3 — No legacy flat-UI palette
// ===========================================================================

test('CHECK 3 FAIL: hardcoded #3498db (forbidden legacy blue)', () => {
  const css = `.my-button { background: #3498db; }`;
  const issues = findLegacyPaletteViolations(css);
  assert.ok(issues.length > 0, 'legacy blue MUST be flagged');
  assert.ok(issues[0].hex.includes('3498db'));
});

test('CHECK 3 PASS: #2ecc71 in var() fallback (whitelisted)', () => {
  const css = `#shell { --shell-chroma: var(--palette-success, #2ecc71); }`;
  const issues = findLegacyPaletteViolations(css);
  assert.equal(issues.length, 0, `var() fallback must pass: ${JSON.stringify(issues)}`);
});

test('CHECK 3 PASS: #f1c40f in Pro badge gradient (whitelisted)', () => {
  const css = `background: linear-gradient(135deg, #f1c40f, #e67e22) !important;`;
  const issues = findLegacyPaletteViolations(css);
  assert.equal(issues.length, 0, `Pro badge gradient must pass: ${JSON.stringify(issues)}`);
});

test('CHECK 3 FAIL: #f1c40f outside Pro badge context (regression)', () => {
  const css = `.legacy-button { background: #f1c40f; }`;
  const issues = findLegacyPaletteViolations(css);
  assert.ok(issues.length > 0, 'f1c40f outside badge context MUST be flagged');
});

test('CHECK 3 PASS: #9b59b6 in Dev badge gradient (whitelisted)', () => {
  const css = `background: linear-gradient(135deg, #9b59b6, #6c5ce7) !important;`;
  const issues = findLegacyPaletteViolations(css);
  assert.equal(issues.length, 0, `Dev badge gradient must pass: ${JSON.stringify(issues)}`);
});

test('CHECK 3 FAIL: hardcoded #2ecc71 outside var() fallback (regression)', () => {
  const css = `.legacy-green-button { background: #2ecc71; }`;
  const issues = findLegacyPaletteViolations(css);
  assert.ok(issues.length > 0, 'hardcoded 2ecc71 MUST be flagged');
});

// ===========================================================================
// SCAN-INTEGRATION
// ===========================================================================

test('scanCssFile: fixture with rail-tab passes all 3 checks', () => {
  const fixture = `
    <style>
      .topbar-weather-pill { outline: none; cursor: pointer; }
      .topbar-weather-pill:focus-visible { outline: 2px solid var(--accent); }
      .rail-tab { min-width: 44px; min-height: 44px; }
      #shell { --shell-chroma: var(--palette-success, #2ecc71); }
    </style>
  `;
  const result = scanCssFile(fixture);
  assert.equal(result.outlineNone.length, 0, 'CHECK 1 should pass');
  assert.equal(result.railTab.length, 0, 'CHECK 2 should pass');
  assert.equal(result.palette.length, 0, 'CHECK 3 should pass');
  assert.equal(result.pass, true);
});

test('scanCssFile: fixture without rail-tab skips CHECK 2 gracefully', () => {
  const fixture = `
    <style>
      .foo { outline: none; }
      .foo:focus-visible { outline: 2px solid cyan; }
      .something-else { color: var(--text); }
    </style>
  `;
  const result = scanCssFile(fixture);
  assert.equal(result.outlineNone.length, 0);
  assert.equal(result.railTab.length, 0); // skipped gracefully
  assert.equal(result.palette.length, 0);
  assert.equal(result.pass, true);
});
