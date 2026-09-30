/**
 * scripts/prune-sourceless-served.mjs — remove served files no source produces
 * ============================================================================
 *
 * THE ROOT CAUSE
 *
 * `vite.config.mjs` sets `emptyOutDir: false`, deliberately (public/ is also
 * written by the legacy pipeline and the static plugin). The consequence is that
 * a DELETED source leaves its built copy in `public/` forever: still served,
 * still fetchable by any URL that remembers it, and invisible to every audit
 * that reads `src/`. Measured: 23 such files, 400 KB, all of them widgets and
 * panels retired months ago — and the build cannot reproduce a single one of
 * them, so nothing would ever notice them again.
 *
 * WHY A PRUNE AND NOT `emptyOutDir: true`
 *
 * Turning emptying on would delete hand-placed and pipeline-written files the
 * vite build does not itself produce. A prune is narrower and reversible: it
 * only removes a file that NOTHING can produce, and the next build restores
 * anything it was wrong about.
 *
 * THE SAFETY RULE — four refusals, in order
 *
 * This runs in a checkout other agents build in, and it deletes files. A file is
 * removed only when ALL of these hold, and each refusal is reported rather than
 * silent:
 *
 *   1. NO source exists. Not at `js/<rel>`, not at `src/<rel>`, not at the repo
 *      root. A source that exists means the MIRROR MAP is missing an entry — a
 *      live bug — and the file is load-bearing, not an orphan.
 *   2. NOTHING loads it by path. The orphan set is a "no rule claims this"
 *      finding, which is NOT the same as "nothing loads this": a dynamically
 *      imported module has no rule and is still essential. So every loadable
 *      source file is searched for the served path.
 *   3. The build record does not list it as an artifact it composed.
 *   4. It is not a dotfile (`.gitkeep` and friends) and it is not younger than
 *      `--min-age-s`, which is what stops a prune from deleting a file a
 *      concurrent build wrote a moment ago.
 *
 * The classifications are the useful output, not the deletions: a run that
 * reports `LIVE` files is telling you the mirror map has a hole, which matters
 * far more than the bytes it reclaimed.
 *
 * Usage:
 *   node scripts/prune-sourceless-served.mjs            # dry run, exit 1 on findings
 *   node scripts/prune-sourceless-served.mjs --apply    # remove them
 *   node scripts/prune-sourceless-served.mjs --json
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, buildPairs, findServedOrphans, walkFiles, MANIFEST_PATH,
} from './public-freshness-map.mjs';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const JSON_OUT = args.includes('--json');
const minAgeIdx = args.indexOf('--min-age-s');
const MIN_AGE_S = minAgeIdx >= 0 ? Number(args[minAgeIdx + 1]) : 30;

// Every file that could plausibly LOAD a module, as opposed to describe one.
// Deliberately excludes docs/ and proposal/ (prose about a retired widget is not
// a dependency) and .kilo/ (another agent's worktree, not this tree's source).
const LOADABLE_ROOTS = ['src', 'js', 'server', 'scripts', 'e2e', 'desktop', 'mobile', 'fixtures'];
const LOADABLE_EXT = /\.(mjs|js|html|json|json5|css)$/;
// Two classes of match that are NOT a dependency, both measured to fire on the
// first run of this script:
//
//   - the freshness BASELINE and MANIFEST: records OF the orphans, so every
//     orphan path appears in them by construction. A detector that reads its own
//     evidence as a reason to keep the thing the evidence describes is a
//     detector that never removes anything.
//   - the Capacitor shell's CHECKED-IN COPY of the built web app
//     (`mobile/*/assets/public/index.html`) and its gradle intermediates: an
//     inlined bundle of the whole app, so it contains every module path in the
//     tree. It is build output wearing a source extension.
const NOT_A_LOADER = [
  /(^|\/)public\//,
  /(^|\/)build\//,
  /(^|\/)dist\//,
  /(^|\/)intermediates\//,
  /(^|\/)node_modules\//,
  /(^|\/)\.kilo\//,
  /(^|\/)\.freebuff\//,
  /^scripts\/public-freshness-(baseline|manifest)\.json$/,
];

function loadableCorpus() {
  const out = [];
  for (const rel of LOADABLE_ROOTS) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    for (const file of walkFiles(rel)) {
      if (!LOADABLE_EXT.test(file)) continue;
      if (NOT_A_LOADER.some((re) => re.test(file))) continue;
      try { out.push([file, fs.readFileSync(path.join(ROOT, file), 'utf8')]); } catch (_) { /* vanished */ }
    }
  }
  return out;
}

const pairs = buildPairs();
const orphans = findServedOrphans(pairs);
const corpus = loadableCorpus();

// A build record, if one exists, names the artifacts it composed. A file it
// claims is not residue.
let recorded = new Set();
try {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_PATH), 'utf8'));
  for (const a of (m.artifacts || [])) recorded.add(a.dest || a);
} catch (_) { /* no record: nothing is protected by it, and nothing should be */ }

const findings = [];
for (const rel of orphans) {
  const abs = path.join(ROOT, rel);
  const servedRel = rel.replace(/^public\//, '');

  // 4a. dotfiles are structure, not output.
  if (path.basename(rel).startsWith('.')) {
    findings.push({ rel, verdict: 'KEPT', why: 'a dotfile (.gitkeep or similar) is structure, not build residue' });
    continue;
  }
  // 4b. the build record claims it.
  if (recorded.has(rel)) {
    findings.push({ rel, verdict: 'KEPT', why: 'the build record lists it as a composed artifact' });
    continue;
  }
  // 1. a source exists somewhere it could be mirrored from.
  const sources = [`js/${servedRel}`, `src/${servedRel}`, servedRel]
    .filter((c) => fs.existsSync(path.join(ROOT, c)));
  if (sources.length) {
    findings.push({ rel, verdict: 'KEPT', why: 'a source exists (' + sources.join(', ') + ') — the mirror map has a hole, not a residue file' });
    continue;
  }
  // 4c. too young: a concurrent build may have just written it.
  let ageS = Infinity;
  try { ageS = (Date.now() - fs.statSync(abs).mtimeMs) / 1000; } catch (_) { /* vanished */ }
  if (ageS < MIN_AGE_S) {
    findings.push({ rel, verdict: 'KEPT', why: 'only ' + ageS.toFixed(1) + 's old — a build may be writing it right now' });
    continue;
  }
  // 2. nothing loads it by path.
  const loaders = corpus.filter(([, text]) => text.includes(servedRel)).map(([f]) => f);
  if (loaders.length) {
    findings.push({ rel, verdict: 'KEPT', why: 'still loaded by path from ' + loaders.join(', ') });
    continue;
  }

  let bytes = 0;
  try { bytes = fs.statSync(abs).size; } catch (_) { /* vanished */ }
  findings.push({ rel, verdict: 'REMOVE', bytes, why: 'no source anywhere, and nothing loads it by path' });
}

if (JSON_OUT) {
  console.log(JSON.stringify({ apply: APPLY, findings }, null, 2));
} else {
  const removed = findings.filter((f) => f.verdict === 'REMOVE');
  const kept = findings.filter((f) => f.verdict === 'KEPT');
  for (const f of findings) {
    console.log('  ' + f.verdict.padEnd(7) + f.rel.padEnd(56)
      + (f.bytes ? String(f.bytes).padStart(8) + '  ' : ' '.repeat(8) + '  ') + f.why);
  }
  const total = removed.reduce((a, f) => a + f.bytes, 0);
  if (APPLY) {
    let done = 0;
    for (const f of removed) {
      try { fs.unlinkSync(path.join(ROOT, f.rel)); done++; } catch (e) { console.log('  ! could not remove ' + f.rel + ': ' + e.code); }
    }
    console.log('\n[prune] removed ' + done + ' sourceless file(s), ' + (total / 1024).toFixed(1) + ' KB reclaimed');
  } else {
    console.log('\n[prune] dry run: ' + removed.length + ' removable (' + (total / 1024).toFixed(1) + ' KB), '
      + kept.length + ' kept. Re-run with --apply to remove them.');
  }
  if (kept.length) {
    console.log('[prune] note: ' + kept.filter((f) => f.why.startsWith('a source exists')).length
      + ' KEPT file(s) have a live source — that is a mirror-map hole worth fixing, not residue.');
  }
}

// A dry run that FOUND something is a finding, so it exits 1 and a gate can
// call it. An `--apply` that removed everything it found has done its job and
// exits 0 — otherwise wiring this into `postbuild` would fail every build that
// successfully cleaned up after itself, which is a fast way to get it disabled.
process.exit(APPLY ? 0 : (findings.length ? 1 : 0));