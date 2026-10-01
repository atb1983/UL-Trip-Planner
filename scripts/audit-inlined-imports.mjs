/**
 * An `.mjs` include that is INLINED into the shell cannot use `import`.
 *
 * `server/build-legacy-pipeline.js` strips every `import` line out of an inlined
 * `.mjs` include (`:596-601`): a module-context include keeps its `export`
 * keywords but loses its imports, because some included files carry Node
 * built-ins (`import { execFileSync } from 'child_process'`) that would crash
 * the browser. That rule is correct and deliberate.
 *
 * The cost is that a file whose only reason for the "I cannot import" claim is
 * that it is INLINED cannot have that claim refuted by pointing at a file that
 * is NOT inlined. This gate measures the difference, per file, from the repo's
 * own include map — so a comment claiming "panels here can import, see
 * MapPanel" is checked rather than believed.
 *
 * The failure this exists to catch is silent and total: the import is stripped
 * from the built bundle, the file's body still calls the imported name, and the
 * page throws `ReferenceError` at that call. No build error, no test failure —
 * the suite that exercises the file runs the SOURCE, where the import is still
 * present. Measured on `BriefingPanel.mjs` before this gate: adding
 * `import { wireCardToggle } from '/js/card-toggle.mjs'` passed its whole suite
 * (121/0) and `npm run build` exited 0, and shipped a bundle in which
 * `wireCardToggle` does not exist.
 *
 * Run: node scripts/audit-inlined-imports.mjs
 *   --json          machine-readable
 *   --write-baseline  record the current offenders (growth fails, reductions pass)
 */

'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const BASELINE_PATH = path.join(HERE, 'inlined-import-baseline.json');

function fail(msg) { console.error('✗ ' + msg); process.exit(1); }

