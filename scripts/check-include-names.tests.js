#!/usr/bin/env node
/**
 * scripts/check-include-names.tests.js — can the GATE be trusted?
 * ============================================================================
 *
 * A gate that is never shown to fail is indistinguishable from a gate that
 * cannot fail. This suite runs `check-include-names.mjs` against FIXTURE trees
 * in a temp directory (never the live one — AGENTS.md §6.5) and asserts the
 * three things that matter:
 *
 *  1. It reports the SHIPPED CRASH. `src/stores/lastApiResult.mjs` declared a
 *     column-0 `const lastApiResult` while `src/utils/GlobalCore.html` declares
 *     `var lastApiResult = null` in another classic block, and the built shell
 *     died with `SyntaxError: redeclaration of non-configurable global property
 *     lastApiResult`. The fixture reproduces exactly that shape.
 *  2. It reports an INDENTED top-level declaration. The old scanner counted
 *     COLUMN-0 declarations only, on the reasoning that an indented one is
 *     inside a function — and GlobalCore's `var` is indented two spaces and
 *     global, which is precisely how the crash survived the gate. A fixture whose
 *     collision exists ONLY as an indented declaration is the regression test for
 *     that hole, and it FAILS against the old scanner by construction.
 *  3. It is not a false alarm: a clean tree passes, and it reads `.html` includes
 *     at all (which the old one refused to do).
 *
 * `--no-floor` is passed because a fixture tree is deliberately thin; the floor
 * guards the LIVE tree and this suite never points it at one.
 *
 * Run: node scripts/check-include-names.tests.js
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(HERE, 'check-include-names.mjs');
const ROOT = path.resolve(HERE, '..');

let pass = 0;
let fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + label);
};

/** Build a fixture tree and run the gate over it. Returns its JSON verdict. */
function runGate(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-include-names-'));
  try {
    for (const [rel, body] of Object.entries(files)) {
      const abs = path.join(dir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, body);
    }
    // The baseline lives beside the gate, so it is read from the real repo: a
    // fixture must not be able to "pass" by inheriting a baseline it invented.
    let out = '';
    let threw = false;
    try {
      out = execFileSync(process.execPath, [
        GATE, '--json', '--no-floor', '--shell', path.join(dir, 'src/views/index-shell.html'),
      ], { cwd: ROOT, encoding: 'utf8' });
    } catch (e) {
      threw = true;
      out = (e.stdout || '') + (e.stderr || '');
    }
    let json = null;
    try { json = JSON.parse(out.slice(out.indexOf('{'))); } catch (_) { /* reported below */ }
    return { json, out, threw };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const shellFor = (includes) =>
  '<!DOCTYPE html><html><body>\n'
  + includes.map((spec) => "  <?!= include('" + spec + "'); ?>").join('\n') + '\n'
  + '</body></html>\n';

const names = (r) => (r.json && r.json.clash_detail ? r.json.clash_detail.map((c) => c.name) : []);

// ── 1. the shipped crash, verbatim in shape ───────────────────────────────────
{
  const r = runGate({
    'src/views/index-shell.html': shellFor(['src/utils/GlobalCore', 'src/stores/lastApiResult.mjs']),
    // Indented, exactly as the crash shipped — and still top level, because an
    // indented statement at the top of a classic script is a top-level statement.
    'src/utils/GlobalCore.html': '<script>\n  var lastApiResult = null;\n  window.ok = 1;\n</script>\n',
    'src/stores/lastApiResult.mjs': 'export const lastApiResult = create();\nfunction create() { return {}; }\n',
  });
  ok(names(r).includes('lastApiResult'),
    'reports the shipped crash: an .html `var` colliding with an .mjs `const` of the same name'
      + (r.json ? '' : ' (no JSON at all: ' + r.out.slice(0, 160) + ')'));
  ok(r.threw, 'exits non-zero on a crash-class collision');
}

// ── 2. the hole the old scanner had: an INDENTED top-level declaration ────────
{
  const r = runGate({
    'src/views/index-shell.html': shellFor(['src/utils/GlobalCore', 'src/stores/other.mjs']),
    // Nothing at column 0. The old scanner saw zero declarations here and
    // reported a clean tree on a shell that cannot load.
    'src/utils/GlobalCore.html': '<script>\n    var deeplyIndentedButGlobal = null;\n</script>\n',
    'src/stores/other.mjs': 'export const deeplyIndentedButGlobal = 1;\n',
  });
  ok(names(r).includes('deeplyIndentedButGlobal'),
    'an INDENTED top-level declaration is measured — the hole the column-0 scanner left');
}

// ── 3. not a false alarm, and .html really is read ────────────────────────────
{
  const r = runGate({
    'src/views/index-shell.html': shellFor(['src/utils/GlobalCore', 'src/stores/clean.mjs']),
    'src/utils/GlobalCore.html': '<script>\n  var alpha = 1;\n  function beta() {}\n  class Gamma {}\n</script>\n',
    'src/stores/clean.mjs': 'export const delta = 1;\nfunction epsilon() {}\n',
  });
  ok(!r.threw && r.json && r.json.clashes === 0, 'a clean fixture tree passes');
  ok(r.json && r.json.top_level_names >= 5,
    'the fixture\'s .html declarations are counted at all (expected >= 5 names, got '
      + (r.json ? r.json.top_level_names : 'no json') + ')');
}

// ── 4. a declaration INSIDE a function is not a global, and must not be counted ─
{
  const r = runGate({
    'src/views/index-shell.html': shellFor(['src/utils/GlobalCore', 'src/stores/nested.mjs']),
    // `enclosed` is function-scoped in BOTH files. A scanner that guessed scope
    // from indentation would call this a collision; a real parse does not.
    'src/utils/GlobalCore.html': '<script>\n  function outer() { var enclosed = 1; }\n</script>\n',
    'src/stores/nested.mjs': 'export function other() { const enclosed = 2; }\n',
  });
  ok(r.json && r.json.clashes === 0,
    'a function-scoped name in two files is NOT a collision (scope is read, not guessed)');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
