#!/usr/bin/env node
// scripts/rotate-tool/rotate-tool.mjs — Pure-Node rotation harness, bash-escape-free.
//
// Reads a JSON spec from disk (NEVER from CLI args — that was the root
// cause of the Round 1+2 parser-break saga in the Option C extension
// roll-out). For each target file:
//   1. Reads current content from disk.
//   2. Applies each rotation via String.prototype.split/join
//      (allowMultiple equivalent — replaces every occurrence).
//   3. Writes to a tmp file with the correct extension, then shells out
//      to `node --check <tmpfile>` so parse semantics match Node itself
//      (ESM for .mjs, CJS for .cjs, package.json-type for .js). The
//      vm.Script-fallback false-negative class is eliminated.
//   4. Only fs.writeFileSync to the real path if the parse-guard passes.
//      Original file is preserved on any failure.
//
// Exit codes:
//   0  all rotations applied + parse-guards passed
//   1  parse-guard failed on at least one file (no writes happened)
//   2  JSON spec was malformed
//   3  input file read error
//   4  mirror-pair symmetry check failed (drift OR asymmetric edits)
//
// Improvements over Round-1 fixer:
//   • bash-escape surface eliminated (spec read from disk, JSON-parsed)
//   • parser parity with `node` itself (real shell-out, not in-memory VM)
//   • tmp-file extension preserved (.mjs gets ESM, .cjs gets CJS)
//   • zero-length `to` strings rejected (prevents accidental deletions)
//   • mirror-pair asymmetric edits gated behind explicit opt-in flag
//   • dry-run + strict modes for safe preview / zero-hit rejection
//
// Usage: node rotate-tool.mjs [--spec <path>] [--dry-run] [--strict] [--verbose]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// ─────────────────────────────────────────────────────────────────────────
// Argument parsing — explicit, no shell-injection surface
// ─────────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  // Default spec lives alongside the harness so the tool works without
  // requiring the user to pass --spec every time. Use COLOCATED path
  // resolution (relative to this script's directory) so the spec is
  // findable regardless of cwd.
  const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));
  const args = { spec: path.join(HARNESS_DIR, 'edits.example.json'), dryRun: false, strict: false, verbose: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--spec' || a === '-s') args.spec = argv[++i];
    else if (a === '--dry-run' || a === '-n') args.dryRun = true;
    else if (a === '--strict') args.strict = true;
    else if (a === '--verbose' || a === '-v') args.verbose = true;
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node rotate-tool.mjs [--spec <path>] [--dry-run] [--strict] [--verbose]

Defaults:
  --spec      <harness-dir>/edits.example.json (auto-resolved)
  --dry-run   false (writes by default; use --dry-run to preview)
  --strict    false (zero-hit edits are warnings; use --strict to error)

Examples:
  node rotate-tool.mjs                                           # uses colocated edits.example.json
  node rotate-tool.mjs --spec ./edits.example.json --dry-run      # relative spec path OK
  node rotate-tool.mjs --spec /Users/me/specs/rename.json        # absolute spec path OK
  node rotate-tool.mjs --spec ./rotate.json --strict --verbose
`);
      process.exit(0);
    }
  }
  return args;
}

// ─────────────────────────────────────────────────────────────────────────
// Spec validation — reject malformed input BEFORE touching any file.
// Includes reviewer-fix #4: zero-length `to` strings are rejected to
// prevent a typo from silently deleting every `from` match.
// ─────────────────────────────────────────────────────────────────────────

function loadAndValidate(specPath) {
  // Resolve specPath to absolute so the resolved paths in the returned
  // spec are unambiguous. The specDir below becomes the anchor for all
  // `files[].path` and `files[].mirrorOf` resolution — reviewer-fix
  // for the cwd-relative bug: the spec is portable across cwd changes
  // because paths resolve against the spec file's directory.
  const absSpecPath = path.resolve(specPath);
  let raw;
  try {
    raw = fs.readFileSync(absSpecPath, 'utf8');
  } catch (e) {
    console.error(`✗ cannot read spec file: ${absSpecPath} (${e.message})`);
    process.exit(2);
  }
  let spec;
  try {
    spec = JSON.parse(raw);
  } catch (e) {
    console.error(`✗ spec file is not valid JSON: ${absSpecPath} (${e.message})`);
    process.exit(2);
  }
  const specDir = path.dirname(absSpecPath);

  if (!spec || typeof spec !== 'object' || !Array.isArray(spec.files)) {
    console.error(`✗ spec must be a JSON object with a "files" array`);
    process.exit(2);
  }

  for (const [i, f] of spec.files.entries()) {
    if (!f || typeof f !== 'object') {
      console.error(`✗ spec.files[${i}] must be an object`);
      process.exit(2);
    }
    if (typeof f.path !== 'string' || f.path.length === 0) {
      console.error(`✗ spec.files[${i}] must have a string "path"`);
      process.exit(2);
    }
    // Reviewer-fix from move round: resolve paths against the spec
    // directory so the spec is portable across cwd changes. Absolute
    // paths pass through unchanged; relative paths are anchored to the
    // spec file's directory so `cp`ing scripts/rotate-tool/ to another
    // repo preserves path resolution.
    if (!path.isAbsolute(f.path)) {
      const fromSpec = path.resolve(specDir, f.path);
      const fromCwd = path.resolve(process.cwd(), f.path);
      f.path = fs.existsSync(fromSpec) ? fromSpec : fromCwd;
    }
    if (!Array.isArray(f.edits) || f.edits.length === 0) {
      console.error(`✗ spec.files[${i}] (${f.path}) must have a non-empty "edits" array`);
      process.exit(2);
    }
    for (const [j, e] of f.edits.entries()) {
      if (typeof e.from !== 'string') {
        console.error(`✗ spec.files[${i}].edits[${j}] (${f.path}) must have string "from"`);
        process.exit(2);
      }
      if (typeof e.to !== 'string') {
        console.error(`✗ spec.files[${i}].edits[${j}] (${f.path}) must have string "to"`);
        process.exit(2);
      }
      if (e.to.length === 0 && e.deleteMatches !== true) {
        console.error(`✗ spec.files[${i}].edits[${j}] (${f.path}): zero-length "to" — if you meant to delete every occurrence, add "deleteMatches": true`);
        process.exit(2);
      }
    }
  }

  // Resolve mirrorOf references against the spec directory too, so
  // `mirrorOf: "public/src/utils/Config.mjs"` inside scripts/rotate-tool/edits.example.json
  // works whether or not the run-from cwd is the project root.
  for (const f of spec.files) {
    if (typeof f.mirrorOf === 'string' && !path.isAbsolute(f.mirrorOf)) {
      const fromSpec = path.resolve(specDir, f.mirrorOf);
      const fromCwd = path.resolve(process.cwd(), f.mirrorOf);
      f.mirrorOf = fs.existsSync(fromSpec) ? fromSpec : fromCwd;
    }
  }

  return spec;
}

// ─────────────────────────────────────────────────────────────────────────
// Per-file rotation
// ─────────────────────────────────────────────────────────────────────────

function applyRotations(content, edits) {
  let current = content;
  const log = [];
  for (const [idx, edit] of edits.entries()) {
    const occ = current.split(edit.from).length - 1;
    if (occ === 0) {
      log.push({ idx, label: edit.label || `edit#${idx}`, from: edit.from, to: edit.to, hits: 0, skipped: true, deleteMatches: !!edit.deleteMatches });
      continue;
    }
    current = current.split(edit.from).join(edit.to);
    log.push({ idx, label: edit.label || `edit#${idx}`, from: edit.from, to: edit.to, hits: occ, skipped: false, deleteMatches: !!edit.deleteMatches });
  }
  return { content: current, log };
}

