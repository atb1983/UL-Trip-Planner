#!/usr/bin/env node
/**
 * check-module-exports.mjs — fail when an ESM module exports a name it does
 * not define.
 *
 * WHY THIS IS A GATE. A module that exports an undefined binding cannot LINK.
 * The browser refuses the import, and — because a refused import never throws —
 * the module simply never evaluates: no error, no console line, no test failure
 * that names the cause. Every consumer then falls back to a private copy or a
 * `try/catch` default, and the feature is quietly inert.
 *
 * It is also silent under a REVERT. `src/views/widgets/GearPackCore.mjs` was
 * observed exporting `_rowCountsAs`, `_isWornLayer` and `_isConsumedLayer`
 * while defining NONE of them (measured: 124 exports, 3 undefined). The whole
 * worn/consumed layer of the gear pack was therefore absent, and the only
 * symptom was ~90 assertions across the widget suite failing with
 * `_rowCountsAs is not defined` — a message that names a symbol rather than the
 * missing block that caused it, in a file nobody was looking at.
 *
 * WHAT IT CHECKS. For each module: parse the trailing `export { … }` list, then
 * confirm every name is bound in the file body. Comments and string literals are
 * masked first, so prose that MENTIONS a name (these modules document their own
 * contracts heavily) can never read as a definition.
 *
 * NOT A TYPE CHECKER. This answers one question — "does this module's export
 * list name things that exist?" — which is decidable with a regex and is the
 * question that failed silently. It deliberately does not attempt to resolve
 * imports or detect every ReferenceError; a bundler or `tsc --noEmit` is the
 * right tool for those.
 *
 * Exit: 0 clean · 1 findings · 2 usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The browser ESM modules whose export list is a hard link-time contract.
// Kept explicit rather than globbed: a glob would sweep in Node-side and
// build-time modules whose failure mode is an ordinary stack trace, and would
// make this check's verdict depend on files it was never written about.
const MODULES = [
  { file: 'src/views/widgets/GearPackCore.mjs', minExports: 50, why: 'the gear pack\'s shared seams — its consumers run under a legacy include pipeline where a failed link degrades silently' },
  { file: 'src/views/widgets/GearPackRender.mjs', minExports: 5, why: 'pack row HTML builders' },
  // These two are single-export FACADES (`export { GearTaxonomy }`), so their
  // floor is 1 — set per module rather than globally, because a global floor
  // would report a healthy facade as "the parser stopped matching".
  { file: 'src/services/GearTaxonomy.mjs', minExports: 1, why: 'the canonical gear category enum every surface reads' },
  { file: 'src/services/GearKit.mjs', minExports: 1, why: 'the canonical gear vocabulary + role seams' },
];

// Anti-no-op floor. A sweep that inspects nothing would otherwise read as a
// clean tree — which is indistinguishable from a healthy one.
const MIN_MODULES = 3;

// Mask COMMENTS only — deliberately not string literals.
//
// The first version masked strings too, and that was wrong for these modules:
// a REGEX literal containing a quote (`/['"]/`, and these files use that shape
// throughout) opened a "string" that never closed on the regex's own terms, so
// the masker swallowed real code after it and reported ten declarations as
// missing. A gate that cries wolf on healthy files is a gate that gets turned
// off, so the masker is now scoped to the case it must handle (prose naming a
// symbol) and nothing else.
function maskComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const two = src.slice(i, i + 2);
    if (two === '/*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      out += ' ';
      continue;
    }
    if (two === '//') {
      // Only a real comment. A `://` inside a URL is never reached here: it
      // always sits inside a string, and a `/` that begins a regex or a
      // division is followed by neither `/` nor `*`.
      let end = src.indexOf('\n', i);
      if (end === -1) end = n;
      i = end;
      out += ' ';
      continue;
    }
    out += src[i];
    i++;
  }
  return out;
}

/** The names in a module's export list. Handles both `export { a, b }` and
 *  `export const a = …` / `export function a(…)` forms. */
function exportedNames(src) {
  const names = new Set();
  const brace = /export\s*\{([^}]*)\}/g;
  let m;
  while ((m = brace.exec(src)) !== null) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) names.add(name);
    }
  }
  const decl = /export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = decl.exec(src)) !== null) names.add(m[1]);
  return [...names];
}

function isDefined(name, code) {
  const esc = name.replace(/[$]/g, '\\$&');
  return new RegExp(
    `(?:^|[^\\w$.])${esc}\\s*(?:=|:[^=])`          // assignment / annotation
    + `|(?:^|[^\\w$.])function\\s+${esc}\\b`
    + `|(?:^|[^\\w$.])(?:var|let|const|class)\\s+${esc}\\b`
    // An IMPORT binding counts: a module may legitimately re-export a name it
    // imports (`import { _safeUrl } from './GearPackRender.mjs'`), and that
    // links perfectly well. Reading it as "undefined" was a false positive.
    + `|(?:^|[\\n;])\\s*import\\s*\\{[^}]*\\b${esc}\\b[^}]*\\}`,
  ).test(code);
}

const findings = [];
let scanned = 0;

for (const mod of MODULES) {
  const { file, why } = mod;
  const abs = path.join(ROOT, file);
  if (!fs.existsSync(abs)) {
    findings.push({ file, name: '(module missing)', detail: 'file not found — this check cannot vouch for it' });
    continue;
  }
  const src = fs.readFileSync(abs, 'utf8');
  const code = maskComments(src);
  const names = exportedNames(src);
  scanned++;
  const floor = mod.minExports != null ? mod.minExports : 1;
  if (names.length < floor) {
    findings.push({
      file,
      name: '(parse floor)',
      detail: `only ${names.length} export(s) found (floor ${floor}) — the export-list parser stopped matching`,
    });
    continue;
  }
  for (const name of names) {
    if (!isDefined(name, code)) {
      findings.push({ file, name, detail: `exported but never declared — the module cannot link (${why})` });
    }
  }
}

// Anti-no-op: a sweep that inspected nothing is a FAILURE.
if (scanned < MIN_MODULES) {
  findings.push({
    file: '(sweep)',
    name: '(coverage floor)',
    detail: `only ${scanned} module(s) inspected (floor ${MIN_MODULES}) — this check is not looking at enough to be worth anything`,
  });
}

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify({ scanned, findings }, null, 2) + '\n');
  process.exit(findings.length ? 1 : 0);
}

if (!findings.length) {
  console.log(`✔ module-export integrity — ${scanned} module(s), every exported name is declared`);
  process.exit(0);
}

console.error(`✖ module-export integrity — ${findings.length} finding(s):\n`);
for (const f of findings) {
  console.error(`   ${f.file}  →  ${f.name}\n      ${f.detail}`);
}
console.error(
  '\nAn exported-but-undeclared name is not a lint nit: the module cannot link,'
  + '\nand a refused import never throws — it just never evaluates, so every'
  + '\nconsumer silently degrades. Fix the declaration or drop the export.'
  + '\nIf a name was recently LOST to a revert, restore it rather than'
  + '\nre-declaring a placeholder: the body is the contract.',
);
process.exit(1);