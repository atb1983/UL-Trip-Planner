#!/usr/bin/env node
/**
 * scripts/audit-locale-refresh.mjs
 * --------------------------------
 * Fails when a real locale flip stops re-rendering the surfaces whose copy is
 * baked in at JS render time.
 *
 * WHY THIS EXISTS
 * `globalReapplyI18n()` walks `[data-i18n]` / `[data-i18n-*]`, so static chrome
 * follows a language switch. But panels and several shell surfaces render their
 * text with `_t()` at mount, and a DOM text walk cannot reach a string that is
 * already a literal in the DOM. The shell handled the dashboard and Active Trip
 * widget grids; the OPEN INSPECTOR PANEL and the sidebar status pill were left
 * behind, so switching to Spanish left the Language panel's own intro and every
 * other open panel in English until a reload (user report 2026-11-25).
 *
 * The fix is a fan-out inside `_globalReapplyI18nPass`:
 *   • refresh the active inspector panel (its contract's `refresh()` hook),
 *   • refresh the sidebar (rail copy built by `renderRail`),
 *   • publish `td:locale-changed` for anything else that renders its own copy.
 *
 * This gate is what keeps that fan-out from silently disappearing in a future
 * refactor of the inline shell script. It is a SOURCE-level check — it cannot
 * prove a panel's `refresh()` is correct, only that the shell still asks.
 *
 * Usage:  node scripts/audit-locale-refresh.mjs
 * Exit 0 when wired, 1 on findings.
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SHELL = path.join(ROOT, 'src', 'views', 'index-shell.html');
const LANGUAGE_PANEL = path.join(ROOT, 'src', 'panels', 'LanguagePanel.mjs');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

/** The body of `_globalReapplyI18nPass`, so a matching string elsewhere in the
 *  2,400-line shell cannot satisfy the gate. */
function reapplyPassBody(shellSrc) {
  const start = shellSrc.indexOf('function _globalReapplyI18nPass()');
  if (start === -1) return '';
  const end = shellSrc.indexOf("document.addEventListener('DOMContentLoaded'", start);
  return shellSrc.slice(start, end === -1 ? undefined : end);
}

export function auditLocaleRefresh(rootDir) {
  const root = rootDir || ROOT;
  const shellPath = path.join(root, 'src', 'views', 'index-shell.html');
  const panelPath = path.join(root, 'src', 'panels', 'LanguagePanel.mjs');
  const findings = [];
  let shell = '';
  let panel = '';
  try { shell = read(shellPath); } catch (_) { findings.push('missing src/views/index-shell.html'); }
  try { panel = read(panelPath); } catch (_) { findings.push('missing src/panels/LanguagePanel.mjs'); }
  if (!shell) return { findings, pass: '' };

  const pass = reapplyPassBody(shell);
  if (!pass) {
    findings.push('globalReapplyI18n / _globalReapplyI18nPass is gone — no locale flip can re-render rendered-at-mount copy');
    return { findings, pass };
  }
  if (pass.indexOf('_i18nLastLocale !== locale') === -1) {
    findings.push('the real-locale-flip branch is gone — a routine re-walk is being mistaken for a switch');
  }
  if (pass.indexOf('refreshActive') === -1) {
    findings.push('the open inspector panel is not refreshed on a locale flip — panel copy (the Language panel included) stays in the old language');
  }
  if (pass.indexOf('globalRefreshSidebar') === -1) {
    findings.push('the sidebar is not re-rendered on a locale flip — renderRail copy (the gear status pill) stays in the old language');
  }
  if (pass.indexOf('td:locale-changed') === -1) {
    findings.push('no td:locale-changed hook — surfaces outside the walk and inspector cannot learn the locale changed');
  }
  if (pass.indexOf('applyI18nBridge(document') === -1) {
    findings.push('the [data-i18n] walk is gone from the flip pass');
  }
  if (panel && !/\brefresh\s*:/.test(panel)) {
    findings.push('LanguagePanel has no refresh() — the reported panel cannot repaint itself after a switch');
  }
  return { findings, pass };
}

function main() {
  const { findings } = auditLocaleRefresh(ROOT);
  if (findings.length) {
    console.error('\n✗ audit-locale-refresh: the locale flip no longer re-renders everything it owns:');
    findings.forEach((f) => console.error('  - ' + f));
    process.exit(1);
  }
  console.log('✓ audit-locale-refresh: a locale flip refreshes the open panel, the sidebar, walks [data-i18n] and publishes td:locale-changed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
