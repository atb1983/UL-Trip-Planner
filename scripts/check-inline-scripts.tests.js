#!/usr/bin/env node
'use strict';

/**
 * check-inline-scripts.tests.js
 * =============================
 *
 * The tool's job is a syntax check, and it works by stripping HTML comments
 * before parsing — which is also how it was blind to the defect this file
 * exists for (2026-10-02):
 *
 *   `<!-- ... -->` inside a TEMPLATE LITERAL is not a comment to the browser,
 *   it is string content. A backtick inside one therefore ENDS the literal,
 *   and the rest of the sentence is parsed as code. The Active Trip hero
 *   template shipped that way twice — once as "Unexpected identifier 'audit'",
 *   once as "si is not defined" — and the app did not boot at all. This tool
 *   reported "All inline scripts parse" for both, because it had already
 *   removed the comment that was doing the damage.
 *
 * WHAT IT CAN AND CANNOT SEE, stated up front because it is a parse
 * DIFFERENTIAL, not a lint: the check parses each body twice — once as this
 * tool sees it (HTML comments stripped) and once with them left in — and fires
 * only when stripping is what makes the body parse. That is exactly the case
 * that matters (the app does not boot), and it is why the rows below use a
 * STRAY backtick: a comment that happens to re-parse as valid JavaScript is
 * invisible here, and cannot honestly be claimed as covered. The real failures
 * were found in a 1,300-line template where the early close cascaded; in a
 * four-line fixture the same prose can re-parse as arithmetic on a string.
 *
 * Every row drives the CLI over a FIXTURE in a temp directory (§6.5: never the
 * live tree):
 *   1. a stray backtick inside a comment inside a template literal → FAILS
 *   2. …and the message says WHY (a comment is carrying syntax), not just
 *      "parse error", because the fix is not obvious from the latter
 *   3. an interpolation opener inside such a comment PASSES — that is legitimate template
 *      syntax, and a check that flagged it would cry wolf on real files
 *   4. the same comment at TOP LEVEL of a classic script PASSES (Annex B
 *      HTML-like comments are legal there and parse identically either way)
 *   5. a backtick inside a normal line or block comment PASSES
 *   6. the ordinary defect class still works: a genuine syntax error FAILS
 *   7. a realistic, heavily commented template literal PASSES, so the check is
 *      quiet on healthy input rather than noisy
 *   8. the live tree still passes, with its banner unchanged
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const CLI_PATH = path.join(__dirname, 'check-inline-scripts.mjs');

let passed = 0;
let failed = 0;
function assertThat(cond, msg) {
  if (cond) { passed += 1; console.log(`  ✓ ${msg}`); }
  else { failed += 1; console.log(`  ✗ ${msg}`); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-inline-scripts-'));

/** Run the CLI over one fixture body and return { status, out }. */
function run(name, body) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, body, 'utf8');
  const r = spawnSync(process.execPath, [CLI_PATH, file], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

const wrap = (js) => `<!doctype html>
<html><body>
<div id="host"></div>
<script>
${js}
</script>
</body></html>
`;

// 1. the shipped defect, minimal: a STRAY backtick inside a comment inside a
//    template literal ends the literal, so the rest of the comment is code.
const backtick = run('backtick.html', wrap(
  "var T = `\n  <button id=\"sc-gear\">\n    <!-- the label lives in .ha-tool-name` here -->\n    <span>Gear</span>\n  </button>\n`;\ndocument.getElementById('host').innerHTML = T;"));
assertThat(backtick.status === 1, 'a lone stray backtick inside a comment inside a template literal FAILS');
assertThat(/carrying syntax/.test(backtick.out),
  '…and says WHY (an HTML comment is carrying syntax), not just "parse error"');

// 2. an interpolation opener inside such a comment is legitimate template
//    syntax, so the check must NOT fire — a rule that flags it would cry wolf on
//    every commented template in the repo.
const interp = run('interp.html', wrap(
  "var T = `\n  <!-- see \${other} for the fallback -->\n  <b>x</b>\n`;\ndocument.getElementById('host').innerHTML = T;"));
assertThat(interp.status === 0, 'a ${…} inside a comment inside a template literal PASSES (it interpolates)');

// 3. an apostrophe is ordinary text inside a template literal.
const quote = run('quote.html', wrap(
  "var T = `\n  <!-- don't strip me, the walker needs this -->\n  <b>x</b>\n`;\ndocument.getElementById('host').innerHTML = T;"));
assertThat(quote.status === 0, "an apostrophe inside a comment inside a template literal PASSES (it is text)");

// 4. the SAME comment at the top level of a classic script is legal (Annex B
//    HTML-like comments) and must NOT be reported — otherwise the check fires
//    on every ordinary commented script in the repo.
const topLevel = run('toplevel.html', wrap(
  "<!-- a normal comment about the code below -->\nvar x = 1;\nfunction f() { return x; }\nwindow.__x = f();"));
assertThat(topLevel.status === 0, 'a plain HTML comment at the top level of a classic script PASSES');

// 5. a backtick in a normal JS comment is harmless and must stay harmless.
const jsComment = run('jscomment.html', wrap(
  "// reads `window.thing` here\n/* and `.other` there */\nvar y = 2;\nwindow.__y = y;"));
assertThat(jsComment.status === 0, 'a backtick inside a // or /* */ comment PASSES');

// 6. the tool's original job still works.
const broken = run('broken.html', wrap('function oops( {\n  return 1;\n}\nwindow.__oops = oops;'));
assertThat(broken.status === 1, 'an ordinary syntax error still FAILS (the original check is intact)');

// 7. healthy, realistically commented input stays quiet.
const healthy = run('healthy.html', wrap(
  "var HERO = `\n"
  + "  <!-- Row 2: the canonical trip-summary chips. The hint and the chip row\n"
  + "       share ONE cell, and both stay in flow in both states. -->\n"
  + "  <div class=\"ha-chips-slot\"><div class=\"ha-row2\"></div></div>\n"
  + "`;\n"
  + "/* A JS block comment mentioning a backtick: `HERO`. */\n"
  + "document.getElementById('host').innerHTML = HERO;"));
assertThat(healthy.status === 0, 'a healthy, heavily commented template literal PASSES (the check is quiet, not noisy)');

// 8. the live tree still passes, and says so.
const live = spawnSync(process.execPath, [CLI_PATH], { cwd: PROJECT_ROOT, encoding: 'utf8' });
assertThat(live.status === 0, `the real tree passes (${live.status}): ${(live.stderr || '').slice(0, 200)}`);
assertThat(/All inline scripts parse/.test(live.stdout || ''), '…and the banner is unchanged, so CI output does not shift');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\ncheck-inline-scripts.tests.js: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
