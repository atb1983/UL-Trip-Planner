/**
 * scripts/audit-locale-refresh.tests.mjs
 * --------------------------------------
 * Proves the locale-refresh gate can FAIL, not just that today's tree passes.
 * A gate that only ever exits zero is a reporter, not a gate (§6.3).
 *
 * Run: node --test scripts/audit-locale-refresh.tests.mjs
 */
'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditLocaleRefresh } from './audit-locale-refresh.mjs';

/** A minimal tree shaped like the two files the gate reads. Toggles let each
 *  case remove exactly one half of the fan-out. */
function makeTree(opts) {
  const o = Object.assign({ refreshActive: true, sidebar: true, event: true, refreshHook: true }, opts || {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'locale-refresh-'));
  fs.mkdirSync(path.join(dir, 'src', 'views'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'panels'), { recursive: true });
  const fanout = [
    o.refreshActive ? "if (window.globalRightInspector) window.globalRightInspector.refreshActive();" : '',
    o.sidebar ? "if (window.globalRefreshSidebar) window.globalRefreshSidebar();" : '',
    o.event ? "window.dispatchEvent(new CustomEvent('td:locale-changed', { detail: { locale: locale } }));" : '',
    "applyI18nBridge(document, merged, locale);"
  ].filter(Boolean).join('\n        ');
  const shell = 'function _globalReapplyI18nPass() {\n'
    + '  if (_i18nLastLocale !== null && _i18nLastLocale !== locale) {\n'
    + '        ' + fanout + '\n'
    + '  }\n'
    + '}\n'
    + "document.addEventListener('DOMContentLoaded', function () {});\n";
  fs.writeFileSync(path.join(dir, 'src', 'views', 'index-shell.html'), shell);
  fs.writeFileSync(path.join(dir, 'src', 'panels', 'LanguagePanel.mjs'),
    'var LanguagePanel = {\n  mount: mount,\n' + (o.refreshHook ? '  refresh: refresh,\n' : '') + '};\n');
  return dir;
}

test('a wired locale flip passes', () => {
  const dir = makeTree({});
  try {
    const { findings } = auditLocaleRefresh(dir);
    assert.deepEqual(findings, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('dropping the open-panel refresh fails', () => {
  const dir = makeTree({ refreshActive: false });
  try {
    const { findings } = auditLocaleRefresh(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /inspector panel is not refreshed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('dropping the locale event fails', () => {
  const dir = makeTree({ event: false });
  try {
    const { findings } = auditLocaleRefresh(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /td:locale-changed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a LanguagePanel with no refresh hook fails', () => {
  const dir = makeTree({ refreshHook: false });
  try {
    const { findings } = auditLocaleRefresh(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /no refresh/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