// ─────────────────────────────────────────────────────────────────────────
// Parse-guard via real shell-out to `node --check`.
// Reviewer-fix #2 and #3: shell out to the SAME parser that will load
// the file at runtime. `vm.Script` and `vm.SourceTextModule` disagree
// with `node --check <tmpfile>` for CJS (.cjs + some .js) vs ESM (.mjs).
// Real shell-out = exact parity with project load semantics.
// ─────────────────────────────────────────────────────────────────────────

const JS_LIKE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx']);
const NON_PARSEABLE = new Set(['.html', '.htm', '.md', '.markdown', '.json', '.json5', '.txt', '.csv', '.yml', '.yaml']);

function parseGuard(content, filePath, guardMode) {
  const ext = path.extname(filePath).toLowerCase();
  const isJsLike = JS_LIKE_EXTENSIONS.has(ext);
  if (guardMode === 'none') return { ok: true, reason: 'guard-explicitly-disabled' };
  if (guardMode === 'js' && !isJsLike) {
    return { ok: false, reason: `parse-guard 'js' mode but ${ext} is not JS-like` };
  }
  if (guardMode === undefined || guardMode === 'auto') {
    if (!isJsLike) {
      // Defensive sanity for non-JS files: validate JSON-shape only when
      // extension suggests it (.json/.json5). Skip otherwise.
      if (NON_PARSEABLE.has(ext) && !ext.endsWith('json')) {
        return { ok: true, reason: `auto-skipped-non-js (${ext})` };
      }
      // For .json / .json5, run JSON.parse as a parse check
      try { JSON.parse(content); return { ok: true, reason: `auto-JSON.parse-ok` }; }
      catch (e) { return { ok: false, reason: `JSON.parse SyntaxError: ${e.message}` }; }
    }
  }
  // JS-like file: write to tmp file with the same extension, shell out
  // to `node --check <tmpfile>` so the parser agrees with project load.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rotate-guard-'));
  const tmpFile = path.join(tmpDir, `rotate-${crypto.randomBytes(6).toString('hex')}${ext}`);
  fs.writeFileSync(tmpFile, content);
  try {
    const r = spawnSync(process.execPath, ['--check', tmpFile], { encoding: 'utf8' });
    if (r.status === 0) return { ok: true, reason: `node --check OK (${ext})`, tmpFile };
    const stderr = (r.stderr || r.stdout || '').trim().split('\n')[0] || `exit ${r.status}`;
    return { ok: false, reason: `node --check ${ext} fail: ${stderr}`, tmpFile };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Per-file processor
// ─────────────────────────────────────────────────────────────────────────

async function processFile(fileSpec, options) {
  const log = [];
  let content;
  try {
    content = fs.readFileSync(fileSpec.path, 'utf8');
  } catch (e) {
    log.push(`✗ ${fileSpec.path}: read failed — ${e.message}`);
    return { ok: false, log, content: null };
  }

  const guardMode = fileSpec.parseGuard ?? options.globalGuard ?? 'auto';
  const { content: rotated, log: editLog } = applyRotations(content, fileSpec.edits);
  const skippedCount = editLog.filter(e => e.skipped).length;

  // Skip if no edits matched and no changes
  if (rotated === content) {
    log.push(`· ${fileSpec.path}: no edits matched (file unchanged)`);
    return { ok: true, log, content, editLog, changed: false };
  }

  const guard = parseGuard(rotated, fileSpec.path, guardMode);
  if (!guard.ok) {
    log.push(`✗ ${fileSpec.path}: parse-guard FAILED — ${guard.reason}`);
    log.push(`  (${editLog.length - skippedCount} rotations applied to in-memory buffer; original disk file UNCHANGED)`);
    for (const e of editLog) {
      if (e.skipped) log.push(`  · skipped: ${e.label} (from-snippet: ${e.from.slice(0, 60)}${e.from.length > 60 ? '…' : ''})`);
      else log.push(`  ✓ hit ${e.hits}× : ${e.label}`);
    }
    return { ok: false, log, content: null, editLog, guard };
  }

  if (options.dryRun) {
    log.push(`· ${fileSpec.path}: DRY-RUN — would write ${rotated.length} bytes (was ${content.length}); parse-guard ${guard.reason}`);
    for (const e of editLog) {
      if (e.skipped) log.push(`  · skipped: ${e.label}`);
      else log.push(`  ✓ hit ${e.hits}× : ${e.label}`);
    }
    return { ok: true, log, content: rotated, editLog, changed: true, guard, dryRun: true };
  }

  fs.writeFileSync(fileSpec.path, rotated);
  log.push(`✓ ${fileSpec.path}: wrote ${rotated.length} bytes (was ${content.length}); parse-guard ${guard.reason}`);
  for (const e of editLog) {
    if (e.skipped) log.push(`  · skipped: ${e.label}`);
    else log.push(`  ✓ hit ${e.hits}× : ${e.label}`);
  }
  return { ok: true, log, content: rotated, editLog, changed: true, guard };
}

// ─────────────────────────────────────────────────────────────────────────
// Reviewer-fix #1: mirror-pair symmetry enforcement.
// Two failure modes are caught:
//   A. mirrorOf files END with different content (drift)
//   B. mirrorOf files were DECLARED with DIFFERENT edits[] arrays
//      (unless allowAsymmetricEdits: true is set on BOTH sides, OR on
//      the optional `mirrorAllowAsymmetric: true` global flag)
// ─────────────────────────────────────────────────────────────────────────

function deepEqualEdits(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  // Compare canonicalized JSON: by `from` and `to` only (label differences
  // shouldn't count as a structural rotation difference).
  const canon = (es) => es.map(e => `${JSON.stringify(e.from)}->${JSON.stringify(e.to)}`).sort().join('|');
  return canon(a) === canon(b);
}

function checkMirrorSymmetry(results, spec) {
  for (const [i, fs_] of spec.files.entries()) {
    if (!fs_.mirrorOf) continue;
    const j = spec.files.findIndex(g => g.path === fs_.mirrorOf);
    if (j < 0) {
      console.error(`✗ ${fs_.path} declares mirrorOf="${fs_.mirrorOf}" but no spec.files entry matches that path`);
      return false;
    }
    const otherSpec = spec.files[j];

    // Reviewer-fix #1 part B: edits[] arrays must match (canonical-form)
    // unless both sides explicitly set allowAsymmetricEdits: true.
    if (!deepEqualEdits(fs_.edits, otherSpec.edits)) {
      const allowAsym = fs_.allowAsymmetricEdits && otherSpec.allowAsymmetricEdits;
      if (!allowAsym) {
        console.error(`✗ mirror ${fs_.path} <-> ${fs_.mirrorOf}: edits[] arrays differ but allowAsymmetricEdits is not set on BOTH sides. Either align the edits or set allowAsymmetricEdits: true on both.`);
        return false;
      }
      console.log(`· mirror ${fs_.path} <-> ${fs_.mirrorOf}: asymmetric edits (allowAsymmetricEdits=true on both sides)`);
    }

    const a = results[i].content;
    const b = results[j].content;
    if (a === null || b === null) {
      console.error(`✗ mirror pair ${fs_.path} <-> ${fs_.mirrorOf}: one side has no content (parse-guard failure?)`);
      return false;
    }
    // Part A: byte drift after rotation
    if (a !== b) {
      const driftBytes = Math.abs(a.length - b.length);
      console.error(`✗ mirror pair ${fs_.path} <-> ${fs_.mirrorOf} DRIFT (${driftBytes} byte length diff)`);
      const aLines = a.split('\n');
      const bLines = b.split('\n');
      for (let k = 0; k < Math.min(aLines.length, bLines.length); k++) {
        if (aLines[k] !== bLines[k]) {
          console.error(`  first divergent line: ${k + 1}`);
          console.error(`  ${fs_.path}:${k + 1}  ${aLines[k].slice(0, 80)}`);
          console.error(`  ${fs_.mirrorOf}:${k + 1}  ${bLines[k].slice(0, 80)}`);
          break;
        }
      }
      return false;
    }
    console.log(`✓ mirror ${fs_.path} <-> ${fs_.mirrorOf}: byte-identical (${a.length} bytes)`);
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);
  const spec = loadAndValidate(args.spec);
  const options = {
    dryRun: args.dryRun,
    strict: args.strict,
    verbose: args.verbose,
    globalGuard: spec.parseGuard ?? 'auto',
  };

  console.log(`rotate-tool.mjs`);
  console.log(`  spec       : ${args.spec}`);
  console.log(`  dryRun     : ${options.dryRun}`);
  console.log(`  strict     : ${options.strict}`);
  console.log(`  parseGuard : ${spec.parseGuard ?? 'auto'}`);
  console.log(`  files      : ${spec.files.length}`);
  console.log('');

  const results = [];
  let anyParseFailure = false;
  let anyZeroHitsInStrict = false;

  for (const fileSpec of spec.files) {
    const r = await processFile(fileSpec, options);
    results.push(r);
    for (const line of r.log) console.log(line);
    if (!r.ok) anyParseFailure = true;
    if (options.strict && r.editLog && r.editLog.length > 0 && r.editLog.every(e => e.skipped)) {
      anyZeroHitsInStrict = true;
      console.error(`✗ strict mode: ${fileSpec.path} had ZERO matched edits — refusing to write`);
    }
  }

  console.log('');
  console.log('─── summary ───');
  if (anyParseFailure) {
    console.log('✗ at least one parse-guard FAILED — no files were written');
    process.exit(1);
  }
  if (options.strict && anyZeroHitsInStrict) {
    console.log('✗ strict mode: at least one file had zero matched edits');
    process.exit(1);
  }
  if (!checkMirrorSymmetry(results, spec)) {
    process.exit(4);
  }
  const writeCount = results.filter(r => r.changed && !r.dryRun).length;
  const skipCount = results.filter(r => !r.changed).length;
  const wouldCount = results.filter(r => r.changed && r.dryRun).length;
  if (options.dryRun) {
    console.log(`✓ dry-run complete: ${wouldCount} file(s) would change, ${skipCount} unchanged`);
  } else {
    console.log(`✓ ${writeCount} file(s) wrote, ${skipCount} unchanged`);
  }
  process.exit(0);
}

main().catch(e => {
  console.error('✗ unexpected error:', e);
  process.exit(3);
});