// ── Which includes are INLINED, and which are real module scripts? ────────
// `index-shell.html` is the authority: an `<?!= include('x') ?>` directive is
// inlined (its imports stripped), while `<script type="module" src="x">` is
// fetched as a real ESM module (its imports intact). Reading this from the
// shell rather than from a hand-kept list is what lets the gate notice a file
// being moved between the two — which is exactly the change that flips the
// answer.
function classifyIncludes(shellSrc) {
  const inlined = new Set();
  const moduleScripts = new Set();

  const incRe = /<\?!=\s*include\(\s*['"]([^'"]+)['"]\s*\);?\s*\?>/g;
  let m;
  while ((m = incRe.exec(shellSrc)) !== null) inlined.add(m[1]);

  const srcRe = /<script\b[^>]*\bsrc\s*=\s*['"]([^'"]+)['"][^>]*>/gi;
  while ((m = srcRe.exec(shellSrc)) !== null) {
    // `/js/panels/MapPanel.mjs` → `src/panels/MapPanel.mjs`
    const p = m[1].replace(/^\/js\//, '').replace(/^\/+/, '');
    if (/\.m?js$/i.test(p)) moduleScripts.add('src/' + p);
  }

  return { inlined, moduleScripts };
}

function resolveShellInclude(spec) {
  // Mirrors resolveIncludes(): as written, then + '.html' on failure. Never
  // + '.mjs' — which is precisely the subtlety that made an extension-first
  // resolver invent a duplicate-include finding in audit-include-order.
  if (fs.existsSync(path.join(ROOT, spec))) return spec;
  if (spec.endsWith('.html')) return null;
  const withHtml = spec + '.html';
  if (fs.existsSync(path.join(ROOT, withHtml))) return withHtml;
  return null;
}

// ── The measurement ──────────────────────────────────────────────────────
function scan() {
  const shellPath = path.join(ROOT, 'src/views/index-shell.html');
  const shellSrc = fs.readFileSync(shellPath, 'utf8');
  const { inlined, moduleScripts } = classifyIncludes(shellSrc);

  const findings = [];
  let scanned = 0;

  inlined.forEach((spec) => {
    const rel = resolveShellInclude(spec);
    if (!rel || !rel.endsWith('.mjs')) return;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return;
    scanned++;
    const src = fs.readFileSync(abs, 'utf8');

    // A leading `import` in an INLINED file is stripped by the build, so the
    // file's body loses the binding. Count the imports that are actually code
    // (not inside a comment) — a header documenting another file's imports is
    // not one.
    const body = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const imports = (body.match(/^\s*import\s[^;]*;/gm) || []).map((l) => l.trim());
    if (!imports.length) return;

    findings.push({
      file: rel,
      imports: imports.length,
      // Named bindings the body uses but the build will not deliver.
      sample: imports.slice(0, 3),
      // Is the same spec ALSO served as a real module script? If so the
      // include is one of two things and the file is genuinely importable.
      alsoModuleScript: moduleScripts.has(rel),
    });
  });

  return { findings, scanned, inlined: inlined.size, moduleScripts: moduleScripts.size };
}

function loadBaseline() {
  try { return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')); }
  catch (_) {
    return {
      files: [],
      note: 'Inlined .mjs includes whose `import` lines the build strips. A file here resolves its binding only because ANOTHER inlined include in the same module block declares the same top-level name — an order dependency, not an import. Record of findings, not a reference: a count would let one file being fixed mask another breaking. Growth fails; a reduction is progress.',
    };
  }
}

function main() {
  const args = process.argv.slice(2);
  const { findings, scanned, inlined, moduleScripts } = scan();

  const baseline = loadBaseline();
  // Entries may be a bare path or an object carrying the finding's detail.
  const keyOf = (e) => (typeof e === 'string' ? e : e && e.file);
  const countOf = (e) => (typeof e === 'string' ? 1 : (e && e.imports) || 1);
  const baseFiles = new Map((baseline.files || []).map((e) => [keyOf(e), countOf(e)]).filter(([k]) => k));
  const found = findings.map((f) => f.file);
  const foundSet = new Set(found);
  const newFiles = found.filter((f) => !baseFiles.has(f));
  const resolved = [...baseFiles.keys()].filter((f) => !foundSet.has(f));

  // A baselined file that GAINS an import is also growth. Keying the baseline on
  // the file alone lets the known offender accumulate copies silently — the same
  // hole audit:coordinate-pair-ownership documents, where a baseline that counts
  // nothing per file "cannot see a regression bounded to one file". So the count
  // is recorded and compared, not just the name.
  const grewFiles = findings
    .filter((f) => baseFiles.has(f.file) && f.imports > baseFiles.get(f.file))
    .map((f) => ({ file: f.file, was: baseFiles.get(f.file), now: f.imports }));

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      scanned, inlined, moduleScripts, findings,
      baseline: [...baseFiles.entries()].map(([file, imports]) => ({ file, imports })),
      newFiles, resolved, grewFiles,
    }, null, 2));
  } else {
    console.log('[audit-inlined-imports] ' + scanned + ' inlined .mjs include(s) · '
      + findings.length + ' lose their imports to the build (baseline '
      + baseFiles.size + ') · ' + newFiles.length + ' new file(s) · '
      + grewFiles.length + ' gained another import');
    findings.forEach((f) => {
      console.log('  · ' + f.file + ' — ' + f.imports + ' import(s) stripped'
        + (f.alsoModuleScript ? '  (ALSO served as a real module script — the include is redundant or the spec is used twice)' : ''));
      f.sample.forEach((s) => console.log('      ' + s));
    });
    grewFiles.forEach((g) => console.log('  ✗ ' + g.file + ' grew ' + g.was + ' → ' + g.now + ' stripped imports'));
    if (newFiles.length) console.log('\n✗ ' + newFiles.length + ' file(s) now import from an inlined include: ' + newFiles.join(', '));
    if (grewFiles.length) console.log('✗ ' + grewFiles.length + ' baselined file(s) gained another stripped import');
    if (resolved.length) console.log('· ' + resolved.length + ' baseline file(s) no longer import (progress, not failure): ' + resolved.join(', '));
    if (!newFiles.length) console.log('\n✓ audit-inlined-imports: no inlined include gained a stripped import.');
  }

  if (args.includes('--write-baseline')) {
    const merged = {};
    findings.forEach((f) => {
      const prev = baseFiles.get(f.file);
      merged[f.file] = { file: f.file, imports: f.imports, sample: f.sample,
        resolves_because: prev ? (baseline.files.find((e) => keyOf(e) === f.file) || {}).resolves_because : undefined };
    });
    fs.writeFileSync(BASELINE_PATH, JSON.stringify({ note: baseline.note, files: Object.values(merged) }, null, 2) + '\n');
    console.log('· baseline recorded: ' + findings.length + ' file(s)');
    return;
  }

  // Growth-only, like every other gate in this repo: a file gaining a stripped
  // import is a broken build, while a file that stops importing is a fix and
  // must not fail the run.
  if (newFiles.length || grewFiles.length) process.exit(1);
}

main();
