/**
 * js/gear-preview.tests.js — Phase 51 PR-N2.
 *
 * Companion happy-path tests for js/gear-preview.mjs (the canonical
 * source for the gear-preview overlay — 👕 Clothing Layout / 🛌 Sleep
 * System modal). Required by the §9.3 "unit-test on extraction day"
 * rule (codified in scripts/audit-test-coverage.mjs) so the new
 * module doesn't appear as MEDIUM-risk uncovered in
 * `npm run audit:test-coverage`.
 *
 * The bulk of getPreviewSvg + globalShowGearPreview require a real
 * DOM (targetDoc.appendChild / getElementById / SVG namespace) — those
 * paths are gated to Playwright E2E (Phase 51 PR-N2 followup). This
 * file covers the import surface + the pure logic of getGearIcon.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Module references DOM/window globals at call-time only, so import is
// safe in a Node environment without jsdom. The side-effect attach
// guards on `typeof window !== 'undefined'` so it no-ops server-side.
globalThis.window = globalThis.window || {};
// eslint-disable-next-line import/first
const utils = await import('./gear-preview.mjs');

test('module exposes the 3 documented functions', () => {
  assert.equal(typeof utils.getGearIcon, 'function');
  assert.equal(typeof utils.getPreviewSvg, 'function');
  assert.equal(typeof utils.globalShowGearPreview, 'function');
});

test('side-effect attach places helpers on (Node-shim) window', () => {
  // The IIFE-style Object.assign(window, {...}) at the bottom of the
  // module attaches the helpers globally. Even in Node + minimal
  // window shim, the assignment should hold.
  assert.equal(typeof globalThis.window.getGearIcon, 'function');
  assert.equal(typeof globalThis.window.getPreviewSvg, 'function');
  assert.equal(typeof globalThis.window.globalShowGearPreview, 'function');
});

// ─── getGearIcon ────────────────────────────────────────────────
test('getGearIcon returns the default icon for falsy / "-" input', () => {
  const g = utils.getGearIcon;
  assert.equal(g(null, '⛺'), '⛺');
  assert.equal(g(undefined, '⛺'), '⛺');
  assert.equal(g('', '⛺'), '⛺');
  assert.equal(g('-', '⛺'), '⛺');
});

test('getGearIcon extracts the leading emoji when present', () => {
  const g = utils.getGearIcon;
  assert.equal(g('🧢 Sunny Cap', '⛺'), '🧢');
  assert.equal(g('🛡️ Rain Shell', '⛺'), '🛡️');
});

test('getGearIcon returns default when value starts with non-emoji', () => {
  const g = utils.getGearIcon;
  assert.equal(g('Rain Shell', '⛺'), '⛺');
  assert.equal(g('Plain Text', '🎒'), '🎒');
});
