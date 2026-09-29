/**
 * template-strip-helpers.tests.js — the GAS-style include pipeline's ESM
 * stripper.
 *
 * This exists because the stripper had no test at all, and shipped a defect
 * that broke the served app two different ways while every other gate stayed
 * green.
 *
 * WHAT WENT WRONG. `stripEsmKeywords` turns a `.mjs` file's body into something
 * a CLASSIC `<script>` block can hold. Its `export` branch listed `default` in
 * the pattern and then stripped only the word `export`, so
 *
 *     export default gearClosetStore;
 *
 * became
 *
 *     default gearClosetStore;
 *
 * which is not a statement in any context. The whole enclosing `<script>` then
 * failed to parse, so every symbol that block existed to publish never
 * appeared. In the shipped page that silently removed `window.gearClosetStore`
 * (the one closet cache every gear surface reads) and `window.gearNameKey`
 * (PR-SEP-1's single owner of "do I already own this gear name") — while their
 * sources, their unit tests and `check:public-freshness` all reported green,
 * because none of them parse the built page's script bodies.
 *
 * The failure is only VISIBLE in a browser, as a `SyntaxError` naming a line in
 * a 9MB document. That is the whole argument for pinning it here.
 *
 * Run: node server/legacy/template-strip-helpers.tests.js
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');


const ROOT = path.join(__dirname, '..', '..');
const HELPER = path.join(__dirname, 'template-strip-helpers.mjs');

/** Parse a snippet the way a classic <script> would, and report the error. */
function syntaxError(src) {
  try {
    new Function(src);
    return null;
  } catch (e) {
    return e.message;
  }
}

async function loadStripper() {
  const mod = await import('file://' + HELPER);
  return mod.stripEsmKeywords;
}

test('every stripped form stays parseable as a classic script', async () => {
  const strip = await loadStripper();
  // The shapes a `.mjs` include can present. `export default` is the one the
  // old branch broke, so each of its three forms is named separately rather
  // than collapsed into one case.
  const cases = [
    ['export default gearClosetStore;', ''],
    ['export default { a, b };', ''],
    ["import { x } from './x.mjs';", ''],
    ['export const k = 1;', 'const k = 1;'],
    ['export let v = 1;', 'let v = 1;'],
    ['export function f() { return 1; }', 'function f() { return 1; }'],
    ['export class C {}', 'class C {}'],
    // A default-exported DECLARATION keeps its body: the binding is real and a
    // classic script can hold it. Only the default-exported EXPRESSION goes.
    ['export default function foo() { return 1; }', 'function foo() { return 1; }'],
    ['export default class Bar {}', 'class Bar {}'],
    ['export default async function baz() {}', 'async function baz() {}'],
  ];
  for (const [input, expected] of cases) {
    const out = strip(input);
    assert.equal(
      syntaxError(out), null,
      'stripping ' + JSON.stringify(input) + ' produced invalid script: ' + out
    );
    assert.equal(out.trim(), expected, 'wrong strip for ' + JSON.stringify(input));
  }
});

test('a named-export list is dropped, not left as an evaluated block', async () => {
  const strip = await loadStripper();
  // `export { a, b };` creates no local binding, so keeping the body leaves a
  // bare `{ a, b };` — a BLOCK that evaluates those names where they may not
  // be declared yet. Valid syntax, real ReferenceError.
  const out = strip('export { a, b };');
  assert.equal(out.trim(), '', 'the export list must not survive as a block');
  assert.equal(syntaxError(strip('const a = 1;\nexport { a };')), null, 'mixed file still parses');
});

test('the keyword is only stripped at the start of a line', async () => {
  const strip = await loadStripper();
  // A mention inside a comment or a string is not a declaration. The old
  // branch was line-anchored too, so this is a guard against a future
  // "helpful" relaxation, not a bug being fixed.
  assert.match(strip('// export default oops;'), /export default oops;/);
  assert.match(strip('const s = "export default oops;";'), /export default oops;/);
});

test('no shipped .mjs included as a CLASSIC script breaks the built page', async () => {
  // The end-to-end guard, and the one that would have caught this: read the
  // shell, resolve every non-module <script> include, and parse what the
  // pipeline would emit from it. `check:public-freshness` compares CONTENT and
  // `check-inline-scripts` counts tags — neither parses a script body, which
  // is precisely how a 9MB page could ship with two of its script blocks
  // unable to compile.
  const shell = fs.readFileSync(path.join(ROOT, 'src/views/index-shell.html'), 'utf8');
  const re = /<script(?![^>]*type=["']module["'])[^>]*>\s*<\?!=\s*include\(['"]([^'"]+)['"]\)/g;
  const seen = [];
  let m;
  while ((m = re.exec(shell)) !== null) {
    const file = m[1];
    if (!/\.(mjs|js)$/.test(file)) continue;
    const abs = path.join(ROOT, file);
    assert.ok(fs.existsSync(abs), 'include target does not exist: ' + file);
    seen.push(file);
  }
  assert.ok(seen.length > 0, 'no classic .mjs includes found — the scan is broken (anti-no-op floor)');
  const strip = await loadStripper();
  for (const file of seen) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const err = syntaxError(strip(src));
    assert.equal(err, null, file + ' does not survive the include pipeline: ' + err);
  }
});
